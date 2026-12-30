import { afterEach, describe, expect, it, vi } from "vitest";
import type { Editor } from "../src/editor";
import type { Command } from "../src/history";
import { parseStack, stackXml, type OraLayer } from "../src/ora";
import type { ToolEvent } from "../src/tools/tool";

vi.hoisted(() => vi.stubGlobal("window", { addEventListener: () => {} }));

const { flipLayer, rotateLayer } = await import("../src/edit");
const { duplicate } = await import("../src/layers");
const { moveTool } = await import("../src/tools/move");
const { cloneLayer } = await import("../src/clone");

const fakeCanvas = () => {
  const c: any = { width: 4, height: 4 };
  c.getContext = () => new Proxy({}, { get: () => () => ({ data: [0, 0, 0, 255] }), set: () => true });
  return c;
};

function setup(locked: boolean) {
  vi.stubGlobal("document", { createElement: fakeCanvas });
  const layer: any = { id: 1, name: "Background", canvas: fakeCanvas(), mask: null, x: 0, y: 0, opacity: 1, visible: true, blend: "source-over", vector: null, locked, link: null };
  const doc: any = { width: 4, height: 4, layers: [layer], activeId: 1, picked: [], selection: null };
  const messages: string[] = [];
  const history = { current: null as Command | null };
  const run = (c: Command) => {
    history.current = c;
  };
  const editor = {
    doc, layer, history, dirty: true, view: { zoom: 1, panX: 0, panY: 0 },
    notify: (m: string) => messages.push(m),
    changed: () => {}, requestRender: () => {},
    exec: (c: Command) => (c.redo(), run(c)),
    record: run,
    unlocked(what: string) {
      if (!layer.locked) return layer;
      messages.push(what);
      return null;
    },
  } as unknown as Editor;
  return { editor, layer, doc, messages, history };
}

const at = (x: number, y: number): ToolEvent => ({ x, y, sx: x, sy: y, alt: false, shift: false });
const key = (name: string) => ({ key: name, shiftKey: false }) as KeyboardEvent;

afterEach(() => vi.unstubAllGlobals());

describe("layer lock", () => {
  it("holds a locked layer in place when dragged, nudged, rotated or flipped", () => {
    const { editor, layer, messages, history } = setup(true);
    const tool = moveTool(editor);
    tool.down!(at(0, 0));
    tool.move!(at(5, 5));
    tool.up!(at(5, 5));
    tool.keydown!(key("ArrowRight"));
    rotateLayer(editor, "cw");
    flipLayer(editor, "h");
    expect([layer.x, layer.y]).toEqual([0, 0]);
    expect(history.current).toBeNull();
    expect(messages).toHaveLength(3);
  });

  it("moves an unlocked layer", () => {
    const { editor, layer } = setup(false);
    const tool = moveTool(editor);
    tool.down!(at(2, 2));
    tool.move!(at(27, 27));
    tool.up!(at(27, 27));
    tool.keydown!(key("ArrowRight"));
    expect([layer.x, layer.y]).toEqual([26, 25]);
  });

  it("makes an unlocked copy when a locked layer is duplicated", () => {
    const { editor, doc } = setup(true);
    duplicate(editor);
    expect(doc.layers.map((l: any) => l.locked)).toEqual([true, false]);
  });

  it("keeps the lock when a whole document is copied", () => {
    const { layer } = setup(true);
    expect(cloneLayer(layer).locked).toBe(true);
  });

  it("survives a save and reopen, and older projects open unlocked", () => {
    const base: OraLayer = { name: "A", src: "a.png", x: 0, y: 0, opacity: 1, visible: true, blend: "source-over", mask: null, vector: null, locked: false, link: null };
    const layers = [{ ...base, locked: true }, base, { ...base, mask: "m.png", locked: true }];
    const xml = stackXml({ width: 4, height: 4, background: null, layers });
    expect(parseStack(xml).layers.map((l) => l.locked)).toEqual([true, false, true]);
    expect(parseStack(xml.replace(/ apix:locked="true"/g, "")).layers.map((l) => l.locked)).toEqual([false, false, false]);
  });
});
