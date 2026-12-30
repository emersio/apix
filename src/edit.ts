import { addLayer, changeSelection, compound, deleteLayer, maskOf, pixelEdit, pixelsOf, placementOf, replaceCanvas, type Surface } from "./commands";
import { maskValue, opaqueCanvas, paintMask } from "./masks";
import { changeVector, rendered, stateOf, transformVector } from "./vector";
import { cloneCanvas, context, createCanvas, flipCanvas, newLayer, rotateCanvas, type Layer } from "./doc";
import { fillStyle } from "./gradient";
import type { Editor } from "./editor";
import { carry } from "./origin";
import type { Rect } from "./geometry";
import type { Command } from "./history";
import { cropMask, maskCanvas } from "./selection";
import { maskBounds, strokeMask, type Axis, type Turn } from "./transform";
import type { FillChoice, StrokeChoice } from "./ui/paintDialogs";

interface Clip {
  canvas: HTMLCanvasElement;
  x: number;
  y: number;
  fresh: boolean;
}

let clipboard: Clip | null = null;
window.addEventListener("blur", () => {
  if (clipboard) clipboard.fresh = false;
});

export const hasFreshClip = () => clipboard?.fresh === true;

function target(editor: Editor, what?: string) {
  const doc = editor.doc;
  const layer = what ? editor.pixelLayer(what) : editor.layer;
  if (!doc || !layer) return null;
  const { width: w, height: h } = layer.canvas;
  const sel = doc.selection ? cropMask(doc.selection.mask, doc.width, doc.height, layer.x, layer.y, w, h) : null;
  return { doc, layer, w, h, sel };
}

export function paintStep(label: string, surface: Surface, rect: Rect, draw: (ctx: CanvasRenderingContext2D) => void): Command {
  const ctx = context(surface());
  const before = ctx.getImageData(rect.x, rect.y, rect.w, rect.h);
  ctx.save();
  draw(ctx);
  ctx.restore();
  const after = ctx.getImageData(rect.x, rect.y, rect.w, rect.h);
  ctx.putImageData(before, rect.x, rect.y);
  return pixelEdit(label, surface, rect, before, after);
}

export function tinted(mask: Uint8Array, w: number, h: number, color: string) {
  const c = maskCanvas(mask, w, h);
  const ctx = context(c);
  ctx.globalCompositeOperation = "source-in";
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, w, h);
  return c;
}

function coveredRect(editor: Editor, t: NonNullable<ReturnType<typeof target>>) {
  const r = t.sel ? maskBounds(t.sel, t.w, t.h) : { x: 0, y: 0, w: t.w, h: t.h };
  if (!r) editor.notify("The selection does not cover the active layer.");
  return r;
}

function lifted(t: NonNullable<ReturnType<typeof target>>, r: Rect) {
  const piece = createCanvas(r.w, r.h);
  const ctx = context(piece);
  ctx.drawImage(t.layer.canvas, -r.x, -r.y);
  if (t.sel) {
    ctx.globalCompositeOperation = "destination-in";
    ctx.drawImage(maskCanvas(t.sel, t.w, t.h), -r.x, -r.y);
  }
  return piece;
}

export function selectionToLayer(editor: Editor) {
  const doc = editor.doc;
  const t = target(editor);
  if (!doc?.selection || !t) return;
  const r = coveredRect(editor, t);
  if (!r) return;
  const layer = newLayer(`${t.layer.name} copy`, lifted(t, r), t.layer.x + r.x, t.layer.y + r.y);
  const label = "Selection to new layer";
  editor.exec(compound(label, [addLayer(label, doc, layer, doc.layers.indexOf(t.layer) + 1), changeSelection(label, doc, doc.selection, null)]));
}

export function copy(editor: Editor) {
  const t = target(editor);
  if (!t) return false;
  const r = coveredRect(editor, t);
  if (!r) return false;
  const piece = lifted(t, r);
  clipboard = { canvas: piece, x: t.layer.x + r.x, y: t.layer.y + r.y, fresh: true };
  const png = new Promise<Blob>((resolve, reject) => setTimeout(() => piece.toBlob((blob) => (blob ? resolve(blob) : reject()), "image/png")));
  navigator.clipboard
    .write([new ClipboardItem({ "image/png": png })])
    .catch(() => editor.notify("Copied inside Apix; the system clipboard did not accept the image."));
  return true;
}

function clearStep(editor: Editor, label: string, onMask: boolean): Command | null {
  const t = target(editor, label);
  if (!t?.sel) return null;
  const r = maskBounds(t.sel, t.w, t.h);
  if (!r) {
    editor.notify("The selection does not cover the active layer.");
    return null;
  }
  const coverage = maskCanvas(t.sel, t.w, t.h);
  if (onMask) return paintStep(label, maskOf(t.layer), r, (ctx) => paintMask(ctx, coverage, 1, 0));
  return paintStep(label, pixelsOf(t.layer), r, (ctx) => {
    ctx.globalCompositeOperation = "destination-out";
    ctx.drawImage(coverage, 0, 0);
  });
}

export function clear(editor: Editor) {
  const step = clearStep(editor, "Clear", editor.editingMask);
  if (step) editor.exec(step);
}

export function cut(editor: Editor) {
  if (!editor.pixelLayer("Cut") || !copy(editor)) return;
  const step = clearStep(editor, "Cut", false);
  if (step) editor.exec(step);
}

export function cutLayer(editor: Editor) {
  const doc = editor.doc;
  const layer = editor.layer;
  if (!doc || !layer || doc.layers.length < 2 || !copy(editor)) return;
  editor.exec(deleteLayer(doc, layer));
}

export function pasteInternal(editor: Editor) {
  const doc = editor.doc;
  if (!doc || !clipboard) return;
  const canvas = createCanvas(clipboard.canvas.width, clipboard.canvas.height);
  context(canvas).drawImage(clipboard.canvas, 0, 0);
  const layer = newLayer("Pasted", canvas, clipboard.x, clipboard.y);
  const above = doc.layers.findIndex((l) => l.id === doc.activeId) + 1;
  editor.exec(addLayer("Paste", doc, layer, above));
}

export function layerIsEmpty(layer: Layer) {
  const { data } = context(layer.canvas).getImageData(0, 0, layer.canvas.width, layer.canvas.height);
  for (let i = 3; i < data.length; i += 4) if (data[i]) return false;
  return true;
}

export function fill(editor: Editor, v: FillChoice) {
  const t = target(editor, "Fill");
  if (!t) return;
  const r = coveredRect(editor, t);
  if (!r) return;
  if (editor.editingMask) {
    const coverage = t.sel ? maskCanvas(t.sel, t.w, t.h) : opaqueCanvas(t.w, t.h);
    editor.exec(paintStep("Fill mask", maskOf(t.layer), r, (ctx) => paintMask(ctx, coverage, v.opacity / 100, maskValue(v.fill as string))));
    return;
  }
  const paint = createCanvas(t.w, t.h);
  const pc = context(paint);
  pc.fillStyle = fillStyle(pc, v.fill, t.w, t.h);
  pc.fillRect(0, 0, t.w, t.h);
  if (t.sel) {
    pc.globalCompositeOperation = "destination-in";
    pc.drawImage(maskCanvas(t.sel, t.w, t.h), 0, 0);
  }
  const draw = (ctx: CanvasRenderingContext2D) => {
    ctx.globalAlpha = v.opacity / 100;
    ctx.globalCompositeOperation = v.blend;
    ctx.drawImage(paint, 0, 0);
  };
  if (!v.preserve) return editor.exec(paintStep("Fill", pixelsOf(t.layer), r, draw));
  const mixed = cloneCanvas(t.layer.canvas);
  const mc = context(mixed);
  draw(mc);
  mc.globalAlpha = 1;
  mc.globalCompositeOperation = "destination-in";
  mc.drawImage(t.layer.canvas, 0, 0);
  editor.exec(
    paintStep("Fill", pixelsOf(t.layer), r, (ctx) => {
      ctx.clearRect(0, 0, t.w, t.h);
      ctx.drawImage(mixed, 0, 0);
    }),
  );
}

export function stroke(editor: Editor, v: StrokeChoice) {
  const t = target(editor, "Stroke");
  if (!t?.doc.selection) return;
  const { doc } = t;
  const band = strokeMask(doc.selection!.mask, doc.width, doc.height, v.width, v.position);
  const local = cropMask(band, doc.width, doc.height, t.layer.x, t.layer.y, t.w, t.h);
  const r = maskBounds(v.only ? local.map((a, i) => Math.max(a, t.sel![i])) : local, t.w, t.h);
  if (!r) {
    editor.notify("The stroke falls outside the active layer.");
    return;
  }
  const shape = tinted(local, t.w, t.h, v.color);
  editor.exec(
    paintStep("Stroke", pixelsOf(t.layer), r, (ctx) => {
      if (v.only) {
        ctx.globalCompositeOperation = "destination-out";
        ctx.drawImage(maskCanvas(t.sel!, t.w, t.h), 0, 0);
        ctx.globalCompositeOperation = "source-over";
      }
      ctx.globalAlpha = v.opacity / 100;
      ctx.drawImage(shape, 0, 0);
    }),
  );
}

export function rotateLayer(editor: Editor, turn: Turn) {
  const layer = editor.unlocked("rotate it");
  if (!layer) return;
  if (layer.vector) {
    editor.exec(changeVector("Rotate layer", layer, stateOf(layer), rendered(layer, transformVector(layer.vector, { rotate: turn === "cw" ? 90 : -90 }))));
    return;
  }
  const { width: w, height: h } = layer.canvas;
  const after = {
    canvas: rotateCanvas(layer.canvas, turn),
    mask: layer.mask && rotateCanvas(layer.mask, turn),
    x: layer.x + Math.round((w - h) / 2),
    y: layer.y + Math.round((h - w) / 2),
  };
  carry(layer, after, (b) => (turn === "cw" ? { ...b, cx: h - b.cy, cy: b.cx, rot: b.rot + Math.PI / 2 } : { ...b, cx: b.cy, cy: w - b.cx, rot: b.rot - Math.PI / 2 }));
  editor.exec(replaceCanvas("Rotate layer", layer, placementOf(layer), after));
}

export function flipLayer(editor: Editor, axis: Axis) {
  const layer = editor.unlocked("flip it");
  if (!layer) return;
  if (layer.vector) {
    const v = layer.vector;
    const flipped = transformVector({ ...v, rotation: -v.rotation } as typeof v, { flipX: axis === "h", flipY: axis === "v" });
    editor.exec(changeVector("Flip layer", layer, stateOf(layer), rendered(layer, flipped)));
    return;
  }
  const after = { canvas: flipCanvas(layer.canvas, axis), mask: layer.mask && flipCanvas(layer.mask, axis), x: layer.x, y: layer.y };
  const { width: w, height: h } = layer.canvas;
  carry(layer, after, (b) => (axis === "h" ? { ...b, cx: w - b.cx, w: -b.w, rot: -b.rot } : { ...b, cy: h - b.cy, h: -b.h, rot: -b.rot }));
  editor.exec(replaceCanvas("Flip layer", layer, placementOf(layer), after));
}

