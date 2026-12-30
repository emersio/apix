import { afterEach, describe, expect, it, vi } from "vitest";
import { alignBox, corners, inscribedScale, resizeBox, turnBox, type Box } from "../src/box";
import { snapMove } from "../src/snap";
import { movable, pick, picked, togglePick } from "../src/picked";
import type { Doc, Layer } from "../src/doc";
import type { Editor } from "../src/editor";
import type { Command } from "../src/history";
import { parseStack, stackXml, type OraLayer } from "../src/ora";
import type { ToolEvent } from "../src/tools/tool";

vi.hoisted(() => vi.stubGlobal("window", { addEventListener: () => {} }));
const { moveTool } = await import("../src/tools/move");
const { deleteLayers, linkLayers } = await import("../src/layers");

const box: Box = { cx: 50, cy: 50, w: 40, h: 20, rot: 0 };

describe("transform box", () => {
  it("scales from the opposite corner and keeps the shape when fixed", () => {
    const b = resizeBox(box, 1, 1, 110, 65, true);
    expect(corners(b)[0]).toEqual([30, 40]);
    expect([b.w, b.h]).toEqual([80, 40]);
  });

  it("follows the pointer on both axes when free", () => {
    const b = resizeBox(box, 1, 1, 110, 65, false);
    expect(corners(b)[2]).toEqual([110, 65]);
  });

  it("stretches one axis from an edge", () => {
    const b = resizeBox(box, 1, 0, 90, 500, false);
    expect([b.w, b.h, b.cx, b.cy]).toEqual([60, 20, 60, 50]);
  });

  it("holds the opposite corner of a rotated box", () => {
    const r = { ...box, rot: Math.PI / 6 };
    const held = corners(r)[0];
    const b = resizeBox(r, 1, 1, 120, 90, true);
    expect(corners(b)[0][0]).toBeCloseTo(held[0]);
    expect(corners(b)[0][1]).toBeCloseTo(held[1]);
    expect(b.w / b.h).toBeCloseTo(2);
  });

  it("turns around a point", () => {
    const b = turnBox(box, 0, 0, Math.PI / 2);
    expect(b.cx).toBeCloseTo(-50);
    expect(b.cy).toBeCloseTo(50);
    expect(b.rot).toBeCloseTo(Math.PI / 2);
  });

  it("lands on whole pixels when it is upright and stays put when it is tilted", () => {
    const b = alignBox({ cx: 10.3, cy: 10.2, w: 7.6, h: 5.3, rot: 0 });
    expect(corners(b).flat().every(Number.isInteger)).toBe(true);
    const tilted = { ...box, w: 7.6, rot: 0.3 };
    expect(alignBox(tilted)).toEqual(tilted);
  });

  it("finds the largest frame without empty corners after straightening", () => {
    const s = inscribedScale(640, 480, 640, 480, (12.5 * Math.PI) / 180);
    expect([Math.round(640 * s), Math.round(480 * s)]).toEqual([506, 379]);
    expect(inscribedScale(640, 480, 640, 480, 0)).toBe(1);
  });
});

describe("snapping", () => {
  const doc = { w: 640, h: 480 };

  it("pulls a layer onto the canvas center within the reach only", () => {
    expect(snapMove({ x: 224, y: 60, w: 200, h: 150 }, [], doc, 5).dx).toBe(-4);
    expect(snapMove({ x: 226, y: 60, w: 200, h: 150 }, [], doc, 5).dx).toBe(0);
  });

  it("lines up with the edge of another layer and reports the guide", () => {
    const s = snapMove({ x: 97, y: 200, w: 33, h: 30 }, [{ x: 100, y: 20, w: 71, h: 50 }], doc, 5);
    expect(s.dx).toBe(3);
    expect(s.guides).toContainEqual({ axis: "x", at: 100, from: 20, to: 230, canvas: false });
  });

  it("only reports exact alignment when snapping is off", () => {
    const off = snapMove({ x: 221, y: 60, w: 200, h: 150 }, [], doc, 0);
    expect([off.dx, off.guides.length]).toEqual([0, 0]);
    expect(snapMove({ x: 220, y: 60, w: 200, h: 150 }, [], doc, 0).guides).toHaveLength(1);
  });
});

const layer = (id: number, x: number, over: Partial<Layer> = {}) => {
  const canvas: any = { width: 10, height: 10 };
  canvas.getContext = () => ({ getImageData: () => ({ data: [0, 0, 0, 255] }) });
  return { id, name: `L${id}`, canvas, mask: null, x, y: 0, opacity: 1, visible: true, locked: false, link: null, blend: "source-over", vector: null, ...over } as Layer;
};

function setup(layers: Layer[]) {
  const doc = { width: 1000, height: 1000, layers, activeId: layers[0].id, picked: [], selection: null } as unknown as Doc;
  const done: Command[] = [];
  const editor = {
    doc, history: { current: null }, dirty: true, view: { zoom: 1, panX: 0, panY: 0 }, tools: [], notes: [] as string[],
    get layer() { return doc.layers.find((l) => l.id === doc.activeId); },
    notify(m: string) { this.notes.push(m); },
    changed() {}, requestRender() {},
    exec(c: Command) { c.redo(); done.push(c); },
    record(c: Command) { done.push(c); },
    unlocked() { return this.layer!.locked ? null : this.layer; },
  };
  return { doc, done, tool: moveTool(editor as unknown as Editor), editor: editor as unknown as Editor };
}

const at = (x: number, y: number, over: Partial<ToolEvent> = {}): ToolEvent => ({ x, y, sx: x, sy: y, alt: false, shift: false, ...over });
const drag = (tool: ReturnType<typeof moveTool>, a: ToolEvent, b: ToolEvent) => {
  tool.down!(a);
  tool.move!(b);
  tool.up!(b);
};
afterEach(() => vi.unstubAllGlobals());

describe("picking layers", () => {
  it("falls back to the active layer when it was changed elsewhere", () => {
    const { doc } = setup([layer(1, 0), layer(2, 100), layer(3, 200)]);
    pick(doc, [1, 2]);
    expect(picked(doc).map((l) => l.id)).toEqual([1, 2]);
    doc.activeId = 3;
    expect(picked(doc).map((l) => l.id)).toEqual([3]);
  });

  it("adds and removes a layer but never leaves none", () => {
    const { doc } = setup([layer(1, 0), layer(2, 100)]);
    togglePick(doc, 2);
    expect(picked(doc)).toHaveLength(2);
    togglePick(doc, 2);
    togglePick(doc, 1);
    expect(picked(doc).map((l) => l.id)).toEqual([1]);
    expect(doc.activeId).toBe(1);
  });

  it("brings linked layers along and leaves locked ones", () => {
    const { doc } = setup([layer(1, 0, { link: 7 }), layer(2, 100, { link: 7 }), layer(3, 200, { link: 7, locked: true }), layer(4, 300)]);
    expect(movable(doc).map((l) => l.id)).toEqual([1, 2]);
  });
});

describe("arrange tool", () => {
  it("picks the layer under the pointer and moves it", () => {
    const { doc, tool } = setup([layer(1, 0), layer(2, 100)]);
    drag(tool, at(105, 5), at(155, 205));
    expect(doc.activeId).toBe(2);
    expect(doc.layers.map((l) => [l.x, l.y])).toEqual([[0, 0], [150, 200]]);
  });

  it("moves every picked and linked layer in one step", () => {
    const { doc, tool, done } = setup([layer(1, 0), layer(2, 100, { link: 3 }), layer(3, 200, { link: 3 })]);
    tool.down!(at(105, 5, { shift: true }));
    tool.up!(at(105, 5, { shift: true }));
    expect(picked(doc).map((l) => l.id)).toEqual([1, 2]);
    drag(tool, at(105, 5), at(145, 105));
    expect(doc.layers.map((l) => l.x)).toEqual([40, 140, 240]);
    expect(done).toHaveLength(1);
    done[0].undo();
    expect(doc.layers.map((l) => l.x)).toEqual([0, 100, 200]);
  });

  it("selects the layers inside a box dragged from empty canvas", () => {
    const { doc, tool, done } = setup([layer(1, 0), layer(2, 100), layer(3, 200)]);
    drag(tool, at(90, 50), at(230, 2));
    expect(picked(doc).map((l) => l.id)).toEqual([2, 3]);
    expect(done).toHaveLength(0);
  });

  it("nudges linked layers together", () => {
    const { doc, tool } = setup([layer(1, 0, { link: 1 }), layer(2, 100, { link: 1 })]);
    tool.keydown!({ key: "ArrowRight", shiftKey: true } as KeyboardEvent);
    expect(doc.layers.map((l) => l.x)).toEqual([10, 110]);
  });
});

describe("several layers", () => {
  it("links the picked layers, and unlinks them on the second use", () => {
    const { doc, editor, done } = setup([layer(1, 0), layer(2, 100), layer(3, 200)]);
    pick(doc, [1, 2]);
    linkLayers(editor);
    expect(doc.layers[0].link).toBe(doc.layers[1].link);
    expect([doc.layers[0].link === null, doc.layers[2].link]).toEqual([false, null]);
    linkLayers(editor);
    expect(doc.layers.map((l) => l.link)).toEqual([null, null, null]);
    done[1].undo();
    expect(doc.layers[0].link).not.toBeNull();
  });

  it("measures text and shapes by their own box, not by the room around it for effects", () => {
    const padded = layer(2, 300, { y: 300, vector: { kind: "shape", w: 40, h: 20, rotation: 0 } as Layer["vector"] });
    Object.assign(padded.canvas, { width: 200, height: 200 });
    const { doc, tool } = setup([layer(1, 0), padded]);
    pick(doc, [1, 2]);
    expect(tool.cursorAt!(at(420, 410))).toContain("resize");
    expect(tool.cursorAt!(at(500, 500))).not.toContain("resize");
    pick(doc, [1]);
    drag(tool, at(600, 600), at(480, 480));
    expect(picked(doc).map((l) => l.id)).toEqual([1]);
    drag(tool, at(600, 600), at(410, 405));
    expect(picked(doc).map((l) => l.id)).toEqual([2]);
  });

  it("deletes the picked layers but always keeps one", () => {
    const { doc, editor, done } = setup([layer(1, 0), layer(2, 100), layer(3, 200)]);
    pick(doc, [1, 2]);
    deleteLayers(editor);
    expect(doc.layers.map((l) => l.id)).toEqual([3]);
    deleteLayers(editor);
    expect(doc.layers).toHaveLength(1);
    done[0].undo();
    expect(doc.layers.map((l) => l.id)).toEqual([1, 2, 3]);
  });

  it("keeps links through a save and reopen", () => {
    const base: OraLayer = { name: "A", src: "a.png", x: 0, y: 0, opacity: 1, visible: true, blend: "source-over", mask: null, vector: null, locked: false, link: null };
    const xml = stackXml({ width: 4, height: 4, background: null, layers: [{ ...base, link: 2 }, { ...base, mask: "m.png", link: 2 }, base] });
    expect(parseStack(xml).layers.map((l) => l.link)).toEqual([2, 2, null]);
  });
});
