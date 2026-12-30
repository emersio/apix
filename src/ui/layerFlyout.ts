import type { Actions } from "../actions";
import { setLayerProp } from "../commands";
import { BLEND_MODES, type Blend, type Layer } from "../doc";
import type { Editor } from "../editor";
import { el, icon, segmented, slider } from "./controls";
import { icons } from "./icons";

export function mountLayerFlyout(editor: Editor, actions: Actions, toggle: HTMLElement) {
  let opacityFrom: { layer: Layer; value: number } | null = null;

  const name = el("input", { type: "text", spellcheck: false });
  const rename = () => {
    const layer = editor.layer;
    const value = name.value.trim();
    if (layer && value && value !== layer.name) editor.exec(setLayerProp("Rename layer", layer, "name", layer.name, value));
    else if (layer) name.value = layer.name;
  };
  name.addEventListener("change", rename);
  name.addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    rename();
    close();
  });

  const blend = el("select");
  for (const [value, label] of BLEND_MODES) blend.append(el("option", { value }, label));
  blend.addEventListener("change", () => {
    blend.blur();
    const layer = editor.layer;
    if (layer && blend.value !== layer.blend) editor.exec(setLayerProp("Blend mode", layer, "blend", layer.blend, blend.value as Blend));
  });

  const opacity = slider(
    "Opacity",
    0,
    100,
    () => Math.round((editor.layer?.opacity ?? 1) * 100),
    (v) => {
      const layer = editor.layer;
      if (!layer) return;
      opacityFrom ??= { layer, value: layer.opacity };
      layer.opacity = v / 100;
      editor.requestRender();
    },
    "%",
    1,
    () => {
      const from = opacityFrom;
      opacityFrom = null;
      if (from && from.value !== from.layer.opacity) editor.record(setLayerProp("Layer opacity", from.layer, "opacity", from.value, from.layer.opacity));
    },
  );

  const setFlag = (key: "locked" | "visible", on: string, off: string) => (value: string) => {
    const layer = editor.layer;
    const to = value === "yes";
    if (layer && layer[key] !== to) editor.exec(setLayerProp(to ? on : off, layer, key, layer[key], to));
  };
  const flag = (key: "locked" | "visible") => () => (editor.layer?.[key] ? "yes" : "no");
  const lock = segmented([["no", "Unlocked"], ["yes", "Locked"]], flag("locked"), setFlag("locked", "Lock layer", "Unlock layer"));
  const visibility = segmented([["yes", "Visible"], ["no", "Hidden"]], flag("visible"), setFlag("visible", "Show layer", "Hide layer"));

  const merges = ([[actions.mergeDown, icons.mergeDown], [actions.mergeVisible, icons.mergeVisible], [actions.flatten, icons.flatten]] as const).map(([action, svg]) => {
    const b = el("button", { type: "button", class: "merge", title: action.label }, icon(svg));
    b.addEventListener("click", action.run);
    return { b, action };
  });

  const closer = el("button", { type: "button", class: "icon-btn flyout-close", title: "Close" }, icon(icons.close));
  closer.addEventListener("click", close);
  const panel = el(
    "div",
    { id: "layer-flyout", hidden: true },
    closer,
    el("label", { class: "field stacked" }, el("span", { class: "field-label" }, "Name"), name),
    el("label", { class: "field stacked" }, el("span", { class: "field-label" }, "Blend Mode"), blend),
    opacity.el,
    lock,
    visibility,
    el("div", { class: "merges" }, ...merges.map((m) => m.b)),
  );
  document.body.append(panel);

  function close() {
    if (panel.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
    panel.hidden = true;
    toggle.classList.remove("active");
  }

  function sync() {
    const layer = editor.layer;
    toggle.toggleAttribute("disabled", !layer);
    if (!layer || toggle.hidden) return close();
    if (panel.hidden) return;
    if (document.activeElement !== name) name.value = layer.name;
    blend.value = layer.blend;
    if (!opacityFrom) opacity.sync();
    const show = (box: HTMLElement, index: number) => [...box.children].forEach((b, i) => b.classList.toggle("active", i === index));
    show(lock, layer.locked ? 1 : 0);
    show(visibility, layer.visible ? 0 : 1);
    for (const { b, action } of merges) b.disabled = !action.enabled();
  }

  toggle.addEventListener("click", () => {
    if (!panel.hidden) return close();
    panel.hidden = false;
    toggle.classList.add("active");
    const r = toggle.getBoundingClientRect();
    panel.style.left = `${Math.max(0, r.right - 12 - panel.offsetWidth)}px`;
    panel.style.top = `${Math.max(0, Math.min(r.bottom + 2, window.innerHeight - panel.offsetHeight))}px`;
    sync();
  });
  editor.onChange(sync);
}
