import { addLayer } from "../commands";
import { rotate } from "../box";
import { newLayer, type Layer } from "../doc";
import type { Editor } from "../editor";
import { normRect } from "../geometry";
import { button, el, twoTone } from "../ui/controls";
import { icons } from "../ui/icons";
import { outlinePicker, type Outline } from "../ui/glyphs";
import { frameControls, layerTarget, objectActions } from "../ui/vectorControls";
import { applyState, changeVector, defaultStyles, framedImage, rendered, renderVector, stateOf, type FrameContent, type Vector, type VectorState } from "../vector";
import { toScreen } from "../view";
import { hitVector, outlineLayer } from "./textTool";
import type { Tool, ToolEvent } from "./tool";

type FrameVector = FrameContent & Vector;

const newFrame = (outline: Outline, w: number, h: number): FrameVector => ({
  kind: "frame",
  shape: outline.type,
  path: outline.path,
  image: null,
  fit: "cover",
  zoom: 1,
  panX: 0,
  panY: 0,
  w,
  h,
  rotation: 0,
  flipX: false,
  flipY: false,
  styles: defaultStyles(),
});

export function frameTool(editor: Editor, pickImage: () => Promise<HTMLCanvasElement | null>): Tool {
  const o = { outline: { type: "rect", path: "" } as Outline };
  let drag: { a: ToolEvent; b: ToolEvent } | null = null;
  let pan: { layer: Layer; from: VectorState; origin: ToolEvent } | null = null;

  const activeFrame = () => (editor.layer?.vector?.kind === "frame" ? editor.layer : null);

  const frameOf = (layer: Layer | null) => (layer?.vector?.kind === "frame" ? layer.vector : null);
  const grabbable = (e: ToolEvent) => {
    const layer = activeFrame();
    return layer && frameOf(layer)!.image && hitVector(editor, e, "frame") === layer ? layer : null;
  };

  function add(x: number, y: number, w: number, h: number) {
    const doc = editor.doc!;
    const v = newFrame(o.outline, w, h);
    const canvas = renderVector(v);
    const layer = newLayer("Frame", canvas, Math.round(x + w / 2 - canvas.width / 2), Math.round(y + h / 2 - canvas.height / 2));
    layer.vector = v;
    const above = doc.layers.findIndex((l) => l.id === doc.activeId) + 1;
    editor.exec(addLayer("Add frame", doc, layer, above));
  }

  async function setImage(layer = activeFrame()) {
    const tab = editor.active;
    if (!layer || !tab) return;
    try {
      const image = await pickImage();
      if (!image || layer.vector?.kind !== "frame") return;
      editor.deliver(tab, changeVector("Set frame image", layer, stateOf(layer), rendered(layer, { ...layer.vector, image, zoom: 1, panX: 0, panY: 0 })));
    } catch (err) {
      editor.notify(`Error: ${(err as Error).message}`);
    }
  }

  function addCentered() {
    const doc = editor.doc;
    if (!doc) return;
    const s = Math.round(Math.min(doc.width, doc.height) * 0.5);
    add((doc.width - s) / 2, (doc.height - s) / 2, s, s);
  }

  return {
    addCentered,
    edit: (layer) => void setImage(layer),
    id: "frame",
    label: "Frame",
    key: "n",
    icon: icons.frame,
    cursor: "crosshair",
    optionsKey: () => `${activeFrame()?.id ?? "none"}:${!!frameOf(activeFrame())?.image}`,
    cursorAt: (e) => (pan ? "grabbing" : grabbable(e) ? "grab" : "crosshair"),

    down(e) {
      const doc = editor.doc;
      if (!doc) return;
      const held = grabbable(e);
      if (held) {
        pan = { layer: held, from: stateOf(held), origin: e };
        return;
      }
      const hit = hitVector(editor, e, "frame");
      if (hit) {
        doc.activeId = hit.id;
        editor.changed();
        return;
      }
      drag = { a: e, b: e };
    },
    move(e) {
      if (pan) {
        const v = pan.from.vector as FrameVector;
        const [dx, dy] = rotate(e.x - pan.origin.x, e.y - pan.origin.y, (-v.rotation * Math.PI) / 180);
        const moved = { ...v, panX: v.panX + ((v.flipX ? -1 : 1) * dx) / v.w, panY: v.panY + ((v.flipY ? -1 : 1) * dy) / v.h };
        const at = framedImage(v.image!.width, v.image!.height, moved);
        const middle = framedImage(v.image!.width, v.image!.height, { ...v, panX: 0, panY: 0 });
        applyState(pan.layer, rendered(pan.layer, { ...moved, panX: (at.x - middle.x) / v.w, panY: (at.y - middle.y) / v.h }));
        editor.requestRender();
        return;
      }
      if (!drag) return;
      drag.b = e;
      editor.requestRender();
    },
    up() {
      if (pan) {
        const { layer, from } = pan;
        pan = null;
        if (layer.vector !== from.vector) editor.record(changeVector("Position frame image", layer, from, stateOf(layer)));
        return;
      }
      const d = drag;
      drag = null;
      if (!d) return;
      const r = normRect(d.a.x, d.a.y, d.b.x, d.b.y);
      if (r.w < 8 || r.h < 8) {
        editor.requestRender();
        return;
      }
      add(r.x, r.y, r.w, r.h);
    },
    overlay(ctx) {
      if (drag) {
        const a = toScreen(editor.view, drag.a.x, drag.a.y);
        const b = toScreen(editor.view, drag.b.x, drag.b.y);
        twoTone(ctx, () => ctx.strokeRect(Math.min(a.x, b.x) + 0.5, Math.min(a.y, b.y) + 0.5, Math.abs(b.x - a.x), Math.abs(b.y - a.y)));
        return;
      }
      const l = activeFrame();
      if (l) outlineLayer(ctx, editor, l);
    },
    options() {
      const layer = activeFrame();
      if (layer) {
        const hint = frameOf(layer)!.image ? [el("span", { class: "hint" }, "Drag the image to position it.")] : [];
        return el("div", { class: "options" }, ...frameControls(layerTarget(editor, layer), () => setImage()), objectActions(editor, "Add frame", addCentered), ...hint);
      }
      return el(
        "div",
        { class: "options" },
        button("Add frame", addCentered),
outlinePicker(true, () => o.outline, (outline) => (o.outline = outline)),
        el("span", { class: "hint" }, "Drag to draw a frame, then Set image."),
      );
    },
  };
}
