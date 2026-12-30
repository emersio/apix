import { cloneCanvas, newLayer, type Doc, type Layer } from "./doc";
import { makeSelection } from "./selection";
import type { Vector } from "./vector";

function cloneVector(v: Vector): Vector {
  if (v.kind !== "frame") return structuredClone(v);
  return { ...structuredClone({ ...v, image: null }), image: v.image && cloneCanvas(v.image) };
}

export function cloneLayer(layer: Layer): Layer {
  return {
    ...newLayer(layer.name, cloneCanvas(layer.canvas), layer.x, layer.y),
    mask: layer.mask && cloneCanvas(layer.mask),
    opacity: layer.opacity,
    visible: layer.visible,
    locked: layer.locked,
    link: layer.link,
    blend: layer.blend,
    vector: layer.vector && cloneVector(layer.vector),
  };
}

export function cloneDoc(doc: Doc, name: string): Doc {
  const layers = doc.layers.map(cloneLayer);
  const active = doc.layers.findIndex((l) => l.id === doc.activeId);
  const saved = doc.savedSelection;
  return {
    name,
    width: doc.width,
    height: doc.height,
    layers,
    activeId: layers[active].id,
    picked: [],
    selection: doc.selection && makeSelection(doc.selection.mask.slice(), doc.width, doc.height),
    savedSelection: saved && { ...saved, runs: saved.runs.slice() },
    background: doc.background,
  };
}
