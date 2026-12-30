import { corners, resizeBox, turnBox, type Box } from "../box";
import { changeSelection, compound, placementOf, replaceCanvas } from "../commands";
import { context, createCanvas, type Layer } from "../doc";
import type { Editor } from "../editor";
import { union, type Rect } from "../geometry";
import { cropMask, makeSelection, maskCanvas, maskFromCanvas } from "../selection";
import { applyHomography, maskBounds, quadBounds, solveHomography, warpToQuad, type Quad } from "../transform";
import { button, el, slider, twoTone } from "../ui/controls";
import { icons } from "../ui/icons";
import { toScreen } from "../view";
import { drawBox, grabAt, grabCursor, type Grab } from "./boxHandles";
import type { Tool, ToolEvent } from "./tool";

type Mode = "free" | "distort";

interface Session {
  layer: Layer;
  source: HTMLCanvasElement;
  piece: HTMLCanvasElement;
  outline: HTMLCanvasElement | null;
  hole: HTMLCanvasElement | null;
}

const MAX_SIDE = 16384;
const HANDLE = 8;
const GRID = 10;
const QUARTER_STEP = Math.PI / 12;

export function transformTool(editor: Editor, mode: Mode, onDone: () => void): Tool {
  const label = mode === "free" ? "Transform" : "Distort";
  let session: Session | null = null;
  let box: Box = { cx: 0, cy: 0, w: 1, h: 1, rot: 0 };
  let quad: Quad = corners(box);
  let drag: { grab: Grab | "move" | { corner: number }; origin: ToolEvent; box: Box; quad: Quad } | null = null;
  let sync: (() => void) | null = null;

  const w = () => session!.piece.width;
  const h = () => session!.piece.height;
  const shape = () => (mode === "free" ? corners(box) : quad);

  function cutOut(source: HTMLCanvasElement, mask: HTMLCanvasElement, r: Rect, op: GlobalCompositeOperation) {
    const out = createCanvas(r.w, r.h);
    const ctx = context(out);
    ctx.drawImage(source, -r.x, -r.y);
    ctx.globalCompositeOperation = op;
    ctx.drawImage(mask, -r.x, -r.y);
    return out;
  }

  function begin(): { session: Session; at: Rect } | null {
    const doc = editor.doc;
    const layer = editor.pixelLayer(label);
    if (!doc || !layer) return null;
    const { width, height } = layer.canvas;
    const whole = { x: 0, y: 0, w: width, h: height };
    if (!doc.selection) return { session: { layer, source: layer.canvas, piece: layer.canvas, outline: null, hole: null }, at: { ...whole, x: layer.x, y: layer.y } };
    const local = cropMask(doc.selection.mask, doc.width, doc.height, layer.x, layer.y, width, height);
    const r = maskBounds(local, width, height);
    if (!r) {
      editor.notify("The selection does not cover the active layer.");
      return null;
    }
    const mask = maskCanvas(local, width, height);
    const outline = createCanvas(r.w, r.h);
    context(outline).drawImage(mask, -r.x, -r.y);
    const piece = cutOut(layer.canvas, mask, r, "destination-in");
    return { session: { layer, source: layer.canvas, piece, outline, hole: cutOut(layer.canvas, mask, whole, "destination-out") }, at: { ...r, x: layer.x + r.x, y: layer.y + r.y } };
  }

  function start() {
    const begun = begin();
    if (!begun) return;
    session = begun.session;
    const { x, y, w: across, h: down } = begun.at;
    box = { cx: x + across / 2, cy: y + down / 2, w: across, h: down, rot: 0 };
    quad = corners(box);
    editor.preview = { layerId: session.layer.id, space: "doc", draw: preview, hidesSelection: true };
    editor.requestRender();
  }

  function preview(ctx: CanvasRenderingContext2D) {
    const { layer, hole } = session!;
    if (!layer.mask) {
      if (hole) ctx.drawImage(hole, layer.x, layer.y);
      drawPiece(ctx, session!.piece);
      return;
    }
    const b = area();
    const out = createCanvas(b.w, b.h);
    const oc = context(out);
    oc.translate(-b.x, -b.y);
    if (hole) oc.drawImage(hole, layer.x, layer.y);
    if (hole) drawPiece(oc, session!.piece);
    else drawPiece(oc, cutOut(layer.canvas, layer.mask, { x: 0, y: 0, w: w(), h: h() }, "destination-in"));
    if (hole) {
      oc.setTransform(1, 0, 0, 1, 0, 0);
      oc.globalCompositeOperation = "destination-in";
      oc.drawImage(grownMask(layer.mask, layer, b), 0, 0);
    }
    ctx.drawImage(out, b.x, b.y);
  }

  function area(): Rect {
    const { layer, hole } = session!;
    const b = quadBounds(shape());
    return hole ? union({ x: layer.x, y: layer.y, w: layer.canvas.width, h: layer.canvas.height }, b) : b;
  }

  function grownMask(mask: HTMLCanvasElement, layer: Layer, b: Rect) {
    const out = createCanvas(b.w, b.h);
    const ctx = context(out);
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, b.w, b.h);
    ctx.clearRect(layer.x - b.x, layer.y - b.y, mask.width, mask.height);
    ctx.drawImage(mask, layer.x - b.x, layer.y - b.y);
    return out;
  }

  function drawPiece(ctx: CanvasRenderingContext2D, image: HTMLCanvasElement) {
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    if (mode === "free") {
      ctx.translate(box.cx, box.cy);
      ctx.rotate(box.rot);
      ctx.scale(box.w / w(), box.h / h());
      ctx.drawImage(image, -w() / 2, -h() / 2);
    } else drawWarped(ctx, image);
    ctx.restore();
  }

  function drawWarped(ctx: CanvasRenderingContext2D, image: HTMLCanvasElement) {
    const H = solveHomography([[0, 0], [w(), 0], [w(), h()], [0, h()]], quad);
    const pt = (i: number, j: number) => {
      const u = (i / GRID) * w();
      const v = (j / GRID) * h();
      return { u, v, p: applyHomography(H, u, v) };
    };
    for (let j = 0; j < GRID; j++) {
      for (let i = 0; i < GRID; i++) {
        const a = pt(i, j), b = pt(i + 1, j), c = pt(i + 1, j + 1), d = pt(i, j + 1);
        triangle(ctx, image, a, b, c);
        triangle(ctx, image, a, c, d);
      }
    }
  }

  function triangle(ctx: CanvasRenderingContext2D, image: HTMLCanvasElement, ...t: { u: number; v: number; p: [number, number] }[]) {
    const [a, b, c] = t;
    const den = (b.u - a.u) * (c.v - a.v) - (c.u - a.u) * (b.v - a.v);
    if (Math.abs(den) < 1e-9) return;
    const m11 = ((b.p[0] - a.p[0]) * (c.v - a.v) - (c.p[0] - a.p[0]) * (b.v - a.v)) / den;
    const m12 = ((c.p[0] - a.p[0]) * (b.u - a.u) - (b.p[0] - a.p[0]) * (c.u - a.u)) / den;
    const m21 = ((b.p[1] - a.p[1]) * (c.v - a.v) - (c.p[1] - a.p[1]) * (b.v - a.v)) / den;
    const m22 = ((c.p[1] - a.p[1]) * (b.u - a.u) - (b.p[1] - a.p[1]) * (c.u - a.u)) / den;
    ctx.save();
    ctx.beginPath();
    const cx = (a.p[0] + b.p[0] + c.p[0]) / 3;
    const cy = (a.p[1] + b.p[1] + c.p[1]) / 3;
    for (const q of [a, b, c]) {
      const dx = q.p[0] - cx;
      const dy = q.p[1] - cy;
      const len = Math.hypot(dx, dy) || 1;
      ctx.lineTo(q.p[0] + (dx / len) * 0.6, q.p[1] + (dy / len) * 0.6);
    }
    ctx.closePath();
    ctx.clip();
    ctx.transform(m11, m21, m12, m22, a.p[0] - m11 * a.u - m12 * a.v, a.p[1] - m21 * a.u - m22 * a.v);
    ctx.drawImage(image, 0, 0);
    ctx.restore();
  }

  function finish(leave = true) {
    editor.preview = null;
    session = null;
    drag = null;
    editor.requestRender();
    if (leave) onDone();
  }

  function render(image: HTMLCanvasElement, b: Rect) {
    const out = createCanvas(b.w, b.h);
    const ctx = context(out);
    if (mode === "free") {
      ctx.translate(-b.x, -b.y);
      drawPiece(ctx, image);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      return out;
    }
    const q = quadBounds(quad);
    const img = warpToQuad({ data: context(image).getImageData(0, 0, w(), h()).data, width: w(), height: h() }, quad, q);
    ctx.putImageData(new ImageData(new Uint8ClampedArray(img.data), q.w, q.h), q.x - b.x, q.y - b.y);
    return out;
  }

  function apply(leave = true) {
    const doc = editor.doc;
    const s = session;
    if (!doc || !s) return finish(leave);
    if (s.layer.canvas !== s.source) {
      editor.notify("The layer changed during the transform; it was canceled.");
      return finish(leave);
    }
    const b = area();
    if (b.w < 1 || b.h < 1 || b.w > MAX_SIDE || b.h > MAX_SIDE) {
      editor.notify("The transformed area would be too small or too large.");
      return finish(leave);
    }
    const { layer, hole, outline } = s;
    if (!hole || !outline) {
      const after = { canvas: render(s.piece, b), mask: layer.mask && render(layer.mask, b), x: b.x, y: b.y };
      editor.exec(replaceCanvas(label, layer, placementOf(layer), after));
      return finish(leave);
    }
    const canvas = createCanvas(b.w, b.h);
    const ctx = context(canvas);
    ctx.drawImage(hole, layer.x - b.x, layer.y - b.y);
    ctx.drawImage(render(s.piece, b), 0, 0);
    const mask = layer.mask && grownMask(layer.mask, layer, b);
    const moved = makeSelection(maskFromCanvas(render(outline, { x: 0, y: 0, w: doc.width, h: doc.height })), doc.width, doc.height);
    editor.exec(compound(label, [replaceCanvas(label, layer, placementOf(layer), { canvas, mask, x: b.x, y: b.y }), changeSelection(label, doc, doc.selection, moved)]));
    finish(leave);
  }

  function hit(e: ToolEvent): Grab | "move" | { corner: number } {
    if (mode === "free") return grabAt(editor, box, e, { edges: true, knob: true }) ?? "move";
    const i = quad.findIndex(([x, y]) => {
      const p = toScreen(editor.view, x, y);
      return Math.hypot(p.x - e.sx, p.y - e.sy) <= HANDLE;
    });
    return i < 0 ? "move" : { corner: i };
  }

  function fields() {
    const num = (name: string, get: () => number, set: (v: number) => void) => {
      const input = el("input", { type: "number", class: "num" });
      input.addEventListener("change", () => {
        const v = Number(input.value);
        if (input.value !== "" && Number.isFinite(v)) set(v);
        input.blur();
        editor.requestRender();
      });
      const update = () => {
        if (document.activeElement !== input) input.value = String(Math.round(get()));
      };
      return { update, el: el("label", { class: "field" }, el("span", { class: "field-label" }, name), input) };
    };
    const size = (side: "w" | "h", v: number) => {
      if (v >= 1) box = { ...box, [side]: v };
    };
    const all = [
      num("Left", () => box.cx - Math.abs(box.w) / 2, (v) => (box = { ...box, cx: v + Math.abs(box.w) / 2 })),
      num("Top", () => box.cy - Math.abs(box.h) / 2, (v) => (box = { ...box, cy: v + Math.abs(box.h) / 2 })),
      num("Width", () => Math.abs(box.w), (v) => size("w", v)),
      num("Height", () => Math.abs(box.h), (v) => size("h", v)),
    ];
    const degrees = () => +((Math.atan2(Math.sin(box.rot), Math.cos(box.rot)) * 180) / Math.PI).toFixed(1);
    const rotation = slider("Rotation", -180, 180, degrees, (v) => {
      box = { ...box, rot: (v * Math.PI) / 180 };
      editor.requestRender();
    }, "°", 0.1);
    sync = () => {
      all.forEach((f) => f.update());
      if (!rotation.el.contains(document.activeElement)) rotation.sync();
    };
    return [...all.map((f) => f.el), rotation.el];
  }

  return {
    id: mode === "free" ? "free-transform" : "free-distort",
    label: mode === "free" ? "Free transform" : "Free distort",
    key: "",
    icon: mode === "free" ? icons.transform : icons.distort,
    cursor: "move",
    activate: start,
    deactivate() {
      if (session) apply(false);
    },
    cursorAt(e) {
      const grab = drag?.grab ?? hit(e);
      if (grab === "move") return "move";
      return typeof grab === "object" && "corner" in grab ? "crosshair" : grabCursor(editor, box, grab, e);
    },
    down(e) {
      if (session) drag = { grab: hit(e), origin: e, box, quad };
    },
    move(e) {
      if (!drag) return;
      const { grab, origin, box: b0, quad: q0 } = drag;
      const dx = e.x - origin.x;
      const dy = e.y - origin.y;
      if (grab === "move") {
        box = { ...b0, cx: b0.cx + dx, cy: b0.cy + dy };
        quad = q0.map(([x, y]) => [x + dx, y + dy]) as Quad;
      } else if (grab === "rotate") {
        let angle = Math.atan2(e.y - b0.cy, e.x - b0.cx) - Math.atan2(origin.y - b0.cy, origin.x - b0.cx);
        if (e.shift) angle = Math.round((b0.rot + angle) / QUARTER_STEP) * QUARTER_STEP - b0.rot;
        box = turnBox(b0, b0.cx, b0.cy, angle);
      } else if ("corner" in grab) {
        quad = q0.map((p, i) => (i === grab.corner ? [p[0] + dx, p[1] + dy] : p)) as Quad;
      } else box = resizeBox(b0, grab.su, grab.sv, e.x, e.y, e.shift);
      editor.requestRender();
    },
    up() {
      drag = null;
    },
    keydown(e) {
      if (e.key === "Enter") apply();
      else if (e.key === "Escape") finish();
      else return false;
      return true;
    },
    overlay(ctx) {
      if (!session) return;
      sync?.();
      if (mode === "free") return drawBox(ctx, editor, box, { handles: !drag, edges: true, knob: true });
      const q = quad.map(([x, y]) => toScreen(editor.view, x, y));
      ctx.beginPath();
      q.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.closePath();
      ctx.lineWidth = 1;
      twoTone(ctx, () => ctx.stroke());
      ctx.fillStyle = "#fff";
      ctx.strokeStyle = "#222";
      for (const p of q) {
        ctx.fillRect(p.x - 4, p.y - 4, 8, 8);
        ctx.strokeRect(p.x - 4.5, p.y - 4.5, 9, 9);
      }
    },
    options() {
      sync = null;
      const lead = mode === "free" ? fields() : [el("span", { class: "hint" }, "Drag the corners.")];
      return el("div", { class: "options" }, ...lead, button("Cancel", () => finish()), button("Apply", () => apply(), "primary"));
    },
  };
}
