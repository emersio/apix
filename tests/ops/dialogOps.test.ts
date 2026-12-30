import { describe, expect, it } from "vitest";
import { adjustments } from "../../src/ops/adjustments";
import { EFFECT_GROUPS, EFFECTS } from "../../src/ops/effects";
import { filters } from "../../src/ops/filters";
import { createImg, luma, type Img } from "../../src/ops/img";
import { defaults, type Op, type Params } from "../../src/ops/types";

const op = (id: string): Op => [...adjustments, ...filters].find((o) => o.id === id)!;
const run = (id: string, img: Img, p: Params = {}) => op(id).run(img, { ...defaults(op(id).params), ...p });

function image(w: number, h: number, at: (x: number, y: number) => number[]): Img {
  const img = createImg(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) img.data.set([...at(x, y), 255].slice(0, 4), (y * w + x) * 4);
  return img;
}
const dot = (...rgba: number[]) => image(1, 1, () => rgba);
const px = (img: Img, x = 0, y = 0) => Array.from(img.data.slice((y * img.width + x) * 4, (y * img.width + x) * 4 + 4));
const ramp = (w = 32, h = 32) => image(w, h, (x, y) => [x * 8, y * 8, 40]);
const square = (size = 40, from = 14, to = 26) => image(size, size, (x, y) => [200, 60, 60, x >= from && x < to && y >= from && y < to ? 255 : 0]);

describe("hue and saturation ranges", () => {
  it("changes only the chosen range", () => {
    expect(px(run("hue-saturation", dot(200, 30, 30), { redSaturation: -100 }))[0]).toBeLessThan(130);
    expect(px(run("hue-saturation", dot(30, 30, 200), { redSaturation: -100 }))).toEqual([30, 30, 200, 255]);
  });

  it("splits a hue between its two neighbors and leaves gray alone", () => {
    const orange = px(run("hue-saturation", dot(200, 115, 30), { redLightness: 50 }));
    const red = px(run("hue-saturation", dot(200, 30, 30), { redLightness: 50 }));
    expect(orange[2]).toBeGreaterThan(30);
    expect(orange[2] - 30).toBeLessThan(red[2] - 30);
    expect(px(run("hue-saturation", dot(90, 90, 90), { redLightness: 50, redHue: 40 }))).toEqual([90, 90, 90, 255]);
  });

  it("gives every pixel one hue when colorizing", () => {
    const [r, g, b] = px(run("hue-saturation", dot(90, 90, 90), { colorize: true, hue: 0 }));
    expect(r).toBeGreaterThan(g);
    expect(g).toBe(b);
  });
});

describe("color balance", () => {
  it("keeps the brightness unless told not to", () => {
    const y = ([r, g, b]: number[]) => luma(r, g, b);
    const kept = px(run("color-balance", dot(120, 120, 120), { mr: 80 }));
    const free = px(run("color-balance", dot(120, 120, 120), { mr: 80, preserve: false }));
    expect(kept[0]).toBeGreaterThan(kept[1]);
    expect(Math.abs(y(kept) - 120)).toBeLessThan(2);
    expect(y(free)).toBeGreaterThan(123);
  });
});

describe("color lookup", () => {
  it("maps brightness onto a gradient", () => {
    const gradient = [{ at: 0, color: "#000000", opacity: 1 }, { at: 1, color: "#ff0000", opacity: 1 }];
    expect(px(run("lookup", dot(255, 255, 255), { source: "gradient", gradient }))).toEqual([255, 0, 0, 255]);
    expect(px(run("lookup", dot(255, 255, 255), { source: "gradient", gradient, intensity: 0 }))).toEqual([255, 255, 255, 255]);
  });
});

describe("monochrome", () => {
  it("mixes the channels by percentage and tints only when asked", () => {
    expect(px(run("monochrome", dot(200, 100, 0), { red: 50, green: 50, blue: 0 }))).toEqual([150, 150, 150, 255]);
    const tinted = px(run("monochrome", dot(128, 128, 128), { tinted: true, tint: "#ff0000" }));
    expect(tinted[0]).toBeGreaterThan(tinted[2]);
  });

  it("has 25 presets whose mixes leave white white", () => {
    const preset = op("monochrome").params.find((p) => p.key === "preset")!;
    if (preset.kind !== "select") throw new Error("not a select");
    expect(preset.options).toHaveLength(25);
    for (const [id] of preset.options) {
      const { red, green, blue } = preset.sets![id];
      expect([id, red + green + blue]).toEqual([id, 100]);
    }
  });
});

describe("highlights and shadows", () => {
  it("changes nothing by default and works both ways", () => {
    expect(px(run("highlights-shadows", dot(60, 60, 60)))).toEqual([60, 60, 60, 255]);
    expect(px(run("highlights-shadows", dot(60, 60, 60), { shadows: 200 }))[0]).toBeGreaterThan(100);
    expect(px(run("highlights-shadows", dot(60, 60, 60), { shadows: -200 }))[0]).toBeLessThan(40);
    expect(px(run("highlights-shadows", dot(200, 200, 200), { highlights: 100 }))[0]).toBeLessThan(200);
    expect(px(run("highlights-shadows", dot(200, 200, 200), { highlights: -100 }))[0]).toBeGreaterThan(200);
  });
});

describe("levels", () => {
  it("adjusts one channel on its own", () => {
    const levels = defaults(op("levels").params).levels;
    levels.r.outWhite = 0;
    expect(px(run("levels", dot(255, 200, 100), { levels }))).toEqual([0, 200, 100, 255]);
  });
});

describe("filter switches", () => {
  it("fringes the other way with a negative amount", () => {
    const edge = image(200, 40, (x) => (x < 160 ? [0, 0, 0] : [255, 255, 255]));
    const plus = run("fringe", edge, { amount: 100 });
    const edge2 = image(200, 40, (x) => (x < 160 ? [0, 0, 0] : [255, 255, 255]));
    const minus = run("fringe", edge2, { amount: -100 });
    const sum = (img: Img, c: number) => { let s = 0; for (let x = 150; x < 170; x++) s += px(img, x, 20)[c]; return s; };
    expect(Math.sign(sum(plus, 0) - sum(plus, 2))).toBe(-Math.sign(sum(minus, 0) - sum(minus, 2)));
  });

  it("splits channels by distance and direction, faded by the amount", () => {
    const line = () => image(40, 40, (x) => (x === 20 ? [255, 255, 255] : [0, 0, 0]));
    expect(px(run("rgb-split", line(), { distance: 5, direction: 0 }), 25, 20)).toEqual([255, 0, 0, 255]);
    expect(px(run("rgb-split", line(), { distance: 5, direction: 180 }), 15, 20)).toEqual([255, 0, 0, 255]);
    expect(px(run("rgb-split", line(), { distance: 5, direction: 0, amount: 0 }), 25, 20)).toEqual([0, 0, 0, 255]);
  });

  it("draws scanlines down the image when vertical", () => {
    const flat = () => image(12, 12, () => [200, 200, 200]);
    const out = run("scanlines", flat(), { vertical: true, spacing: 4, thickness: 1, opacity: 100 });
    expect([px(out, 0, 5)[0], px(out, 1, 5)[0], px(out, 4, 9)[0]]).toEqual([0, 200, 0]);
    const tinted = px(run("scanlines", flat(), { colorize: true, spacing: 4, thickness: 1, opacity: 100 }), 5, 0);
    expect(new Set(tinted.slice(0, 3)).size).toBeGreaterThan(1);
  });

  it("varies interference with the seed", () => {
    const a = run("interference", ramp(), { seed: 1, amount: 100 }).data;
    const b = run("interference", ramp(), { seed: 2, amount: 100 }).data;
    expect(a).not.toEqual(b);
  });

  it("makes square waves jump and reflects past the edge", () => {
    const columns = () => image(64, 64, (x) => [x * 4, 0, 0]);
    const w = run("wave", columns(), { shape: "square", amplitude: 10, wavelength: 32, direction: "horizontal" });
    expect(new Set(Array.from({ length: 64 }, (_, y) => px(w, 32, y)[0])).size).toBe(2);
    const reflected = run("wave", columns(), { shape: "square", amplitude: 10, wavelength: 32, direction: "horizontal", edge: "reflect" });
    expect(px(reflected, 0, 20)[0]).toBe(px(columns(), 9, 0)[0]);
  });

  it("mirrors a quarter onto the whole image", () => {
    const out = run("reflect", ramp(), { mode: "top-left" });
    expect(px(out, 31, 31)).toEqual(px(out, 0, 0));
    expect(px(out, 5, 28)).toEqual(px(out, 5, 3));
  });

  it("closes the polar seam with symmetry", () => {
    const img = image(64, 64, (x) => [x * 4, 0, 0]);
    const open = run("polar", image(64, 64, (x) => [x * 4, 0, 0]), {});
    const closed = run("polar", img, { symmetry: true });
    const jump = (i: Img) => Math.abs(px(i, 31, 50)[0] - px(i, 33, 50)[0]);
    expect(jump(open)).toBeGreaterThan(150);
    expect(jump(closed)).toBeLessThan(40);
  });

  it("keeps only the outline when asked", () => {
    const out = run("outline", square(), { width: 3, only: true, color: "#0000ff" });
    expect(px(out, 20, 20)[3]).toBe(0);
    expect(px(out, 12, 20)).toEqual([0, 0, 255, 255]);
    expect(px(run("outline", square(), { width: 3, opacity: 50 }), 12, 20)[3]).toBe(128);
  });

  it("softens a glow with feather", () => {
    const at = (feather: number) => px(run("outer-glow", square(), { size: 8, feather, opacity: 100 }), 11, 20)[3];
    expect(at(0)).toBeGreaterThan(at(50));
    expect(at(50)).toBeGreaterThan(at(100));
  });

  it("colors the lit and shaded sides of a bevel", () => {
    const out = run("bevel", image(40, 40, (x, y) => [100, 100, 100, x >= 10 && x < 30 && y >= 10 && y < 30 ? 255 : 0]), { size: 4, depth: 100, angle: 90, highlight: "#ff0000", shadow: "#0000ff" });
    const top = px(out, 20, 11), bottom = px(out, 20, 28);
    expect(top[0]).toBeGreaterThan(top[2]);
    expect(bottom[2]).toBeGreaterThan(bottom[0]);
  });

  it("spins one way only when a side is chosen", () => {
    const spoke = () => image(80, 80, (x, y) => (y >= 39 && y <= 40 && x > 50 ? [255, 255, 255] : [0, 0, 0]));
    const right = run("radial-blur", spoke(), { angle: 40, side: "right" });
    expect(px(right, 68, 46)[0]).toBeGreaterThan(px(right, 68, 33)[0] + 10);
    const left = run("radial-blur", spoke(), { angle: 40, side: "left" });
    expect(px(left, 68, 33)[0]).toBeGreaterThan(px(left, 68, 46)[0] + 10);
  });
});

describe("effect library", () => {
  it("has effects in every group and a unique id for each", () => {
    expect(EFFECT_GROUPS).toHaveLength(11);
    for (const [group] of EFFECT_GROUPS) expect([group, EFFECTS.filter((e) => e.group === group).length >= 4]).toEqual([group, true]);
    expect(new Set(EFFECTS.map((e) => e.id)).size).toBe(EFFECTS.length);
  });

  it("changes the image with every effect, and not at all before one is chosen", () => {
    const source = ramp();
    for (const e of EFFECTS) expect([e.id, run("effects", ramp(), { effect: e.id }).data.some((v, i) => Math.abs(v - source.data[i]) > 4)]).toEqual([e.id, true]);
    expect(run("effects", ramp()).data).toEqual(source.data);
  });

  it("keeps neutral grays neutral in the black and white group", () => {
    for (const e of EFFECTS.filter((x) => x.group === "bw")) {
      const [r, g, b] = px(run("effects", dot(180, 90, 40), { effect: e.id }));
      expect([e.id, r === g && g === b]).toEqual([e.id, true]);
    }
  });
});
