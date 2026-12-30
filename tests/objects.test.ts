import { describe, expect, it } from "vitest";
import { focusAt } from "../src/focus";
import { lensBlur } from "../src/ops/filters";
import { createImg, type Img } from "../src/ops/img";
import { insideParticle, PARTICLES, particleMask } from "../src/particles";
import { disperse, type DisperseOptions } from "../src/retouch";
import { bendThrough, extent, SHAPE_PATHS, shapePath } from "../src/shapes";
import { polarOffset, ringAngles, ringWidth, warpGrowth, warpScale } from "../src/textEffects";
import { framedImage, newWarp, upgradeVector, wrapLines, type Vector } from "../src/vector";

describe("shape library", () => {
  it("offers at least 40 different shapes, each filling its box and closed", () => {
    expect(SHAPE_PATHS.length).toBeGreaterThanOrEqual(40);
    expect(new Set(SHAPE_PATHS.map((s) => s.id)).size).toBe(SHAPE_PATHS.length);
    for (const { id } of SHAPE_PATHS) {
      const path = shapePath(id);
      const e = extent(path);
      expect([id, e.x > -0.001 && e.y > -0.001 && e.x + e.w < 1.001 && e.y + e.h < 1.001, Math.max(e.w, e.h) > 0.99]).toEqual([id, true, true]);
      expect([id, path[0][0], path[path.length - 1][0]]).toEqual([id, "M", "Z"]);
    }
  });

  it("bends a line through the point it was pulled to", () => {
    const c = bendThrough({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 5, y: 8 });
    expect([0.25 * 0 + 0.5 * c.x + 0.25 * 10, 0.5 * c.y]).toEqual([5, 8]);
  });
});

describe("text on a ring", () => {
  it("gives each inner ring less room", () => {
    const text = "one two three four five six";
    const lines = wrapLines(text, (i) => [100, 60, 40][i] ?? 40, (s) => s.length * 10);
    expect(lines.map((l) => l.text)).toEqual(["one two", "three", "four", "five", "six"]);
    expect(ringWidth("circle", 100, 20, 0)).toBeGreaterThan(ringWidth("circle", 100, 20, 1));
    expect(ringWidth("half", 100, 20, 0)).toBeCloseTo(ringWidth("circle", 100, 20, 0) / 2);
  });

  it("centers the letters, or spreads them evenly over the whole ring", () => {
    const tight = ringAngles([10, 20, 10], 100, "circle", false);
    expect(tight[1]).toBeCloseTo(0);
    expect(tight[2]).toBeCloseTo(0.15);
    const spread = ringAngles([10, 20, 10, 10], 100, "circle", true);
    expect(spread[1] - spread[0]).toBeCloseTo(Math.PI / 2);
    expect(spread[3] - spread[2]).toBeCloseTo(Math.PI / 2);
  });
});

describe("text warp", () => {
  it("stretches the edges or the center, on a curve or in straight lines", () => {
    const w = { ...newWarp(), on: true, center: 50 };
    expect([warpScale(w, 0), warpScale(w, 0.5), warpScale(w, 1)]).toEqual([1, 1.5, 1]);
    expect(warpScale({ ...w, shape: "angular" }, 0.25)).toBeCloseTo(1.25);
    expect(warpScale(w, 0.25)).toBeGreaterThan(1.25);
    expect(warpScale({ ...w, center: 0, edge: -50 }, 0)).toBe(0.5);
  });

  it("moves the peak sideways and reports how tall the text becomes", () => {
    const w = { ...newWarp(), on: true, center: 80, dx: 50 };
    expect(warpScale(w, 0.75)).toBeCloseTo(1.8);
    expect(warpScale(w, 0.5)).toBeLessThan(1.8);
    expect(warpGrowth(w)).toBeCloseTo(1.8);
    expect(warpGrowth({ ...w, on: false })).toBe(1);
  });
});

describe("saved objects", () => {
  it("opens text saved before curve types, with its curve switched on", () => {
    const old = { kind: "text", text: "Hi", curve: 40, background: { on: true, color: "#111111", padding: 8 }, styles: { outline: { on: false, color: "#000000", width: 4 }, shadow: { on: true, color: "#000000", blur: 8, dx: 3, dy: 4 } } } as unknown as Vector;
    const v = upgradeVector(old);
    if (v.kind !== "text") throw new Error("not text");
    expect(v.bend).toEqual({ on: true, type: "arc", amount: 40, spread: false, flip: false });
    expect(v.warp).toEqual(newWarp());
    expect(v.background).toEqual({ on: true, color: "#111111", padding: 8, type: "full", punch: false });
    expect([v.styles.shadow.opacity, v.styles.shadow.dx, v.styles.outline.punch]).toEqual([100, 3, false]);
    expect("curve" in v).toBe(false);
  });

  it("leaves current objects as they are", () => {
    const v = upgradeVector({ kind: "shape", type: "rect", styles: {} } as unknown as Vector);
    expect(upgradeVector(v)).toEqual(v);
  });

  it("turns an offset into a distance and a direction and back", () => {
    const p = polarOffset(3, 4);
    expect(p.distance).toBeCloseTo(5);
    const a = (p.direction * Math.PI) / 180;
    expect([p.distance * Math.cos(a), p.distance * Math.sin(a)].map((v) => +v.toFixed(3))).toEqual([3, 4]);
  });
});

describe("image in a frame", () => {
  const frame = { w: 100, h: 100, fit: "cover" as const, zoom: 1, panX: 0, panY: 0 };

  it("moves inside the frame without leaving a gap", () => {
    expect(framedImage(200, 100, { ...frame, panX: 0.2 }).x).toBe(-30);
    expect(framedImage(200, 100, { ...frame, panX: 5, panY: 3 })).toEqual({ x: 0, y: 0, w: 200, h: 100 });
  });

  it("zooms around the middle", () => {
    expect(framedImage(100, 100, { ...frame, zoom: 2 })).toEqual({ x: -50, y: -50, w: 200, h: 200 });
  });
});

describe("focus area", () => {
  const f = { cx: 50, cy: 50, angle: Math.PI / 2, inner: 10, outer: 30 };

  it("keeps a band, a circle or one side sharp", () => {
    expect([focusAt("symmetric", f, 0, 50), focusAt("symmetric", f, 50, 85), focusAt("symmetric", f, 50, 15)]).toEqual([1, 0, 0]);
    expect([focusAt("radial", f, 50, 50), focusAt("radial", f, 85, 50)]).toEqual([1, 0]);
    expect([focusAt("linear", f, 50, 0), focusAt("linear", f, 50, 95)]).toEqual([1, 0]);
    expect(focusAt("none", f, 50, 50)).toBe(0);
    const between = focusAt("symmetric", f, 50, 70);
    expect(between > 0 && between < 1).toBe(true);
  });
});

describe("particles", () => {
  it("has eight shapes that all hold their center and none of their corners but the square", () => {
    expect(PARTICLES.map(([id]) => id)).toEqual(["circle", "hexagon", "square", "triangle", "heart", "cross", "star", "glimmer"]);
    for (const [id] of PARTICLES) expect([id, insideParticle(id, 0, 0), insideParticle(id, 0.97, -0.97)]).toEqual([id, true, id === "square"]);
  });

  it("covers less when hollow", () => {
    const area = (hollow: boolean) => particleMask("circle", 20, hollow).reduce((s, v) => s + v, 0);
    expect(area(true)).toBeLessThan(area(false) * 0.7);
    expect(area(true)).toBeGreaterThan(0);
  });
});

function block(): { img: Img; mask: Uint8Array } {
  const img = createImg(160, 80);
  const mask = new Uint8Array(160 * 80);
  for (let y = 30; y < 50; y++)
    for (let x = 20; x < 40; x++) {
      img.data.set([200, 40, 40, 255], (y * 160 + x) * 4);
      mask[y * 160 + x] = 255;
    }
  return { img, mask };
}

describe("disperse options", () => {
  const base = { angle: 0, distance: 90, size: 5, amount: 100, shape: "square" as const, spread: 0, shrink: false, hollow: false } satisfies DisperseOptions;
  const run = (o: Partial<DisperseOptions>) => {
    const { img, mask } = block();
    return disperse(img, mask, { ...base, ...o });
  };
  const outside = (img: Img) => {
    let sum = 0, high = 0, low = 0;
    for (let y = 0; y < 80; y++) for (let x = 45; x < 160; x++) {
      const a = img.data[(y * 160 + x) * 4 + 3];
      sum += a;
      if (a) [high, low] = [Math.max(high, y), low ? Math.min(low, y) : y];
    }
    return { sum, reach: high - low };
  };

  it("scatters less when the pieces shrink or are hollow", () => {
    const full = outside(run({})).sum;
    expect(outside(run({ shrink: true })).sum).toBeLessThan(full);
    expect(outside(run({ hollow: true })).sum).toBeLessThan(full);
    expect(outside(run({ shape: "star" })).sum).toBeLessThan(full);
  });

  it("fans out with a positive spread and draws together with a negative one", () => {
    const straight = outside(run({})).reach;
    expect(outside(run({ spread: 100 })).reach).toBeGreaterThan(straight + 10);
    expect(outside(run({ spread: -40 })).reach).toBeLessThan(straight);
  });
});

describe("bokeh", () => {
  const base = { radius: 0, bokeh: 0, kernel: "soft", lights: false, light: "circle", hue: 0, size: 40, quantity: 40, intensity: 60, dual: false };
  const spot = () => {
    const img = createImg(41, 41);
    for (let i = 0; i < img.data.length; i += 4) img.data.set([0, 0, 0, 255], i);
    img.data.set([255, 255, 255, 255], (20 * 41 + 20) * 4);
    return img;
  };
  const at = (img: Img, x: number, y: number) => img.data[(y * img.width + x) * 4];

  it("turns a point of light into the chosen shape", () => {
    const big = () => {
      const img = spot();
      for (let y = 18; y < 23; y++) for (let x = 18; x < 23; x++) img.data.set([255, 255, 255, 255], (y * 41 + x) * 4);
      return img;
    };
    const square = lensBlur.run(big(), { ...base, radius: 16, kernel: "square" });
    const circle = lensBlur.run(big(), { ...base, radius: 16, kernel: "circle" });
    const cross = lensBlur.run(big(), { ...base, radius: 16, kernel: "cross" });
    expect(at(square, 27, 27)).toBeGreaterThan(5);
    expect(at(circle, 28, 28)).toBeLessThan(at(square, 27, 27));
    expect(at(cross, 27, 27)).toBeLessThan(at(cross, 27, 20));
  });

  it("adds lights only when they are switched on, the same way every time", () => {
    const gray = () => {
      const img = createImg(60, 60);
      for (let i = 0; i < img.data.length; i += 4) img.data.set([120, 110, 90, 255], i);
      return img;
    };
    const sum = (img: Img) => img.data.reduce((s, v) => s + v, 0);
    const off = lensBlur.run(gray(), base);
    const on = lensBlur.run(gray(), { ...base, lights: true });
    expect(sum(off)).toBe(sum(gray()));
    expect(sum(on)).toBeGreaterThan(sum(off));
    expect(lensBlur.run(gray(), { ...base, lights: true }).data).toEqual(on.data);
    expect(sum(lensBlur.run(gray(), { ...base, lights: true, quantity: 0 }))).toBe(sum(off));
  });
});
