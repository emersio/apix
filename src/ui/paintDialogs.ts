import { BLEND_MODES, type Blend } from "../doc";
import type { Fill } from "../gradient";
import type { StrokePosition } from "../transform";
import { colorField } from "./colorPicker";
import { button, checkbox, el, segmented, slider } from "./controls";
import { cancelButton, openFrame } from "./dialogFrame";
import { fillField } from "./fillPicker";

export interface FillChoice {
  fill: Fill;
  blend: Blend;
  opacity: number;
  preserve: boolean;
}

export function fillDialog(color: string, onMask: boolean, preserve: boolean): Promise<FillChoice | null> {
  const v: FillChoice = { fill: color, blend: "source-over", opacity: 100, preserve };
  let kept: Fill = color;
  const fill = onMask
    ? colorField("Fill", () => v.fill as string, (hex) => (v.fill = hex), () => (kept = v.fill), () => (v.fill = kept))
    : fillField("Fill", () => v.fill, false, (next) => (v.fill = next!), () => (kept = v.fill), () => (v.fill = kept));
  const blend = el("select", { ariaLabel: "Blend mode" });
  for (const [value, label] of BLEND_MODES) blend.append(el("option", { value }, label));
  blend.addEventListener("change", () => (v.blend = blend.value as Blend));
  const layerOnly = onMask
    ? []
    : [el("label", { class: "field" }, el("span", { class: "field-label" }, "Blend Mode"), blend), checkbox("Preserve transparency", () => v.preserve, (on) => (v.preserve = on))];
  return openFrame<FillChoice>({
    title: onMask ? "Fill mask" : "Fill",
    body: [el("div", { class: "op-controls" }, fill, ...layerOnly.slice(0, 1), slider("Opacity", 1, 100, () => v.opacity, (n) => (v.opacity = n), "%").el, ...layerOnly.slice(1))],
    footer: (close) => [cancelButton(close), button("Apply", () => close(v), "primary")],
  }).result;
}

export interface StrokeChoice {
  color: string;
  width: number;
  position: StrokePosition;
  opacity: number;
  only: boolean;
}

export function strokeDialog(color: string): Promise<StrokeChoice | null> {
  const v: StrokeChoice = { color, width: 4, position: "center", opacity: 100, only: false };
  let kept = color;
  const positions: [StrokePosition, string][] = [["inside", "Inside"], ["center", "Center"], ["outside", "Outside"]];
  return openFrame<StrokeChoice>({
    title: "Stroke / Outline",
    body: [
      el(
        "div",
        { class: "op-controls" },
        colorField("Color", () => v.color, (hex) => (v.color = hex), () => (kept = v.color), () => (v.color = kept)),
        slider("Size", 1, 250, () => v.width, (n) => (v.width = n), "px").el,
        el("div", { class: "field stacked" }, el("span", { class: "field-label" }, "Position"), segmented(positions, () => v.position, (p) => (v.position = p))),
        slider("Opacity", 1, 100, () => v.opacity, (n) => (v.opacity = n), "%").el,
        checkbox("Outline only", () => v.only, (on) => (v.only = on)),
      ),
    ],
    footer: (close) => [cancelButton(close), button("Apply", () => close(v), "primary")],
  }).result;
}
