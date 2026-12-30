import { changeSelection, compound, moveLayer, pixelEdit, pixelsOf, setLayerProp } from "../commands";
import { context, createCanvas, type Layer } from "../doc";
import type { Editor } from "../editor";
import type { Command } from "../history";
import { duplicate } from "../layers";
import { cropMask, isEmpty, makeSelection, maskCanvas } from "../selection";
import { button, el } from "../ui/controls";
import { icons } from "../ui/icons";
import type { Tool, ToolEvent } from "./tool";

interface Lift {
  layer: Layer;
  hole: HTMLCanvasElement;
  piece: HTMLCanvasElement;
  before: ImageData;
}

export function moveTool(editor: Editor): Tool {
  let drag: { layer: Layer; from: { x: number; y: number }; origin: ToolEvent; lift: Lift | null } | null = null;

  function lift(layer: Layer): Lift | null {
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

  const offset = (e: ToolEvent) => (drag ? { dx: Math.round(e.x - drag.origin.x), dy: Math.round(e.y - drag.origin.y) } : { dx: 0, dy: 0 });

  let nudged: { command: Command; to: { x: number; y: number } } | null = null;

  function nudge(dx: number, dy: number) {
    const layer = editor.unlocked("move it");
    if (!layer) return;
    const to = { x: layer.x + dx, y: layer.y + dy };
    if (nudged && nudged.command === editor.history.current && editor.dirty) {
      Object.assign(nudged.to, to);
      Object.assign(layer, to);
      editor.changed();
      return;
    }
    const command = moveLayer(layer, { x: layer.x, y: layer.y }, to);
    nudged = { command, to };
    editor.exec(command);
  }

  const tool: Tool = {
    id: "move",
    label: "Arrange",
    key: "v",
    icon: icons.move,
    cursor: "move",
    optionsKey: () => `${editor.layer?.id}:${editor.layer?.locked}`,
    options() {
      const layer = editor.layer;
      if (!layer?.locked) return el("div", { class: "options" });
      return el(
        "div",
        { class: "options" },
        button("Unlock", () => editor.exec(setLayerProp("Unlock layer", layer, "locked", true, false))),
        button("Duplicate", () => duplicate(editor)),
        el("span", {}, "Layer is locked in position, unlock to enable transforms."),
      );
    },

    down(e) {
      const layer = editor.doc?.selection ? editor.pixelLayer("Moving selected pixels") : editor.unlocked("move it");
      if (!layer) return;
      const l = editor.doc?.selection ? lift(layer) : null;
      if (editor.doc?.selection && !l) return;
      drag = { layer, from: { x: layer.x, y: layer.y }, origin: e, lift: l };
      if (l) {
        editor.preview = {
          layerId: layer.id,
          space: "layer",
          draw(ctx) {
            const { dx, dy } = editor.selectionOffset;
            ctx.drawImage(l.hole, 0, 0);
            ctx.drawImage(l.piece, dx, dy);
          },
        };
      }
    },

    move(e) {
      if (!drag) return;
      const { dx, dy } = offset(e);
      if (drag.lift) editor.selectionOffset = { dx, dy };
      else {
        drag.layer.x = drag.from.x + dx;
        drag.layer.y = drag.from.y + dy;
      }
      editor.requestRender();
    },

    up(e) {
      if (!drag) return;
      const { layer, from, lift: l } = drag;
      const { dx, dy } = offset(e);
      drag = null;
      editor.preview = null;
      editor.selectionOffset = { dx: 0, dy: 0 };
      if (!l) {
        if (layer.x !== from.x || layer.y !== from.y) editor.record(moveLayer(layer, from, { x: layer.x, y: layer.y }));
        return;
      }
      if (dx === 0 && dy === 0) {
        editor.requestRender();
        return;
      }
      const doc = editor.doc!;
      const { width: w, height: h } = layer.canvas;
      const out = createCanvas(w, h);
      const oc = context(out);
      oc.drawImage(l.hole, 0, 0);
      oc.drawImage(l.piece, dx, dy);
      const after = oc.getImageData(0, 0, w, h);
      const sel = doc.selection!;
      const moved = makeSelection(cropMask(sel.mask, doc.width, doc.height, -dx, -dy, doc.width, doc.height), doc.width, doc.height);
      editor.exec(compound("Move selection", [pixelEdit("Move selection", pixelsOf(layer), { x: 0, y: 0, w, h }, l.before, after), changeSelection("Move selection", doc, sel, moved)]));
    },

    keydown(e) {
      const step = e.shiftKey ? 10 : 1;
      const by = ({ ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] } as Record<string, [number, number]>)[e.key];
      if (!by || !editor.layer) return false;
      if (editor.doc!.selection) {
        const at = (x: number, y: number): ToolEvent => ({ x, y, sx: x, sy: y, alt: false, shift: false });
        tool.down!(at(0, 0));
        tool.up!(at(...by));
      } else nudge(...by);
      return true;
    },
  };
  return tool;
}
