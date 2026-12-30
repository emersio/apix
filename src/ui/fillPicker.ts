import { cssFill, PRESETS, type Fill, type GradientFill } from "../gradient";
import { colorArea, eyedropper, hexField, recentColors, rememberColor } from "./colorPicker";
import { button, el, segmented, slider } from "./controls";
import { gradientEditor } from "./gradientEditor";

const BASICS = ["#ffffff", "#808080", "#000000"];

export function openFill(initial: Fill | null, allowNone: boolean, live: (fill: Fill | null) => void): Promise<{ fill: Fill | null } | null> {
  let fill = initial;
  let hex = typeof initial === "string" ? initial : typeof initial === "object" && initial ? initial.stops[0].color : "#ffffff";
  let gradient: GradientFill = typeof initial === "object" && initial ? initial : { kind: "linear", direction: 0, stops: PRESETS[0] };
  const body = el("div", { class: "fill-body" });
  const set = (next: Fill | null) => {
    fill = next;
    live(fill);
  };

  function colorTab() {
    const take = (next: string) => {
      hex = next;
      area.set(hex);
      input.value = hex.toUpperCase();
      set(hex);
    };
    const area = colorArea(hex, (next) => {
      hex = next;
      input.value = hex.toUpperCase();
      set(hex);
    }, "x");
    const input = hexField(() => hex, (next) => {
      hex = next;
      area.set(hex);
      set(hex);
    });
    const swatch = (c: string) => {
      const b = el("button", { type: "button", class: "fill-swatch", title: c.toUpperCase(), ariaLabel: c });
      b.style.background = c;
      b.addEventListener("click", () => take(c));
      return b;
    };
    const none = el("button", { type: "button", class: "fill-swatch none", title: "None", ariaLabel: "None" });
    none.addEventListener("click", () => set(null));
    return [
      area.square,
      area.hue,
      el("div", { class: "row fill-hex" }, input, el("span", { class: "spacer" }), ...eyedropper(take)),
      el("div", { class: "fill-swatches" }, ...(allowNone ? [none] : []), ...[...recentColors(), ...BASICS].map(swatch)),
    ];
  }

  function gradientTab() {
    const update = (patch: Partial<GradientFill>) => {
      gradient = { ...gradient, ...patch };
      set(gradient);
    };
    const direction = slider("Direction", 0, 360, () => gradient.direction, (v) => update({ direction: v }), "°");
    return [
      gradientEditor(gradient.stops, (stops) => update({ stops })),
      el("div", { class: "row fill-kind" }, segmented([["linear", "Linear"], ["radial", "Radial"]], () => gradient.kind, (kind) => {
        direction.el.hidden = kind === "radial";
        update({ kind });
      }), direction.el),
    ];
  }

  const show = (tab: "color" | "gradient") => body.replaceChildren(...(tab === "color" ? colorTab() : gradientTab()));
  let tab: "color" | "gradient" = typeof initial === "object" && initial ? "gradient" : "color";
  const tabs = segmented([["color", "Color"], ["gradient", "Gradient"]], () => tab, (next) => {
    tab = next;
    show(tab);
    set(tab === "color" ? hex : gradient);
  });
  show(tab);

  const dialog = el("dialog", { class: "fill-picker" });
  return new Promise((resolve) => {
    const close = (result: { fill: Fill | null } | null) => {
      dialog.close();
      dialog.remove();
      if (typeof result?.fill === "string") rememberColor(result.fill);
      resolve(result);
    };
    dialog.append(el("h2", {}, "Fill"), tabs, el("div", { class: "splitter" }), body, el("div", { class: "row end" }, button("Cancel", () => close(null)), button("OK", () => close({ fill }), "primary")));
    dialog.addEventListener("cancel", (e) => {
      e.preventDefault();
      close(null);
    });
    document.body.append(dialog);
    dialog.showModal();
  });
}

export function fillField(label: string, get: () => Fill | null, allowNone: boolean, live: (fill: Fill | null) => void, commit: () => void, cancel: () => void) {
  const b = el("button", { type: "button", class: "color-swatch wide", ariaLabel: label });
  const sync = () => {
    const fill = get();
    b.classList.toggle("none", fill === null);
    b.style.setProperty("--fill", fill === null ? "none" : cssFill(fill));
    b.style.setProperty("--fill-color", typeof fill === "string" ? fill : "transparent");
  };
  sync();
  b.addEventListener("click", async (e) => {
    e.preventDefault();
    const picked = await openFill(get(), allowNone, (fill) => {
      live(fill);
      sync();
    });
    if (picked) commit();
    else cancel();
    sync();
  });
  return el("label", { class: "field" }, el("span", { class: "field-label" }, label), b);
}
