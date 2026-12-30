import { hexToRgb } from "./ops/img";

export function parseHex(text: string): string | null {
  const hex = text.trim().replace(/^#/, "").toLowerCase();
  if (/^[0-9a-f]{3}$/.test(hex)) return `#${[...hex].map((c) => c + c).join("")}`;
  return /^[0-9a-f]{6}$/.test(hex) ? `#${hex}` : null;
}

export const hexOf = (r: number, g: number, b: number) => `#${[r, g, b].map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, "0")).join("")}`;

export function rgbToHsv(r: number, g: number, b: number): [number, number, number] {
  const max = Math.max(r, g, b);
  const range = max - Math.min(r, g, b);
  let h = 0;
  if (range) h = max === r ? ((g - b) / range + 6) % 6 : max === g ? (b - r) / range + 2 : (r - g) / range + 4;
  return [h * 60, max ? range / max : 0, max / 255];
}

export function hsvToRgb(h: number, s: number, v: number): [number, number, number] {
  const channel = (n: number) => {
    const k = (n + h / 60) % 6;
    return (v - v * s * Math.max(0, Math.min(k, 4 - k, 1))) * 255;
  };
  return [channel(5), channel(3), channel(1)];
}

export const hsvOf = (hex: string) => rgbToHsv(...hexToRgb(hex));

const turned = (hex: string, degrees: number[]) => {
  const [h, s, v] = hsvOf(hex);
  return degrees.map((d) => hexOf(...hsvToRgb((h + d + 360) % 360, s, v)));
};

export const triadic = (hex: string) => turned(hex, [0, 120, 240]);
export const tetradic = (hex: string) => turned(hex, [0, 90, 180, 270]);
export const complement = (hex: string) => turned(hex, [0, 180]);
export const analogous = (hex: string) => turned(hex, [-30, 0, 30]);

export function shades(hex: string) {
  const [h, s, v] = hsvOf(hex);
  return [0.3, 0.15, 0, -0.15, -0.3].map((d) => hexOf(...hsvToRgb(h, Math.min(1, Math.max(0, s - Math.max(0, d))), Math.min(1, Math.max(0, v + d)))));
}
