import type { Img } from "./ops/img";

export interface Spot {
  x: number;
  y: number;
}

const FAINT = 0.03;
const NEIGHBORS = [-1, 0, 1].flatMap((dy) => [-1, 0, 1].filter((dx) => dx || dy).map((dx) => ({ dx, dy, length: Math.hypot(dx, dy) })));

function edges(img: Img, x0: number, y0: number, w: number, h: number) {
  const out = new Float32Array(w * h);
  const at = (x: number, y: number, c: number) => {
    const i = (Math.min(img.height - 1, Math.max(0, y)) * img.width + Math.min(img.width - 1, Math.max(0, x))) * 4;
    return c === 3 ? img.data[i + 3] : (img.data[i + c] * img.data[i + 3]) / 255;
  };
  let peak = FAINT;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const px = x0 + x;
      const py = y0 + y;
      let most = 0;
      for (let c = 0; c < 4; c++) {
        const tl = at(px - 1, py - 1, c), tr = at(px + 1, py - 1, c), bl = at(px - 1, py + 1, c), br = at(px + 1, py + 1, c);
        const gx = tr + 2 * at(px + 1, py, c) + br - tl - 2 * at(px - 1, py, c) - bl;
        const gy = bl + 2 * at(px, py + 1, c) + br - tl - 2 * at(px, py - 1, c) - tr;
        most = Math.max(most, Math.hypot(gx, gy) / 1020);
      }
      out[y * w + x] = most;
      if (most > peak) peak = most;
    }
  }
  for (let i = 0; i < out.length; i++) out[i] = out[i] < FAINT ? 0 : out[i] / peak;
  return out;
}

function nearestEdge(map: Float32Array, w: number, h: number, x: number, y: number, reach: number) {
  let best = 0.2;
  let found = -1;
  for (let py = Math.max(0, Math.floor(y - reach)); py <= Math.min(h - 1, y + reach); py++) {
    for (let px = Math.max(0, Math.floor(x - reach)); px <= Math.min(w - 1, x + reach); px++) {
      const d = Math.hypot(px + 0.5 - x, py + 0.5 - y);
      if (d > reach) continue;
      const score = map[py * w + px] * (1 - d / (reach + 1));
      if (score > best) {
        best = score;
        found = py * w + px;
      }
    }
  }
  return found;
}

function cheapest(map: Float32Array, w: number, h: number, from: number, to: number) {
  const cost = new Float32Array(w * h).fill(Infinity);
  const came = new Int32Array(w * h).fill(-1);
  const heap: [number, number][] = [[0, from]];
  cost[from] = 0;
  const swap = (a: number, b: number) => ([heap[a], heap[b]] = [heap[b], heap[a]]);
  while (heap.length) {
    const [c, i] = heap[0];
    const last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      for (let k = 0; ; ) {
        let least = k;
        for (const child of [2 * k + 1, 2 * k + 2]) if (child < heap.length && heap[child][0] < heap[least][0]) least = child;
        if (least === k) break;
        swap(k, least);
        k = least;
      }
    }
    if (i === to) break;
    if (c > cost[i]) continue;
    const x = i % w;
    const y = (i - x) / w;
    for (const { dx, dy, length } of NEIGHBORS) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const n = ny * w + nx;
      const next = Math.fround(c + length * (1.02 - map[n]));
      if (next >= cost[n]) continue;
      cost[n] = next;
      came[n] = i;
      heap.push([next, n]);
      for (let k = heap.length - 1; k > 0; ) {
        const parent = (k - 1) >> 1;
        if (heap[parent][0] <= heap[k][0]) break;
        swap(k, parent);
        k = parent;
      }
    }
  }
  const path: number[] = [];
  for (let i = to; i !== -1; i = came[i]) path.push(i);
  return path.reverse();
}

export function traceEdge(img: Img, from: Spot, to: Spot, size: number): Spot[] {
  const reach = size / 2;
  const inside = (p: Spot): Spot => ({ x: Math.min(img.width - 0.01, Math.max(0, p.x)), y: Math.min(img.height - 0.01, Math.max(0, p.y)) });
  const a = inside(from);
  const b = inside(to);
  const x0 = Math.max(0, Math.floor(Math.min(a.x, b.x) - reach));
  const y0 = Math.max(0, Math.floor(Math.min(a.y, b.y) - reach));
  const w = Math.min(img.width, Math.ceil(Math.max(a.x, b.x) + reach) + 1) - x0;
  const h = Math.min(img.height, Math.ceil(Math.max(a.y, b.y) + reach) + 1) - y0;
  const map = edges(img, x0, y0, w, h);
  const cell = (p: Spot) => (Math.floor(p.y) - y0) * w + Math.floor(p.x) - x0;
  const found = nearestEdge(map, w, h, b.x - x0, b.y - y0, reach);
  const spot = (i: number): Spot => ({ x: x0 + (i % w) + 0.5, y: y0 + Math.floor(i / w) + 0.5 });
  const path = cheapest(map, w, h, cell(a), found < 0 ? cell(b) : found).map(spot);
  return [from, ...path.slice(1, -1), found < 0 ? to : spot(found)];
}
