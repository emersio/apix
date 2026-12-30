import type { Img } from "../ops/img";
import { defaults, type CurveSet, type Lut3D, type Param, type Params } from "../ops/types";
import { colorSwatch } from "./colorPicker";
import { button, checkbox, el, segmented, slider } from "./controls";
import { curveEditor } from "./curveEditor";
import { dotChoice } from "./dots";
import { effectGallery } from "./effectGallery";
import { gradientEditor } from "./gradientEditor";
import { levelsEditor } from "./levelsEditor";

export type PickLut = () => Promise<{ name: string; lut: Lut3D } | null>;

export interface ControlOptions {
  source: Img;
  pickLut: PickLut;
  onError: (message: string) => void;
}

interface Control {
  el: HTMLElement;
  sync: () => void;
}

const row = (label: string, control: HTMLElement, cls = "") => el("div", { class: `field${cls}` }, el("span", { class: "field-label" }, label), control);

export function buildControls(params: Param[], values: Params, onChange: () => void, opts: ControlOptions) {
  const change = (key: string, value: unknown) => {
    values[key] = value;
    refresh();
    onChange();
  };

  const build = (p: Param): Control => {
    if (p.kind === "range") {
      const s = slider(p.label, p.min, p.max, () => values[p.key], (v) => change(p.key, v), p.unit ?? "", p.step ?? 1);
      if (p.track) {
        s.el.classList.add("tracked");
        s.el.style.setProperty("--ramp", p.track);
      }
      return s;
    }
    if (p.kind === "select") {
      const sel = el("select", { ariaLabel: p.label });
      for (const [value, label] of p.options) sel.append(el("option", { value }, label));
      const sync = () => (sel.value = values[p.key]);
      sync();
      sel.addEventListener("change", () => {
        Object.assign(values, p.sets?.[sel.value]);
        change(p.key, sel.value);
        if (p.sets) controls.forEach((c) => c.sync());
      });
      return { el: row(p.label, sel), sync };
    }
    if (p.kind === "choice" && p.options[0][2]) {
      const dots = dotChoice(p.options, () => values[p.key], (v) => change(p.key, v));
      return { el: row(p.label, dots.el, " stacked"), sync: dots.sync };
    }
    if (p.kind === "choice") {
      const make = () => segmented(p.options.map(([value, label]) => [value, label] as [string, string]), () => values[p.key], (v) => change(p.key, v));
      const holder = row(p.label, make(), " stacked");
      return { el: holder, sync: () => holder.lastElementChild!.replaceWith(make()) };
    }
    if (p.kind === "switch") {
      const box = checkbox(p.label, () => values[p.key], (v) => change(p.key, v));
      box.classList.add("switch-row");
      const input = box.querySelector("input")!;
      return { el: box, sync: () => (input.checked = values[p.key]) };
    }
    if (p.kind === "color") {
      let before = values[p.key];
      const swatch = colorSwatch(() => values[p.key], (hex) => change(p.key, hex), () => (before = values[p.key]), () => change(p.key, before));
      return {
        el: row(p.label, swatch.el),
        sync: () => {
          before = values[p.key];
          swatch.sync();
        },
      };
    }
    if (p.kind === "gradient") {
      const make = () => gradientEditor(values[p.key], (stops) => change(p.key, stops));
      const holder = el("div", {}, make());
      return { el: holder, sync: () => holder.replaceChildren(make()) };
    }
    if (p.kind === "lut") {
      const name = el("span", { class: "readout" }, "No file loaded");
      const load = button("Load .cube…", async () => {
        try {
          const picked = await opts.pickLut();
          if (!picked) return;
          name.textContent = picked.name;
          change(p.key, picked.lut);
        } catch (err) {
          opts.onError(`Error: ${(err as Error).message}`);
        }
      });
      return {
        el: el("div", { class: "field" }, load, name),
        sync: () => {
          if (!values[p.key]) name.textContent = "No file loaded";
        },
      };
    }
    if (p.kind === "effects") return effectGallery(opts.source, () => values[p.key], (id) => change(p.key, id));
    if (p.kind === "levels") return levelsEditor(values[p.key], opts.source, onChange);
    return curveEditor(values[p.key] as CurveSet, opts.source, onChange);
  };

  const controls: Control[] = params.map(build);
  function refresh() {
    params.forEach((p, i) => (controls[i].el.hidden = !!p.show && !p.show(values)));
  }
  refresh();

  const reset = () => {
    const fresh = defaults(params);
    for (const p of params) {
      if (p.kind === "curves" || p.kind === "levels") for (const channel of Object.keys(fresh[p.key])) values[p.key][channel] = fresh[p.key][channel];
      else values[p.key] = fresh[p.key];
    }
    refresh();
    controls.forEach((c) => c.sync());
  };

  return { controls: controls.map((c) => c.el), reset };
}
