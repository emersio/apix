import { curveLut, lookup3d } from "./curves";
import { applyLuts, clamp, colorMap, gaussPlane, hexToRgb, hslToRgb, luma, lumaPlane, lutFrom, rgbToHsl, type Img } from "./img";
import { PRESETS, sampleGradient } from "../gradient";
import { choice, color, range, toggle, when, type ChannelLevels, type CurveSet, type LevelsSet, type Op, type Param, type Params } from "./types";

const srgbToLinear = (v: number) => {
  const c = v / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
const linearToSrgb = (c: number) => 255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);

const MAX_BLACK_POINT = 102;

function percentile(hist: Uint32Array, total: number, p: number) {
  let acc = 0;
  for (let v = 0; v < 256; v++) {
    acc += hist[v];
    if (acc >= total * p) return v;
  }
  return 255;
}

function addDetail(img: Img, sigma: number, gain: (l: number) => number, baseScale = 1) {
  const { width: w, height: h, data: d } = img;
  const l = lumaPlane(img);
  const base = gaussPlane(l, w, h, sigma);
  for (let i = 0, j = 0; j < l.length; i += 4, j++) {
    const detail = l[j] - base[j];
    const target = 128 + (base[j] - 128) * baseScale + detail * gain(l[j]);
    const delta = target - l[j];
    d[i] += delta;
    d[i + 1] += delta;
    d[i + 2] += delta;
  }
  return img;
}

function vibrance(img: Img, vib: number, sat: number) {
  return colorMap(img, (r, g, b, o) => {
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const s = (max - min) / 255;
    const k = (1 + sat) * (1 + vib * (1 - s));
    const y = luma(r, g, b);
    o[0] = y + (r - y) * k;
    o[1] = y + (g - y) * k;
    o[2] = y + (b - y) * k;
  });
}

export const levelsLut = (ib: number, gamma: number, iw: number, ob: number, ow: number) =>
  lutFrom((v) => {
    const t = clamp((v - ib) / Math.max(1, iw - ib), 0, 1) ** (1 / gamma);
    return ob + t * (ow - ob);
  });

const HUES: [id: string, label: string, color: string][] = [
  ["red", "Red", "#d8330f"], ["yellow", "Yellow", "#bdb30f"], ["green", "Green", "#5bae1f"], ["cyan", "Cyan", "#34b3bd"], ["blue", "Blue", "#3049e0"], ["magenta", "Magenta", "#c23a8c"],
];
const HUE_TRACK = "linear-gradient(90deg, #0cc, #00c, #c0c, #c00, #cc0, #0c0, #0cc)";

const hueParams = (range_: string): Param[] => {
  const key = (name: string) => (range_ === "main" ? name.toLowerCase() : range_ + name);
  return when(
    (p) => p.range === range_ || (p.colorize && range_ === "main"),
    { ...range(key("Hue"), "Hue", -180, 180, 0, "°"), track: HUE_TRACK } as Param,
    range(key("Saturation"), "Saturation", -100, 100, 0),
    range(key("Lightness"), "Lightness", -100, 100, 0),
  );
};

const HUE_STEPS = 3600;

function hueTable(p: Params) {
  const table = new Float32Array(HUE_STEPS * 4);
  for (let i = 0; i < HUE_STEPS; i++) {
    let [dh, s, l] = [p.hue, p.saturation, 0];
    HUES.forEach(([id], k) => {
      const weight = Math.max(0, 1 - Math.abs((((i / HUE_STEPS) * 360 - k * 60 + 540) % 360) - 180) / 60);
      dh += p[`${id}Hue`] * weight;
      s += p[`${id}Saturation`] * weight;
      l += p[`${id}Lightness`] * weight;
    });
    table.set([dh / 360, clamp(s / 100, -1, 1), l / 100], i * 4);
  }
  return table;
}

const TONES: [string, string][] = [["s", "Shadows"], ["m", "Midtones"], ["h", "Highlights"]];

const MIXES: [id: string, label: string, red: number, green: number, blue: number][] = [
  ["rec601", "Rec601", 30, 59, 11], ["bt709", "sRGB BT.709", 21, 72, 7], ["bt2100", "HDR BT.2100", 26, 68, 6], ["equal", "Unweighted", 33, 34, 33],
  ["red", "Red", 100, 0, 0], ["green", "Green", 0, 100, 0], ["blue", "Blue", 0, 0, 100],
  ["film-1", "Film, even", 28, 41, 31], ["film-2", "Film, soft", 25, 39, 36], ["film-3", "Film, classic", 24, 37, 39], ["film-4", "Film, press", 23, 41, 36], ["film-5", "Film, fine grain", 22, 45, 33],
  ["film-6", "Film, portrait", 34, 40, 26], ["film-7", "Film, warm skin", 42, 38, 20], ["film-8", "Film, open shade", 20, 36, 44], ["film-9", "Film, landscape", 26, 52, 22], ["film-10", "Film, foliage", 18, 62, 20],
  ["film-11", "Film, dark sky", 52, 36, 12], ["film-12", "Film, stormy sky", 66, 28, 6], ["film-13", "Film, old plate", 4, 32, 64], ["film-14", "Film, fast", 31, 35, 34], ["film-15", "Film, night", 38, 30, 32],
  ["red-green", "Red Green", 50, 50, 0], ["green-blue", "Green Blue", 0, 50, 50], ["blue-red", "Blue Red", 50, 0, 50],
];

const lutOf = (l: ChannelLevels) => levelsLut(l.inBlack, l.gamma, Math.max(l.inWhite, l.inBlack + 1), l.outBlack, l.outWhite);

export const adjustments: Op[] = [
  {
    id: "auto",
    label: "Auto adjust",
    keys: ["Ctrl+Shift+L"],
    params: [],
    run(img) {
      const d = img.data;
      const hist = new Uint32Array(256);
      let total = 0;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] === 0) continue;
        total += 3;
        hist[d[i]]++;
        hist[d[i + 1]]++;
        hist[d[i + 2]]++;
      }
      if (!total) return img;
      const lo = Math.min(MAX_BLACK_POINT, percentile(hist, total, 0.0005));
      const hi = Math.max(lo + 1, percentile(hist, total, 0.9995));
      const lut = levelsLut(lo, 1, hi, 0, 255);
      return applyLuts(img, lut, lut, lut);
    },
  },
  {
    id: "pop",
    label: "Auto pop",
    params: [range("amount", "Amount", 0, 100, 50, "%")],
    run(img, p) {
      const a = p.amount / 100;
      const sigma = Math.max(img.width, img.height) / 120;
      addDetail(img, sigma, (l) => 1 + a * 1.2 * (1 - Math.abs(l / 127.5 - 1) ** 2));
      return vibrance(img, a * 0.6, a * 0.1);
    },
  },
  {
    id: "bw",
    label: "Auto B&W",
    params: [range("red", "Reds", -200, 300, 30, "%"), range("green", "Greens", -200, 300, 59, "%"), range("blue", "Blues", -200, 300, 11, "%")],
    run: (img, p) =>
      colorMap(img, (r, g, b, o) => {
        o[0] = o[1] = o[2] = (r * p.red + g * p.green + b * p.blue) / 100;
      }),
  },
  {
    id: "brightness-contrast",
    label: "Brightness and contrast",
    params: [range("brightness", "Brightness", -100, 100, 0), range("contrast", "Contrast", -100, 100, 0)],
    run(img, p) {
      const c = p.contrast / 100;
      const k = c >= 0 ? 1 / Math.max(0.01, 1 - c) : 1 + c;
      const lut = lutFrom((v) => (v + p.brightness * 1.5 - 127.5) * k + 127.5);
      return applyLuts(img, lut, lut, lut);
    },
  },
  {
    id: "temperature-tint",
    label: "Temperature and tint",
    params: [range("temperature", "Temperature", -100, 100, 0), range("tint", "Tint", -100, 100, 0)],
    run(img, p) {
      const t = p.temperature / 100;
      const m = p.tint / 100;
      return applyLuts(
        img,
        lutFrom((v) => v * (1 + 0.2 * t + 0.08 * m)),
        lutFrom((v) => v * (1 - 0.16 * m)),
        lutFrom((v) => v * (1 - 0.2 * t + 0.08 * m)),
      );
    },
  },
  {
    id: "hue-saturation",
    label: "Hue and saturation",
    keys: ["Ctrl+U"],
    params: [
      ...when((p) => !p.colorize, choice("range", "Range", [["main", "All colors", "#d0d0d0"], ...HUES])),
      ...["main", ...HUES.map(([id]) => id)].flatMap(hueParams),
      toggle("colorize", "Colorize"),
    ],
    run(img, p) {
      const table = hueTable(p);
      const main = p.lightness / 100;
      return colorMap(img, (r, g, b, o) => {
        let [hh, ss, ll] = rgbToHsl(r, g, b);
        const at = (Math.floor(hh * HUE_STEPS) % HUE_STEPS) * 4;
        const dh = p.colorize ? p.hue / 360 - hh : table[at];
        const s = p.colorize ? p.saturation / 100 : table[at + 1];
        const l = p.colorize ? main : clamp(main + table[at + 2] * Math.min(1, ss * 2), -1, 1);
        hh = (hh + dh + 2) % 1;
        if (p.colorize) ss = (1 + s) / 2;
        else ss = s >= 0 ? ss + (1 - ss) * s * ss : ss * (1 + s);
        ll = l >= 0 ? ll + (1 - ll) * l : ll * (1 + l);
        const c = hslToRgb(hh, ss, ll);
        o[0] = c[0];
        o[1] = c[1];
        o[2] = c[2];
      });
    },
  },
  {
    id: "vibrance",
    label: "Vibrance",
    params: [range("vibrance", "Vibrance", -100, 100, 0), range("saturation", "Saturation", -100, 100, 0)],
    run: (img, p) => vibrance(img, p.vibrance / 100, p.saturation / 100),
  },
  {
    id: "hdr",
    label: "Mimic HDR",
    params: [range("strength", "Amount", 0, 100, 50, "%"), range("contrast", "Contrast", 0, 100, 20), range("radius", "Radius", 1, 100, 30)],
    run(img, p) {
      const s = p.strength / 100;
      const sigma = (Math.max(img.width, img.height) / 400) * p.radius * 0.5;
      addDetail(img, sigma, () => 1 + s * 2, 1 - s * 0.6);
      vibrance(img, s * 0.3, 0);
      const k = 1 + p.contrast / 200;
      const lut = lutFrom((v) => (v - 127.5) * k + 127.5);
      return applyLuts(img, lut, lut, lut);
    },
  },
  {
    id: "color-balance",
    label: "Color balance",
    params: [
      choice("tone", "Range", TONES, "m"),
      ...TONES.flatMap(([id]) => when((p) => p.tone === id, range(`${id}r`, "Red", -100, 100, 0), range(`${id}g`, "Green", -100, 100, 0), range(`${id}b`, "Blue", -100, 100, 0))),
      toggle("preserve", "Preserve luminosity", true),
    ],
    run(img, p) {
      const k = 0.5;
      return colorMap(img, (r, g, b, o) => {
        const l = luma(r, g, b) / 255;
        const ws = (1 - l) ** 2;
        const wh = l * l;
        const wm = 1 - ws - wh;
        o[0] = r + k * (p.sr * ws + p.mr * wm + p.hr * wh);
        o[1] = g + k * (p.sg * ws + p.mg * wm + p.hg * wh);
        o[2] = b + k * (p.sb * ws + p.mb * wm + p.hb * wh);
        if (!p.preserve) return;
        const back = l * 255 - luma(o[0], o[1], o[2]);
        for (let c = 0; c < 3; c++) o[c] += back;
      });
    },
  },
  {
    id: "lookup",
    label: "Color lookup",
    params: [
      choice("source", "Source", [["gradient", "Gradient"], ["cube", "Cube file"]]),
      ...when((p) => p.source === "gradient", { kind: "gradient", key: "gradient", label: "Gradient", value: PRESETS[3] }),
      ...when((p) => p.source === "cube", { kind: "lut", key: "lut", label: "LUT file" }),
      range("intensity", "Intensity", 0, 100, 100, "%"),
    ],
    run(img, p) {
      if (p.source === "gradient") {
        const ramp = Array.from({ length: 256 }, (_, v) => {
          const stop = sampleGradient(p.gradient, v / 255);
          return [...hexToRgb(stop.color), (stop.opacity * p.intensity) / 100];
        });
        return colorMap(img, (r, g, b, o) => {
          const to = ramp[Math.min(255, Math.round(luma(r, g, b)))];
          o[0] = r + (to[0] - r) * to[3];
          o[1] = g + (to[1] - g) * to[3];
          o[2] = b + (to[2] - b) * to[3];
        });
      }
      if (!p.lut) return img;
      const t = p.intensity / 100;
      const c = [0, 0, 0];
      return colorMap(img, (r, g, b, o) => {
        lookup3d(p.lut, r, g, b, c);
        o[0] = r + (c[0] - r) * t;
        o[1] = g + (c[1] - g) * t;
        o[2] = b + (c[2] - b) * t;
      });
    },
  },
  {
    id: "monochrome",
    label: "Monochrome",
    params: [
      { kind: "select", key: "preset", label: "Preset", options: MIXES.map(([id, label]) => [id, label]), value: "rec601", sets: Object.fromEntries(MIXES.map(([id, , red, green, blue]) => [id, { red, green, blue }])) },
      range("red", "Red", -200, 300, 30, "%"),
      range("green", "Green", -200, 300, 59, "%"),
      range("blue", "Blue", -200, 300, 11, "%"),
      toggle("tinted", "Tint"),
      ...when((p) => p.tinted, color("tint", "Color", "#c08a4a"), range("intensity", "Intensity", 0, 100, 100, "%")),
    ],
    run(img, p) {
      const [cr, cg, cb] = hexToRgb(p.tint);
      const t = p.tinted ? p.intensity / 100 : 0;
      const duo = (c: number, y: number) => (y < 128 ? (c * y) / 128 : c + ((255 - c) * (y - 128)) / 127);
      return colorMap(img, (r, g, b, o) => {
        const y = clamp((r * p.red + g * p.green + b * p.blue) / 100, 0, 255);
        o[0] = y + (duo(cr, y) - y) * t;
        o[1] = y + (duo(cg, y) - y) * t;
        o[2] = y + (duo(cb, y) - y) * t;
      });
    },
  },
  {
    id: "highlights-shadows",
    label: "Highlights and shadows",
    params: [range("highlights", "Highlights", -200, 200, 0), range("shadows", "Shadows", -200, 200, 0)],
    run(img, p) {
      const { width: w, height: h, data: d } = img;
      const mask = gaussPlane(lumaPlane(img), w, h, Math.max(w, h) / 150);
      const s = p.shadows / 100;
      const hl = p.highlights / 100;
      for (let i = 0, j = 0; j < mask.length; i += 4, j++) {
        const m = mask[j] / 255;
        const ws = s * (1 - m) ** 2;
        const wh = hl * m * m;
        const up = Math.min(1, Math.max(0, ws) * 0.8 + Math.max(0, -wh) * 0.6);
        const down = Math.min(1, Math.max(0, wh) * 0.6 + Math.max(0, -ws) * 0.8);
        for (let c = 0; c < 3; c++) d[i + c] = d[i + c] + (255 - d[i + c]) * up - d[i + c] * down;
      }
      return img;
    },
  },
  {
    id: "exposure",
    label: "Exposure",
    params: [range("exposure", "Exposure", -5, 5, 0, "EV", 0.01), range("offset", "Offset", -0.5, 0.5, 0, "", 0.001), range("gamma", "Gamma", 0.1, 3, 1, "", 0.01)],
    run(img, p) {
      const k = 2 ** p.exposure;
      const lut = lutFrom((v) => {
        const lin = clamp(srgbToLinear(v) * k + p.offset, 0, 1);
        return linearToSrgb(lin ** (1 / p.gamma));
      });
      return applyLuts(img, lut, lut, lut);
    },
  },
  {
    id: "curves",
    label: "Curves",
    keys: ["Ctrl+M"],
    params: [{ kind: "curves", key: "curves", label: "Curves" }],
    run(img, p) {
      const c = p.curves as CurveSet;
      const all = curveLut(c.rgb);
      const r = curveLut(c.r);
      const g = curveLut(c.g);
      const b = curveLut(c.b);
      const chain = (ch: Uint8ClampedArray) => lutFrom((v) => all[ch[v]]);
      return applyLuts(img, chain(r), chain(g), chain(b));
    },
  },
  {
    id: "levels",
    label: "Levels",
    keys: ["Ctrl+L"],
    params: [{ kind: "levels", key: "levels", label: "Levels" }],
    run(img, p) {
      const l = p.levels as LevelsSet;
      const all = lutOf(l.rgb);
      const chain = (ch: Uint8ClampedArray) => lutFrom((v) => all[ch[v]]);
      return applyLuts(img, chain(lutOf(l.r)), chain(lutOf(l.g)), chain(lutOf(l.b)));
    },
  },
  {
    id: "threshold",
    label: "Threshold",
    params: [range("level", "Level", 0, 255, 128)],
    run: (img, p) =>
      colorMap(img, (r, g, b, o) => {
        o[0] = o[1] = o[2] = luma(r, g, b) >= p.level ? 255 : 0;
      }),
  },
  {
    id: "alpha-threshold",
    label: "Threshold Alpha",
    params: [range("level", "Threshold", 0, 255, 128)],
    run(img, p) {
      const d = img.data;
      for (let i = 3; i < d.length; i += 4) d[i] = d[i] >= p.level ? 255 : 0;
      return img;
    },
  },
  {
    id: "posterize",
    label: "Posterize",
    params: [range("levels", "Levels", 2, 32, 6)],
    run(img, p) {
      const n = p.levels - 1;
      const lut = lutFrom((v) => (Math.round((v / 255) * n) / n) * 255);
      return applyLuts(img, lut, lut, lut);
    },
  },
  {
    id: "desaturate",
    label: "Desaturate",
    keys: ["Ctrl+Shift+U"],
    params: [],
    run: (img) =>
      colorMap(img, (r, g, b, o) => {
        o[0] = o[1] = o[2] = luma(r, g, b);
      }),
  },
  {
    id: "invert",
    label: "Invert",
    keys: ["Ctrl+Shift+I"],
    params: [],
    run(img) {
      const lut = lutFrom((v) => 255 - v);
      return applyLuts(img, lut, lut, lut);
    },
  },
  {
    id: "solarize",
    label: "Solarize",
    params: [range("threshold", "Threshold", 0, 255, 128)],
    run(img, p) {
      const lut = lutFrom((v) => (v > p.threshold ? 255 - v : v));
      return applyLuts(img, lut, lut, lut);
    },
  },
];

