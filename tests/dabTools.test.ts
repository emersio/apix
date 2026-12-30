import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Command } from "../src/history";
import type { Editor } from "../src/editor";
import { cloneTool, healTool, liquifyTool } from "../src/tools/retouchTools";
import type { ToolEvent } from "../src/tools/tool";

class FakeImageData {
  data: Uint8ClampedArray;
  width: number;
  height: number;
  constructor(a: Uint8ClampedArray | number, b: number, c?: number) {
    this.data = typeof a === "number" ? new Uint8ClampedArray(a * b * 4) : a;
    this.width = typeof a === "number" ? a : b;
    this.height = typeof a === "number" ? b : c!;
  }
}

class FakeCanvas {
  width = 0;
  height = 0;
  pixels = new Uint8ClampedArray(0);
  getContext() {
    return {
      getImageData: () => new FakeImageData(new Uint8ClampedArray(this.pixels), this.width, this.height),
      putImageData: (img: FakeImageData, x: number, y: number) => {
        if (this.pixels.length === 0) return;
        for (let row = 0; row < img.height; row++) {
          this.pixels.set(img.data.subarray(row * img.width * 4, (row + 1) * img.width * 4), ((y + row) * this.width + x) * 4);
        }
      },
      drawImage: () => {},
    };
  }
}

const SIZE = 120;

function setup(paint: (x: number, y: number) => number[]) {
  const canvas = new FakeCanvas();
  canvas.width = canvas.height = SIZE;
  canvas.pixels = new Uint8ClampedArray(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) canvas.pixels.set([...paint(x, y), 255], (y * SIZE + x) * 4);
  const layer = { id: 1, canvas, x: 0, y: 0, visible: true, mask: null, vector: null };
  const history = { position: 0 };
  const editor = {
    doc: { width: SIZE, height: SIZE, selection: null },
    history,
    preview: null,
    pixelLayer: () => layer,
    notify: () => {},
    requestRender: () => {},
    changed: () => {},
    exec: (c: Command) => {
      c.redo();
      history.position++;
    },
  } as unknown as Editor;
  return { editor, at: (x: number, y: number) => Array.from(canvas.pixels.slice((y * SIZE + x) * 4, (y * SIZE + x) * 4 + 3)) };
}

const at = (x: number, y: number, alt = false): ToolEvent => ({ x, y, sx: x, sy: y, alt, shift: false });

beforeEach(() => {
  vi.stubGlobal("document", { createElement: () => new FakeCanvas() });
  vi.stubGlobal("ImageData", FakeImageData);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("clone", () => {
  it("copies almost solidly through the middle of the brush and fades to nothing at its rim", () => {
    const { editor, at: px } = setup((x) => (x < 60 ? [200, 200, 200] : [0, 0, 0]));
    const tool = cloneTool(editor);
    tool.down!(at(30, 60, true));
    tool.down!(at(90, 60));
    tool.up!(at(90, 60));
    expect(px(90, 60)[0]).toBe(200);
    expect(px(98, 60)[0]).toBeGreaterThan(185);
    expect(px(106, 60)[0]).toBeGreaterThan(20);
    expect(px(106, 60)[0]).toBeLessThan(140);
    expect(px(110, 60)[0]).toBe(0);
  });
});

describe("heal", () => {
  it("leaves no ring when the brush is only a little wider than the blemish", () => {
    const { editor, at: px } = setup((x, y) => (Math.hypot(x + 0.5 - 60, y + 0.5 - 60) < 9 ? [20, 15, 25] : [180, 170, 160]));
    const tool = healTool(editor);
    tool.down!(at(60, 60));
    tool.up!(at(60, 60));
    let worst = 0;
    for (let y = 40; y < 80; y++) for (let x = 40; x < 80; x++) worst = Math.max(worst, Math.abs(px(x, y)[0] - 180));
    expect(worst).toBeLessThanOrEqual(3);
  });
});

describe("liquify", () => {
  const stripes = (x: number) => (Math.floor(x / 6) % 2 ? [255, 255, 255] : [0, 0, 0]);
  const changed = (px: (x: number, y: number) => number[]) => {
    let n = 0;
    for (let x = 0; x < SIZE; x++) n += Math.abs(px(x, 60)[0] - stripes(x)[0]);
    return n;
  };
  const method = (editor: Editor, name: string) => {
    let pick: ((v: string) => void) | null = null;
    vi.stubGlobal("document", {
      createElement: (tag: string) => {
        if (tag === "canvas") return new FakeCanvas();
        const node = { value: "", append: () => {}, blur: () => {}, setAttribute: () => {}, classList: { add: () => {}, toggle: () => {} }, addEventListener: (type: string, fn: () => void) => {
          if (tag === "select" && type === "change") pick = (v) => { node.value = v; fn(); };
        } };
        return node;
      },
    });
    const tool = liquifyTool(editor);
    tool.options!();
    pick!(name);
    return tool;
  };
  const press = (name: string, ms: number) => {
    vi.useFakeTimers();
    const { editor, at: px } = setup(stripes);
    const tool = method(editor, name);
    tool.down!(at(60, 60));
    vi.advanceTimersByTime(ms);
    tool.up!(at(60, 60));
    const released = changed(px);
    vi.advanceTimersByTime(2000);
    return { released, later: changed(px) };
  };

  it.each(["grow", "shrink", "twirl-right", "twirl-left"])("keeps going while %s is held still, and stops on release", (name) => {
    const tap = press(name, 0);
    const held = press(name, 1000);
    expect(held.released).toBeGreaterThan(tap.released * 2);
    expect(held.later).toBe(held.released);
  });

  it("does nothing extra while push is held still", () => {
    expect(press("push", 1000).released).toBe(0);
  });
});
