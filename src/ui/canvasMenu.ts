import type { Actions } from "../actions";
import { compound, setLayerProp } from "../commands";
import type { Editor } from "../editor";
import { layersAt, pick, picked } from "../picked";
import { layerTarget } from "./vectorControls";
import { popupMenu, type PopupItem } from "./popupMenu";
import type { FrameContent, Vector } from "../vector";

export function canvasMenu(editor: Editor, actions: Actions, at: { left: number; top: number; x: number; y: number }) {
  const doc = editor.doc;
  if (!doc) return;
  const under = layersAt(doc, at.x, at.y);
  const choose = (id: number) => {
    pick(doc, [id]);
    editor.maskTarget = false;
    editor.changed();
  };
  if (under.length && !under.some((l) => picked(doc).includes(l))) choose(under[0].id);
  const layer = editor.layer;
  if (!layer) return;
  const chosen = picked(doc);

  const flag = (key: "visible" | "locked", on: string, off: string): PopupItem => {
    const to = !layer[key];
    const label = to ? on : off;
    return { label, run: () => editor.exec(compound(label, chosen.map((l) => setLayerProp(label, l, key, l[key], to)))) };
  };
  const named = (action: PopupItem, label: string): PopupItem => ({ ...action, label });
  const tool = (id: string) => editor.tools.find((t) => t.id === id)!;
  const own: PopupItem[] = [];
  if (chosen.length === 1) {
    if (layer.vector?.kind === "text") {
      own.push({
        label: "Edit text",
        run: () => {
          editor.setTool(tool("text"));
          tool("text").edit!(layer);
        },
      });
    }
    if (layer.vector?.kind === "frame") {
      const frame = layerTarget<FrameContent & Vector>(editor, layer);
      const change = (label: string, patch: Partial<FrameContent>) => ({
        label,
        run: () => {
          frame.live((v) => ({ ...v, ...patch }));
          frame.commit(label);
        },
      });
      const fit = layer.vector.fit === "cover" ? change("Fit image inside frame", { fit: "contain" }) : change("Fill frame with image", { fit: "cover" });
      own.push({ label: layer.vector.image ? "Change image" : "Set image", run: () => tool("frame").edit!(layer) });
      if (layer.vector.image) own.push({ label: "Position image", run: () => editor.setTool(tool("frame")) }, fit, change("Remove image", { image: null }));
    }
    if (layer.vector) own.push(named(actions.rasterize, "Rasterize"));
    if (layer.mask) own.push(actions.applyMask, named(actions.removeMask, "Delete mask"));
  }
  popupMenu(at.left, at.top, [
    flag("visible", "Show layer", "Hide layer"),
    flag("locked", "Lock layer", "Unlock layer"),
    "-",
    ...(own.length ? [...own, "-" as const] : []),
    named(actions.cut, doc.selection ? "Cut" : "Cut layer"),
    named(actions.copy, doc.selection ? "Copy" : "Copy layer"),
    actions.paste,
    { ...actions.duplicate, keys: [doc.selection ? "Ctrl+J" : "Ctrl+D"] },
    { ...actions.deleteLayer, keys: doc.selection ? undefined : ["Delete"] },
    ...(under.length > 1 ? ["-" as const, { label: "Select layer", items: under.map((l) => ({ label: l.name, current: l.id === doc.activeId, run: () => choose(l.id) })) }] : []),
  ]);
}
