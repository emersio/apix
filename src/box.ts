import type { Quad } from "./transform";

export interface Box {
  cx: number;
  cy: number;
  w: number;
  h: number;
  rot: number;
}

export const SIGNS: [number, number][] = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
export const EDGES: [number, number][] = [[0, -1], [1, 0], [0, 1], [-1, 0]];

export const rotate = (x: number, y: number, a: number): [number, number] => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];

export function corners(b: Box): Quad {
  return SIGNS.map(([su, sv]) => {
    const [dx, dy] = rotate((su * b.w) / 2, (sv * b.h) / 2, b.rot);
    return [b.cx + dx, b.cy + dy];
  }) as Quad;
}

export function resizeBox(b: Box, su: number, sv: number, x: number, y: number, fixed: boolean): Box {
  const [ax, ay] = rotate((-su * b.w) / 2, (-sv * b.h) / 2, b.rot);
  const [lx, ly] = rotate(x - b.cx - ax, y - b.cy - ay, -b.rot);
  let w = su ? lx * su : b.w;
  let h = sv ? ly * sv : b.h;
  if (fixed && su && sv) {
    const f = Math.max(Math.abs(w / b.w), Math.abs(h / b.h));
    w = Math.sign(w || 1) * Math.abs(b.w) * f;
    h = Math.sign(h || 1) * Math.abs(b.h) * f;
  }
  const [hx, hy] = rotate((su * w) / 2, (sv * h) / 2, b.rot);
  return { ...b, w, h, cx: b.cx + ax + hx, cy: b.cy + ay + hy };
}

export function turnBox(b: Box, x: number, y: number, angle: number): Box {
  const [dx, dy] = rotate(b.cx - x, b.cy - y, angle);
  return { ...b, cx: x + dx, cy: y + dy, rot: b.rot + angle };
}

export function alignBox(b: Box): Box {
  const quarter = b.rot / (Math.PI / 2);
  if (Math.abs(quarter - Math.round(quarter)) > 1e-6) return b;
  const xs = corners(b).map((p) => Math.round(p[0]));
  const ys = corners(b).map((p) => Math.round(p[1]));
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  const across = Math.max(1, Math.max(...xs) - x);
  const down = Math.max(1, Math.max(...ys) - y);
  const [w, h] = Math.round(quarter) % 2 ? [down, across] : [across, down];
  return { cx: x + across / 2, cy: y + down / 2, w: w * Math.sign(b.w || 1), h: h * Math.sign(b.h || 1), rot: b.rot };
}

export function inscribedScale(width: number, height: number, w: number, h: number, angle: number) {
  const c = Math.abs(Math.cos(angle));
  const s = Math.abs(Math.sin(angle));
  return Math.min(width / (w * c + h * s), height / (w * s + h * c));
}
