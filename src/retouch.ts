import type { Rect } from "./geometry";
import { cloneImg, mulberry32, sample, type Img } from "./ops/img";
import { particleMask, type Particle } from "./particles";

export function falloff(d: number, r: number, hardness: number) {
  if (d >= r) return 0;
  const t = d / r;
  if (t <= hardness) return 1;
  const u = (t - hardness) / (1 - hardness);
  return (1 - u * u) * (1 - u * u);
}

function solveLaplace(channels: Float32Array[], unknown: Uint8Array, w: number, h: number, b: Rect) {
  const n = Math.max(b.w, b.h);
  const omega = 2 / (1 + Math.PI / Math.max(n, 2));
  const iterations = Math.max(60, n * 3);
  const x0 = Math.max(b.x, 1), y0 = Math.max(b.y, 1);
  const x1 = Math.min(b.x + b.w, w - 1), y1 = Math.min(b.y + b.h, h - 1);
  const cells: number[] = [];
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (unknown[y * w + x]) cells.push(y * w + x);
  for (const ch of channels) {
    let sum = 0;
    let count = 0;
    for (const i of cells) {
      for (const j of [i - 1, i + 1, i - w, i + w]) {
        if (!unknown[j]) {
          sum += ch[j];
          count++;
        }
      }
    }
    const start = count ? sum / count : 0;
    for (const i of cells) ch[i] = start;
    for (let it = 0; it < iterations; it++) {
      for (const i of cells) {
        const avg = (ch[i - 1] + ch[i + 1] + ch[i - w] + ch[i + w]) / 4;
        ch[i] += omega * (avg - ch[i]);
      }
    }
  }
}

function channelsOf(img: Img) {
  const n = img.width * img.height;
  const chs = [0, 1, 2, 3].map(() => new Float32Array(n));
  for (let i = 0; i < n; i++) for (let c = 0; c < 4; c++) chs[c][i] = img.data[i * 4 + c];
  return chs;
}

function blendBack(img: Img, chs: Float32Array[], mask: Uint8Array) {
  for (let i = 0; i < mask.length; i++) {
    const m = mask[i] / 255;
    if (!m) continue;
    for (let c = 0; c < 4; c++) img.data[i * 4 + c] = img.data[i * 4 + c] + (chs[c][i] - img.data[i * 4 + c]) * m;
  }
}

export function healSoft(img: Img, mask: Uint8Array, bounds: Rect) {
  const chs = channelsOf(img);
  solveLaplace(chs, mask, img.width, img.height, bounds);
  blendBack(img, chs, mask);
}

function candidates(b: Rect) {
  const s = Math.max(b.w, b.h);
  const out: { dx: number; dy: number }[] = [];
  for (const k of [1.2, 2]) {
    for (let a = 0; a < 8; a++) {
      const t = (a * Math.PI) / 4;
      out.push({ dx: Math.round(Math.cos(t) * s * k), dy: Math.round(Math.sin(t) * s * k) });
    }
  }
  return out;
}

export function bestHealOffset(img: Img, mask: Uint8Array, b: Rect) {
  const { width: w, height: h, data: d } = img;
  const ring: number[] = [];
  for (let y = Math.max(b.y, 1); y < Math.min(b.y + b.h, h - 1); y++) {
    for (let x = Math.max(b.x, 1); x < Math.min(b.x + b.w, w - 1); x++) {
      const i = y * w + x;
      if (!mask[i] && (mask[i - 1] || mask[i + 1] || mask[i - w] || mask[i + w])) ring.push(i);
    }
  }
  let best: { dx: number; dy: number } | null = null;
  let bestScore = Infinity;
  for (const o of candidates(b)) {
    if (b.x + o.dx < 0 || b.y + o.dy < 0 || b.x + b.w + o.dx > w || b.y + b.h + o.dy > h) continue;
    let score = 0;
    for (const i of ring) {
      const j = i + o.dy * w + o.dx;
      if (mask[j]) score += 1e6;
      for (let c = 0; c < 3; c++) score += (d[i * 4 + c] - d[j * 4 + c]) ** 2;
    }
    if (score < bestScore) [bestScore, best] = [score, o];
  }
  return best;
}

export function healPoisson(img: Img, mask: Uint8Array, bounds: Rect, offset: { dx: number; dy: number }) {
  const { width: w, height: h } = img;
  const shift = offset.dy * w + offset.dx;
  const chs = channelsOf(img);
  const diff = chs.map((ch) => {
    const out = new Float32Array(ch.length);
    for (let y = bounds.y; y < bounds.y + bounds.h; y++) {
      for (let x = bounds.x; x < bounds.x + bounds.w; x++) {
        if (x < 0 || y < 0 || x >= w || y >= h) continue;
        const i = y * w + x;
        out[i] = ch[i] - ch[i + shift];
      }
    }
    return out;
  });
  const grown = { x: bounds.x - 1, y: bounds.y - 1, w: bounds.w + 2, h: bounds.h + 2 };
  solveLaplace(diff, mask, w, h, grown);
  for (let c = 0; c < 4; c++) {
    for (let i = 0; i < mask.length; i++) if (mask[i]) chs[c][i] = chs[c][i + shift] + diff[c][i];
  }
  blendBack(img, chs, mask);
}

export type LiquifyMethod = "push" | "grow" | "shrink" | "twirl-right" | "twirl-left" | "restore";

export interface Field {
  dx: Float32Array;
  dy: Float32Array;
  w: number;
  h: number;
}

export const newField = (w: number, h: number): Field => ({ dx: new Float32Array(w * h), dy: new Float32Array(w * h), w, h });

function subField(f: Field, r: Rect): Field & { ox: number; oy: number } {
  const x0 = Math.max(0, r.x), y0 = Math.max(0, r.y);
  const w = Math.max(1, Math.min(f.w, r.x + r.w) - x0), h = Math.max(1, Math.min(f.h, r.y + r.h) - y0);
  const out = { dx: new Float32Array(w * h), dy: new Float32Array(w * h), w, h, ox: x0, oy: y0 };
  for (let y = 0; y < h; y++) {
    const from = (y0 + y) * f.w + x0;
    out.dx.set(f.dx.subarray(from, from + w), y * w);
    out.dy.set(f.dy.subarray(from, from + w), y * w);
  }
  return out;
}

function fieldAt(f: Field & { ox?: number; oy?: number }, x: number, y: number): [number, number] {
  x = Math.min(f.w - 1, Math.max(0, x - (f.ox ?? 0)));
  y = Math.min(f.h - 1, Math.max(0, y - (f.oy ?? 0)));
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const x1 = Math.min(x0 + 1, f.w - 1), y1 = Math.min(y0 + 1, f.h - 1);
  const tx = x - x0, ty = y - y0;
  const get = (a: Float32Array) =>
    (a[y0 * f.w + x0] * (1 - tx) + a[y0 * f.w + x1] * tx) * (1 - ty) + (a[y1 * f.w + x0] * (1 - tx) + a[y1 * f.w + x1] * tx) * ty;
  return [get(f.dx), get(f.dy)];
}

export function liquifyDab(f: Field, method: LiquifyMethod, cx: number, cy: number, r: number, strength: number, mx: number, my: number): Rect {
  const x0 = Math.max(0, Math.floor(cx - r)), y0 = Math.max(0, Math.floor(cy - r));
  const x1 = Math.min(f.w, Math.ceil(cx + r)), y1 = Math.min(f.h, Math.ceil(cy + r));
  const reach = Math.ceil((method === "push" ? Math.hypot(mx, my) : r * 0.12) * strength) + 2;
  const old = method === "restore" ? f : subField(f, { x: x0 - reach, y: y0 - reach, w: x1 - x0 + reach * 2, h: y1 - y0 + reach * 2 });
  const turn = 0.12 * (method === "twirl-left" ? -1 : 1);
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const px = x + 0.5 - cx, py = y + 0.5 - cy;
      const d2 = (px * px + py * py) / (r * r);
      if (d2 >= 1) continue;
      const wgt = (1 - d2) * (1 - d2) * strength;
      const i = y * f.w + x;
      if (method === "restore") {
        f.dx[i] *= 1 - 0.3 * wgt;
        f.dy[i] *= 1 - 0.3 * wgt;
        continue;
      }
      let ox: number, oy: number;
      if (method === "push") {
        ox = -wgt * mx;
        oy = -wgt * my;
      } else if (method === "grow" || method === "shrink") {
        const k = 0.08 * wgt * (method === "grow" ? -1 : 1);
        ox = k * px;
        oy = k * py;
      } else {
        const a = turn * wgt;
        ox = px * Math.cos(a) - py * Math.sin(a) - px;
        oy = px * Math.sin(a) + py * Math.cos(a) - py;
      }
      const [sx, sy] = fieldAt(old, x + ox, y + oy);
      f.dx[i] = sx + ox;
      f.dy[i] = sy + oy;
    }
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

export function warpRegion(orig: Img, f: Field, rect: Rect, out: Uint8ClampedArray) {
  const px = [0, 0, 0, 0];
  for (let y = rect.y; y < rect.y + rect.h; y++) {
    for (let x = rect.x; x < rect.x + rect.w; x++) {
      const i = y * f.w + x;
      sample(orig, x + f.dx[i], y + f.dy[i], px);
      out.set(px, i * 4);
    }
  }
}

export interface DisperseOptions {
  angle: number;
  distance: number;
  size: number;
  amount: number;
  shape: Particle;
  spread: number;
  shrink: boolean;
  hollow: boolean;
}

const FAN = (50 * Math.PI) / 180;

export function disperse(img: Img, mask: Uint8Array, o: DisperseOptions): Img {
  const { width: w, height: h, data: d } = img;
  const out = cloneImg(img);
  const od = out.data;
  const rnd = mulberry32(17);
  const a = (o.angle * Math.PI) / 180;
  const ux = Math.cos(a), uy = Math.sin(a);
  const s = Math.max(1, Math.round(o.size));
  const cells: { x: number; y: number; along: number; across: number }[] = [];
  for (let y = 0; y < h; y += s) {
    for (let x = 0; x < w; x += s) {
      let any = false;
      for (let py = y; py < Math.min(y + s, h) && !any; py++) for (let px = x; px < Math.min(x + s, w); px++) if (mask[py * w + px]) any = true;
      if (any) cells.push({ x, y, along: x * ux + y * uy, across: y * ux - x * uy });
    }
  }
  let [near, far, left, right] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const c of cells) {
    near = Math.min(near, c.along);
    far = Math.max(far, c.along);
    left = Math.min(left, c.across);
    right = Math.max(right, c.across);
  }
  const pieces: { x: number; y: number; cx: number; cy: number; size: number; alpha: number }[] = [];
  for (const c of cells) {
    if (rnd() * 100 >= o.amount) continue;
    const front = far > near ? (c.along - near) / (far - near) : 1;
    const t = rnd() ** 0.8 * (0.35 + 0.65 * front);
    const side = c.across - (left + right) / 2;
    const turn = o.spread > 0 ? (o.spread / 100) * FAN * ((right > left ? (2 * side) / (right - left) : 0) + (rnd() - 0.5) * 0.6) : 0;
    const drift = (rnd() - 0.5) * s * 4 + (o.spread < 0 ? (side * o.spread * t) / 100 : 0);
    const forward = Math.cos(turn) * t * o.distance;
    const sideways = Math.sin(turn) * t * o.distance + drift;
    const size = o.shrink ? Math.max(1, Math.round(s * (1 - 0.75 * t))) : s;
    pieces.push({ x: c.x, y: c.y, cx: c.x + s / 2 + ux * forward - uy * sideways, cy: c.y + s / 2 + uy * forward + ux * sideways, size, alpha: 1 - 0.7 * t });
    for (let y = c.y; y < Math.min(c.y + s, h); y++) {
      for (let x = c.x; x < Math.min(c.x + s, w); x++) {
        const i = y * w + x;
        od[i * 4 + 3] = od[i * 4 + 3] * (1 - mask[i] / 255);
      }
    }
  }
  const stamps = new Map<number, Uint8Array>();
  for (const p of pieces) {
    const stamp = stamps.get(p.size) ?? particleMask(o.shape, p.size, o.hollow);
    stamps.set(p.size, stamp);
    const left = Math.round(p.cx - p.size / 2);
    const top = Math.round(p.cy - p.size / 2);
    for (let y = 0; y < p.size; y++) {
      for (let x = 0; x < p.size; x++) {
        const tx = left + x, ty = top + y;
        const sx = p.x + Math.floor((x * s) / p.size), sy = p.y + Math.floor((y * s) / p.size);
        if (tx < 0 || ty < 0 || tx >= w || ty >= h || sx >= w || sy >= h) continue;
        const i = sy * w + sx;
        const j = ty * w + tx;
        const sa = (d[i * 4 + 3] / 255) * (mask[i] / 255) * (stamp[y * p.size + x] / 255) * p.alpha;
        if (!sa) continue;
        const da = od[j * 4 + 3] / 255;
        const oa = sa + da * (1 - sa);
        for (let c = 0; c < 3; c++) od[j * 4 + c] = (d[i * 4 + c] * sa + od[j * 4 + c] * da * (1 - sa)) / oa;
        od[j * 4 + 3] = oa * 255;
      }
    }
  }
  return out;
}
