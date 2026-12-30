import { addLayer, pixelsOf } from "../commands";
import { context, createCanvas, newLayer, type Layer } from "../doc";
import { paintStep } from "../edit";
import type { Editor } from "../editor";
import { cropMask, maskCanvas } from "../selection";
import { bendThrough, SHAPE_PATHS, shapePath, tracePath } from "../shapes";
import { colorField } from "../ui/colorPicker";
import { button, el, iconSegmented, segmented, slider, twoTone } from "../ui/controls";
import { icons } from "../ui/icons";
import { defaultsTarget, layerTarget, objectActions, shapeControls, shapeDetails, shapeFill } from "../ui/vectorControls";
import { defaultStyles, renderVector, type ShapeContent, type ShapeType, type Vector } from "../vector";
import { toScreen } from "../view";
import { outlineLayer } from "./textTool";
import type { Tool, ToolEvent } from "./tool";

type ShapeVector = ShapeContent & Vector;

const TYPES: [ShapeType, string, string][] = [
  ["rect", "Rectangle", icons.typeRect], ["rounded", "Rounded", icons.typeRounded], ["ellipse", "Ellipse", icons.typeEllipse], ["line", "Line", icons.typeLine], ["star", "Star", icons.typeStar], ["path", "More shapes", icons.typePath],
];

type DrawType = Exclude<ShapeType, "path"> | "triangle" | "heart" | "bezier";
const DRAW_TYPES: [DrawType, string, string][] = [
  ["rect", "Rectangle", icons.typeRect], ["rounded", "Rounded", icons.typeRounded], ["ellipse", "Ellipse", icons.typeEllipse], ["triangle", "Triangle", icons.typeTriangle],
  ["star", "Star", icons.typeStar], ["heart", "Heart", icons.typeHeart], ["line", "Line", icons.typeLine], ["bezier", "Curve", icons.typeBezier],
];

export const newShape = (type: ShapeType): ShapeVector => ({
  kind: "shape",
  type,
  path: "heart",
  fill: "#3b82c4",
  radius: 24,
  points: 5,
  inner: 0.45,
  w: 100,
  h: type === "line" ? 8 : 100,
  rotation: 0,
  flipX: false,
  flipY: false,
  styles: defaultStyles(),
});

function geometry(type: ShapeType, a: ToolEvent, b: ToolEvent, thickness: number) {
  let dx = b.x - a.x;
  let dy = b.y - a.y;
  if (type === "line") {
    let angle = Math.atan2(dy, dx);
    if (b.shift) angle = Math.round(angle / (Math.PI / 4)) * (Math.PI / 4);
    const len = Math.hypot(dx, dy);
    return { cx: a.x + (Math.cos(angle) * len) / 2, cy: a.y + (Math.sin(angle) * len) / 2, w: len + thickness, h: thickness, rotation: (angle * 180) / Math.PI };
  }
  if (b.shift) {
    const s = Math.max(Math.abs(dx), Math.abs(dy));
    dx = Math.sign(dx || 1) * s;
    dy = Math.sign(dy || 1) * s;
  }
  return { cx: a.x + dx / 2, cy: a.y + dy / 2, w: Math.abs(dx), h: Math.abs(dy), rotation: 0 };
}

export function shapeTool(editor: Editor): Tool {
  const o = { mode: "design" as "design" | "draw", draw: "rect" as DrawType, opacity: 100 };
  const defaults = { value: newShape("rect") };
  let drag: { a: ToolEvent; b: ToolEvent } | null = null;
  let curve: { a: ToolEvent; b: ToolEvent; through: { x: number; y: number } } | null = null;

  const bending = () => o.mode === "draw" && o.draw === "bezier";

  function useType(type: ShapeType, path = defaults.value.path) {
    const was = defaults.value;
    defaults.value = { ...was, type, path, h: type === "line" ? (was.type === "line" ? was.h : 8) : was.type === "line" ? 100 : was.h };
  }

  function drawCurve() {
    const c = curve;
    curve = null;
    const layer = editor.pixelLayer("Drawing a shape");
    const doc = editor.doc;
    if (!c || !layer || !doc) return editor.requestRender();
    const { width: w, height: h } = layer.canvas;
    const v = defaults.value;
    const middle = bendThrough(c.a, c.b, c.through);
    const sheet = createCanvas(w, h);
    const sc = context(sheet);
    sc.translate(-layer.x, -layer.y);
    sc.lineCap = "round";
    sc.lineWidth = v.h;
    sc.strokeStyle = typeof v.fill === "string" ? v.fill : v.fill ? v.fill.stops[0].color : v.styles.outline.color;
    sc.beginPath();
    sc.moveTo(c.a.x, c.a.y);
    sc.quadraticCurveTo(middle.x, middle.y, c.b.x, c.b.y);
    sc.stroke();
    if (doc.selection) {
      sc.setTransform(1, 0, 0, 1, 0, 0);
      sc.globalCompositeOperation = "destination-in";
      sc.drawImage(maskCanvas(cropMask(doc.selection.mask, doc.width, doc.height, layer.x, layer.y, w, h), w, h), 0, 0);
    }
    editor.exec(
      paintStep("Draw curve", pixelsOf(layer), { x: 0, y: 0, w, h }, (ctx) => {
        ctx.globalAlpha = o.opacity / 100;
        ctx.drawImage(sheet, 0, 0);
      }),
    );
  }

  const activeShape = () => (editor.layer?.vector?.kind === "shape" ? editor.layer : null);

  function place(v: ShapeVector, cx: number, cy: number) {
    const canvas = renderVector(v);
    return { canvas, x: Math.round(cx - canvas.width / 2), y: Math.round(cy - canvas.height / 2) };
  }

  function addShape(v: ShapeVector, cx: number, cy: number) {
    const doc = editor.doc!;
    const p = place(v, cx, cy);
    const layer = newLayer(v.type === "path" ? SHAPE_PATHS.find((s) => s.id === v.path)!.label : TYPES.find(([t]) => t === v.type)![1], p.canvas, p.x, p.y);
    layer.vector = v;
    const above = doc.layers.findIndex((l) => l.id === doc.activeId) + 1;
    editor.exec(addLayer("Add shape", doc, layer, above));
  }

  function addCentered() {
    const doc = editor.doc;
    if (!doc) return;
    o.mode = "design";
    const size = Math.round(Math.min(doc.width, doc.height) * 0.5);
    const v = defaults.value;
    addShape({ ...v, w: size, h: v.type === "line" ? v.h : size }, doc.width / 2, doc.height / 2);
  }

  function drawInto(layer: Layer, v: ShapeVector, cx: number, cy: number) {
    const doc = editor.doc!;
    const p = place(v, cx, cy);
    const { width: w, height: h } = layer.canvas;
    const local = { x: p.x - layer.x, y: p.y - layer.y };
    const rect = { x: Math.max(0, local.x), y: Math.max(0, local.y), w: 0, h: 0 };
    rect.w = Math.min(w, local.x + p.canvas.width) - rect.x;
    rect.h = Math.min(h, local.y + p.canvas.height) - rect.y;
    if (rect.w <= 0 || rect.h <= 0) return;
    let shape = p.canvas;
    if (doc.selection) {
      shape = createCanvas(w, h);
      const sc = context(shape);
      sc.drawImage(p.canvas, local.x, local.y);
      sc.globalCompositeOperation = "destination-in";
      sc.drawImage(maskCanvas(cropMask(doc.selection.mask, doc.width, doc.height, layer.x, layer.y, w, h), w, h), 0, 0);
      editor.exec(paintStep("Draw shape", pixelsOf(layer), rect, (ctx) => {
        ctx.globalAlpha = o.opacity / 100;
        ctx.drawImage(shape, 0, 0);
      }));
      return;
    }
    editor.exec(paintStep("Draw shape", pixelsOf(layer), rect, (ctx) => {
      ctx.globalAlpha = o.opacity / 100;
      ctx.drawImage(shape, local.x, local.y);
    }));
  }

  return {
    addCentered,
    id: "shape",
    label: "Shape",
    key: "u",
    icon: icons.shape,
    cursor: "crosshair",
    optionsKey: () => [activeShape()?.id, (activeShape()?.vector as ShapeVector | undefined)?.type, o.mode, o.draw, defaults.value.type, !!editor.layer?.vector].join(),

    down(e) {
      if (!editor.doc) return;
      if (curve) {
        curve.through = e;
        return drawCurve();
      }
      drag = { a: e, b: e };
    },
    hover(e) {
      if (curve) curve.through = e;
    },
    keydown(e) {
      if (!curve || (e.key !== "Enter" && e.key !== "Escape")) return false;
      if (e.key === "Enter") drawCurve();
      else {
        curve = null;
        editor.requestRender();
      }
      return true;
    },
    deactivate() {
      curve = null;
    },
    reset() {
      curve = null;
    },
    move(e) {
      if (!drag) return;
      drag.b = e;
      editor.requestRender();
    },
    up(e) {
      const d = drag;
      drag = null;
      const doc = editor.doc;
      if (!d || !doc) return;
      if (bending()) {
        if (Math.hypot(e.x - d.a.x, e.y - d.a.y) > 2 && editor.pixelLayer("Drawing a shape")) curve = { a: d.a, b: e, through: { x: (d.a.x + e.x) / 2, y: (d.a.y + e.y) / 2 } };
        editor.requestRender();
        return;
      }
      const type = defaults.value.type;
      const g = geometry(type, d.a, e, defaults.value.h);
      if (g.w < 2 || (type !== "line" && g.h < 2)) {
        editor.requestRender();
        return;
      }
      const v: ShapeVector = { ...defaults.value, w: g.w, h: g.h, rotation: g.rotation };
      if (o.mode === "draw") {
        const layer = editor.pixelLayer("Drawing a shape");
        if (layer) drawInto(layer, v, g.cx, g.cy);
        return;
      }
      addShape(v, g.cx, g.cy);
    },

    overlay(ctx) {
      const line = curve ?? (drag && bending() ? { ...drag, through: { x: (drag.a.x + drag.b.x) / 2, y: (drag.a.y + drag.b.y) / 2 } } : null);
      if (line) {
        const [a, b, c] = [line.a, line.b, bendThrough(line.a, line.b, line.through)].map((p) => toScreen(editor.view, p.x, p.y));
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.quadraticCurveTo(c.x, c.y, b.x, b.y);
        twoTone(ctx, () => ctx.stroke());
        return;
      }
      if (!drag) {
        const l = activeShape();
        if (l) outlineLayer(ctx, editor, l);
        return;
      }
      const type = defaults.value.type;
      const g = geometry(type, drag.a, drag.b, defaults.value.h);
      const c = toScreen(editor.view, g.cx, g.cy);
      const z = editor.view.zoom;
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.rotate((g.rotation * Math.PI) / 180);
      ctx.lineWidth = 1;
      ctx.beginPath();
      if (type === "path") {
        ctx.translate((-g.w * z) / 2, (-g.h * z) / 2);
        tracePath(ctx, shapePath(defaults.value.path), g.w * z, g.h * z);
      } else if (type === "ellipse") ctx.ellipse(0, 0, (g.w * z) / 2, (g.h * z) / 2, 0, 0, Math.PI * 2);
      else ctx.rect((-g.w * z) / 2, (-g.h * z) / 2, g.w * z, g.h * z);
      twoTone(ctx, () => ctx.stroke());
      ctx.restore();
    },

    options() {
      const mode = segmented([["design", "Design"], ["draw", "Draw"]], () => o.mode, (m) => {
        o.mode = m;
        if (m === "draw") pickDraw(o.draw);
        editor.changed();
      });
      const labeled = (label: string, control: HTMLElement) => el("span", { class: "field" }, el("span", { class: "field-label" }, label), control);
      if (o.mode === "draw") return el("div", { class: "options" }, labeled("Mode", mode), ...drawOptions());
      const layer = activeShape();
      const now = layer?.vector as ShapeVector | undefined;
      const setType = (type: ShapeType) => {
        useType(type);
        if (layer && now && now.type !== "line" && type !== "line") {
          const t = layerTarget<ShapeVector>(editor, layer);
          t.live((x) => ({ ...x, type }));
          t.commit("Shape type");
        }
        editor.changed();
      };
      return el(
        "div",
        { class: "options" },
        labeled("Mode", mode),
        labeled("Type", iconSegmented(TYPES, () => now?.type ?? defaults.value.type, setType)),
        ...shapeControls(layer ? layerTarget(editor, layer) : defaultsTarget(defaults)),
        layer ? objectActions(editor, "Add shape", addCentered) : button("Add shape", addCentered),
      );
    },
  };

  function pickDraw(type: DrawType) {
    o.draw = type;
    curve = null;
    if (type === "triangle" || type === "heart") useType("path", type);
    else useType(type === "bezier" ? "line" : type);
  }

  function drawOptions() {
    if (editor.layer?.vector) return [el("span", {}, "Select an image layer to draw on it, or switch to Design.")];
    const target = defaultsTarget(defaults);
    const outline = (patch: Partial<ShapeVector["styles"]["outline"]>) => {
      const v = defaults.value;
      defaults.value = { ...v, styles: { ...v.styles, outline: { ...v.styles.outline, ...patch } } };
    };
    const line = o.draw === "line" || o.draw === "bezier";
    let kept = defaults.value.styles.outline.color;
    const type = iconSegmented(DRAW_TYPES, () => o.draw, (t) => {
      pickDraw(t);
      editor.changed();
    });
    return [
      el("span", { class: "field" }, el("span", { class: "field-label" }, "Type"), type),
      slider("Opacity", 1, 100, () => o.opacity, (v) => (o.opacity = v), "%").el,
      shapeFill(target),
      ...(line
        ? []
        : [
            slider("Outline", 0, 100, () => (defaults.value.styles.outline.on ? defaults.value.styles.outline.width : 0), (width) => outline({ on: width > 0, width: width || defaults.value.styles.outline.width }), "px").el,
            colorField("Color", () => defaults.value.styles.outline.color, (color) => outline({ color }), () => (kept = defaults.value.styles.outline.color), () => outline({ color: kept })),
          ]),
      ...shapeDetails(target),
      ...(o.draw === "bezier" ? [el("span", { class: "hint" }, "Drag a line, move to bend it, click to finish.")] : []),
    ];
  }
}
