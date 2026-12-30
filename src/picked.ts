import { context, type Doc, type Layer } from "./doc";

export function picked(doc: Doc): Layer[] {
  const ids = doc.picked.includes(doc.activeId) ? doc.picked : [doc.activeId];
  return doc.layers.filter((l) => ids.includes(l.id));
}

export function pick(doc: Doc, ids: number[], active = ids[ids.length - 1]) {
  doc.picked = ids;
  doc.activeId = active;
}

export function togglePick(doc: Doc, id: number) {
  const ids = picked(doc).map((l) => l.id);
  if (!ids.includes(id)) return pick(doc, [...ids, id]);
  const rest = ids.filter((x) => x !== id);
  if (rest.length) pick(doc, rest, doc.activeId === id ? rest[rest.length - 1] : doc.activeId);
}

export function movable(doc: Doc): Layer[] {
  const chosen = picked(doc);
  const links = new Set(chosen.map((l) => l.link).filter((link) => link !== null));
  return doc.layers.filter((l) => !l.locked && (chosen.includes(l) || (l.link !== null && links.has(l.link))));
}

function covers(l: Layer, x: number, y: number) {
  const px = Math.floor(x - l.x);
  const py = Math.floor(y - l.y);
  if (px < 0 || py < 0 || px >= l.canvas.width || py >= l.canvas.height) return false;
  const solid = (c: HTMLCanvasElement) => context(c).getImageData(px, py, 1, 1).data[3] > 0;
  return !!l.vector || (solid(l.canvas) && (!l.mask || solid(l.mask)));
}

export const layersAt = (doc: Doc, x: number, y: number) => [...doc.layers].reverse().filter((l) => l.visible && covers(l, x, y));
