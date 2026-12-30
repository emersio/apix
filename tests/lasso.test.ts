import { afterEach, describe, expect, it, vi } from "vitest";
import type { Editor } from "../src/editor";
import { traceEdge } from "../src/magnetic";
import { createImg } from "../src/ops/img";
import { hardEdges, softEdges } from "../src/selection";
import { lassoTool } from "../src/tools/select";
import type { ToolEvent } from "../src/tools/tool";

const CENTER = 60;
const RADIUS = 35;

function disc() {
  const img = createImg(120, 120);
  for (let y = 0; y < 120; y++)
    for (let x = 0; x < 120; x++) {
      const inside = Math.hypot(x + 0.5 - CENTER, y + 0.5 - CENTER) < RADIUS;
      img.data.set(inside ? [200, 120, 80, 255] : [70, 110, 160, 255], (y * 120 + x) * 4);
    }
  return img;
}

const on = (angle: number, r = RADIUS) => ({ x: CENTER + r * Math.cos(angle), y: CENTER + r * Math.sin(angle) });
const off = (p: { x: number; y: number }) => Math.abs(Math.hypot(p.x - CENTER, p.y - CENTER) - RADIUS);

describe("magnetic lasso", () => {
  it("follows an edge the pointer only passes near", () => {
    const path = traceEdge(disc(), on(0), on(1.4, RADIUS + 8), 50);
    expect(path.length).toBeGreaterThan(20);
    expect(Math.max(...path.map(off))).toBeLessThan(2);
  });

  it("does not jump to an edge outside its reach", () => {
    const end = { x: 60, y: 60 };
    const path = traceEdge(disc(), { x: 50, y: 60 }, end, 10);
    expect(path[path.length - 1]).toEqual(end);
  });

  it("runs straight across flat color", () => {
    const path = traceEdge(createImg(40, 40), { x: 5, y: 20 }, { x: 30, y: 20 }, 20);
    expect(path.every((p) => Math.abs(p.y - 20) <= 1)).toBe(true);
  });
});

afterEach(() => vi.unstubAllGlobals());

describe("finishing the magnetic lasso", () => {
  it("keeps the last stretch and closes along the edge", () => {
    const drawn: { x: number; y: number }[] = [];
    const point = (x: number, y: number) => drawn.push({ x, y });
    const ctx = new Proxy({ lineTo: point, moveTo: point, getImageData: () => ({ data: disc().data }) } as Record<string, unknown>, { get: (t, k) => t[k as string] ?? (() => {}), set: () => true });
    const button = () => ({ append() {}, addEventListener() {}, classList: { add() {}, toggle() {} }, set className(_: string) {} });
    vi.stubGlobal("document", { createElement: (tag: string) => (tag === "canvas" ? { width: 120, height: 120, getContext: () => ctx } : { ...button(), children: Array.from({ length: 4 }, button) }) });
    let selected = 0;
    const editor = {
      doc: { width: 120, height: 120, layers: [], background: null, selection: null }, view: { zoom: 1, panX: 0, panY: 0 }, pointer: null,
      requestRender() {}, changed() {}, select: () => selected++,
    } as unknown as Editor;
    const tool = lassoTool(editor, "magnetic");
    const at = (angle: number): ToolEvent => {
      const p = on(angle, RADIUS + 4);
      return { ...p, sx: p.x, sy: p.y, alt: false, shift: false };
    };
    tool.down!(at(0));
    for (let a = 0.1; a < 5; a += 0.1) tool.hover!(at(a));
    tool.keydown!({ key: "Enter" } as KeyboardEvent);
    expect(selected).toBe(1);
    const angles = drawn.map((p) => (Math.atan2(p.y - CENTER, p.x - CENTER) + Math.PI * 2) % (Math.PI * 2)).sort((a, b) => a - b);
    const gaps = angles.map((a, i) => (i ? a - angles[i - 1] : 0));
    expect(Math.max(...gaps)).toBeLessThan(0.2);
    expect(Math.max(...drawn.map(off))).toBeLessThan(2);
  });
});

describe("selection edges", () => {
  it("softens only the border and keeps the canvas edge solid", () => {
    const m = new Uint8Array(25);
    for (let y = 0; y < 5; y++) for (let x = 0; x < 3; x++) m[y * 5 + x] = 255;
    const s = softEdges(m, 5, 5);
    expect([s[10], s[11], s[14]]).toEqual([255, 255, 0]);
    expect(s[12]).toBeGreaterThan(127);
    expect(s[12]).toBeLessThan(255);
    expect(s[13]).toBeGreaterThan(0);
    expect(s[13]).toBeLessThan(128);
  });

  it("makes every pixel fully in or out without anti-alias", () => {
    expect([...hardEdges(Uint8Array.from([0, 100, 128, 255]))]).toEqual([0, 0, 255, 255]);
  });
});
