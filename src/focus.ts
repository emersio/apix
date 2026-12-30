export type FocusMode = "symmetric" | "radial" | "linear" | "none";

export interface FocusShape {
  cx: number;
  cy: number;
  angle: number;
  inner: number;
  outer: number;
}

const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

export function focusAt(mode: FocusMode, f: FocusShape, x: number, y: number) {
  if (mode === "none") return 0;
  const [dx, dy] = [x - f.cx, y - f.cy];
  const along = dx * Math.cos(f.angle) + dy * Math.sin(f.angle);
  const away = mode === "radial" ? Math.hypot(dx, dy) : mode === "symmetric" ? Math.abs(along) : along;
  return 1 - smooth((away - f.inner) / Math.max(1, f.outer - f.inner));
}
