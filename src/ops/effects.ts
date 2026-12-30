import { colorMap, hexToRgb, luma, type Img } from "./img";

type Recipe = (r: number, g: number, b: number, o: number[]) => void;

interface Look {
  mono?: [number, number, number];
  saturation?: number;
  warmth?: number;
  tint?: number;
  gamma?: number;
  contrast?: number;
  shadows?: [color: string, amount: number];
  lights?: [color: string, amount: number];
  fade?: number;
}

const contrast = (v: number, k: number) => (v - 127.5) * k + 127.5;

const RECIPES: Record<string, Recipe> = {
  "warm-fade": (r, g, b, o) => {
    o[0] = 24 + contrast(r, 0.85) * 0.92 + 14;
    o[1] = 18 + contrast(g, 0.85) * 0.9 + 4;
    o[2] = 20 + contrast(b, 0.85) * 0.82 - 8;
  },
  "cool-film": (r, g, b, o) => {
    const y = luma(r, g, b) / 255;
    o[0] = contrast(r, 1.08) - 12 * (1 - y) + 10 * y;
    o[1] = contrast(g, 1.08) + 4 * (1 - y);
    o[2] = contrast(b, 1.08) + 18 * (1 - y) - 8 * y;
  },
  noir: (r, g, b, o) => {
    const y = contrast(luma(r, g, b), 1.45);
    o[0] = o[1] = o[2] = y;
  },
  sepia: (r, g, b, o) => {
    o[0] = r * 0.393 + g * 0.769 + b * 0.189;
    o[1] = r * 0.349 + g * 0.686 + b * 0.168;
    o[2] = r * 0.272 + g * 0.534 + b * 0.131;
  },
  vintage: (r, g, b, o) => {
    const y = luma(r, g, b);
    const mix = (c: number) => y + (c - y) * 0.6;
    o[0] = 30 + mix(r) * 0.85 + 10;
    o[1] = 24 + mix(g) * 0.82 + 6;
    o[2] = 26 + mix(b) * 0.7;
  },
  vivid: (r, g, b, o) => {
    const y = luma(r, g, b);
    o[0] = contrast(y + (r - y) * 1.45, 1.12);
    o[1] = contrast(y + (g - y) * 1.45, 1.12);
    o[2] = contrast(y + (b - y) * 1.45, 1.12);
  },
  "cross-process": (r, g, b, o) => {
    const s = (v: number, k: number) => 255 / (1 + Math.exp(-k * (v / 255 - 0.5)));
    o[0] = s(r, 7);
    o[1] = s(g, 5) * 0.95 + 10;
    o[2] = b * 0.6 + 60;
  },
  matte: (r, g, b, o) => {
    const y = luma(r, g, b);
    const m = (c: number) => 28 + (y + (c - y) * 0.85) * 0.8;
    o[0] = m(r);
    o[1] = m(g);
    o[2] = m(b);
  },
};

function recipeOf(look: Look): Recipe {
  const { mono, saturation = 1, warmth = 0, tint = 0, gamma = 1, contrast: k = 1, fade = 0 } = look;
  const [shadow, shadowAmount] = look.shadows ?? ["#808080", 0];
  const [light, lightAmount] = look.lights ?? ["#808080", 0];
  const dark = hexToRgb(shadow);
  const bright = hexToRgb(light);
  const gains = [1 + 0.2 * warmth, 1 - 0.16 * tint, 1 - 0.2 * warmth];
  return (r, g, b, o) => {
    const y = mono ? r * mono[0] + g * mono[1] + b * mono[2] : luma(r, g, b);
    const t = Math.min(1, Math.max(0, y / 255));
    const source = [r, g, b];
    for (let c = 0; c < 3; c++) {
      const base = mono ? y : (y + (source[c] - y) * saturation) * gains[c];
      const toned = contrast(255 * (Math.max(0, base) / 255) ** (1 / gamma), k) + (dark[c] - 128) * shadowAmount * (1 - t) + (bright[c] - 128) * lightAmount * t;
      o[c] = fade + toned * (1 - fade / 255);
    }
  };
}

export const EFFECT_GROUPS: [id: string, label: string][] = [
  ["bw", "B & W"], ["friends", "Friends"], ["social", "Social"], ["retro", "Retro"], ["tuning", "Tuning"], ["portrait", "Portrait"],
  ["food", "Food"], ["urban", "Urban"], ["nature", "Nature"], ["colors", "Colors"], ["arty", "Arty"],
];

interface Effect {
  id: string;
  label: string;
  group: string;
  recipe: Recipe;
}

const kept = (group: string, ...items: [string, string][]): Effect[] => items.map(([id, label]) => ({ id, label, group, recipe: RECIPES[id] }));
const looks = (group: string, items: Record<string, Look>): Effect[] =>
  Object.entries(items).map(([label, look]) => ({ id: `${group}-${label.toLowerCase().replace(/ /g, "-")}`, label, group, recipe: recipeOf(look) }));

export const EFFECTS: Effect[] = [
  ...kept("bw", ["noir", "Noir"]),
  ...looks("bw", {
    Pencil: { mono: [0.33, 0.34, 0.33], gamma: 1.25, contrast: 0.9 },
    "Red sky": { mono: [0.9, 0.2, -0.1], contrast: 1.2 },
    Porcelain: { mono: [0.7, 0.25, 0.05], gamma: 1.2, contrast: 0.95 },
    Newsprint: { mono: [0.3, 0.59, 0.11], contrast: 0.8, fade: 34 },
  }),
  ...looks("friends", {
    Sunday: { warmth: 0.35, gamma: 1.12, saturation: 1.1 },
    Picnic: { saturation: 1.25, gamma: 1.08, lights: ["#fff0b8", 0.12] },
    Campfire: { warmth: 0.6, contrast: 1.1, shadows: ["#5a2410", 0.2] },
    "Late night": { warmth: -0.2, contrast: 1.15, shadows: ["#2a1a6a", 0.3], lights: ["#ffd0e8", 0.12] },
  }),
  ...kept("social", ["warm-fade", "Warm fade"], ["matte", "Matte"]),
  ...looks("social", {
    Blush: { saturation: 0.9, lights: ["#ffc4d4", 0.2], fade: 22 },
    Lagoon: { shadows: ["#0a4a5a", 0.35], lights: ["#ffd8a8", 0.18], contrast: 1.05 },
    Daylight: { gamma: 1.2, saturation: 1.12, warmth: -0.08 },
  }),
  ...kept("retro", ["sepia", "Sepia"], ["vintage", "Vintage"]),
  ...looks("retro", {
    Postcard: { warmth: 0.3, saturation: 0.75, fade: 30, lights: ["#ffe9a8", 0.15] },
    "Super reel": { warmth: 0.45, contrast: 1.12, saturation: 1.15, shadows: ["#3a1a30", 0.22] },
    "Old green": { tint: -0.4, saturation: 0.7, fade: 26 },
  }),
  ...looks("tuning", {
    Brighten: { gamma: 1.25 },
    Deepen: { gamma: 0.82, contrast: 1.05 },
    Crisp: { contrast: 1.22 },
    Soften: { contrast: 0.82, gamma: 1.05 },
    Warmer: { warmth: 0.35 },
    Cooler: { warmth: -0.35 },
  }),
  ...looks("portrait", {
    Gentle: { gamma: 1.14, contrast: 0.92, warmth: 0.12 },
    Peach: { warmth: 0.25, tint: 0.12, lights: ["#ffd9c4", 0.14] },
    Studio: { contrast: 1.14, saturation: 0.88 },
    Marble: { saturation: 0.45, gamma: 1.12, lights: ["#e8ecff", 0.1] },
  }),
  ...looks("food", {
    Fresh: { saturation: 1.3, gamma: 1.12, tint: -0.1 },
    Bakery: { warmth: 0.45, saturation: 1.15, lights: ["#ffe8bc", 0.12] },
    Spice: { warmth: 0.5, saturation: 1.4, contrast: 1.1 },
    Berry: { tint: 0.35, saturation: 1.3, contrast: 1.05 },
  }),
  ...kept("urban", ["cool-film", "Cool film"]),
  ...looks("urban", {
    Concrete: { saturation: 0.4, contrast: 1.18, warmth: -0.12 },
    Neon: { saturation: 1.35, contrast: 1.15, shadows: ["#3a0a6a", 0.35], lights: ["#90f0ff", 0.18] },
    Subway: { tint: -0.35, contrast: 1.12, saturation: 0.75 },
    Dusk: { gamma: 0.88, shadows: ["#10285a", 0.35], lights: ["#ffb070", 0.25] },
  }),
  ...looks("nature", {
    Forest: { tint: -0.35, saturation: 1.18, shadows: ["#0c3a20", 0.2] },
    Meadow: { gamma: 1.12, saturation: 1.28, warmth: 0.15 },
    Glacier: { warmth: -0.5, gamma: 1.1, contrast: 1.05 },
    Autumn: { warmth: 0.55, saturation: 1.25, shadows: ["#4a2408", 0.2] },
  }),
  ...kept("colors", ["vivid", "Vivid"]),
  ...looks("colors", {
    Coral: { lights: ["#ff8a70", 0.35], saturation: 1.1 },
    Violet: { shadows: ["#5a2aa0", 0.45], lights: ["#ffd8f4", 0.15] },
    Teal: { shadows: ["#007a80", 0.5], lights: ["#ffe0b0", 0.15] },
    Pastel: { saturation: 0.65, gamma: 1.35, contrast: 0.85 },
  }),
  ...kept("arty", ["cross-process", "Cross process"]),
  ...looks("arty", {
    "Two ink": { mono: [0.3, 0.59, 0.11], contrast: 1.2, shadows: ["#10208a", 0.7], lights: ["#ffd0a0", 0.5] },
    Cyanotype: { mono: [0.4, 0.5, 0.1], shadows: ["#003a8c", 0.7], lights: ["#d8f0ff", 0.25] },
    Ember: { mono: [0.4, 0.5, 0.1], contrast: 1.15, shadows: ["#6a0c10", 0.6], lights: ["#ffd040", 0.5] },
    Fever: { saturation: 1.9, contrast: 1.2, tint: 0.25 },
  }),
];

const byId = new Map(EFFECTS.map((e) => [e.id, e.recipe]));

export function applyEffect(img: Img, id: string, intensity: number): Img {
  const recipe = byId.get(id);
  if (!recipe) return img;
  const c = [0, 0, 0];
  return colorMap(img, (r, g, b, o) => {
    recipe(r, g, b, c);
    o[0] = r + (c[0] - r) * intensity;
    o[1] = g + (c[1] - g) * intensity;
    o[2] = b + (c[2] - b) * intensity;
  });
}
