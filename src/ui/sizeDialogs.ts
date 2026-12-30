import { button, checkbox, el } from "./controls";
import { cancelButton, openFrame } from "./dialogFrame";
import { canvasSizeOf, clampSide, MAX_SIDE } from "./sizeMath";

const number = (value: number) => el("input", { type: "number", max: String(MAX_SIDE), value: String(value) });
const field = (label: string, control: HTMLElement) => el("label", { class: "field" }, el("span", { class: "field-label" }, label), control);

export interface ImageSize {
  width: number;
  height: number;
  smooth: boolean;
}

export function imageSizeDialog(w: number, h: number): Promise<ImageSize | null> {
  const width = number(w);
  const height = number(h);
  const o = { keep: true, smooth: true };
  width.addEventListener("input", () => {
    if (o.keep && +width.value > 0) height.value = String(clampSide((+width.value * h) / w));
  });
  height.addEventListener("input", () => {
    if (o.keep && +height.value > 0) width.value = String(clampSide((+height.value * w) / h));
  });
  return openFrame<ImageSize>({
    title: "Image size",
    body: [
      el(
        "div",
        { class: "op-controls" },
        field("Width", width),
        field("Height", height),
        checkbox("Aspect constraint", () => o.keep, (v) => (o.keep = v)),
        checkbox("Smoothing", () => o.smooth, (v) => (o.smooth = v)),
      ),
    ],
    footer: (close) => [cancelButton(close), button("Apply", () => close({ width: clampSide(+width.value), height: clampSide(+height.value), smooth: o.smooth }), "primary")],
  }).result;
}

export interface CanvasSize {
  width: number;
  height: number;
  anchor: number;
}

export function canvasSizeDialog(w: number, h: number): Promise<CanvasSize | null> {
  const width = number(w);
  const height = number(h);
  let relative = false;
  let anchor = 4;
  const relativeSwitch = checkbox("Relative change", () => relative, (on) => {
    const now = canvasSizeOf(w, h, +width.value, +height.value, !on);
    relative = on;
    width.value = String(on ? now.width - w : now.width);
    height.value = String(on ? now.height - h : now.height);
  });
  const cells = Array.from({ length: 9 }, (_, i) => {
    const b = el("button", { type: "button", class: i === anchor ? "anchor active" : "anchor", title: "Anchor" });
    b.addEventListener("click", () => {
      anchor = i;
      cells.forEach((c, j) => c.classList.toggle("active", j === i));
    });
    return b;
  });
  return openFrame<CanvasSize>({
    title: "Canvas size",
    body: [
      el("div", { class: "op-controls" }, field("Width", width), field("Height", height), relativeSwitch, el("div", { class: "field" }, el("span", { class: "field-label" }, "Anchor"), el("div", { class: "anchor-grid" }, ...cells))),
    ],
    footer: (close) => [cancelButton(close), button("Apply", () => close({ ...canvasSizeOf(w, h, +width.value, +height.value, relative), anchor }), "primary")],
  }).result;
}

export function largeImageDialog(w: number, h: number): Promise<"fit" | null> {
  return openFrame<"fit">({
    title: "Large image",
    body: [el("p", { class: "dialog-text" }, `This image is ${w} × ${h} px. Editing may be slow at this size.`)],
    footer: (close) => [button("Keep size", () => close(null)), button(`Resize to ${MAX_SIDE} px`, () => close("fit"), "primary")],
  }).result;
}
