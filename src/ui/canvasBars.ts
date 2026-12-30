import type { Editor } from "../editor";
import { scrollThumb } from "../view";
import { el } from "./controls";

export function mountCanvasBars(root: HTMLElement, editor: Editor) {
  const info = el("div", { id: "imageinfo", hidden: true });
  const notice = el("div", { id: "notice", role: "status", hidden: true });

  const bar = (axis: "x" | "y") => {
    const thumb = el("div", { class: "canvas-thumb" });
    const track = el("div", { class: `canvas-scroll ${axis}`, hidden: true }, thumb);
    const horizontal = axis === "x";
    const measure = () => {
      const doc = editor.doc;
      if (!doc) return null;
      const { zoom, panX, panY } = editor.view;
      return horizontal ? scrollThumb(panX, doc.width * zoom, editor.viewport.w) : scrollThumb(panY, doc.height * zoom, editor.viewport.h);
    };
    thumb.addEventListener("pointerdown", (e) => {
      const at = measure();
      if (!at) return;
      e.preventDefault();
      thumb.setPointerCapture(e.pointerId);
      const start = horizontal ? e.clientX : e.clientY;
      const { panX, panY } = editor.view;
      const perPixel = (horizontal ? editor.viewport.w : editor.viewport.h) / at.length / (horizontal ? track.clientWidth : track.clientHeight);
      const range = at;
      const move = (m: PointerEvent) => {
        const travel = ((horizontal ? m.clientX : m.clientY) - start) / (horizontal ? track.clientWidth : track.clientHeight);
        const moved = Math.min(1 - range.length - range.start, Math.max(-range.start, travel)) * (horizontal ? track.clientWidth : track.clientHeight) * perPixel;
        editor.setView({ ...editor.view, ...(horizontal ? { panX: Math.round(panX - moved) } : { panY: Math.round(panY - moved) }) });
      };
      const end = () => {
        thumb.removeEventListener("pointermove", move);
        thumb.removeEventListener("lostpointercapture", end);
      };
      thumb.addEventListener("pointermove", move);
      thumb.addEventListener("lostpointercapture", end);
    });
    const sync = () => {
      const at = measure();
      track.hidden = !at;
      if (!at) return;
      const [offset, size] = horizontal ? (["left", "width"] as const) : (["top", "height"] as const);
      thumb.style[offset] = `${at.start * 100}%`;
      thumb.style[size] = `${at.length * 100}%`;
    };
    return { track, sync };
  };
  const bars = [bar("x"), bar("y")];
  root.append(...bars.map((b) => b.track), info, notice);

  editor.onRender(() => {
    for (const b of bars) b.sync();
    const doc = editor.doc;
    info.hidden = !doc;
    if (doc) info.textContent = `${doc.width} x ${doc.height} px @ ${Math.round(editor.view.zoom * 100)}%${editor.editingMask ? " · Editing mask" : ""}`;
    notice.hidden = !editor.message;
    if (editor.message) notice.textContent = editor.message;
  });
}
