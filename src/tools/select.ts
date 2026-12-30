import { flatten } from "../compose";
import { context, createCanvas } from "../doc";
import type { Editor } from "../editor";
import { gaussPlane, type Img } from "../ops/img";
import { traceEdge, type Spot } from "../magnetic";
import { cropMask, floodSelect, hardEdges, maskFromCanvas, softEdges, type SelectMode } from "../selection";
import { checkbox, el, iconSegmented, slider } from "../ui/controls";
import { icons } from "../ui/icons";
import { toScreen } from "../view";
import type { Tool, ToolEvent } from "./tool";

const MODES: [SelectMode, string, string][] = [
  ["new", "New", icons.modeNew],
  ["add", "Add", icons.modeAdd],
  ["subtract", "Subtract", icons.modeSubtract],
  ["intersect", "Intersect", icons.modeIntersect],
];
const CLOSE_RADIUS = 7;
const DOUBLE_CLICK_MS = 350;

export function modeAt(e: ToolEvent, base: SelectMode): SelectMode {
  if (e.shift && e.alt) return "intersect";
  if (e.shift) return "add";
  if (e.alt || e.ctrl) return "subtract";
  return base;
}

function modeControl(state: { mode: SelectMode }) {
  return labeled("Mode", iconSegmented(MODES, () => state.mode, (m) => (state.mode = m)));
}

const labeled = (label: string, control: HTMLElement) => el("span", { class: "field" }, el("span", { class: "field-label" }, label), control);

function edgeControls(state: { feather: number; smooth: boolean }) {
  return [
    slider("Feather", 0, 250, () => state.feather, (v) => (state.feather = v), "px").el,
    checkbox("Anti-alias", () => state.smooth, (v) => (state.smooth = v)),
  ];
}

export function choice<T extends string>(label: string, options: [T, string][], get: () => T, set: (v: T) => void) {
  const sel = el("select");
  for (const [value, text] of options) sel.append(el("option", { value }, text));
  sel.value = get();
  sel.addEventListener("change", () => {
    sel.blur();
    set(sel.value as T);
  });
  return el("label", { class: "field" }, el("span", { class: "field-label" }, label), sel);
}

function feathered(mask: Uint8Array, w: number, h: number, radius: number) {
  if (radius <= 0) return mask;
  return Uint8Array.from(Uint8ClampedArray.from(gaussPlane(Float32Array.from(mask), w, h, radius / 2)));
}

function shapeMask(editor: Editor, draw: (ctx: CanvasRenderingContext2D) => void, edge: { feather: number; smooth: boolean }) {
  const doc = editor.doc!;
  const c = createCanvas(doc.width, doc.height);
  const ctx = c.getContext("2d", { willReadFrequently: true }) as CanvasRenderingContext2D;
  ctx.fillStyle = "#000";
  ctx.beginPath();
  draw(ctx);
  ctx.fill();
  const mask = maskFromCanvas(c);
  return feathered(edge.smooth ? mask : hardEdges(mask), doc.width, doc.height, edge.feather);
}

function dashedPath(ctx: CanvasRenderingContext2D) {
  ctx.lineWidth = 1;
  ctx.setLineDash([]);
  ctx.strokeStyle = "#fff";
  ctx.stroke();
  ctx.setLineDash([4, 4]);
  ctx.strokeStyle = "#000";
  ctx.stroke();
  ctx.setLineDash([]);
}

export function marqueeTool(editor: Editor): Tool {
  const state = { mode: "new" as SelectMode, shape: "rect" as "rect" | "ellipse", feather: 0, smooth: true };
  let drag: { x0: number; y0: number; x1: number; y1: number; mode: SelectMode } | null = null;

  const path = (ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number) => {
    if (state.shape === "rect") ctx.rect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0));
    else ctx.ellipse((x0 + x1) / 2, (y0 + y1) / 2, Math.abs(x1 - x0) / 2, Math.abs(y1 - y0) / 2, 0, 0, Math.PI * 2);
  };

  return {
    id: "marquee",
    label: "Marquee",
    key: "m",
    icon: icons.marquee,
    cursor: "crosshair",
    down(e) {
      drag = { x0: Math.round(e.x), y0: Math.round(e.y), x1: Math.round(e.x), y1: Math.round(e.y), mode: modeAt(e, state.mode) };
    },
    move(e) {
      if (!drag) return;
      drag.x1 = Math.round(e.x);
      drag.y1 = Math.round(e.y);
      editor.requestRender();
    },
    up() {
      if (!drag) return;
      const { x0, y0, x1, y1, mode } = drag;
      drag = null;
      if (Math.abs(x1 - x0) < 1 || Math.abs(y1 - y0) < 1) {
        if (mode === "new") editor.setSelection("Deselect", null);
        editor.requestRender();
        return;
      }
      const label = state.shape === "rect" ? "Rectangle select" : "Ellipse select";
      editor.select(label, shapeMask(editor, (ctx) => path(ctx, x0, y0, x1, y1), state), mode);
    },
    overlay(ctx) {
      if (!drag) return;
      const a = toScreen(editor.view, drag.x0, drag.y0);
      const b = toScreen(editor.view, drag.x1, drag.y1);
      ctx.beginPath();
      path(ctx, Math.round(a.x) + 0.5, Math.round(a.y) + 0.5, Math.round(b.x) + 0.5, Math.round(b.y) + 0.5);
      dashedPath(ctx);
    },
    options() {
      const type = iconSegmented([["rect", "Rectangle", icons.typeRect], ["ellipse", "Ellipse", icons.typeEllipse]], () => state.shape, (v) => (state.shape = v));
      return el("div", { class: "options" }, labeled("Type", type), modeControl(state), ...edgeControls(state));
    },
  };
}

type LassoKind = "free" | "polygon" | "bezier" | "magnetic";
interface Node extends Spot {
  hx: number;
  hy: number;
  trail: Spot[];
}

const LASSOS: [LassoKind, string, string][] = [
  ["free", "Freehand", icons.lassoFree],
  ["polygon", "Polygon", icons.lassoPolygon],
  ["bezier", "Bezier", icons.lassoBezier],
  ["magnetic", "Magnetic", icons.lassoMagnetic],
];
const ANCHOR_EVERY = 48;
const LONGEST_TRACE = 256;

export function lassoTool(editor: Editor, kind: LassoKind = "free"): Tool {
  const state = { mode: "new" as SelectMode, kind, size: 50, feather: 0, smooth: true };
  let nodes: Node[] = [];
  let mode: SelectMode = "new";
  let pressed = false;
  let live: Spot[] = [];
  let image: Img | null = null;
  let lastDown = { t: -Infinity, sx: 0, sy: 0 };

  const node = (p: Spot, trail: Spot[] = []): Node => ({ x: p.x, y: p.y, hx: 0, hy: 0, trail });

  function reset() {
    nodes = [];
    live = [];
    pressed = false;
    image = null;
    editor.requestRender();
  }

  function trace(ctx: CanvasRenderingContext2D, at: (x: number, y: number) => Spot) {
    nodes.forEach((n, i) => {
      const p = at(n.x, n.y);
      if (!i) return ctx.moveTo(p.x, p.y);
      n.trail.forEach((t) => {
        const q = at(t.x, t.y);
        ctx.lineTo(q.x, q.y);
      });
      curve(ctx, nodes[i - 1], n, at);
    });
  }

  function curve(ctx: CanvasRenderingContext2D, a: Node, b: Node, at: (x: number, y: number) => Spot) {
    const p = at(b.x, b.y);
    if (!a.hx && !a.hy && !b.hx && !b.hy) return ctx.lineTo(p.x, p.y);
    const out = at(a.x + a.hx, a.y + a.hy);
    const into = at(b.x - b.hx, b.y - b.hy);
    ctx.bezierCurveTo(out.x, out.y, into.x, into.y, p.x, p.y);
  }

  function close() {
    if (state.kind === "magnetic" && image) {
      if (live.length > 1) anchor(live);
      anchor(follow(nodes[0]));
    }
    const kept = nodes;
    const count = kept.length + kept.reduce((sum, n) => sum + n.trail.length, 0);
    const curved = kept.length > 1 && kept.some((n) => n.hx || n.hy);
    if (count < 3 && !curved) return reset();
    const flat = (x: number, y: number) => ({ x, y });
    const shape = shapeMask(
      editor,
      (ctx) => {
        trace(ctx, flat);
        curve(ctx, kept[kept.length - 1], kept[0], flat);
        ctx.closePath();
      },
      state,
    );
    reset();
    editor.select("Lasso select", shape, mode);
  }

  const nearFirst = (e: ToolEvent) => {
    if (nodes.length < (state.kind === "bezier" ? 2 : 3)) return false;
    const f = toScreen(editor.view, nodes[0].x, nodes[0].y);
    return Math.hypot(f.x - e.sx, f.y - e.sy) <= CLOSE_RADIUS;
  };

  function follow(to: Spot) {
    const last = nodes[nodes.length - 1];
    const far = Math.hypot(to.x - last.x, to.y - last.y) > LONGEST_TRACE;
    return far ? [last, to] : traceEdge(image!, last, to, state.size);
  }

  function anchor(path: Spot[]) {
    nodes.push(node(path[path.length - 1], path.slice(1, -1)));
    live = [];
  }

  function stretch(e: ToolEvent) {
    if (state.kind !== "magnetic" || !nodes.length || !image) return;
    live = follow(e);
    while (live.length > ANCHOR_EVERY * 1.5) {
      const rest = live.slice(ANCHOR_EVERY);
      anchor(live.slice(0, ANCHOR_EVERY + 1));
      live = rest;
    }
    editor.requestRender();
  }

  return {
    id: "lasso",
    label: "Lasso",
    key: "l",
    icon: icons.lasso,
    cursor: "crosshair",
    cursorAt: (e) => (state.kind !== "free" && nearFirst(e) ? "pointer" : "crosshair"),
    deactivate: reset,
    reset,
    down(e) {
      const p = { x: e.x, y: e.y };
      if (!nodes.length) mode = modeAt(e, state.mode);
      if (state.kind === "free") {
        nodes = [node(p)];
        pressed = true;
        return;
      }
      const now = performance.now();
      const isDouble = now - lastDown.t < DOUBLE_CLICK_MS && Math.hypot(e.sx - lastDown.sx, e.sy - lastDown.sy) < 4;
      lastDown = { t: now, sx: e.sx, sy: e.sy };
      if (nodes.length && (nearFirst(e) || isDouble)) return close();
      if (state.kind === "magnetic") {
        if (nodes.length) anchor(follow(p));
        else {
          const doc = editor.doc!;
          image = { data: context(flatten(doc, null)).getImageData(0, 0, doc.width, doc.height).data, width: doc.width, height: doc.height };
          const start = traceEdge(image, p, p, state.size);
          nodes = [node(start[start.length - 1])];
        }
      } else nodes.push(node(p));
      pressed = state.kind === "bezier";
      editor.requestRender();
    },
    move(e) {
      if (state.kind === "magnetic") return stretch(e);
      if (!pressed) return;
      const last = nodes[nodes.length - 1];
      if (state.kind === "bezier") Object.assign(last, { hx: e.x - last.x, hy: e.y - last.y });
      else {
        const s = toScreen(editor.view, last.x, last.y);
        if (Math.hypot(s.x - e.sx, s.y - e.sy) >= 2) nodes.push(node(e));
      }
      editor.requestRender();
    },
    hover: stretch,
    up() {
      const free = pressed && state.kind === "free";
      pressed = false;
      if (free) close();
    },
    overlay(ctx) {
      if (!nodes.length) return;
      const at = (x: number, y: number) => toScreen(editor.view, x, y);
      const last = nodes[nodes.length - 1];
      ctx.beginPath();
      trace(ctx, at);
      if (state.kind === "magnetic") {
        for (const p of live) {
          const s = at(p.x, p.y);
          ctx.lineTo(s.x, s.y);
        }
      } else if (state.kind !== "free" && editor.pointer && !pressed) curve(ctx, last, node(editor.pointer), at);
      dashedPath(ctx);
      if (state.kind === "free") return;
      if (state.kind === "bezier" && (last.hx || last.hy)) {
        const a = at(last.x - last.hx, last.y - last.hy);
        const b = at(last.x + last.hx, last.y + last.hy);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.strokeStyle = "#fff";
        ctx.stroke();
      }
      ctx.strokeStyle = "#fff";
      for (const n of state.kind === "polygon" ? nodes.slice(0, 1) : nodes) {
        const f = at(n.x, n.y);
        ctx.strokeRect(f.x - 3.5, f.y - 3.5, 7, 7);
      }
    },
    keydown(e) {
      if (!nodes.length || state.kind === "free") return false;
      if (e.key === "Enter") close();
      else if (e.key === "Escape") reset();
      else if (e.key === "Backspace") {
        nodes.pop();
        live = [];
        editor.requestRender();
      } else return false;
      return true;
    },
    optionsKey: () => state.kind,
    options() {
      const type = iconSegmented(LASSOS, () => state.kind, (v) => {
        state.kind = v;
        reset();
        editor.changed();
      });
      const size = state.kind === "magnetic" ? [slider("Size", 5, 120, () => state.size, (v) => (state.size = v), "px").el] : [];
      return el("div", { class: "options" }, labeled("Type", type), modeControl(state), ...size, ...edgeControls(state));
    },
  };
}

export function wandTool(editor: Editor): Tool {
  const state = { mode: "new" as SelectMode, tolerance: 32, feather: 0, smooth: true, contiguous: true, all: false };

  return {
    id: "wand",
    label: "Wand",
    key: "w",
    icon: icons.wand,
    cursor: "crosshair",
    down(e) {
      const doc = editor.doc;
      const layer = editor.layer;
      if (!doc || !layer) return;
      const mode = modeAt(e, state.mode);
      let shape: Uint8Array;
      if (state.all) {
        const flat = flatten(doc, null);
        const img: Img = { data: context(flat).getImageData(0, 0, doc.width, doc.height).data, width: doc.width, height: doc.height };
        shape = floodSelect(img, Math.floor(e.x), Math.floor(e.y), state.tolerance, state.contiguous);
      } else {
        const { width: lw, height: lh } = layer.canvas;
        const img: Img = { data: context(layer.canvas).getImageData(0, 0, lw, lh).data, width: lw, height: lh };
        const local = floodSelect(img, Math.floor(e.x - layer.x), Math.floor(e.y - layer.y), state.tolerance, state.contiguous);
        shape = cropMask(local, lw, lh, -layer.x, -layer.y, doc.width, doc.height);
      }
      const edged = state.smooth ? softEdges(shape, doc.width, doc.height) : shape;
      editor.select("Magic wand", feathered(edged, doc.width, doc.height, state.feather), mode);
    },
    options() {
      const tol = slider("Tolerance", 0, 255, () => state.tolerance, (v) => (state.tolerance = v));
      return el(
        "div",
        { class: "options" },
        modeControl(state),
        tol.el,
        ...edgeControls(state),
        checkbox("Contiguous", () => state.contiguous, (v) => (state.contiguous = v)),
        checkbox("Sample all layers", () => state.all, (v) => (state.all = v)),
      );
    },
  };
}
