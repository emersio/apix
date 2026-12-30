import { liveImage, placed, sourceOf } from "../arrange";
import { corners, resizeBox, turnBox, type Box } from "../box";
import { changeSelection, compound, moveLayer, pixelEdit, pixelsOf, setLayerProp } from "../commands";
import { context, createCanvas, type Layer } from "../doc";
import { flipLayer, rotateLayer } from "../edit";
import type { Editor } from "../editor";
import { intersect, union, type Rect } from "../geometry";
import type { Command } from "../history";
import { deleteLayers, duplicate } from "../layers";
import { prefs, setPref } from "../prefs";
import { layersAt, movable, pick, picked, togglePick } from "../picked";
import { cropMask, isEmpty, makeSelection, maskCanvas } from "../selection";
import { snapMove, type Guide } from "../snap";
import { quadBounds } from "../transform";
import { button, checkbox, el, icon, popup, segmented } from "../ui/controls";
import { icons } from "../ui/icons";
import { theme } from "../ui/theme";
import { changeVector, stateOf } from "../vector";
import { toScreen } from "../view";
import { drawBox, grabAt, grabCursor, type Grab } from "./boxHandles";
import type { Tool, ToolEvent } from "./tool";

const SNAP_REACH = 5;
const GUIDE_OVERHANG = 20;
const DOUBLE_CLICK_MS = 350;
const QUARTER_STEP = Math.PI / 12;

interface Lift {
  layer: Layer;
  hole: HTMLCanvasElement;
  piece: HTMLCanvasElement;
  before: ImageData;
}

type Gesture =
  | { kind: "lift"; origin: ToolEvent; lift: Lift }
  | { kind: "move"; origin: ToolEvent; layers: Layer[]; from: { x: number; y: number }[]; bounds: Rect; others: Rect[] }
  | { kind: "box"; origin: ToolEvent; grab: Grab; start: Box; now: Box; parts: { layer: Layer; box: Box; draw: ReturnType<typeof liveImage> }[] }
  | { kind: "band"; origin: ToolEvent; to: ToolEvent };

const boundsOf = (l: Layer): Rect => (l.vector ? quadBounds(corners(sourceOf(l).box)) : { x: l.x, y: l.y, w: l.canvas.width, h: l.canvas.height });

export function moveTool(editor: Editor, startTransform: (mode: "free" | "distort") => void = () => {}): Tool {
  const o = { aspect: "fixed" as "fixed" | "free", auto: true };
  let gesture: Gesture | null = null;
  let guides: Guide[] = [];
  let fields: Record<"x" | "y" | "w" | "h", HTMLInputElement> | null = null;
  let lastDown = { t: -Infinity, id: 0 };
  let openText: Layer | null = null;

  function liftSelection(layer: Layer): Lift | null {
    const doc = editor.doc!;
    const { width: w, height: h } = layer.canvas;
    const local = cropMask(doc.selection!.mask, doc.width, doc.height, layer.x, layer.y, w, h);
    if (isEmpty(local)) {
      editor.notify("The selection does not cover the active layer.");
      return null;
    }
    const mask = maskCanvas(local, w, h);
    const piece = createCanvas(w, h);
    const pc = context(piece);
    pc.drawImage(layer.canvas, 0, 0);
    pc.globalCompositeOperation = "destination-in";
    pc.drawImage(mask, 0, 0);
    const hole = createCanvas(w, h);
    const hc = context(hole);
    hc.drawImage(layer.canvas, 0, 0);
    hc.globalCompositeOperation = "destination-out";
    hc.drawImage(mask, 0, 0);
    return { layer, hole, piece, before: context(layer.canvas).getImageData(0, 0, w, h) };
  }

  function dropSelection({ layer, hole, piece, before }: Lift, dx: number, dy: number) {
    const doc = editor.doc!;
    const { width: w, height: h } = layer.canvas;
    const out = createCanvas(w, h);
    const oc = context(out);
    oc.drawImage(hole, 0, 0);
    oc.drawImage(piece, dx, dy);
    const after = oc.getImageData(0, 0, w, h);
    const sel = doc.selection!;
    const moved = makeSelection(cropMask(sel.mask, doc.width, doc.height, -dx, -dy, doc.width, doc.height), doc.width, doc.height);
    editor.exec(compound("Move selection", [pixelEdit("Move selection", pixelsOf(layer), { x: 0, y: 0, w, h }, before, after), changeSelection("Move selection", doc, sel, moved)]));
  }

  const resizable = () => (editor.doc && !editor.doc.selection ? picked(editor.doc).filter((l) => !l.locked) : []);

  function boxOf(layers: Layer[]): Box | null {
    if (layers.length === 1) return sourceOf(layers[0]).box;
    const r = layers.reduce<Rect | null>((sum, l) => union(sum, boundsOf(l)), null);
    return r && { cx: r.x + r.w / 2, cy: r.y + r.h / 2, w: r.w, h: r.h, rot: 0 };
  }

  const handles = (layers: Layer[]) => ({ edges: layers.length === 1 && o.aspect === "free", knob: layers.length === 1 });

  function within(start: Box, now: Box, part: Box): Box {
    if (part === start) return now;
    const f = now.w / start.w;
    return { ...part, w: part.w * f, h: part.h * f, cx: now.cx + (part.cx - start.cx) * f, cy: now.cy + (part.cy - start.cy) * f };
  }

  function commitBoxes(label: string, boxes: { layer: Layer; box: Box }[]) {
    const commands = boxes.map(({ layer, box }) => placed(label, layer, box, prefs().smooth));
    if (commands.some((c) => !c)) return editor.notify("The transformed layer would be too small or too large.");
    editor.exec(commands.length === 1 ? commands[0]! : compound(label, commands as Command[]));
  }

  let nudged: { command: Command; to: { layer: Layer; x: number; y: number }[] } | null = null;

  function shift(dx: number, dy: number, coalesce: boolean) {
    const layers = movable(editor.doc!);
    if (!layers.length) return void editor.unlocked("move it");
    if (coalesce && nudged && nudged.command === editor.history.current && editor.dirty) {
      for (const to of nudged.to) {
        to.x += dx;
        to.y += dy;
        Object.assign(to.layer, { x: to.x, y: to.y });
      }
      editor.changed();
      return;
    }
    const to = layers.map((layer) => ({ layer, x: layer.x + dx, y: layer.y + dy }));
    const from = layers.map((l) => ({ x: l.x, y: l.y }));
    const command: Command = {
      label: "Move",
      redo: () => to.forEach((t) => Object.assign(t.layer, { x: t.x, y: t.y })),
      undo: () => layers.forEach((l, i) => Object.assign(l, from[i])),
    };
    nudged = { command, to };
    editor.exec(command);
  }

  function startMove(e: ToolEvent, doc = editor.doc!) {
    const layers = movable(doc);
    if (!layers.length) return;
    gesture = {
      kind: "move",
      origin: e,
      layers,
      from: layers.map((l) => ({ x: l.x, y: l.y })),
      bounds: layers.reduce<Rect | null>((sum, l) => union(sum, boundsOf(l)), null)!,
      others: doc.layers.filter((l) => l.visible && !layers.includes(l)).map(boundsOf),
    };
  }

  function startBox(e: ToolEvent, grab: Grab, start: Box, layers: Layer[]) {
    const parts = layers.map((layer) => ({ layer, box: layers.length === 1 ? start : sourceOf(layer).box, draw: liveImage(layer) }));
    const g: Gesture = { kind: "box", origin: e, grab, start, now: start, parts };
    gesture = g;
    editor.preview = {
      layerId: layers[0].id,
      also: layers.slice(1).map((l) => l.id),
      space: "doc",
      draw(ctx, layer) {
        const part = parts.find((p) => p.layer === layer)!;
        part.draw(ctx, within(g.start, g.now, part.box), prefs().smooth);
      },
    };
  }

  function boxAfter(g: Extract<Gesture, { kind: "box" }>, e: ToolEvent): Box {
    const { grab, start, origin } = g;
    if (grab === "rotate") {
      let angle = Math.atan2(e.y - start.cy, e.x - start.cx) - Math.atan2(origin.y - start.cy, origin.x - start.cx);
      if (e.shift) angle = Math.round((start.rot + angle) / QUARTER_STEP) * QUARTER_STEP - start.rot;
      return turnBox(start, start.cx, start.cy, angle);
    }
    const next = resizeBox(start, grab.su, grab.sv, e.x, e.y, g.parts.length > 1 || (o.aspect === "fixed") !== e.shift);
    const lost = Math.abs(next.w) < 1 || Math.abs(next.h) < 1;
    return lost || (g.parts.length > 1 && next.w * start.w <= 0) || (g.parts.length > 1 && next.h * start.h <= 0) ? g.now : next;
  }

  function pickOnCanvas(e: ToolEvent) {
    const doc = editor.doc!;
    const hit = layersAt(doc, e.x, e.y)[0] as Layer | undefined;
    const now = performance.now();
    if (hit?.vector?.kind === "text" && lastDown.id === hit.id && now - lastDown.t < DOUBLE_CLICK_MS) openText = hit;
    lastDown = { t: now, id: hit?.id ?? 0 };
    if (hit && e.shift) togglePick(doc, hit.id);
    else if (hit && !picked(doc).includes(hit)) pick(doc, [hit.id]);
    else return hit;
    editor.maskTarget = false;
    editor.changed();
    return hit;
  }

  const banded = (a: ToolEvent, b: ToolEvent): Rect => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) });

  const field = (label: string, set: (v: number) => void) => {
    const input = el("input", { type: "number", class: "num", ariaLabel: label });
    input.addEventListener("change", () => {
      const v = Math.round(Number(input.value));
      if (input.value !== "" && Number.isFinite(v)) set(v);
      input.blur();
      editor.requestRender();
    });
    return input;
  };

  function setSize(side: "w" | "h", value: number) {
    const layers = resizable();
    const start = boxOf(layers);
    if (!start || value < 1) return;
    const size = { w: start.w, h: start.h, [side]: value * Math.sign(start[side] || 1) };
    if (layers.length > 1 || o.aspect === "fixed") {
      if (side === "w") size.h = (start.h * size.w) / start.w;
      else size.w = (start.w * size.h) / start.h;
    }
    const resized = { ...start, ...size };
    const [held] = corners(start);
    const [loose] = corners(resized);
    const now = { ...resized, cx: resized.cx + held[0] - loose[0], cy: resized.cy + held[1] - loose[1] };
    commitBoxes("Resize", layers.map((layer) => ({ layer, box: within(start, now, layers.length === 1 ? start : sourceOf(layer).box) })));
  }

  function setPosition(axis: "x" | "y", value: number) {
    const box = boxOf(resizable());
    if (!box) return;
    const at = Math.round(axis === "x" ? box.cx - Math.abs(box.w) / 2 : box.cy - Math.abs(box.h) / 2);
    if (value !== at) shift(axis === "x" ? value - at : 0, axis === "y" ? value - at : 0, false);
  }

  const act = (label: string, svg: string, run: () => void) => {
    const b = el("button", { type: "button", class: "icon-btn", title: label }, icon(svg));
    b.addEventListener("click", run);
    return b;
  };

  function settings() {
    const b = el("button", { type: "button", class: "gear", title: "Tool settings" }, icon(icons.gear), icon(icons.chevronDown));
    const flag = (label: string, key: "guides" | "snap" | "smooth") => checkbox(label, () => prefs()[key], (v) => setPref(key, v));
    popup(b, () => [el("h3", {}, "Tool settings"), checkbox("Auto select layer", () => o.auto, (v) => (o.auto = v)), flag("Show guides", "guides"), flag("Snap to guides", "snap"), flag("Smooth scaling", "smooth")], "popover tool-settings");
    return b;
  }

  function selectionOptions(layer: Layer) {
    if (layer.vector) {
      const run = () => editor.exec(changeVector("Rasterize layer", layer, stateOf(layer), { ...stateOf(layer), vector: null }));
      return [button("Rasterize", run), el("span", {}, `Rasterize the ${layer.vector.kind} layer to move the selected area.`)];
    }
    return [
      button("Transform", () => startTransform("free")),
      button("Distort", () => startTransform("distort")),
      el("span", {}, "Drag to move the selected area."),
    ];
  }

  function layerOptions(count: number) {
    const num = (label: string, set: (v: number) => void) => {
      const input = field(label, set);
      return { input, el: el("label", { class: "axis" }, el("span", {}, label), input) };
    };
    const x = num("X", (v) => setPosition("x", v));
    const y = num("Y", (v) => setPosition("y", v));
    const w = num("W", (v) => setSize("w", v));
    const h = num("H", (v) => setSize("h", v));
    fields = { x: x.input, y: y.input, w: w.input, h: h.input };
    const fixed = count > 1 || o.aspect === "fixed";
    const parts: HTMLElement[] = [];
    if (count === 1) {
      const aspect = segmented([["fixed", "Fixed"], ["free", "Free"]], () => o.aspect, (v) => {
        o.aspect = v;
        editor.changed();
      });
      parts.push(el("span", { class: "field" }, el("span", { class: "field-label" }, "Aspect"), aspect));
    }
    parts.push(
      el("span", { class: "field" }, el("span", { class: "field-label" }, "Pos"), x.el, y.el),
      el("span", { class: "field size" }, el("span", { class: "field-label" }, "Size"), w.el, fixed ? icon(icons.lock) : "×", h.el),
    );
    if (count === 1) {
      parts.push(
        el(
          "span",
          { class: "acts" },
          act("Rotate left", icons.rotateLeft, () => rotateLayer(editor, "ccw")),
          act("Rotate right", icons.rotateRight, () => rotateLayer(editor, "cw")),
          act("Flip horizontal", icons.flipH, () => flipLayer(editor, "h")),
          act("Flip vertical", icons.flipV, () => flipLayer(editor, "v")),
        ),
      );
    }
    parts.push(el("span", { class: "acts" }, act("Duplicate layer", icons.duplicate, () => duplicate(editor)), act("Delete layer", icons.trash, () => deleteLayers(editor))), settings());
    return parts;
  }

  const tool: Tool = {
    id: "move",
    label: "Arrange",
    key: "v",
    icon: icons.move,
    cursor: "move",
    optionsKey() {
      const doc = editor.doc;
      if (!doc) return "";
      return [!!doc.selection, editor.layer?.vector?.kind, o.aspect, ...picked(doc).map((l) => `${l.id}:${l.locked}`)].join();
    },
    options() {
      const doc = editor.doc;
      const layer = editor.layer;
      fields = null;
      const row = (parts: (HTMLElement | string)[]) => el("div", { class: "options" }, ...parts);
      if (!doc || !layer) return row([]);
      if (doc.selection) return row(selectionOptions(layer));
      const count = resizable().length;
      if (count) return row(layerOptions(count));
      return row([
        button("Unlock", () => {
          const locked = picked(doc);
          editor.exec(compound("Unlock layer", locked.map((l) => setLayerProp("Unlock layer", l, "locked", true, false))));
        }),
        button("Duplicate", () => duplicate(editor)),
        el("span", {}, "Layer is locked in position, unlock to enable transforms."),
      ]);
    },

    cursorAt(e) {
      if (gesture?.kind === "box") return gesture.grab === "rotate" ? "grabbing" : grabCursor(editor, gesture.now, gesture.grab, e);
      const doc = editor.doc;
      if (!doc) return "default";
      if (doc.selection || gesture) return gesture?.kind === "band" ? "default" : "move";
      const layers = resizable();
      const box = boxOf(layers);
      const grab = box && grabAt(editor, box, e, handles(layers));
      if (box && grab) return grabCursor(editor, box, grab, e);
      if (!o.auto) return "move";
      const hit = layersAt(doc, e.x, e.y)[0] as Layer | undefined;
      return hit && !hit.locked ? "move" : "default";
    },

    down(e) {
      const doc = editor.doc;
      if (!doc) return;
      if (doc.selection) {
        const layer = editor.pixelLayer("Moving selected pixels");
        const lift = layer && liftSelection(layer);
        if (!lift) return;
        gesture = { kind: "lift", origin: e, lift };
        editor.preview = {
          layerId: lift.layer.id,
          space: "layer",
          draw(ctx) {
            const { dx, dy } = editor.selectionOffset;
            ctx.drawImage(lift.hole, 0, 0);
            ctx.drawImage(lift.piece, dx, dy);
          },
        };
        return;
      }
      const layers = resizable();
      const box = boxOf(layers);
      const grab = box && grabAt(editor, box, e, handles(layers));
      if (box && grab) return startBox(e, grab, box, layers);
      if (!o.auto) {
        if (editor.unlocked("move it")) startMove(e);
        return;
      }
      const hit = pickOnCanvas(e);
      if (!hit || hit.locked) gesture = { kind: "band", origin: e, to: e };
      else if (!e.shift) startMove(e);
    },

    move(e) {
      const g = gesture;
      if (!g) return;
      const dx = Math.round(e.x - g.origin.x);
      const dy = Math.round(e.y - g.origin.y);
      if (g.kind === "lift") editor.selectionOffset = { dx, dy };
      else if (g.kind === "band") g.to = e;
      else if (g.kind === "box") g.now = boxAfter(g, e);
      else {
        const doc = editor.doc!;
        const at = { ...g.bounds, x: g.bounds.x + dx, y: g.bounds.y + dy };
        const s = snapMove(at, g.others, { w: doc.width, h: doc.height }, prefs().snap ? SNAP_REACH / editor.view.zoom : 0);
        guides = prefs().guides ? s.guides : [];
        g.layers.forEach((l, i) => {
          l.x = Math.round(g.from[i].x + dx + s.dx);
          l.y = Math.round(g.from[i].y + dy + s.dy);
        });
      }
      editor.requestRender();
    },

    up(e) {
      const g = gesture;
      gesture = null;
      guides = [];
      const text = openText;
      openText = null;
      if (!g) return;
      editor.preview = null;
      editor.selectionOffset = { dx: 0, dy: 0 };
      const dx = Math.round(e.x - g.origin.x);
      const dy = Math.round(e.y - g.origin.y);
      if (g.kind === "lift" && (dx || dy)) return dropSelection(g.lift, dx, dy);
      if (g.kind === "move") {
        const moved = g.layers.map((l, i) => moveLayer(l, g.from[i], { x: l.x, y: l.y }));
        if (g.layers.some((l, i) => l.x !== g.from[i].x || l.y !== g.from[i].y)) return editor.record(moved.length === 1 ? moved[0] : compound("Move", moved));
        if (text) {
          const editorTool = editor.tools.find((t) => t.id === "text")!;
          editor.setTool(editorTool);
          editorTool.edit!(text);
        }
      }
      if (g.kind === "box" && g.now !== g.start) {
        commitBoxes(g.grab === "rotate" ? "Rotate" : "Resize", g.parts.map(({ layer, box }) => ({ layer, box: within(g.start, g.now, box) })));
      }
      if (g.kind === "band" && Math.hypot(g.to.sx - g.origin.sx, g.to.sy - g.origin.sy) > 3) {
        const doc = editor.doc!;
        const area = banded(g.origin, g.to);
        const inside = doc.layers.filter((l) => l.visible && !l.locked && intersect(area, boundsOf(l)));
        if (inside.length) {
          pick(doc, inside.map((l) => l.id));
          editor.maskTarget = false;
          return editor.changed();
        }
      }
      editor.requestRender();
    },

    deactivate() {
      gesture = null;
      guides = [];
    },

    keydown(e) {
      const step = e.shiftKey ? 10 : 1;
      const by = ({ ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] } as Record<string, [number, number]>)[e.key];
      if (!by || !editor.layer) return false;
      if (editor.doc!.selection) {
        const layer = editor.pixelLayer("Moving selected pixels");
        const lift = layer && liftSelection(layer);
        if (lift) dropSelection(lift, ...by);
      } else shift(...by, true);
      return true;
    },

    overlay(ctx) {
      const layers = resizable();
      const g = gesture;
      const box = g?.kind === "box" ? g.now : boxOf(layers);
      if (box) {
        const { edges, knob } = handles(layers);
        drawBox(ctx, editor, box, { handles: !g || g.kind === "band", edges, knob });
        if (fields) {
          const values = { x: box.cx - Math.abs(box.w) / 2, y: box.cy - Math.abs(box.h) / 2, w: Math.abs(box.w), h: Math.abs(box.h) };
          for (const key of ["x", "y", "w", "h"] as const) if (document.activeElement !== fields[key]) fields[key].value = String(Math.round(values[key]));
        }
      }
      ctx.lineWidth = 1;
      for (const line of guides) {
        const over = line.canvas ? GUIDE_OVERHANG : 0;
        const at = (along: number) => (line.axis === "x" ? toScreen(editor.view, line.at, along) : toScreen(editor.view, along, line.at));
        const a = at(line.from);
        const b = at(line.to);
        ctx.strokeStyle = line.canvas ? "#ff00ff" : "#2ee6a0";
        ctx.beginPath();
        if (line.axis === "x") {
          ctx.moveTo(Math.round(a.x) + 0.5, a.y - over);
          ctx.lineTo(Math.round(b.x) + 0.5, b.y + over);
        } else {
          ctx.moveTo(a.x - over, Math.round(a.y) + 0.5);
          ctx.lineTo(b.x + over, Math.round(b.y) + 0.5);
        }
        ctx.stroke();
      }
      if (g?.kind === "band") {
        ctx.strokeStyle = theme.accentColor;
        ctx.lineWidth = 2;
        ctx.strokeRect(Math.min(g.origin.sx, g.to.sx), Math.min(g.origin.sy, g.to.sy), Math.abs(g.to.sx - g.origin.sx), Math.abs(g.to.sy - g.origin.sy));
      }
    },
  };
  return tool;
}
