import { alignBox, corners, type Box } from "./box";
import { placementOf, replaceCanvas } from "./commands";
import { cloneCanvas, context, createCanvas, type Layer } from "./doc";
import type { Command } from "./history";
import { originOf, remember, type Origin } from "./origin";
import { quadBounds } from "./transform";
import { changeVector, contentHeight, renderVector, stateOf, transformVector } from "./vector";

const MAX_SIDE = 16384;

export function sourceOf(layer: Layer): Origin {
  const { width: w, height: h } = layer.canvas;
  if (layer.vector) {
    const v = layer.vector;
    return { canvas: layer.canvas, mask: layer.mask, box: { cx: layer.x + w / 2, cy: layer.y + h / 2, w: v.w, h: contentHeight(v), rot: (v.rotation * Math.PI) / 180 } };
  }
  const origin = originOf(layer.canvas, layer.mask) ?? { canvas: layer.canvas, mask: layer.mask, box: { cx: w / 2, cy: h / 2, w, h, rot: 0 } };
  return { ...origin, box: { ...origin.box, cx: layer.x + origin.box.cx, cy: layer.y + origin.box.cy } };
}

function drawBoxed(ctx: CanvasRenderingContext2D, image: HTMLCanvasElement, box: Box, smooth: boolean) {
  ctx.save();
  ctx.imageSmoothingEnabled = smooth;
  ctx.imageSmoothingQuality = "high";
  ctx.translate(box.cx, box.cy);
  ctx.rotate(box.rot);
  ctx.scale(box.w / image.width, box.h / image.height);
  ctx.drawImage(image, -image.width / 2, -image.height / 2);
  ctx.restore();
}

export function liveImage(layer: Layer) {
  const from = sourceOf(layer);
  let image = from.canvas;
  if (from.mask) {
    image = cloneCanvas(image);
    const ctx = context(image);
    ctx.globalCompositeOperation = "destination-in";
    ctx.drawImage(from.mask, 0, 0);
  }
  return (ctx: CanvasRenderingContext2D, box: Box, smooth: boolean) => {
    if (!layer.vector) return drawBoxed(ctx, image, box, smooth);
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.translate(box.cx, box.cy);
    ctx.rotate(box.rot);
    ctx.scale(box.w / from.box.w, box.h / from.box.h);
    ctx.rotate(-from.box.rot);
    ctx.drawImage(image, -image.width / 2, -image.height / 2);
    ctx.restore();
  };
}

export function placed(label: string, layer: Layer, to: Box, smooth: boolean): Command | null {
  const from = sourceOf(layer);
  const target = layer.vector ? to : alignBox(to);
  const b = quadBounds(corners(target));
  if (b.w < 1 || b.h < 1 || b.w > MAX_SIDE || b.h > MAX_SIDE) return null;
  if (layer.vector) {
    const vector = transformVector(layer.vector, { sx: to.w / from.box.w, sy: to.h / from.box.h, rotate: ((to.rot - from.box.rot) * 180) / Math.PI });
    const canvas = renderVector(vector);
    return changeVector(label, layer, stateOf(layer), { vector, canvas, x: Math.round(to.cx - canvas.width / 2), y: Math.round(to.cy - canvas.height / 2) });
  }
  const box = { ...target, cx: target.cx - b.x, cy: target.cy - b.y };
  const render = (image: HTMLCanvasElement) => {
    const out = createCanvas(b.w, b.h);
    drawBoxed(context(out), image, box, smooth);
    return out;
  };
  const after = { canvas: render(from.canvas), mask: from.mask && render(from.mask), x: b.x, y: b.y };
  remember(after.canvas, after.mask, { canvas: from.canvas, mask: from.mask, box });
  return replaceCanvas(label, layer, placementOf(layer), after);
}
