import { cloneLayer } from "./clone";
import { addLayer, compound, deleteLayer, setLayerProp } from "./commands";
import { compositeLayers, flatten } from "./compose";
import { cloneCanvas, context, newLayer, type Doc, type Layer } from "./doc";
import type { Editor } from "./editor";
import type { Command } from "./history";
import { pick, picked } from "./picked";

function swapLayers(label: string, doc: Doc, after: Layer[], activeId: number, background = doc.background): Command {
  const before = [...doc.layers];
  const beforeActive = doc.activeId;
  const beforeBackground = doc.background;
  return {
    label,
    redo: () => {
      doc.layers = [...after];
      doc.activeId = activeId;
      doc.background = background;
    },
    undo: () => {
      doc.layers = [...before];
      doc.activeId = beforeActive;
      doc.background = beforeBackground;
    },
  };
}

export function duplicate(editor: Editor) {
  const doc = editor.doc;
  if (!doc) return;
  const chosen = picked(doc);
  const copies = new Map(chosen.map((l) => [l, Object.assign(cloneLayer(l), { name: `${l.name} copy`, locked: false, link: null })]));
  if (chosen.length === 1) {
    editor.exec(addLayer("Duplicate layer", doc, copies.get(chosen[0])!, doc.layers.indexOf(chosen[0]) + 1));
    return;
  }
  const active = editor.layer;
  const after = doc.layers.flatMap((l) => (copies.has(l) ? [l, copies.get(l)!] : [l]));
  editor.exec(swapLayers("Duplicate layers", doc, after, copies.get(active!)!.id));
  pick(doc, [...copies.values()].map((l) => l.id), doc.activeId);
  editor.changed();
}

export function deleteLayers(editor: Editor) {
  const doc = editor.doc;
  if (!doc || doc.layers.length < 2) return;
  const chosen = picked(doc);
  if (chosen.length === doc.layers.length) {
    editor.notify("An image keeps at least one layer.");
    return;
  }
  editor.exec(deleteLayer(doc, ...chosen));
}

export function linkLayers(editor: Editor) {
  const doc = editor.doc;
  if (!doc) return;
  const chosen = picked(doc);
  const group = chosen[0].link;
  const unlink = group !== null && chosen.every((l) => l.link === group);
  if (!unlink && chosen.length < 2) return;
  const fresh = Math.max(0, ...doc.layers.map((l) => l.link ?? 0)) + 1;
  const next = doc.layers.map((l) => (unlink ? (l.link === group ? null : l.link) : chosen.includes(l) ? fresh : l.link));
  const paired = next.map((link) => (next.filter((x) => x === link).length > 1 ? link : null));
  const label = unlink ? "Unlink layers" : "Link layers";
  editor.exec(compound(label, doc.layers.map((l, i) => setLayerProp(label, l, "link", l.link, paired[i]))));
}

function baked(layer: Layer): Layer {
  let canvas = layer.canvas;
  if (layer.mask) {
    canvas = cloneCanvas(layer.canvas);
    const ctx = context(canvas);
    ctx.globalCompositeOperation = "destination-in";
    ctx.drawImage(layer.mask, 0, 0);
  }
  return { ...layer, canvas, mask: null, opacity: 1, blend: "source-over" };
}

export function canMergeDown(editor: Editor) {
  const doc = editor.doc;
  const layer = editor.layer;
  return !!doc && !!layer && doc.layers.indexOf(layer) > 0;
}

export function mergeDown(editor: Editor) {
  const doc = editor.doc;
  const upper = editor.layer;
  if (!doc || !upper || !canMergeDown(editor)) return;
  const i = doc.layers.indexOf(upper);
  const lower = doc.layers[i - 1];
  if (!upper.visible || !lower.visible) {
    editor.notify("Both layers must be visible to merge.");
    return;
  }
  const comp = compositeLayers([baked(lower), upper])!;
  const merged = newLayer(lower.name, comp.canvas, comp.x, comp.y);
  Object.assign(merged, { opacity: lower.opacity, blend: lower.blend, locked: lower.locked });
  const after = doc.layers.filter((l) => l !== upper).map((l) => (l === lower ? merged : l));
  editor.maskTarget = false;
  editor.exec(swapLayers("Merge down", doc, after, merged.id));
}

export function mergeVisible(editor: Editor) {
  const doc = editor.doc;
  if (!doc) return;
  const visible = doc.layers.filter((l) => l.visible);
  if (visible.length < 2) {
    editor.notify("Merge visible needs at least two visible layers.");
    return;
  }
  const comp = compositeLayers(visible)!;
  const merged = newLayer(visible[0].name, comp.canvas, comp.x, comp.y);
  const after = doc.layers.filter((l) => !l.visible || l === visible[0]).map((l) => (l === visible[0] ? merged : l));
  editor.maskTarget = false;
  editor.exec(swapLayers("Merge visible", doc, after, merged.id));
}

export function flattenImage(editor: Editor) {
  const doc = editor.doc;
  if (!doc) return;
  const layer = newLayer("Background", flatten(doc, null));
  editor.maskTarget = false;
  editor.exec(swapLayers("Flatten image", doc, [layer], layer.id, null));
}
