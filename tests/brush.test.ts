import { describe, expect, it } from "vitest";
import { dabsBetween, mirrored, newBrush, scattered, tipAlpha, tipAt } from "../src/brush";
import { analogous, complement, hexOf, hsvToRgb, parseHex, rgbToHsv, shades, tetradic, triadic } from "../src/color";
import { addStop, cssGradient, gradientLine, PRESETS, removeStop, sampleGradient, type GradientStop } from "../src/gradient";
import { softnessAfterKey } from "../src/keys";

describe("brush tip", () => {
  const DISTANCES = [0.1, 0.3, 0.5, 0.7, 0.9];
  const CURVES: [number, number[]][] = [
    [20, [1, 0.98, 0.88, 0.57, 0.11]],
    [50, [0.95, 0.72, 0.38, 0.14, 0.02]],
    [80, [0.8, 0.42, 0.18, 0.06, 0]],
    [100, [0.69, 0.3, 0.12, 0.04, 0]],
  ];

  it.each(CURVES)("fades over the right curve at %i%% softness", (softness, curve) => {
    DISTANCES.forEach((t, i) => expect(Math.abs(tipAlpha(t, softness) - curve[i])).toBeLessThan(0.06));
  });

  it("is solid to the rim with no softness and always empty beyond it", () => {
    expect([tipAlpha(0.99, 0), tipAlpha(1, 0), tipAlpha(1, 50), tipAlpha(1.2, 100)]).toEqual([1, 0, 0, 0]);
  });

  it("squashes and turns the tip", () => {
    const flat = { ...newBrush(40), softness: 0, roundness: 25, angle: 0 };
    expect([tipAt(flat, 15, 0), tipAt(flat, 0, 15), tipAt(flat, 0, 3)]).toEqual([1, 0, 1]);
    const upright = { ...flat, angle: 90 };
    expect([tipAt(upright, 15, 0), tipAt(upright, 0, 15)]).toEqual([0, 1]);
  });

  it("cuts a hard tip cleanly", () => {
    const hard = { ...newBrush(40), softness: 20, hardTip: true };
    for (let d = 0; d <= 21; d += 0.5) expect([0, 1]).toContain(tipAt(hard, d, 0));
    expect(tipAt(hard, 15, 0)).toBe(1);
    expect(tipAt(hard, 18, 0)).toBe(0);
  });
});

describe("dab placement", () => {
  it("keeps even spacing across separate pointer moves", () => {
    const first = dabsBetween({ x: 0, y: 0 }, { x: 10, y: 0 }, 4, 0);
    const second = dabsBetween({ x: 10, y: 0 }, { x: 20, y: 0 }, 4, first.travelled);
    expect([...first.points, ...second.points].map((p) => p.x)).toEqual([4, 8, 12, 16, 20]);
  });

  it("mirrors around the middle of the image", () => {
    expect(mirrored({ x: 10, y: 20 }, "none", 100, 60)).toEqual([{ x: 10, y: 20, flip: false }]);
    expect(mirrored({ x: 10, y: 20 }, "vertical", 100, 60).map((p) => [p.x, p.y])).toEqual([[10, 20], [90, 20]]);
    expect(mirrored({ x: 10, y: 20 }, "horizontal", 100, 60).map((p) => [p.x, p.y])).toEqual([[10, 20], [10, 40]]);
    expect(mirrored({ x: 10, y: 20 }, "four", 100, 60).map((p) => [p.x, p.y])).toEqual([[10, 20], [90, 20], [10, 40], [90, 40]]);
  });

  it("scatters within half a brush of the stroke", () => {
    const rnd = [0, 1, 0.5, 0.5];
    const next = () => rnd.shift()!;
    expect(scattered({ x: 50, y: 50 }, 40, next)).toEqual({ x: 30, y: 70 });
    expect(scattered({ x: 50, y: 50 }, 40, next)).toEqual({ x: 50, y: 50 });
  });

  it("changes softness in tens with Shift and comma or period", () => {
    expect([softnessAfterKey("Comma", true, 20), softnessAfterKey("Period", true, 20), softnessAfterKey("Period", true, 5), softnessAfterKey("Comma", true, 95), softnessAfterKey("Comma", false, 20)]).toEqual([30, 10, 0, 100, null]);
  });
});

describe("color", () => {
  it("reads short and long hex with or without a hash", () => {
    expect([parseHex("#abc"), parseHex("AABBCC"), parseHex(" #a1b2c3 "), parseHex("#12"), parseHex("zzzzzz")]).toEqual(["#aabbcc", "#aabbcc", "#a1b2c3", null, null]);
  });

  it("round-trips HSB", () => {
    for (const hex of ["#4678be", "#ffffff", "#000000", "#ff0000", "#12ab34"]) {
      const n = parseInt(hex.slice(1), 16);
      const [h, s, v] = rgbToHsv((n >> 16) & 255, (n >> 8) & 255, n & 255);
      expect(hexOf(...hsvToRgb(h, s, v))).toBe(hex);
    }
  });

  it("offers matching colors", () => {
    expect(triadic("#ff0000")).toEqual(["#ff0000", "#00ff00", "#0000ff"]);
    expect(tetradic("#ff0000")).toEqual(["#ff0000", "#80ff00", "#00ffff", "#8000ff"]);
    expect(complement("#ff0000")).toEqual(["#ff0000", "#00ffff"]);
    expect(analogous("#ff0000")).toEqual(["#ff0080", "#ff0000", "#ff8000"]);
    expect(shades("#ff0000")).toHaveLength(5);
  });
});

describe("gradient", () => {
  const stops: GradientStop[] = [{ at: 0, color: "#000000", opacity: 1 }, { at: 1, color: "#ffffff", opacity: 0 }];

  it("adds a stop that keeps the ramp's look and never drops below two", () => {
    expect(sampleGradient(stops, 0.5)).toEqual({ at: 0.5, color: "#808080", opacity: 0.5 });
    const three = addStop(stops, 0.5);
    expect(three.map((s) => s.at)).toEqual([0, 0.5, 1]);
    expect(removeStop(three, 1)).toEqual(stops);
    expect(removeStop(stops, 0)).toEqual(stops);
  });

  it("writes the ramp as CSS", () => {
    expect(cssGradient(stops)).toBe("linear-gradient(90deg, rgba(0,0,0,1) 0%, rgba(255,255,255,0) 100%)");
  });

  it("spans the box in the chosen direction", () => {
    const round = (l: number[]) => l.map((v) => Math.round(v) + 0);
    expect(round(gradientLine(0, 100, 50))).toEqual([0, 25, 100, 25]);
    expect(round(gradientLine(90, 100, 50))).toEqual([50, 0, 50, 50]);
    expect(round(gradientLine(180, 100, 50))).toEqual([100, 25, 0, 25]);
  });

  it("has presets that start and end at the edges", () => {
    expect(PRESETS.length).toBeGreaterThanOrEqual(20);
    for (const p of PRESETS) expect([p[0].at, p[p.length - 1].at]).toEqual([0, 1]);
  });
});
