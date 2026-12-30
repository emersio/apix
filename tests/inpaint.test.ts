import { describe, expect, it } from "vitest";
import { contextRect, inpaint } from "../src/inpaint";
import type { Img } from "../src/ops/img";

function stripes(w: number, h: number, period: number): Img {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const v = Math.floor(x / (period / 2)) % 2 ? 220 : 30;
      data[i] = v;
      data[i + 1] = 255 - v;
      data[i + 2] = 100;
      data[i + 3] = 255;
    }
  }
  return { data, width: w, height: h };
}

function holeError(a: Img, b: Img, mask: Uint8Array) {
  let e = 0;
  let n = 0;
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i]) continue;
    for (let c = 0; c < 3; c++) e += Math.abs(a.data[i * 4 + c] - b.data[i * 4 + c]);
    n += 3;
  }
  return e / n;
}

describe("inpaint", () => {
  it("continues a periodic texture into a hole", () => {
    const truth = stripes(96, 96, 12);
    const img: Img = { ...truth, data: new Uint8ClampedArray(truth.data) };
    const mask = new Uint8Array(96 * 96);
    for (let y = 36; y < 60; y++) for (let x = 36; x < 60; x++) mask[y * 96 + x] = 255;
    for (let i = 0; i < mask.length; i++) if (mask[i]) img.data.set([128, 128, 128, 255], i * 4);
    inpaint(img, mask, { x: 0, y: 0, w: 96, h: 96 }, "balanced");
    expect(holeError(img, truth, mask)).toBeLessThan(40);
  });

  it("leaves known pixels untouched and is repeatable", () => {
    const truth = stripes(64, 64, 10);
    const mask = new Uint8Array(64 * 64);
    for (let y = 20; y < 34; y++) for (let x = 24; x < 40; x++) mask[y * 64 + x] = 255;
    const a: Img = { ...truth, data: new Uint8ClampedArray(truth.data) };
    const b: Img = { ...truth, data: new Uint8ClampedArray(truth.data) };
    inpaint(a, mask, { x: 0, y: 0, w: 64, h: 64 }, "speed", 7);
    inpaint(b, mask, { x: 0, y: 0, w: 64, h: 64 }, "speed", 7);
    expect(a.data).toEqual(b.data);
    for (let i = 0; i < mask.length; i++) if (!mask[i]) expect(a.data[i * 4]).toBe(truth.data[i * 4]);
  });

  it("rebuilds brickwork at least as well on ultra as on balanced", () => {
    const size = 128;
    const truth: Img = { data: new Uint8ClampedArray(size * size * 4), width: size, height: size };
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const row = Math.floor(y / 20);
        const mortar = y % 20 < 3 || (x + (row % 2) * 20) % 40 < 3;
        const shade = ((x * 7 + y * 13) % 11) * 2;
        truth.data.set(mortar ? [190, 185, 172, 255] : [140 + shade, 68 + shade, 50 + shade, 255], (y * size + x) * 4);
      }
    }
    const mask = new Uint8Array(size * size);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (Math.hypot(x - 63, y - 66) < 15) mask[y * size + x] = 255;
    const error = (resolve: "balanced" | "ultra") => {
      let sum = 0;
      for (const seed of [1, 2, 3]) {
        const img: Img = { ...truth, data: new Uint8ClampedArray(truth.data) };
        for (let i = 0; i < mask.length; i++) if (mask[i]) img.data.set([20, 15, 25, 255], i * 4);
        inpaint(img, mask, { x: 0, y: 0, w: size, h: size }, resolve, seed);
        sum += holeError(img, truth, mask);
      }
      return sum / 3;
    };
    expect(error("ultra")).toBeLessThanOrEqual(error("balanced"));
  });

  it("grows the context around a hole within the image", () => {
    expect(contextRect({ x: 100, y: 100, w: 20, h: 10 }, 400, 300)).toEqual({ x: 52, y: 52, w: 116, h: 106 });
    expect(contextRect({ x: 5, y: 5, w: 100, h: 100 }, 120, 120)).toEqual({ x: 0, y: 0, w: 120, h: 120 });
  });
});
