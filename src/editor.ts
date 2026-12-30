import { changeSelection } from "./commands";
import type { Preview } from "./compose";
import { activeLayer, type Doc } from "./doc";
import { combine, makeSelection, type SelectMode } from "./selection";
import { History, type Command } from "./history";
import type { Tool } from "./tools/tool";
import { fit, recentered, type View } from "./view";

const FIT_MARGIN = 20;

export const NEVER_SAVED: unique symbol = Symbol("never saved");
export type SavedMark = Command | null | typeof NEVER_SAVED;

export interface Tab {
  readonly id: number;
  readonly doc: Doc;
  readonly history: History;
  view: View;
  viewport: { w: number; h: number };
  saved: SavedMark;
  maskTarget: boolean;
}

export class Editor {
  doc: Doc | null = null;
  history = new History("New");
  view: View = { zoom: 1, panX: 0, panY: 0 };
  viewport = { w: 0, h: 0 };
  tools: Tool[] = [];
  tool!: Tool;
  primary = "#ffffff";
  secondary = "#000000";
  preview: Preview | null = null;
  pointer: { x: number; y: number } | null = null;
  maskTarget = false;
  selectionOffset = { dx: 0, dy: 0 };
  tilt = 0;
  message = "";
  active: Tab | null = null;
  gesture = false;
  busy: () => boolean = () => false;
  beforeSwitch: () => void = () => {};
  private openTabs: Tab[] = [];
  private nextTabId = 1;
  private changeListeners = new Set<() => void>();
  private renderListeners = new Set<() => void>();
  private tabListeners = new Set<() => void>();
  private messageTimer = 0;
  private saved: SavedMark = null;

  get tabs(): readonly Tab[] {
    return this.openTabs;
  }

  onChange(fn: () => void) {
    this.changeListeners.add(fn);
  }

  onRender(fn: () => void) {
    this.renderListeners.add(fn);
  }

  onTabsChange(fn: () => void) {
    this.tabListeners.add(fn);
  }

  changed() {
    for (const fn of this.changeListeners) fn();
    this.tabsChanged();
    this.requestRender();
  }

  tabsChanged() {
    for (const fn of this.tabListeners) fn();
  }

  requestRender() {
    for (const fn of this.renderListeners) fn();
  }

  get layer() {
    return this.doc ? activeLayer(this.doc) : null;
  }

  pixelLayer(what: string) {
    const layer = this.layer;
    if (layer?.vector) {
      this.notify(`${what} works on image layers. Rasterize the ${layer.vector.kind} layer first (Layer → Rasterize layer).`);
      return null;
    }
    return layer;
  }

  unlocked(what: string) {
    const layer = this.layer;
    if (layer?.locked) {
      this.notify(`The layer is locked in position. Unlock it to ${what}.`);
      return null;
    }
    return layer;
  }

  get editingMask() {
    return this.maskTarget && !!this.layer?.mask;
  }

  get dirty() {
    return this.doc !== null && this.history.current !== this.saved;
  }

  isDirty(tab: Tab) {
    return tab === this.active ? this.dirty : tab.history.current !== tab.saved;
  }

  markSaved(tab: Tab, at: Command | null) {
    if (tab === this.active) {
      this.saved = at;
      this.changed();
    } else {
      tab.saved = at;
      this.tabsChanged();
    }
  }

  load(doc: Doc, baseLabel: string, opts: { unsaved?: boolean; after?: Tab } = {}): Tab {
    const history = new History(baseLabel);
    const tab: Tab = {
      id: this.nextTabId++,
      doc,
      history,
      view: fit(doc.width, doc.height, this.viewport.w, this.viewport.h, FIT_MARGIN),
      viewport: { ...this.viewport },
      saved: opts.unsaved ? NEVER_SAVED : null,
      maskTarget: false,
    };
    let size = { w: doc.width, h: doc.height };
    history.onChange = () => {
      const resized = doc.width !== size.w || doc.height !== size.h;
      size = { w: doc.width, h: doc.height };
      if (tab !== this.active) {
        if (resized) tab.view = fit(doc.width, doc.height, tab.viewport.w, tab.viewport.h, FIT_MARGIN);
        this.tabsChanged();
        return;
      }
      if (resized) this.fitView();
      this.changed();
    };
    const at = opts.after ? this.openTabs.indexOf(opts.after) + 1 : this.openTabs.length;
    this.openTabs.splice(at, 0, tab);
    if (this.gesture || this.busy()) this.tabsChanged();
    else {
      if (this.active) this.leave();
      this.enter(tab);
    }
    return tab;
  }

  activate(tab: Tab) {
    if (this.gesture || !this.openTabs.includes(tab)) return false;
    if (tab !== this.active) {
      this.leave();
      this.enter(tab);
    }
    return true;
  }

  cycleTab(dir: 1 | -1) {
    const n = this.openTabs.length;
    if (n < 2 || !this.active) return;
    this.activate(this.openTabs[(this.openTabs.indexOf(this.active) + dir + n) % n]);
  }

  closeTab(tab: Tab) {
    if (this.gesture || !this.openTabs.includes(tab)) return false;
    const i = this.openTabs.indexOf(tab);
    if (tab !== this.active) {
      this.openTabs.splice(i, 1);
      this.tabsChanged();
      return true;
    }
    this.leave();
    this.openTabs.splice(i, 1);
    this.enter(this.openTabs[i] ?? this.openTabs[i - 1] ?? null);
    return true;
  }

  moveTab(tab: Tab, index: number) {
    const from = this.openTabs.indexOf(tab);
    if (from < 0) return;
    this.openTabs.splice(from, 1);
    this.openTabs.splice(Math.max(0, Math.min(index, this.openTabs.length)), 0, tab);
    this.tabsChanged();
  }

  deliver(tab: Tab, cmd: Command) {
    if (!this.openTabs.includes(tab)) {
      this.notify(`${tab.doc.name} was closed; the result was dropped.`);
      return false;
    }
    tab.history.exec(cmd);
    return true;
  }

  settle() {
    this.beforeSwitch();
    this.tool.deactivate?.();
    this.tool.activate?.();
  }

  private leave() {
    this.beforeSwitch();
    this.tool.deactivate?.();
    this.copyOut();
  }

  private enter(tab: Tab | null) {
    this.copyIn(tab);
    for (const t of this.tools) t.reset?.();
    this.tool.activate?.();
    this.changed();
  }

  private copyOut() {
    const tab = this.active;
    if (!tab) return;
    tab.view = this.view;
    tab.viewport = { ...this.viewport };
    tab.saved = this.saved;
    tab.maskTarget = this.maskTarget;
  }

  private copyIn(tab: Tab | null) {
    this.active = tab;
    this.preview = null;
    this.pointer = null;
    this.selectionOffset = { dx: 0, dy: 0 };
    if (!tab) {
      this.doc = null;
      this.history = new History("New");
      this.saved = null;
      this.maskTarget = false;
      return;
    }
    this.doc = tab.doc;
    this.history = tab.history;
    this.view = recentered(tab.view, tab.viewport, this.viewport);
    this.saved = tab.saved;
    this.maskTarget = tab.maskTarget;
  }

  exec(cmd: Command) {
    this.history.exec(cmd);
  }

  record(cmd: Command) {
    this.history.record(cmd);
  }

  setSelection(label: string, mask: Uint8Array | null) {
    const doc = this.doc;
    if (!doc) return;
    const after = mask ? makeSelection(mask, doc.width, doc.height) : null;
    if (!after && !doc.selection) return;
    this.exec(changeSelection(label, doc, doc.selection, after));
  }

  select(label: string, shape: Uint8Array, mode: SelectMode) {
    this.setSelection(label, combine(this.doc?.selection?.mask ?? null, shape, mode));
  }

  setTool(tool: Tool) {
    if (tool === this.tool) return;
    this.tool?.deactivate?.();
    this.tool = tool;
    tool.activate?.();
    this.changed();
  }

  setView(view: View) {
    this.view = view;
    this.requestRender();
  }

  fitView(upscale = false) {
    if (!this.doc) return;
    this.setView(fit(this.doc.width, this.doc.height, this.viewport.w, this.viewport.h, FIT_MARGIN, upscale));
  }

  notify(message: string) {
    this.message = message;
    window.clearTimeout(this.messageTimer);
    this.messageTimer = window.setTimeout(() => {
      this.message = "";
      this.requestRender();
    }, 4000);
    this.requestRender();
  }
}
