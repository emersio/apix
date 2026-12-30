import { cloneLayer } from "../clone";
import { addLayer } from "../commands";
import type { Layer } from "../doc";
import type { Editor } from "../editor";
import { toDoc } from "../view";
import { el } from "./controls";

const SWITCH_WAIT = 300;

export function startLayerDrag(editor: Editor, layer: Layer, thumb: HTMLCanvasElement, e: PointerEvent) {
  const source = editor.active;
  const list = thumb.closest(".layer-list");
  if (!source || !list) return;
  const pointerId = e.pointerId;
  let label: HTMLElement | null = null;
  let waiting: { node: HTMLElement; timer: number } | null = null;

  const stopWaiting = () => {
    if (!waiting) return;
    window.clearTimeout(waiting.timer);
    waiting.node.classList.remove("drop-target");
    waiting = null;
  };

  const move = (ev: PointerEvent) => {
    if (ev.pointerId !== pointerId) return;
    const under = document.elementFromPoint(ev.clientX, ev.clientY);
    if (!label) {
      if (list.contains(under)) return;
      const copy = el("canvas", { width: thumb.width, height: thumb.height });
      copy.getContext("2d")!.drawImage(thumb, 0, 0);
      label = el("div", { class: "layer-drag" }, copy, el("span", {}, layer.name));
      document.body.append(label);
    }
    label.style.left = `${ev.clientX + 12}px`;
    label.style.top = `${ev.clientY + 12}px`;
    const node = under?.closest<HTMLElement>("[data-tab]") ?? null;
    if (node === waiting?.node) return;
    stopWaiting();
    const tab = node && editor.tabs.find((t) => String(t.id) === node.dataset.tab);
    if (!node || !tab || tab === editor.active) return;
    node.classList.add("drop-target");
    waiting = {
      node,
      timer: window.setTimeout(() => {
        stopWaiting();
        editor.activate(tab);
      }, SWITCH_WAIT),
    };
  };

  const drop = (ev: PointerEvent) => {
    if (ev.pointerId !== pointerId) return;
    const target = document.elementFromPoint(ev.clientX, ev.clientY);
    const tab = editor.active;
    if (label && target instanceof HTMLCanvasElement && target.id === "viewport" && tab && tab !== source) {
      const r = target.getBoundingClientRect();
      const p = toDoc(editor.view, ev.clientX - r.left, ev.clientY - r.top);
      const copy = cloneLayer(layer);
      copy.locked = false;
      copy.link = null;
      copy.x = Math.round(p.x - copy.canvas.width / 2);
      copy.y = Math.round(p.y - copy.canvas.height / 2);
      const doc = tab.doc;
      editor.exec(addLayer("Add layer", doc, copy, doc.layers.findIndex((l) => l.id === doc.activeId) + 1));
    }
    end();
  };

  const cancel = () => {
    end();
    editor.activate(source);
  };

  const key = (ev: KeyboardEvent) => {
    ev.preventDefault();
    ev.stopPropagation();
    if (ev.key === "Escape") cancel();
  };

  const lost = (ev: PointerEvent) => {
    if (ev.pointerId === pointerId) cancel();
  };

  function end() {
    label?.remove();
    stopWaiting();
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", drop);
    window.removeEventListener("pointercancel", lost);
    window.removeEventListener("keydown", key, true);
  }

  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", drop);
  window.addEventListener("pointercancel", lost);
  window.addEventListener("keydown", key, true);
}
