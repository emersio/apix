import { addStop, cssGradient, PRESETS, removeStop, type GradientStop } from "../gradient";
import { el, icon, slider } from "./controls";
import { colorSwatch } from "./colorPicker";
import { icons } from "./icons";

export function gradientEditor(initial: GradientStop[], onChange: (stops: GradientStop[]) => void, extras: { title: string; stops: () => GradientStop[]; pick: () => void }[] = []) {
  let stops = initial;
  let active = 0;
  const ramp = el("div", { class: "ramp", title: "Click to add a color" });
  const track = el("div", { class: "ramp-stops" });

  const change = (next: GradientStop[]) => {
    stops = next;
    onChange(stops);
    show();
  };
  const patch = (p: Partial<GradientStop>) => change(stops.map((s, i) => (i === active ? { ...s, ...p } : s)));

  const opacity = slider("Opacity", 0, 100, () => Math.round(stops[active].opacity * 100), (v) => patch({ opacity: v / 100 }), "%");
  let from = stops;
  const color = colorSwatch(
    () => stops[active].color,
    (hex) => patch({ color: hex }),
    () => {},
    () => change(from),
  );
  color.el.addEventListener("click", () => (from = stops), true);
  const remove = el("button", { type: "button", class: "icon-btn", title: "Delete this color" }, icon(icons.trash));
  remove.addEventListener("click", () => {
    const next = removeStop(stops, active);
    active = Math.min(active, next.length - 1);
    change(next);
  });

  ramp.addEventListener("click", (e) => {
    const r = ramp.getBoundingClientRect();
    const at = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    const next = addStop(stops, at);
    active = next.findIndex((s) => s.at === at);
    change(next);
  });

  function handle(s: GradientStop, i: number) {
    const h = el("button", { type: "button", class: i === active ? "stop active" : "stop", ariaLabel: `Color at ${Math.round(s.at * 100)}%` });
    h.style.left = `${s.at * 100}%`;
    h.style.setProperty("--stop", s.color);
    h.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      active = i;
      const r = track.getBoundingClientRect();
      const move = (m: PointerEvent) => {
        const moved = { ...stops[active], at: +Math.min(1, Math.max(0, (m.clientX - r.left) / r.width)).toFixed(4) };
        const next = stops.map((x, k) => (k === active ? moved : x)).sort((a, b) => a.at - b.at);
        active = next.indexOf(moved);
        change(next);
      };
      const up = () => {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
      };
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up);
      show();
    });
    return h;
  }

  function show() {
    ramp.style.setProperty("--ramp", cssGradient(stops));
    track.replaceChildren(...stops.map(handle));
    opacity.sync();
    color.sync();
    remove.disabled = stops.length < 3;
  }

  const tile = (preset: GradientStop[], title: string, pick: () => void) => {
    const b = el("button", { type: "button", class: "gradient-tile", title, ariaLabel: title });
    b.style.setProperty("--ramp", cssGradient(preset, 135));
    b.addEventListener("click", () => {
      active = 0;
      pick();
      stops = preset;
      show();
    });
    return b;
  };
  show();
  return el(
    "div",
    { class: "gradient-editor" },
    ramp,
    track,
    el("div", { class: "row gradient-tools" }, opacity.el, el("label", { class: "field" }, el("span", { class: "field-label" }, "Color"), color.el), remove),
    el("div", { class: "splitter" }),
    el("div", { class: "gradient-tiles" }, ...extras.map((x) => tile(x.stops(), x.title, x.pick)), ...PRESETS.map((p, i) => tile(p, `Gradient ${i + 1}`, () => onChange(p)))),
  );
}
