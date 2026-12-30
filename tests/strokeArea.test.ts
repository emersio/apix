import { afterEach, describe, expect, it, vi } from "vitest";
import type { Editor } from "../src/editor";
import { newBrush } from "../src/brush";
import { roundStroke, strokeTool } from "../src/tools/paint";
import { penTool } from "../src/tools/penTool";
import type { ToolEvent } from "../src/tools/tool";

const SIDE = 4000;
let touched: { on: number; area: number }[] = [];

function canvas(width: number, height: number): any {
  const c: any = { width, height };
  const note = (area: number) => touched.push({ on: c.width * c.height, area });
  const ctx: any = new Proxy(
    {
      canvas: c,
      getImageData: (_x: number, _y: number, w: number, h: number) => (note(w * h), { width: w, height: h, data: new Uint8ClampedArray(0) }),
      putImageData: (d: { width: number; height: number }) => note(d.width * d.height),
      clearRect: (_x: number, _y: number, w: number, h: number) => note(w * h),
      drawImage: (s: any, ...r: number[]) => note(r.length >= 8 ? r[6] * r[7] : s.width * s.height),
    },
    { get: (t: any, k) => t[k] ?? (() => {}), set: (t: any, k, v) => ((t[k] = v), true) },
  );
  c.getContext = () => ctx;
  return c;
}

afterEach(() => vi.unstubAllGlobals());

describe("painting on a large image", () => {
  it("works only on the part under the brush while it moves", () => {
    vi.stubGlobal("document", { createElement: () => canvas(1, 1) });
    const layer = { id: 1, canvas: canvas(SIDE, SIDE), mask: null, x: 0, y: 0, visible: true, vector: null };
    const editor = { doc: { width: SIDE, height: SIDE, selection: null }, preview: null, editingMask: false, pixelLayer: () => layer, requestRender() {}, notify() {}, record() {} } as unknown as Editor;
    const tool = strokeTool(editor, { id: "t", label: "T", key: "", icon: "", brush: newBrush(40), op: "source-over", maskColor: () => "#000000", ...roundStroke });
    const at = (x: number): ToolEvent => ({ x, y: 500, sx: x, sy: 500, alt: false, shift: false });
    tool.down!(at(500));
    touched = [];
    tool.move!(at(520));
    tool.move!(at(540));
    expect(touched.length).toBeGreaterThan(0);
    expect(Math.max(...touched.map((t) => t.area))).toBeLessThan(200 * 200);
    touched = [];
    tool.up!(at(540));
    expect(Math.max(...touched.map((t) => t.area))).toBeLessThan(200 * 200);
  });

  it("covers the full width of a thick sketchy pen", () => {
    vi.stubGlobal("document", { createElement: () => canvas(1, 1) });
    const layer = { id: 1, canvas: canvas(SIDE, SIDE), mask: null, x: 0, y: 0, visible: true, vector: null };
    const editor = { doc: { width: SIDE, height: SIDE, selection: null }, preview: null, editingMask: false, primary: "#000000", pixelLayer: () => layer, requestRender() {}, notify() {}, record() {} } as unknown as Editor;
    const tool = penTool(editor);
    for (let i = 0; i < 400; i++) tool.keydown!({ key: "]" } as KeyboardEvent);
    const at = (x: number): ToolEvent => ({ x, y: 1000, sx: x, sy: 1000, alt: false, shift: false });
    tool.down!(at(1000));
    touched = [];
    tool.move!(at(1010));
    expect(Math.max(...touched.map((t) => t.area))).toBeGreaterThanOrEqual(400 * 400);
  });
});
