import type { Editor } from "../editor";
import { button, el, segmented } from "../ui/controls";
import { icons } from "../ui/icons";
import { cover, nextZoom, zoomAt } from "../view";
import type { Tool } from "./tool";

const viewButtons = (editor: Editor) => [
  button("100%", () => editor.setView(zoomAt(editor.view, 1, editor.viewport.w / 2, editor.viewport.h / 2))),
  button("Fit", () => editor.fitView(true)),
  button("Fill", () => editor.doc && editor.setView(cover(editor.doc.width, editor.doc.height, editor.viewport.w, editor.viewport.h))),
];

export function zoomTool(editor: Editor): Tool {
  let direction: "in" | "out" = "in";
  const inward = (alt: boolean) => (direction === "in") !== alt;
  return {
    id: "zoom",
    label: "Zoom",
    key: "z",
    icon: icons.zoom,
    cursor: "zoom-in",
    cursorAt: (e) => (inward(e.alt) ? "zoom-in" : "zoom-out"),
    down(e) {
      editor.setView(zoomAt(editor.view, nextZoom(editor.view.zoom, inward(e.alt) ? 1 : -1), e.sx, e.sy));
    },
    options: () => el("div", { class: "options" }, segmented([["in", "Plus"], ["out", "Minus"]], () => direction, (v) => (direction = v)), ...viewButtons(editor)),
  };
}

export function panner(editor: Editor) {
  let start: { sx: number; sy: number; panX: number; panY: number } | null = null;
  return {
    get active() {
      return start !== null;
    },
    begin(sx: number, sy: number) {
      start = { sx, sy, panX: editor.view.panX, panY: editor.view.panY };
    },
    drag(sx: number, sy: number) {
      if (!start) return;
      editor.setView({ zoom: editor.view.zoom, panX: start.panX + sx - start.sx, panY: start.panY + sy - start.sy });
    },
    end() {
      start = null;
    },
  };
}

export function handTool(editor: Editor): Tool {
  const pan = panner(editor);
  return {
    id: "hand",
    label: "Hand",
    key: "",
    icon: icons.hand,
    cursor: "grab",
    cursorAt: () => (pan.active ? "grabbing" : "grab"),
    down: (e) => pan.begin(e.sx, e.sy),
    move: (e) => pan.drag(e.sx, e.sy),
    up: () => pan.end(),
    options: () => el("div", { class: "options" }, ...viewButtons(editor), el("span", {}, "Click and drag to move the viewport.")),
  };
}
