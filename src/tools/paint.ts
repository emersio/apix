import { maskOf, pixelEdit, pixelsOf } from "../commands";
import { context, createCanvas, type Layer } from "../doc";
import type { Editor } from "../editor";
import { dabsBetween, mirrored, newBrush, scattered, stampCanvas, stepOf, type Brush, type Mirror, type Point } from "../brush";
import { intersect, union, unionPoint, type Rect } from "../geometry";
import { maskValue, paintMask } from "../masks";
import { mulberry32 } from "../ops/img";
import { brushKey, brushPicker } from "../ui/brushPicker";
import { checkbox, el, slider } from "../ui/controls";
import { icons } from "../ui/icons";
import { cropMask, isEmpty, maskCanvas } from "../selection";
import { brushCursor } from "./cursor";
import { choice } from "./select";
import type { Tool } from "./tool";

export interface StrokeSpec {
  id: string;
  label: string;
  key: string;
  icon: string;
  brush: Brush;
  picker?: boolean;
  op: GlobalCompositeOperation;
  maskColor: () => string;
  options?: () => HTMLElement[];
  moreOptions?: () => HTMLElement[];
  begin(ctx: CanvasRenderingContext2D, p: Point, size: number, pressure: number, layer: Layer): Rect;
  segment(ctx: CanvasRenderingContext2D, from: Point, to: Point, size: number, pressure: number): Rect;
}

interface Stroke {
  layer: Layer;
  onMask: boolean;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  scratch: HTMLCanvasElement;
  clip: { mask: HTMLCanvasElement; painted: HTMLCanvasElement } | null;
  last: Point;
  bounds: Rect;
}

function painted(s: Stroke) {
  if (!s.clip) return s.canvas;
  const { mask, painted: out } = s.clip;
  const ctx = context(out);
  ctx.globalCompositeOperation = "copy";
  ctx.drawImage(s.canvas, 0, 0);
  ctx.globalCompositeOperation = "destination-in";
  ctx.drawImage(mask, 0, 0);
  return out;
}

const spot = (p: Point, reach: number) => unionPoint(null, p.x, p.y, reach);

export function strokeTool(editor: Editor, spec: StrokeSpec): Tool {
  const { brush } = spec;
  const settings = { opacity: 100 };
  let stroke: Stroke | null = null;
  let sizeControl: { sync(): void } | null = null;

  const surface = (s: Stroke) => (s.onMask ? (s.layer.mask as HTMLCanvasElement) : s.layer.canvas);

  function composite(ctx: CanvasRenderingContext2D, s: Stroke) {
    const alpha = settings.opacity / 100;
    if (s.onMask) {
      paintMask(ctx, painted(s), alpha, maskValue(spec.maskColor()));
      return;
    }
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.globalCompositeOperation = spec.op;
    ctx.drawImage(painted(s), 0, 0);
    ctx.restore();
  }

  function refresh(s: Stroke) {
    const sc = context(s.scratch);
    sc.clearRect(0, 0, s.scratch.width, s.scratch.height);
    sc.drawImage(surface(s), 0, 0);
    composite(sc, s);
    editor.requestRender();
  }

  return {
    id: spec.id,
    label: spec.label,
    key: spec.key,
    icon: spec.icon,
    cursor: "crosshair",

    down(e) {
      const layer = editor.pixelLayer(spec.label);
      if (!layer) return;
      if (!layer.visible) {
        editor.notify("The active layer is hidden.");
        return;
      }
      const { width, height } = layer.canvas;
      const doc = editor.doc!;
      const local = doc.selection ? cropMask(doc.selection.mask, doc.width, doc.height, layer.x, layer.y, width, height) : null;
      if (local && isEmpty(local)) {
        editor.notify("The selection does not cover the active layer.");
        return;
      }
      const canvas = createCanvas(width, height);
      const ctx = context(canvas);
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.strokeStyle = ctx.fillStyle = spec.maskColor();
      const p = { x: e.x - layer.x, y: e.y - layer.y };
      const s: Stroke = {
        layer,
        onMask: editor.editingMask,
        canvas,
        ctx,
        scratch: createCanvas(width, height),
        clip: local ? { mask: maskCanvas(local, width, height), painted: createCanvas(width, height) } : null,
        last: p,
        bounds: spec.begin(ctx, p, brush.size, e.pressure ?? 1, layer),
      };
      stroke = s;
      editor.preview = s.onMask
        ? { layerId: layer.id, space: "layer", draw: (c, l) => c.drawImage(l.canvas, 0, 0), mask: s.scratch }
        : { layerId: layer.id, space: "layer", draw: (c) => c.drawImage(s.scratch, 0, 0) };
      refresh(s);
    },

    move(e) {
      if (!stroke) return;
      const p = { x: e.x - stroke.layer.x, y: e.y - stroke.layer.y };
      stroke.bounds = union(stroke.bounds, spec.segment(stroke.ctx, stroke.last, p, brush.size, e.pressure ?? 1));
      stroke.last = p;
      refresh(stroke);
    },

    up() {
      if (!stroke) return;
      const s = stroke;
      stroke = null;
      editor.preview = null;
      const target = surface(s);
      const rect = intersect(s.bounds, { x: 0, y: 0, w: target.width, h: target.height });
      if (!rect) {
        editor.requestRender();
        return;
      }
      const tctx = context(target);
      const before = tctx.getImageData(rect.x, rect.y, rect.w, rect.h);
      composite(tctx, s);
      const after = tctx.getImageData(rect.x, rect.y, rect.w, rect.h);
      editor.record(pixelEdit(`${spec.label}${s.onMask ? " on mask" : ""}`, s.onMask ? maskOf(s.layer) : pixelsOf(s.layer), rect, before, after));
    },

    overlay: (ctx) => brushCursor(ctx, editor, brush.size / 2, spec.picker ? brush : undefined),

    keydown(e) {
      if (!brushKey(e, brush, spec.picker)) return false;
      sizeControl?.sync();
      editor.requestRender();
      return true;
    },

    options() {
      const size = spec.picker ? brushPicker(brush, () => editor.requestRender()) : slider("Size", 1, 1000, () => brush.size, (v) => {
        brush.size = v;
        editor.requestRender();
      }, "px");
      sizeControl = size;
      const opacity = slider("Opacity", 1, 100, () => settings.opacity, (v) => (settings.opacity = v), "%");
      return el("div", { class: "options" }, ...(spec.options?.() ?? []), size.el, opacity.el, ...(spec.moreOptions?.() ?? []));
    },
  };
}

export const roundStroke = {
  begin(ctx: CanvasRenderingContext2D, p: Point, size: number) {
    ctx.beginPath();
    ctx.arc(p.x, p.y, size / 2, 0, Math.PI * 2);
    ctx.fill();
    return spot(p, size / 2 + 1);
  },
  segment(ctx: CanvasRenderingContext2D, from: Point, to: Point, size: number) {
    ctx.lineWidth = size;
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();
    return union(spot(from, size / 2 + 2), spot(to, size / 2 + 2));
  },
};

const MIRRORS: [Mirror, string][] = [["none", "None"], ["vertical", "Vertical"], ["horizontal", "Horizontal"], ["four", "Four way"]];

export function paintTool(editor: Editor, mode: "brush" | "eraser"): Tool {
  const brush = newBrush(40);
  const o = { flow: 100, mirror: "none" as Mirror, scatter: false, pressure: true };
  const color = () => (mode === "brush" ? editor.primary : editor.secondary);
  let stamps: [HTMLCanvasElement, HTMLCanvasElement];
  let travelled = 0;
  let rnd = mulberry32(1);
  let frame = { x: 0, y: 0, w: 0, h: 0 };

  function dab(ctx: CanvasRenderingContext2D, at: Point, pressure: number): Rect {
    const p = o.scatter ? scattered(at, brush.size, rnd) : at;
    ctx.globalAlpha = (o.flow / 100) * (o.pressure ? pressure ** 2 : 1);
    const half = stamps[0].width / 2;
    return mirrored({ x: p.x + frame.x, y: p.y + frame.y }, o.mirror, frame.w, frame.h)
      .map((m) => {
        const place = (v: number) => (brush.hardTip ? Math.round(v - half) : v - half);
        const [x, y] = [m.x - frame.x, m.y - frame.y];
        ctx.drawImage(stamps[m.flip ? 1 : 0], place(x), place(y));
        return spot({ x, y }, half + 1);
      })
      .reduce(union);
  }

  return strokeTool(editor, {
    id: mode,
    label: mode === "brush" ? "Draw" : "Eraser",
    key: mode === "brush" ? "b" : "e",
    icon: icons[mode],
    brush,
    picker: true,
    op: mode === "brush" ? "source-over" : "destination-out",
    maskColor: color,
    begin(ctx, p, _size, pressure, layer) {
      const doc = editor.doc!;
      frame = { x: layer.x, y: layer.y, w: doc.width, h: doc.height };
      stamps = [stampCanvas(brush, color()), stampCanvas(brush, color(), true)];
      travelled = 0;
      rnd = mulberry32(Math.round(p.x * 7919 + p.y));
      return dab(ctx, p, pressure);
    },
    segment(ctx, from, to, _size, pressure) {
      const dabs = dabsBetween(from, to, stepOf(brush), travelled);
      travelled = dabs.travelled;
      return dabs.points.map((p) => dab(ctx, p, pressure)).reduce(union, spot(to, 0));
    },
    moreOptions: () => [
      slider("Flow", 1, 100, () => o.flow, (v) => (o.flow = v), "%").el,
      ...(mode === "brush"
        ? [choice("Mirror", MIRRORS, () => o.mirror, (v) => (o.mirror = v)), checkbox("Scatter", () => o.scatter, (v) => (o.scatter = v))]
        : []),
      checkbox("Hard tip", () => brush.hardTip, (v) => (brush.hardTip = v)),
      checkbox("Use pen pressure", () => o.pressure, (v) => (o.pressure = v)),
    ],
  });
}
