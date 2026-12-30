import type { Layer } from "../doc";
import type { Editor } from "../editor";
import { colorField } from "./colorPicker";
import { fillField } from "./fillPicker";
import { applyState, changeVector, FONTS, rendered, stateOf, type FrameContent, type ShapeContent, type Styles, type TextContent, type Vector, type VectorState } from "../vector";
import { deleteLayers, duplicate } from "../layers";
import { offsetOf, polarOffset, type Bend, type BendType, type Warp } from "../textEffects";
import { button, checkbox, el, icon, iconSegmented, popover, popup, section, segmented, slider, toggle } from "./controls";
import { outlinePicker } from "./glyphs";
import { icons } from "./icons";

export interface Target<V extends Vector> {
  get(): V;
  live(change: (v: V) => V): void;
  commit(label: string): void;
  cancel(): void;
}

export function layerTarget<V extends Vector>(editor: Editor, layer: Layer): Target<V> {
  let start: VectorState | null = null;
  return {
    get: () => layer.vector as V,
    live(change) {
      if (!start) start = stateOf(layer);
      applyState(layer, rendered(layer, change(layer.vector as V)));
      editor.requestRender();
    },
    commit(label) {
      if (!start) return;
      editor.record(changeVector(label, layer, start, stateOf(layer)));
      start = null;
    },
    cancel() {
      if (!start) return;
      applyState(layer, start);
      start = null;
      editor.requestRender();
    },
  };
}

export function defaultsTarget<V extends Vector>(box: { value: V }): Target<V> {
  let start: V | null = null;
  return {
    get: () => box.value,
    live(change) {
      start ??= box.value;
      box.value = change(box.value);
    },
    commit: () => (start = null),
    cancel() {
      if (start) box.value = start;
      start = null;
    },
  };
}

const now = <V extends Vector>(t: Target<V>, label: string, change: (v: V) => V) => {
  t.live(change);
  t.commit(label);
};

const field = (label: string, control: HTMLElement) => el("label", { class: "field" }, el("span", { class: "field-label" }, label), control);

const slide = <V extends Vector>(t: Target<V>, label: string, step: string, min: number, max: number, get: () => number, change: (v: number) => (x: V) => V, unit = "", by = 1) =>
  slider(label, min, max, get, (v) => t.live(change(v)), unit, by, () => t.commit(step)).el;

function styleSections<V extends Vector>(t: Target<V>, text: boolean): HTMLElement[] {
  const styles = () => t.get().styles;
  const outline = (patch: Partial<Styles["outline"]>) => (v: V) => ({ ...v, styles: { ...v.styles, outline: { ...v.styles.outline, ...patch } } });
  const shadow = (patch: Partial<Styles["shadow"]>) => (v: V) => ({ ...v, styles: { ...v.styles, shadow: { ...v.styles.shadow, ...patch } } });
  const offset = (step: string, from: { dx: number; dy: number }, change: (patch: { dx: number; dy: number }) => (v: V) => V) => {
    const at = polarOffset(from.dx, from.dy);
    return [
      slide(t, "Distance", step, 0, 142, () => Math.round(at.distance), (distance) => change(offsetOf((at.distance = distance), at.direction)), "px"),
      slide(t, "Direction", step, 0, 360, () => Math.round(at.direction), (direction) => change(offsetOf(at.distance, (at.direction = direction))), "°"),
    ];
  };
  return [
    section("Outline", () => styles().outline.on, (on) => now(t, "Outline", outline({ on })), () => [
      colorField("Color", () => styles().outline.color, (color) => t.live(outline({ color })), () => t.commit("Outline color"), () => t.cancel()),
      ...(text ? [checkbox("Punch out", () => styles().outline.punch, (punch) => now(t, "Outline", outline({ punch })))] : []),
      slide(t, "Size", "Outline size", 1, 100, () => styles().outline.width, (width) => outline({ width }), "px"),
      ...(text ? offset("Outline offset", styles().outline, outline) : []),
    ]),
    section("Shadow", () => styles().shadow.on, (on) => now(t, "Shadow", shadow({ on })), () => [
      colorField("Color", () => styles().shadow.color, (color) => t.live(shadow({ color })), () => t.commit("Shadow color"), () => t.cancel()),
      slide(t, "Blur", "Shadow blur", 0, 100, () => styles().shadow.blur, (blur) => shadow({ blur }), "px"),
      ...offset("Shadow offset", styles().shadow, shadow),
      slide(t, "Opacity", "Shadow opacity", 0, 100, () => styles().shadow.opacity, (opacity) => shadow({ opacity }), "%"),
    ]),
  ];
}

const styleControls = <V extends Vector>(t: Target<V>) => popover("Styles", () => styleSections(t, false));

type TextVector = TextContent & Vector;

function textStyles(t: Target<TextVector>) {
  const v = () => t.get();
  const bend = (patch: Partial<Bend>) => (x: TextVector) => ({ ...x, bend: { ...x.bend, ...patch } });
  const warp = (patch: Partial<Warp>) => (x: TextVector) => ({ ...x, warp: { ...x.warp, ...patch } });
  const back = (patch: Partial<TextContent["background"]>) => (x: TextVector) => ({ ...x, background: { ...x.background, ...patch } });
  const warpSlide = (label: string, key: "edge" | "center" | "dx" | "dy") => slide(t, label, "Warp text", -100, 100, () => v().warp[key], (n) => warp({ [key]: n }));
  return popover("Styles", () => [
    section("Curve", () => v().bend.on, (on) => now(t, "Curve text", bend({ on })), (redraw) => [
      segmented([["arc", "Arc"], ["circle", "Circle"], ["half", "Half"]] as [BendType, string][], () => v().bend.type, (type) => {
        now(t, "Curve text", bend({ type }));
        redraw();
      }),
      ...(v().bend.type === "arc"
        ? [slide(t, "Amount", "Curve text", -100, 100, () => v().bend.amount, (amount) => bend({ amount }))]
        : [checkbox("Spread", () => v().bend.spread, (spread) => now(t, "Curve text", bend({ spread }))), checkbox("Flip", () => v().bend.flip, (flip) => now(t, "Curve text", bend({ flip })))]),
    ]),
    section("Warp", () => v().warp.on, (on) => now(t, "Warp text", warp({ on })), () => [
      iconSegmented([["upper", "Upper", icons.warpUpper], ["middle", "Middle", icons.warpMiddle], ["lower", "Lower", icons.warpLower]] as [Warp["mode"], string, string][], () => v().warp.mode, (mode) => now(t, "Warp text", warp({ mode }))),
      segmented([["circular", "Circular"], ["angular", "Angular"]] as [Warp["shape"], string][], () => v().warp.shape, (shape) => now(t, "Warp text", warp({ shape }))),
      warpSlide("Edge size", "edge"),
      warpSlide("Center size", "center"),
      warpSlide("Horizontal offset", "dx"),
      warpSlide("Vertical offset", "dy"),
    ]),
    section("Background", () => v().background.on, (on) => now(t, "Text background", back({ on })), () => [
      colorField("Color", () => v().background.color, (color) => t.live(back({ color })), () => t.commit("Text background"), () => t.cancel()),
      checkbox("Punch out", () => v().background.punch, (punch) => now(t, "Text background", back({ punch }))),
      slide(t, "Padding", "Text background", -100, 200, () => v().background.padding, (padding) => back({ padding }), "px"),
      segmented([["full", "Full"], ["line", "Line"], ["word", "Word"]] as [TextContent["background"]["type"], string][], () => v().background.type, (type) => now(t, "Text background", back({ type }))),
    ]),
    ...styleSections(t, true),
  ]);
}

function fontField(t: Target<TextVector>) {
  const opener = el("button", { type: "button", class: "font-open", ariaLabel: "Font" }, t.get().font);
  opener.style.fontFamily = `"${t.get().font}"`;
  popup(
    opener,
    () => {
      const search = el("input", { type: "text", placeholder: "Search", ariaLabel: "Search fonts", spellcheck: false });
      const rows = FONTS.map((font) => {
        const b = el("button", { type: "button", class: font === t.get().font ? "font-row active" : "font-row" }, font);
        b.style.fontFamily = /^[a-z-]+$/.test(font) ? font : `"${font}"`;
        b.addEventListener("click", () => {
          now(t, "Font", (x) => ({ ...x, font }));
          opener.textContent = font;
          opener.style.fontFamily = b.style.fontFamily;
          rows.forEach((r) => r.classList.toggle("active", r === b));
        });
        return b;
      });
      search.addEventListener("input", () => rows.forEach((r) => (r.hidden = !r.textContent!.toLowerCase().includes(search.value.trim().toLowerCase()))));
      return [search, el("div", { class: "font-rows" }, ...rows)];
    },
    "popover font-picker",
  );
  return field("Font", opener);
}

export function textControls(t: Target<TextVector>): HTMLElement[] {
  const v = () => t.get();
  const set = (patch: Partial<TextContent>) => (x: TextVector) => ({ ...x, ...patch });
  const format = popover("Format", () => [
    slide(t, "Line spacing", "Line height", 0.5, 3, () => v().lineHeight, (lineHeight) => set({ lineHeight }), "×", 0.05),
    slide(t, "Letter spacing", "Letter spacing", -20, 100, () => v().letterSpacing, (letterSpacing) => set({ letterSpacing }), "px"),
    slide(t, "Box width", "Text width", 20, 4000, () => Math.round(v().w), (w) => (x) => ({ ...x, w }), "px"),
    segmented([["left", "Left"], ["center", "Center"], ["right", "Right"], ["justify", "Justify"]] as [TextContent["align"], string][], () => v().align, (align) => now(t, "Align text", set({ align }))),
    el(
      "div",
      { class: "segmented" },
      toggle("TT", "Uppercase", () => v().caps, (caps) => now(t, "All caps", set({ caps }))),
      toggle("I", "Italic", () => v().italic, (italic) => now(t, "Italic", set({ italic }))),
      toggle("B", "Bold", () => v().bold, (bold) => now(t, "Bold", set({ bold }))),
      toggle("U", "Underline", () => v().underline, (underline) => now(t, "Underline", set({ underline }))),
    ),
  ]);
  return [
    fontField(t),
    fillField("Fill", () => v().color, false, (color) => t.live(set({ color: color! })), () => t.commit("Text color"), () => t.cancel()),
    slide(t, "Size", "Font size", 4, 1000, () => Math.round(v().size), (size) => set({ size }), "px"),
    format,
    textStyles(t),
  ];
}

type ShapeVector = ShapeContent & Vector;

export function shapeDetails(t: Target<ShapeVector>): HTMLElement[] {
  const v = () => t.get();
  const set = (patch: Partial<ShapeContent>) => (x: ShapeVector) => ({ ...x, ...patch });
  if (v().type === "rounded") return [slide(t, "Radius", "Corner radius", 0, 500, () => v().radius, (radius) => set({ radius }), "px")];
  if (v().type === "line") return [slide(t, "Thickness", "Line thickness", 1, 200, () => Math.round(v().h), (h) => (x) => ({ ...x, h }), "px")];
  if (v().type !== "star") return [];
  return [
    slide(t, "Points", "Star points", 3, 40, () => v().points, (points) => set({ points })),
    slide(t, "Inner", "Star depth", 10, 100, () => Math.round(v().inner * 100), (p) => set({ inner: p / 100 }), "%"),
  ];
}

export const shapeFill = (t: Target<ShapeVector>) =>
  fillField("Fill", () => t.get().fill, true, (fill) => t.live((x) => ({ ...x, fill })), () => t.commit("Shape fill"), () => t.cancel());

export function shapeControls(t: Target<ShapeVector>): HTMLElement[] {
  const v = () => t.get();
  const picker = v().type === "path" ? [outlinePicker(false, () => ({ type: "path", path: v().path }), ({ path }) => now(t, "Shape type", (x) => ({ ...x, path })))] : [];
  return [...picker, shapeFill(t), ...shapeDetails(t), styleControls(t)];
}

type FrameVector = FrameContent & Vector;

export function frameControls(t: Target<FrameVector>, setImage: () => void): HTMLElement[] {
  const v = () => t.get();
  return [
    button("Set image", setImage),
    button("Toggle fit", () => now(t, "Toggle fit", (x) => ({ ...x, fit: x.fit === "cover" ? "contain" : "cover" }))),
    outlinePicker(true, () => ({ type: v().shape, path: v().path }), ({ type, path }) => now(t, "Frame shape", (x) => ({ ...x, shape: type, path }))),
    ...(v().image ? [slide(t, "Zoom", "Zoom frame image", 100, 400, () => Math.round(v().zoom * 100), (p) => (x) => ({ ...x, zoom: p / 100 }), "%")] : []),
    styleControls(t),
  ];
}

export function objectActions(editor: Editor, label: string, add: () => void) {
  const act = (title: string, svg: string, run: () => void) => {
    const b = el("button", { type: "button", class: "icon-btn", title }, icon(svg));
    b.addEventListener("click", run);
    return b;
  };
  return el("span", { class: "acts" }, act(label, icons.plus, add), act("Duplicate layer", icons.duplicate, () => duplicate(editor)), act("Delete layer", icons.trash, () => deleteLayers(editor)));
}
