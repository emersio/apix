import { el, icon } from "./controls";
import { icons } from "./icons";

export const PANELS = [
  { id: "navigator-panel", label: "Navigate", icon: icons.navigator },
  { id: "layers-panel", label: "Layers", icon: icons.layers },
  { id: "history-panel", label: "History", icon: icons.history },
] as const;

export type PanelId = (typeof PANELS)[number]["id"];

const CASCADE = 28;
const MIN_PANEL = 120;

export interface Dock {
  isShown(id: PanelId): boolean;
  togglePanel(id: PanelId): void;
  readonly floating: boolean;
  toggleFloating(): void;
  restore(): void;
  readonly preview: boolean;
  togglePreview(): void;
  readonly quicklinks: boolean;
  toggleQuicklinks(): void;
}

function draggable(box: HTMLElement, handle: HTMLElement, active: () => boolean) {
  handle.addEventListener("pointerdown", (e) => {
    if (!active() || (e.target as HTMLElement).closest("button")) return;
    e.preventDefault();
    handle.setPointerCapture(e.pointerId);
    const r = box.getBoundingClientRect();
    const dx = e.clientX - r.left;
    const dy = e.clientY - r.top;
    const move = (m: PointerEvent) => {
      box.style.left = `${Math.max(0, Math.min(window.innerWidth - r.width, m.clientX - dx))}px`;
      box.style.top = `${Math.max(0, Math.min(window.innerHeight - 24, m.clientY - dy))}px`;
    };
    const up = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", up);
      handle.removeEventListener("lostpointercapture", up);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up);
    handle.addEventListener("lostpointercapture", up);
  });
}

export function mountDock(onLayout: (refit: boolean) => void, saveAction: { run: () => void }): Dock {
  const body = document.body;
  const panel = (id: PanelId) => document.getElementById(id) as HTMLElement;
  const rail = document.getElementById("quicklinks") as HTMLElement;
  const toolbar = document.getElementById("toolbar") as HTMLElement;
  const workspace = document.getElementById("workspace") as HTMLElement;

  const railButtons = PANELS.map((p) => {
    const b = el("button", { type: "button", class: "icon-btn", title: `${p.label} panel` }, icon(p.icon));
    b.addEventListener("click", () => dock.togglePanel(p.id));
    return b;
  });
  const save = el("button", { type: "button", id: "rail-save", class: "primary", title: "Save" }, icon(icons.save));
  save.addEventListener("click", saveAction.run);
  rail.append(...railButtons, el("div", { class: "splitter" }), save);

  const sync = () => {
    const shown = PANELS.filter((p) => !panel(p.id).hidden);
    resize.hidden = panel("layers-panel").hidden || panel("history-panel").hidden || body.classList.contains("floating");
    if (resize.hidden) layers.style.flex = "";
    body.classList.toggle("no-panels", !body.classList.contains("floating") && shown.length === 0);
    railButtons.forEach((b, i) => b.classList.toggle("active", !panel(PANELS[i].id).hidden));
    onLayout(false);
  };

  const place = (el: HTMLElement, index: number) => {
    const w = workspace.getBoundingClientRect();
    el.style.left = `${Math.round(w.left + w.width / 2 - el.offsetWidth / 2 + index * CASCADE)}px`;
    el.style.top = `${Math.round(w.top + w.height / 3 - el.offsetHeight / 2 + index * CASCADE)}px`;
  };

  const clearPosition = (el: HTMLElement) => {
    el.style.left = el.style.top = el.style.width = el.style.height = el.style.zIndex = "";
  };

  let front = 20;
  const raise = (el: HTMLElement) => {
    if (body.classList.contains("floating")) el.style.zIndex = String(++front);
  };

  for (const p of PANELS) {
    const root = panel(p.id);
    const minimize = el("button", { type: "button", class: "icon-btn", title: "Minimize" }, icon(icons.minimize));
    minimize.addEventListener("click", () => {
      root.classList.toggle("minimized");
      onLayout(false);
    });
    const close = el("button", { type: "button", class: "icon-btn", title: "Close" }, icon(icons.close));
    close.addEventListener("click", () => dock.togglePanel(p.id));
    const header = el("header", {}, el("span", {}, p.label), el("span", { class: "panel-buttons" }, minimize, close));
    root.prepend(header, el("div", { class: "splitter small" }));
    draggable(root, header, () => body.classList.contains("floating"));
    root.addEventListener("pointerdown", () => raise(root), true);
  }

  const layers = panel("layers-panel");
  const resize = el("div", { class: "panel-resize", title: "Drag to resize" }, icon(icons.dots));
  resize.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    resize.setPointerCapture(e.pointerId);
    const from = layers.offsetHeight - e.clientY;
    const room = layers.offsetHeight + panel("history-panel").offsetHeight - MIN_PANEL;
    const move = (m: PointerEvent) => {
      layers.style.flex = `0 0 ${Math.round(Math.max(MIN_PANEL, Math.min(room, from + m.clientY)))}px`;
    };
    resize.addEventListener("pointermove", move);
    resize.addEventListener("lostpointercapture", () => resize.removeEventListener("pointermove", move), { once: true });
  });
  document.getElementById("history-panel")!.before(resize);

  const handle = el("div", { class: "toolbar-handle", title: "Drag to move" });
  toolbar.prepend(handle, el("div", { class: "splitter" }));
  draggable(toolbar, handle, () => body.classList.contains("floating"));

  const dock: Dock = {
    isShown: (id) => !panel(id).hidden,
    togglePanel(id) {
      const root = panel(id);
      root.hidden = !root.hidden;
      if (!root.hidden && body.classList.contains("floating") && !root.style.left) {
        place(root, PANELS.filter((p) => !panel(p.id).hidden && p.id !== id).length);
      }
      if (!root.hidden) raise(root);
      sync();
    },
    get floating() {
      return body.classList.contains("floating");
    },
    toggleFloating() {
      if (dock.floating) return dock.restore();
      body.classList.add("floating");
      for (const p of PANELS) {
        panel(p.id).hidden = true;
        clearPosition(panel(p.id));
      }
      const w = workspace.getBoundingClientRect();
      toolbar.style.left = `${Math.round(w.left + 12)}px`;
      toolbar.style.top = `${Math.round(w.top + 12)}px`;
      sync();
      onLayout(true);
    },
    restore() {
      body.classList.remove("floating");
      clearPosition(toolbar);
      for (const p of PANELS) {
        const root = panel(p.id);
        root.hidden = false;
        root.classList.remove("minimized");
        clearPosition(root);
      }
      sync();
      onLayout(true);
    },
    get preview() {
      return body.classList.contains("preview");
    },
    togglePreview() {
      body.classList.toggle("preview");
      onLayout(true);
    },
    get quicklinks() {
      return !rail.hidden;
    },
    toggleQuicklinks() {
      rail.hidden = !rail.hidden;
      body.classList.toggle("no-quicklinks", rail.hidden);
      onLayout(false);
    },
  };
  sync();
  return dock;
}
