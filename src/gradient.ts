import { hexOf } from "./color";
import { hexToRgb } from "./ops/img";

export interface GradientStop {
  at: number;
  color: string;
  opacity: number;
}

export interface GradientFill {
  kind: "linear" | "radial";
  direction: number;
  stops: GradientStop[];
}

export type Fill = string | GradientFill;

export const rgbaOf = (s: GradientStop) => `rgba(${hexToRgb(s.color).join(",")},${s.opacity})`;

export function sampleGradient(stops: GradientStop[], at: number): GradientStop {
  const next = stops.findIndex((s) => s.at >= at);
  if (next <= 0) return { ...stops[next < 0 ? stops.length - 1 : 0], at };
  const [a, b] = [stops[next - 1], stops[next]];
  const t = b.at === a.at ? 1 : (at - a.at) / (b.at - a.at);
  const [ca, cb] = [hexToRgb(a.color), hexToRgb(b.color)];
  const [r, g, bl] = ca.map((v, i) => v + (cb[i] - v) * t);
  return { at, color: hexOf(r, g, bl), opacity: +(a.opacity + (b.opacity - a.opacity) * t).toFixed(3) };
}

export const addStop = (stops: GradientStop[], at: number) => [...stops, sampleGradient(stops, at)].sort((a, b) => a.at - b.at);

export const removeStop = (stops: GradientStop[], index: number) => (stops.length > 2 ? stops.filter((_, i) => i !== index) : stops);

export const cssGradient = (stops: GradientStop[], angle = 90) => `linear-gradient(${angle}deg, ${stops.map((s) => `${rgbaOf(s)} ${+(s.at * 100).toFixed(1)}%`).join(", ")})`;

export const cssFill = (fill: Fill) => (typeof fill === "string" ? fill : cssGradient(fill.stops, fill.direction + 90));

export function gradientLine(direction: number, w: number, h: number): [number, number, number, number] {
  const a = (direction * Math.PI) / 180;
  const half = (Math.abs(w * Math.cos(a)) + Math.abs(h * Math.sin(a))) / 2;
  const [dx, dy] = [Math.cos(a) * half, Math.sin(a) * half];
  return [w / 2 - dx, h / 2 - dy, w / 2 + dx, h / 2 + dy];
}

export function fillStyle(ctx: CanvasRenderingContext2D, fill: Fill, w: number, h: number): string | CanvasGradient {
  if (typeof fill === "string") return fill;
  const g = fill.kind === "linear" ? ctx.createLinearGradient(...gradientLine(fill.direction, w, h)) : ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, Math.max(1, Math.hypot(w, h) / 2));
  for (const s of fill.stops) g.addColorStop(s.at, rgbaOf(s));
  return g;
}

const ramp = (...colors: string[]): GradientStop[] => colors.map((color, i) => ({ at: i / (colors.length - 1), color, opacity: 1 }));

export const PRESETS: GradientStop[][] = [
  ramp("#ffffff", "#000000"),
  ramp("#000000", "#ffffff"),
  ramp("#f2f2f2", "#6b6b6b"),
  ramp("#0b1d3a", "#2f6fb5", "#bfe3ff"),
  ramp("#1a1a1a", "#4a4a4a"),
  ramp("#ff5f6d", "#ffc371"),
  ramp("#2b1055", "#d53369", "#ffb347"),
  ramp("#ff0000", "#ffff00", "#00ff00", "#00ffff", "#0000ff", "#ff00ff", "#ff0000"),
  ramp("#0f3443", "#34e89e"),
  ramp("#fff1c1", "#f7b733", "#b8590a"),
  ramp("#ffffff", "#ff3b3b"),
  ramp("#ffffff", "#2ecc55"),
  ramp("#ffffff", "#2d5bff"),
  ramp("#134e5e", "#71b280"),
  ramp("#c9d6ff", "#7f7fd5", "#3a2f77"),
  ramp("#3a1c71", "#d76d77", "#ffaf7b"),
  ramp("#00b4db", "#003f5c"),
  ramp("#f9d9e6", "#c06c84", "#355c7d"),
  ramp("#4b2a13", "#b9814f", "#f3dcb7"),
  ramp("#8a95a3", "#f5f7fa", "#8a95a3"),
];
