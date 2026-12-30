export const MAX_SIDE = 8192;

export const clampSide = (v: number) => Math.min(MAX_SIDE, Math.max(1, Math.round(v) || 1));

export const canvasSizeOf = (w: number, h: number, width: number, height: number, relative: boolean) =>
  relative ? { width: clampSide(w + width), height: clampSide(h + height) } : { width: clampSide(width), height: clampSide(height) };
