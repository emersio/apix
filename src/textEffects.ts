export type BendType = "arc" | "circle" | "half";

export interface Bend {
  on: boolean;
  type: BendType;
  amount: number;
  spread: boolean;
  flip: boolean;
}

export interface Warp {
  on: boolean;
  mode: "upper" | "middle" | "lower";
  shape: "circular" | "angular";
  edge: number;
  center: number;
  dx: number;
  dy: number;
}

export const newBend = (): Bend => ({ on: false, type: "arc", amount: 50, spread: false, flip: false });
export const newWarp = (): Warp => ({ on: false, mode: "upper", shape: "circular", edge: 0, center: 0, dx: 0, dy: 0 });

const BASELINE = 0.78;
const SMALLEST = 0.05;

export const ringRadius = (w: number, lineHeight: number, i: number, flip = false) => Math.max(lineHeight * 0.4, w / 2 - lineHeight * (i + (flip ? 1 - BASELINE : BASELINE)));

export const ringWidth = (type: "circle" | "half", w: number, lineHeight: number, i: number) => ringRadius(w, lineHeight, i) * Math.PI * (type === "circle" ? 2 : 1);

export function ringAngles(widths: number[], radius: number, type: "circle" | "half", spread: boolean): number[] {
  const n = widths.length;
  if (spread) {
    const step = (Math.PI * (type === "circle" ? 2 : 1)) / n;
    return widths.map((_, i) => (i - (n - 1) / 2) * step);
  }
  let at = -widths.reduce((s, v) => s + v, 0) / 2;
  return widths.map((width) => {
    const middle = (at + width / 2) / radius;
    at += width;
    return middle;
  });
}

export function warpScale(w: Warp, t: number) {
  const peak = Math.min(0.98, Math.max(0.02, 0.5 + w.dx / 200));
  const rise = Math.min(1, Math.max(0, t < peak ? t / peak : (1 - t) / (1 - peak)));
  const k = w.shape === "circular" ? Math.sin((rise * Math.PI) / 2) : rise;
  return Math.max(SMALLEST, 1 + (w.edge * (1 - k) + w.center * k) / 100);
}

export const warpGrowth = (w: Warp) => (w.on ? Math.max(SMALLEST, 1 + Math.max(w.edge, w.center) / 100) : 1);

export const warpAnchor = (w: Warp) => Math.min(1, Math.max(0, { upper: 0, middle: 0.5, lower: 1 }[w.mode] + w.dy / 200));

export function polarOffset(dx: number, dy: number) {
  return { distance: Math.hypot(dx, dy), direction: ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360 };
}

export const offsetOf = (distance: number, direction: number) => {
  const a = (direction * Math.PI) / 180;
  return { dx: +(Math.cos(a) * distance).toFixed(3), dy: +(Math.sin(a) * distance).toFixed(3) };
};
