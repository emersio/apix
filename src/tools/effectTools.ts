import { pixelEdit, pixelsOf } from "../commands";
import { context, createCanvas, type Layer } from "../doc";
import type { Editor } from "../editor";
import type { Img } from "../ops/img";
import { PreviewSession, type OpRunner } from "../ops/runner";
import { disperse, falloff } from "../retouch";
import { cropMask } from "../selection";
import { focusAt, type FocusMode, type FocusShape } from "../focus";
import { PARTICLES, type Particle } from "../particles";
import { button, checkbox, el, iconSegmented, popover, section, segmented, slider } from "../ui/controls";
import { particleChoice } from "../ui/glyphs";
import { icons } from "../ui/icons";
import { toScreen } from "../view";
import { brushCursor } from "./cursor";
import type { Tool, ToolEvent } from "./tool";

function stampMask(mask: Uint8Array, w: number, h: number, cx: number, cy: number, r: number) {
  for (let y = Math.max(0, Math.floor(cy - r)); y < Math.min(h, Math.ceil(cy + r)); y++) {
    for (let x = Math.max(0, Math.floor(cx - r)); x < Math.min(w, Math.ceil(cx + r)); x++) {
      const v = Math.round(falloff(Math.hypot(x + 0.5 - cx, y + 0.5 - cy), r, 0.5) * 255);
      if (v > mask[y * w + x]) mask[y * w + x] = v;
    }
  }
}

function strokeMask(mask: Uint8Array, w: number, h: number, from: { x: number; y: number } | null, x: number, y: number, r: number) {
  if (!from) return stampMask(mask, w, h, x, y, r);
  const dist = Math.hypot(x - from.x, y - from.y);
  const n = Math.max(1, Math.ceil(dist / Math.max(1, r / 4)));
  for (let k = 1; k <= n; k++) stampMask(mask, w, h, from.x + ((x - from.x) * k) / n, from.y + ((y - from.y) * k) / n, r);
}

interface Session {
  layer: Layer;
  canvas: HTMLCanvasElement;
  position: number;
  before: ImageData;
}

function startSession(editor: Editor, current: Session | null): Session | null {
  const layer = editor.pixelLayer("This tool");
  if (!layer) return null;
  if (current && current.layer === layer && current.canvas === layer.canvas && current.position === editor.history.position) return current;
  const { width: w, height: h } = layer.canvas;
  return { layer, canvas: layer.canvas, position: editor.history.position, before: context(layer.canvas).getImageData(0, 0, w, h) };
}

type Handle = "center" | "inner" | "outer" | "turn" | "draw";

const FOCUS_MODES: [FocusMode | "brush", string, string][] = [
  ["symmetric", "Band", icons.focusBand], ["radial", "Radial", icons.focusRadial], ["linear", "One side", icons.focusSide], ["none", "Whole image", icons.focusAll], ["brush", "Brush", icons.brush],
];
const HANDLE_REACH = 10;
const TURN_GAP = 45;

export function focusTool(editor: Editor, runner: OpRunner): Tool {
  const o = { mode: "symmetric" as FocusMode | "brush", invert: false, size: 120 };
  const look = { radius: 12, bokeh: 30, kernel: "soft", lights: false, light: "circle", hue: 0, size: 40, quantity: 40, intensity: 60, dual: false };
  let session: Session | null = null;
  let focus: Uint8Array | null = null;
  let preview: PreviewSession | null = null;
  let result: HTMLCanvasElement | null = null;
  let shape: FocusShape | null = null;
  let held: Handle | null = null;
  let last: { x: number; y: number } | null = null;

  function blurWeights(s: Session) {
    const { width: w, height: h } = s.layer.canvas;
    const doc = editor.doc!;
    const sel = doc.selection ? cropMask(doc.selection.mask, doc.width, doc.height, s.layer.x, s.layer.y, w, h) : null;
    const out = new Uint8Array(w * h);
    for (let i = 0; i < out.length; i++) {
      const f = focus![i];
      out[i] = Math.round((o.invert ? f : 255 - f) * (sel ? sel[i] / 255 : 1));
    }
    return out;
  }

  function rerun() {
    if (!session || !preview) return;
    runner.setMask(blurWeights(session));
    preview.update({ ...look });
  }

  function shapeFocus(s: Session) {
    if (!shape || o.mode === "brush") return;
    const { width: w, height: h } = s.layer.canvas;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) focus![y * w + x] = Math.round(focusAt(o.mode, shape, x + 0.5, y + 0.5) * 255);
  }

  function spots() {
    const f = shape!;
    const { layer } = session!;
    const at = (away: number, turn = 0) => toScreen(editor.view, f.cx + layer.x + Math.cos(f.angle + turn) * away, f.cy + layer.y + Math.sin(f.angle + turn) * away);
    const center = at(0);
    const side = f.angle - Math.PI / 2;
    return { center, inner: at(f.inner), outer: at(f.outer), turn: { x: center.x + Math.cos(side) * TURN_GAP, y: center.y + Math.sin(side) * TURN_GAP } };
  }

  function handleAt(e: ToolEvent): Handle {
    if (!session || !shape || o.mode === "brush" || o.mode === "none") return "draw";
    const all = spots();
    const order: (keyof typeof all)[] = o.mode === "radial" ? ["outer", "inner", "center"] : ["turn", "outer", "inner", "center"];
    return order.find((name) => Math.hypot(all[name].x - e.sx, all[name].y - e.sy) <= HANDLE_REACH) ?? "draw";
  }

  function begin() {
    session = startSession(editor, session);
    if (!session) return;
    const { width: w, height: h } = session.layer.canvas;
    focus = new Uint8Array(w * h);
    const side = Math.min(w, h);
    shape = { cx: w / 2, cy: h / 2, angle: o.mode === "radial" ? 0 : Math.PI / 2, inner: side * 0.19, outer: side * 0.38 };
    shapeFocus(session);
    result = createCanvas(w, h);
    const shown = result;
    let ready = false;
    preview = new PreviewSession(
      runner,
      "lens-blur",
      (img) => {
        context(shown).putImageData(new ImageData(new Uint8ClampedArray(img.data), w, h), 0, 0);
        ready = true;
        editor.requestRender();
      },
      (err) => editor.notify(`Error: ${err.message}`),
    );
    runner.load({ data: session.before.data.slice(), width: w, height: h }, blurWeights(session));
    editor.preview = { layerId: session.layer.id, space: "layer", draw: (c, l) => c.drawImage(ready ? shown : l.canvas, 0, 0) };
    preview.update({ ...look });
  }

  function end() {
    session = null;
    focus = null;
    preview = null;
    result = null;
    shape = null;
    editor.preview = null;
    editor.requestRender();
  }

  async function apply() {
    if (!session || !preview) return;
    const s = session;
    const img = await preview.settled();
    if (!img || session !== s) return;
    const { width: w, height: h } = s.layer.canvas;
    editor.exec(pixelEdit("Focus", pixelsOf(s.layer), { x: 0, y: 0, w, h }, s.before, new ImageData(new Uint8ClampedArray(img.data), w, h)));
    end();
    begin();
  }

  const local = (e: ToolEvent) => ({ x: e.x - session!.layer.x, y: e.y - session!.layer.y });

  return {
    id: "focus",
    label: "Focus / Bokeh",
    key: "j",
    icon: icons.focus,
    cursor: "crosshair",
    activate: begin,
    deactivate: end,
    cursorAt: (e) => (o.mode === "none" ? "default" : { center: "move", inner: "grab", outer: "grab", turn: "alias", draw: "crosshair" }[held ?? handleAt(e)]),
    down(e) {
      const fresh = startSession(editor, session);
      if (fresh !== session) begin();
      if (!session || !shape || o.mode === "none") return;
      const p = local(e);
      if (o.mode === "brush") {
        const { width: w, height: h } = session.layer.canvas;
        strokeMask(focus!, w, h, null, p.x, p.y, o.size / 2);
        last = p;
        rerun();
        return;
      }
      held = handleAt(e);
      last = p;
    },
    move(e) {
      if (!session || !shape || !last) return;
      const p = local(e);
      if (o.mode === "brush") {
        const { width: w, height: h } = session.layer.canvas;
        strokeMask(focus!, w, h, last, p.x, p.y, o.size / 2);
        last = p;
        rerun();
        return;
      }
      if (held === "center") {
        shape = { ...shape, cx: shape.cx + p.x - last.x, cy: shape.cy + p.y - last.y };
        last = p;
      } else {
        const from = held === "draw" ? last : { x: shape.cx, y: shape.cy };
        const [dx, dy] = [p.x - from.x, p.y - from.y];
        const away = o.mode === "radial" ? Math.hypot(dx, dy) : Math.max(0, dx * Math.cos(shape.angle) + dy * Math.sin(shape.angle));
        if (held === "inner") shape = { ...shape, inner: Math.max(1, away), outer: Math.max(shape.outer, away + 1) };
        else if (held === "outer") shape = { ...shape, outer: Math.max(2, away), inner: Math.min(shape.inner, Math.max(1, away - 1)) };
        else if (held === "turn") shape = { ...shape, angle: Math.atan2(dy, dx) + Math.PI / 2 };
        else if (Math.hypot(dx, dy) > 2) shape = { cx: from.x, cy: from.y, angle: Math.atan2(dy, dx), inner: Math.hypot(dx, dy) / 2, outer: Math.hypot(dx, dy) };
      }
      editor.requestRender();
    },
    up() {
      if (session && held) {
        shapeFocus(session);
        rerun();
      }
      last = null;
      held = null;
    },
    keydown(e) {
      if (e.key !== "Enter") return false;
      apply();
      return true;
    },
    overlay(ctx) {
      if (o.mode === "brush") return brushCursor(ctx, editor, o.size / 2);
      if (!session || !shape || o.mode === "none") return;
      const { center, inner, outer, turn } = spots();
      ctx.save();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = "#fff";
      ctx.shadowColor = "rgba(0,0,0,0.6)";
      ctx.shadowBlur = 2;
      const line = (at: { x: number; y: number }, dash: number[]) => {
        const [nx, ny] = [-Math.sin(shape!.angle) * 9000, Math.cos(shape!.angle) * 9000];
        ctx.setLineDash(dash);
        ctx.beginPath();
        ctx.moveTo(at.x - nx, at.y - ny);
        ctx.lineTo(at.x + nx, at.y + ny);
        ctx.stroke();
      };
      const mirror = (p: { x: number; y: number }) => ({ x: 2 * center.x - p.x, y: 2 * center.y - p.y });
      if (o.mode === "radial") {
        for (const [p, dash] of [[inner, [6, 4]], [outer, []]] as const) {
          ctx.setLineDash([...dash]);
          ctx.beginPath();
          ctx.arc(center.x, center.y, Math.hypot(p.x - center.x, p.y - center.y), 0, Math.PI * 2);
          ctx.stroke();
        }
      } else {
        line(inner, [6, 4]);
        line(outer, []);
        if (o.mode === "symmetric") {
          line(mirror(inner), [6, 4]);
          line(mirror(outer), []);
        }
      }
      ctx.setLineDash([]);
      for (const p of o.mode === "radial" ? [center, inner, outer] : [center, inner, outer, turn]) {
        ctx.fillStyle = p === center ? "#444" : "#999";
        ctx.beginPath();
        ctx.arc(p.x, p.y, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    },
    optionsKey: () => o.mode,
    options() {
      const set = (patch: Partial<typeof look>) => {
        Object.assign(look, patch);
        rerun();
      };
      const mode = iconSegmented(FOCUS_MODES, () => o.mode, (v) => {
        o.mode = v;
        if (session && shape) {
          if (v === "brush") focus!.fill(0);
          else {
            shape = { ...shape, angle: v === "radial" ? 0 : shape.angle || Math.PI / 2 };
            shapeFocus(session);
          }
          rerun();
        }
        editor.changed();
      });
      const kernels: [string, string][] = [["soft", "Soft"], ["circle", "Circle"], ["square", "Square"], ["hexagon", "Hexagon"], ["cross", "Cross"]];
      const bokeh = popover("Bokeh", () => [
        el("h3", {}, "Blur shape"),
        segmented(kernels, () => look.kernel, (kernel) => set({ kernel })),
        slider("Glow", 0, 100, () => look.bokeh, (v) => set({ bokeh: v }), "%").el,
        section("Lights", () => look.lights, (lights) => set({ lights }), () => [
          particleChoice(PARTICLES.map(([id]) => id), () => look.light, (light) => set({ light })),
          slider("Color", -180, 180, () => look.hue, (hue) => set({ hue }), "°").el,
          slider("Size", 1, 100, () => look.size, (size) => set({ size })).el,
          slider("Quantity", 1, 100, () => look.quantity, (quantity) => set({ quantity })).el,
          slider("Intensity", 0, 100, () => look.intensity, (intensity) => set({ intensity }), "%").el,
          checkbox("Dual tone", () => look.dual, (dual) => set({ dual })),
        ]),
      ]);
      return el(
        "div",
        { class: "options" },
        el("span", { class: "field" }, el("span", { class: "field-label" }, "Mode"), mode),
        ...(o.mode === "brush" ? [slider("Size", 4, 1000, () => o.size, (v) => (o.size = v), "px").el] : []),
        slider("Blur", 0, 100, () => look.radius, (v) => set({ radius: v }), "px").el,
        bokeh,
        checkbox("Invert", () => o.invert, (v) => {
          o.invert = v;
          rerun();
        }),
        button("Reset", () => {
          end();
          begin();
        }),
        button("Apply", () => apply(), "primary"),
      );
    },
  };
}

export function disperseTool(editor: Editor): Tool {
  const o = { mode: "mask" as "mask" | "effect", size: 50, angle: 0, distance: 200, piece: 6, amount: 80, shape: "square" as Particle, spread: 20, shrink: true, hollow: false };
  let session: Session | null = null;
  let mask: Uint8Array | null = null;
  let shown: HTMLCanvasElement | null = null;
  let last: { x: number; y: number } | null = null;
  let effect: Img | null = null;

  function begin() {
    session = startSession(editor, session);
    if (!session) return;
    const { width: w, height: h } = session.layer.canvas;
    mask = new Uint8Array(w * h);
    shown = createCanvas(w, h);
    effect = null;
    draw();
    const c = shown;
    editor.preview = { layerId: session.layer.id, space: "layer", draw: (ctx) => ctx.drawImage(c, 0, 0) };
  }

  function draw() {
    if (!session || !mask || !shown) return;
    const { width: w, height: h } = session.layer.canvas;
    const src: Img = { data: session.before.data, width: w, height: h };
    let out: Uint8ClampedArray;
    if (o.mode === "effect") {
      effect = disperse(src, mask, { angle: o.angle, distance: o.distance, size: o.piece, amount: o.amount, shape: o.shape, spread: o.spread, shrink: o.shrink, hollow: o.hollow });
      out = effect.data;
    } else {
      out = new Uint8ClampedArray(src.data);
      for (let i = 0; i < mask.length; i++) {
        const a = (mask[i] / 255) * 0.55;
        if (!a) continue;
        out[i * 4] += (255 - out[i * 4]) * a;
        out[i * 4 + 1] *= 1 - a;
        out[i * 4 + 2] *= 1 - a;
        out[i * 4 + 3] = Math.max(out[i * 4 + 3], a * 255);
      }
    }
    context(shown).putImageData(new ImageData(new Uint8ClampedArray(out), w, h), 0, 0);
    editor.requestRender();
  }

  function end() {
    session = null;
    mask = null;
    shown = null;
    effect = null;
    editor.preview = null;
    editor.requestRender();
  }

  function apply() {
    if (!session || !mask) return;
    if (o.mode !== "effect") {
      o.mode = "effect";
      draw();
      editor.changed();
    }
    if (!effect) return;
    const s = session;
    const { width: w, height: h } = s.layer.canvas;
    editor.exec(pixelEdit("Disperse", pixelsOf(s.layer), { x: 0, y: 0, w, h }, s.before, new ImageData(new Uint8ClampedArray(effect.data), w, h)));
    end();
    begin();
  }

  return {
    id: "disperse",
    label: "Disperse",
    key: "y",
    icon: icons.disperse,
    cursor: "crosshair",
    activate: begin,
    deactivate: end,
    down(e) {
      const fresh = startSession(editor, session);
      if (fresh !== session) begin();
      if (!session || !mask || o.mode !== "mask") return;
      const { width: w, height: h } = session.layer.canvas;
      last = { x: e.x - session.layer.x, y: e.y - session.layer.y };
      strokeMask(mask, w, h, null, last.x, last.y, o.size / 2);
      draw();
    },
    move(e) {
      if (!session || !mask || !last) return;
      const { width: w, height: h } = session.layer.canvas;
      const p = { x: e.x - session.layer.x, y: e.y - session.layer.y };
      strokeMask(mask, w, h, last, p.x, p.y, o.size / 2);
      last = p;
      draw();
    },
    up() {
      last = null;
    },
    keydown(e) {
      if (e.key !== "Enter") return false;
      apply();
      return true;
    },
    overlay: (ctx) => {
      if (o.mode === "mask") brushCursor(ctx, editor, o.size / 2);
    },
    optionsKey: () => o.mode,
    options() {
      const live = (label: string, min: number, max: number, key: "angle" | "distance" | "piece" | "amount" | "spread", unit: string) =>
        slider(label, min, max, () => o[key], (v) => {
          o[key] = v;
          draw();
        }, unit).el;
      const flag = (label: string, key: "shrink" | "hollow") =>
        checkbox(label, () => o[key], (on) => {
          o[key] = on;
          draw();
        });
      const shape = particleChoice(PARTICLES.map(([id]) => id), () => o.shape, (v) => {
        o.shape = v;
        draw();
      });
      const effect = [
        el("span", { class: "field" }, el("span", { class: "field-label" }, "Shape"), shape),
        live("Direction", -180, 180, "angle", "°"),
        live("Distance", 0, 2000, "distance", "px"),
        popover("Options", () => [live("Pieces", 1, 60, "piece", "px"), live("Amount", 0, 100, "amount", "%"), live("Spread", -100, 100, "spread", "%"), flag("Shrink", "shrink"), flag("Hollow", "hollow")]),
      ];
      return el(
        "div",
        { class: "options" },
        el("span", { class: "field" }, el("span", { class: "field-label" }, "Mode"), segmented([["mask", "Mask"], ["effect", "Effect"]], () => o.mode, (v) => {
          o.mode = v;
          draw();
          editor.changed();
        })),
        ...(o.mode === "mask" ? [slider("Size", 4, 1000, () => o.size, (v) => (o.size = v), "px").el] : effect),
        button("Reset", () => {
          end();
          begin();
        }),
        button("Apply", apply, "primary"),
      );
    },
  };
}
