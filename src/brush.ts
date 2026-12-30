import { context, createCanvas } from "./doc";
import { hexToRgb } from "./ops/img";

export interface Brush {
  size: number;
  softness: number;
  step: number;
  angle: number;
  roundness: number;
  hardTip: boolean;
}

export type Mirror = "none" | "vertical" | "horizontal" | "four";

export interface Point {
  x: number;
  y: number;
}

const HARD_TIP_CUT = 0.3;

export const newBrush = (size: number, softness = 20, step = 20): Brush => ({ size, softness, step, angle: 0, roundness: 100, hardTip: false });

export function tipAlpha(t: number, softness: number) {
  if (t >= 1) return 0;
  const s = softness / 100;
  if (s <= 0) return 1;
  const reach = 1 / (1 + 2.83 * s ** 1.5);
  return Math.exp(-((t / reach) ** (1 / s))) * (1 - t ** 12);
}

const CURVE_STEPS = 2048;
let curve = { softness: -1, values: new Float32Array(CURVE_STEPS + 1) };

function curveAt(t: number, softness: number) {
  if (t >= 1) return 0;
  if (curve.softness !== softness) curve = { softness, values: Float32Array.from({ length: CURVE_STEPS + 1 }, (_, i) => tipAlpha(i / CURVE_STEPS, softness)) };
  return curve.values[(t * CURVE_STEPS + 0.5) | 0];
}

export function tipAt(b: Brush, dx: number, dy: number) {
  const r = b.size / 2;
  let d = Math.sqrt(dx * dx + dy * dy);
  if (b.roundness < 100) {
    const a = (b.angle * Math.PI) / 180;
    const along = dx * Math.cos(a) + dy * Math.sin(a);
    const across = dy * Math.cos(a) - dx * Math.sin(a);
    d = Math.hypot(along, (across * 100) / b.roundness);
  }
  if (b.hardTip) return tipAlpha(d / r, b.softness) >= HARD_TIP_CUT ? 1 : 0;
  if (b.softness > 0) return curveAt(d / r, b.softness);
  const edge = r - d + 0.5;
  return edge >= 1 ? 1 : edge <= 0 ? 0 : edge;
}

export function stampCanvas(b: Brush, color: string, flip = false) {
  const size = Math.ceil(b.size) + 2;
  const canvas = createCanvas(size, size);
  const img = new ImageData(size, size);
  const [r, g, bl] = hexToRgb(color);
  const tip = flip ? { ...b, angle: -b.angle } : b;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      img.data[i] = r;
      img.data[i + 1] = g;
      img.data[i + 2] = bl;
      img.data[i + 3] = tipAt(tip, x + 0.5 - size / 2, y + 0.5 - size / 2) * 255;
    }
  }
  context(canvas).putImageData(img, 0, 0);
  return canvas;
}

export const stepOf = (b: Brush) => Math.max(1, (b.size * b.step) / 100);

export function dabsBetween(from: Point, to: Point, step: number, travelled: number) {
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  const points: Point[] = [];
  let at = step - travelled;
  for (; at <= length + 1e-6; at += step) points.push({ x: from.x + ((to.x - from.x) * at) / length, y: from.y + ((to.y - from.y) * at) / length });
  return { points, travelled: length - (at - step) };
}

export function mirrored(p: Point, mirror: Mirror, width: number, height: number): (Point & { flip: boolean })[] {
  const out = [{ ...p, flip: false }];
  if (mirror === "vertical" || mirror === "four") out.push({ x: width - p.x, y: p.y, flip: true });
  if (mirror === "horizontal" || mirror === "four") out.push({ x: p.x, y: height - p.y, flip: true });
  if (mirror === "four") out.push({ x: width - p.x, y: height - p.y, flip: false });
  return out;
}

export const scattered = (p: Point, size: number, rnd: () => number): Point => ({ x: p.x + (rnd() - 0.5) * size, y: p.y + (rnd() - 0.5) * size });
