import type { Rect } from "./geometry";

export interface Guide {
  axis: "x" | "y";
  at: number;
  from: number;
  to: number;
  canvas: boolean;
}

interface Stop {
  at: number;
  from: number;
  to: number;
  canvas: boolean;
}

function along(axis: "x" | "y", start: number, size: number, crossStart: number, crossSize: number, stops: Stop[], reach: number) {
  const lines = [start, start + size / 2, start + size];
  let best = Infinity;
  for (const stop of stops) for (const line of lines) if (Math.abs(stop.at - line) < Math.abs(best)) best = stop.at - line;
  const shift = Math.abs(best) <= reach ? best : 0;
  const found = new Map<number, Guide>();
  for (const stop of stops) {
    if (!lines.some((line) => Math.abs(line + shift - stop.at) < 0.01)) continue;
    const known = found.get(stop.at);
    if (known?.canvas) continue;
    const from = stop.canvas ? stop.from : Math.min(stop.from, crossStart, known?.from ?? Infinity);
    const to = stop.canvas ? stop.to : Math.max(stop.to, crossStart + crossSize, known?.to ?? -Infinity);
    found.set(stop.at, { axis, at: stop.at, from, to, canvas: stop.canvas });
  }
  return { shift, guides: [...found.values()] };
}

export function snapMove(r: Rect, others: Rect[], doc: { w: number; h: number }, reach: number) {
  const canvas = (size: number, cross: number): Stop[] => [0, size / 2, size].map((at) => ({ at, from: 0, to: cross, canvas: true }));
  const layers = (pickAxis: (o: Rect) => [number, number, number, number]): Stop[] =>
    others.flatMap((o) => {
      const [start, size, from, length] = pickAxis(o);
      return [start, start + size / 2, start + size].map((at) => ({ at, from, to: from + length, canvas: false }));
    });
  const x = along("x", r.x, r.w, r.y, r.h, [...canvas(doc.w, doc.h), ...layers((o) => [o.x, o.w, o.y, o.h])], reach);
  const y = along("y", r.y, r.h, r.x, r.w, [...canvas(doc.h, doc.w), ...layers((o) => [o.y, o.h, o.x, o.w])], reach);
  return { dx: x.shift, dy: y.shift, guides: [...x.guides, ...y.guides] };
}
