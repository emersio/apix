import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cloneDoc } from "../src/clone";
import { createDoc, newLayer, type Doc } from "../src/doc";
import { Editor } from "../src/editor";
import type { Command } from "../src/history";
import type { Tool } from "../src/tools/tool";

const canvas = (width: number, height: number) => ({ width, height }) as HTMLCanvasElement;
const doc = (name: string, width = 400, height = 300): Doc => createDoc(name, width, height, newLayer("Background", canvas(width, height)));
const step = (label: string): Command => ({ label, undo() {}, redo() {} });

let editor: Editor;
let log: string[];

beforeEach(() => {
  vi.stubGlobal("window", { setTimeout: () => 0, clearTimeout: () => {} });
  editor = new Editor();
  editor.viewport = { w: 800, h: 600 };
  log = [];
  const tool: Tool = {
    id: "stub",
    label: "Stub",
    key: "",
    icon: "",
    cursor: "default",
    activate: () => log.push(`activate:${editor.doc?.name}`),
    deactivate: () => log.push(`deactivate:${editor.doc?.name}`),
  };
  editor.tools = [tool];
  editor.tool = tool;
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("tabs", () => {
  it("keeps view, mask target and history with their tab", () => {
    const a = editor.load(doc("a"), "Open");
    const viewA = { zoom: 3, panX: 1, panY: 2 };
    editor.setView(viewA);
    editor.maskTarget = true;
    editor.exec(step("one"));
    const b = editor.load(doc("b"), "Open");
    expect(editor.maskTarget).toBe(false);
    expect(editor.history.labels).toEqual(["Open"]);
    editor.activate(a);
    expect(editor.doc).toBe(a.doc);
    expect(editor.view).toEqual(viewA);
    expect(editor.maskTarget).toBe(true);
    expect(editor.history.labels).toEqual(["Open", "one"]);
    expect(editor.tabs).toEqual([a, b]);
  });

  it("clears gesture state on a switch", () => {
    const a = editor.load(doc("a"), "Open");
    editor.load(doc("b"), "Open");
    editor.preview = { layerId: 1 } as unknown as typeof editor.preview;
    editor.pointer = { x: 5, y: 5 };
    editor.selectionOffset = { dx: 3, dy: 4 };
    editor.activate(a);
    expect(editor.preview).toBeNull();
    expect(editor.pointer).toBeNull();
    expect(editor.selectionOffset).toEqual({ dx: 0, dy: 0 });
  });

  it("deactivates on the old document and activates on the new one", () => {
    const a = editor.load(doc("a"), "Open");
    editor.load(doc("b"), "Open");
    log.length = 0;
    editor.activate(a);
    expect(log).toEqual(["deactivate:b", "activate:a"]);
  });

  it("reports unsaved state for active and background tabs", () => {
    const a = editor.load(doc("a"), "Open");
    editor.exec(step("edit"));
    const b = editor.load(doc("b"), "Open");
    expect([editor.isDirty(a), editor.isDirty(b)]).toEqual([true, false]);
    editor.markSaved(a, a.history.current);
    expect(editor.isDirty(a)).toBe(false);
    editor.exec(step("x"));
    expect(editor.isDirty(b)).toBe(true);
    editor.markSaved(b, b.history.current);
    expect(editor.dirty).toBe(false);
  });

  it("counts an edited document as unsaved after 101 edits and 100 undos", () => {
    const a = editor.load(doc("a"), "Open");
    for (let i = 0; i < 101; i++) editor.exec(step(`e${i}`));
    for (let i = 0; i < 100; i++) editor.history.undo();
    expect(editor.history.canUndo).toBe(false);
    expect(editor.isDirty(a)).toBe(true);
  });

  it("picks the right neighbour, then the left, then nothing", () => {
    const a = editor.load(doc("a"), "Open");
    const b = editor.load(doc("b"), "Open");
    const c = editor.load(doc("c"), "Open");
    editor.activate(b);
    editor.closeTab(b);
    expect(editor.active).toBe(c);
    editor.closeTab(c);
    expect(editor.active).toBe(a);
    editor.closeTab(a);
    expect([editor.active, editor.doc]).toEqual([null, null]);
  });

  it("leaves the active tab alone when another closes", () => {
    const a = editor.load(doc("a"), "Open");
    const b = editor.load(doc("b"), "Open");
    log.length = 0;
    expect(editor.closeTab(a)).toBe(true);
    expect(editor.active).toBe(b);
    expect(editor.tabs).toEqual([b]);
    expect(log).toEqual([]);
  });

  it("delivers to a background tab without touching the live view", () => {
    const a = editor.load(doc("a"), "Open");
    const b = editor.load(doc("b"), "Open");
    const change = vi.fn();
    const tabs = vi.fn();
    editor.onChange(change);
    editor.onTabsChange(tabs);
    expect(editor.deliver(a, step("late"))).toBe(true);
    expect(a.history.labels).toEqual(["Open", "late"]);
    expect(editor.active).toBe(b);
    expect(change).not.toHaveBeenCalled();
    expect(tabs).toHaveBeenCalled();
  });

  it("drops a result for a closed tab and says so", () => {
    const a = editor.load(doc("a"), "Open");
    editor.load(doc("b"), "Open");
    editor.closeTab(a);
    expect(editor.deliver(a, step("late"))).toBe(false);
    expect(a.history.labels).toEqual(["Open"]);
    expect(editor.message).toBe("a was closed; the result was dropped.");
  });

  it("opens in the background during a stroke and refuses to switch or close", () => {
    const a = editor.load(doc("a"), "Open");
    editor.gesture = true;
    const b = editor.load(doc("b"), "Open");
    expect(editor.tabs).toEqual([a, b]);
    expect(editor.active).toBe(a);
    expect(editor.activate(b)).toBe(false);
    expect(editor.closeTab(a)).toBe(false);
  });

  it("opens in the background while another edit is under way", () => {
    const a = editor.load(doc("a"), "Open");
    editor.busy = () => true;
    const b = editor.load(doc("b"), "Open");
    expect(editor.tabs).toEqual([a, b]);
    expect(editor.active).toBe(a);
    expect(editor.activate(b)).toBe(true);
  });

  it("recentres a tab whose workspace was resized while hidden", () => {
    const a = editor.load(doc("a"), "Open");
    const before = editor.view;
    editor.load(doc("b"), "Open");
    editor.viewport = { w: 900, h: 500 };
    editor.activate(a);
    expect(editor.view).toEqual({ zoom: before.zoom, panX: before.panX + 50, panY: before.panY - 50 });
  });

  it("cycles with wrap-around and reorders", () => {
    const a = editor.load(doc("a"), "Open");
    const b = editor.load(doc("b"), "Open");
    const c = editor.load(doc("c"), "Open");
    editor.cycleTab(1);
    expect(editor.active).toBe(a);
    editor.cycleTab(-1);
    expect(editor.active).toBe(c);
    editor.activate(a);
    editor.moveTab(c, 0);
    expect(editor.tabs).toEqual([c, a, b]);
    expect(editor.active).toBe(a);
  });

  it("places a duplicate beside its original, unsaved, sharing no canvas", () => {
    const context = { drawImage() {}, putImageData() {} };
    vi.stubGlobal("document", { createElement: () => ({ width: 0, height: 0, getContext: () => context }) });
    vi.stubGlobal("ImageData", class { data: Uint8ClampedArray; constructor(w: number, h: number) { this.data = new Uint8ClampedArray(w * h * 4); } });
    const source = doc("a", 4, 4);
    const masked = newLayer("Masked", canvas(4, 4), 1, 2);
    Object.assign(masked, { mask: canvas(4, 4), opacity: 0.5, blend: "multiply", visible: false });
    const frame = newLayer("Frame", canvas(4, 4));
    frame.vector = { kind: "frame", shape: "rect", path: "", zoom: 1, panX: 0, panY: 0, image: canvas(2, 2), fit: "cover", w: 4, h: 4, rotation: 0, flipX: false, flipY: false, styles: { outline: { on: false, color: "#000", width: 1, dx: 0, dy: 0, punch: false }, shadow: { on: false, color: "#000", blur: 0, dx: 0, dy: 0, opacity: 100 } } };
    source.layers.push(masked, frame);
    source.activeId = masked.id;
    const selected = new Uint8Array(16);
    selected[5] = 255;
    source.selection = { mask: selected, canvas: canvas(4, 4), segments: new Float32Array() };
    source.background = "#ff0000";
    const a = editor.load(source, "Open");
    const b = editor.load(doc("b"), "Open");
    const copy = editor.load(cloneDoc(a.doc, "a copy"), "Duplicate", { unsaved: true, after: a });
    expect(editor.tabs).toEqual([a, copy, b]);
    expect(editor.isDirty(copy)).toBe(true);
    expect(copy.doc.name).toBe("a copy");
    expect(copy.doc.background).toBe("#ff0000");
    const pairs = source.layers.map((l, i) => [l, copy.doc.layers[i]] as const);
    for (const [orig, dup] of pairs) {
      expect(dup.id).not.toBe(orig.id);
      expect(dup.canvas).not.toBe(orig.canvas);
      expect([dup.name, dup.x, dup.y, dup.opacity, dup.blend, dup.visible]).toEqual([orig.name, orig.x, orig.y, orig.opacity, orig.blend, orig.visible]);
    }
    expect(copy.doc.activeId).toBe(copy.doc.layers[1].id);
    expect(copy.doc.layers[1].mask).not.toBeNull();
    expect(copy.doc.layers[1].mask).not.toBe(masked.mask);
    const dupFrame = copy.doc.layers[2].vector;
    expect(dupFrame?.kind === "frame" && dupFrame.image).toBeTruthy();
    expect(dupFrame?.kind === "frame" && dupFrame.image).not.toBe(frame.vector.image);
    expect(dupFrame).not.toBe(frame.vector);
    expect(copy.doc.selection?.mask).toEqual(selected);
    expect(copy.doc.selection?.mask).not.toBe(selected);
  });
});
