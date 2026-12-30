import type { Box } from "./box";
import type { Layer } from "./doc";

export interface Origin {
  canvas: HTMLCanvasElement;
  mask: HTMLCanvasElement | null;
  box: Box;
}

const origins = new WeakMap<HTMLCanvasElement, Origin>();

export function remember(canvas: HTMLCanvasElement, mask: HTMLCanvasElement | null, origin: Origin) {
  origins.set(canvas, origin);
  if (mask) origins.set(mask, origin);
}

export function originOf(canvas: HTMLCanvasElement, mask: HTMLCanvasElement | null) {
  const origin = origins.get(canvas);
  if (!origin || !!origin.mask !== !!mask) return null;
  return !mask || origins.get(mask) === origin ? origin : null;
}

export function forget(canvas: HTMLCanvasElement) {
  origins.delete(canvas);
}

export function carry(from: Layer, to: { canvas: HTMLCanvasElement; mask: HTMLCanvasElement | null }, change: (box: Box) => Box) {
  const origin = originOf(from.canvas, from.mask);
  if (origin) remember(to.canvas, to.mask, { ...origin, box: change(origin.box) });
}
