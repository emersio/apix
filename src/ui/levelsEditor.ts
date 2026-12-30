import type { Img } from "../ops/img";
import type { Channel, ChannelLevels, LevelsSet } from "../ops/types";
import { el } from "./controls";
import { channelHistogram, drawHistogram } from "./curveEditor";
import { CHANNEL_DOTS, dotChoice } from "./dots";

const HEIGHT = 80;
const GAMMA_RANGE = Math.log(9.99);

export function levelsEditor(levels: LevelsSet, source: Img, onChange: () => void) {
  let channel: Channel = "rgb";
  const now = () => levels[channel];
  const canvas = el("canvas", { class: "histogram", width: 256, height: HEIGHT });
  const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
  const shift = (key: keyof ChannelLevels, value: number) => {
    const l = now();
    const v = key === "gamma" ? Math.min(9.99, Math.max(0.1, +value.toFixed(2))) : Math.min(255, Math.max(0, Math.round(value)));
    l[key] = key === "inBlack" ? Math.min(v, l.inWhite - 1) : key === "inWhite" ? Math.max(v, l.inBlack + 1) : v;
    sync();
    onChange();
  };

  const spot = (key: keyof ChannelLevels) => {
    const l = now();
    if (key !== "gamma") return l[key];
    return l.inBlack + (l.inWhite - l.inBlack) * (0.5 - Math.log(l.gamma) / GAMMA_RANGE / 2);
  };
  const valueAt = (key: keyof ChannelLevels, at: number) => {
    const l = now();
    if (key !== "gamma") return at;
    const t = Math.min(1, Math.max(0, (at - l.inBlack) / (l.inWhite - l.inBlack)));
    return Math.exp((0.5 - t) * 2 * GAMMA_RANGE);
  };

  const strip = (cls: string, keys: [keyof ChannelLevels, string, string][]) => {
    const box = el("div", { class: `level-strip ${cls}` });
    const handles = keys.map(([key, label, shade]) => {
      const h = el("button", { type: "button", class: `level-handle ${shade}`, title: label, ariaLabel: label });
      h.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        h.setPointerCapture(e.pointerId);
        h.focus();
      });
      h.addEventListener("pointermove", (e) => {
        if (!h.hasPointerCapture(e.pointerId)) return;
        const r = box.getBoundingClientRect();
        shift(key, valueAt(key, ((e.clientX - r.left) / r.width) * 255));
      });
      h.addEventListener("keydown", (e) => {
        const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
        if (!by) return;
        e.preventDefault();
        shift(key, key === "gamma" ? now().gamma - by * 0.05 : now()[key] + by);
      });
      box.append(h);
      return { h, key };
    });
    const inputs = keys.map(([key, label]) => {
      const input = el("input", { type: "number", class: "num", ariaLabel: label, step: key === "gamma" ? "0.01" : "1" });
      input.addEventListener("change", () => {
        if (input.value !== "") shift(key, +input.value);
        sync();
      });
      return { input, key };
    });
    const show = () => {
      for (const { h, key } of handles) h.style.left = `${(spot(key) / 255) * 100}%`;
      for (const { input, key } of inputs) input.value = key === "gamma" ? now().gamma.toFixed(2) : String(now()[key]);
    };
    return { box, numbers: el("div", { class: "level-values" }, ...inputs.map((i) => i.input)), show };
  };

  const input = strip("in", [["inBlack", "Input black", "black"], ["gamma", "Midtones", "gray"], ["inWhite", "Input white", "white"]]);
  const output = strip("out", [["outBlack", "Output black", "black"], ["outWhite", "Output white", "white"]]);

  function draw() {
    ctx.clearRect(0, 0, 256, HEIGHT);
    drawHistogram(ctx, channelHistogram(source, channel), 256, HEIGHT, CHANNEL_DOTS.find(([id]) => id === channel)![2]);
  }
  function sync() {
    input.show();
    output.show();
  }
  const dots = dotChoice(CHANNEL_DOTS, () => channel, (next) => {
    channel = next as Channel;
    draw();
    sync();
  });
  draw();
  sync();
  return { el: el("div", { class: "channel-editor" }, dots.el, el("div", { class: "level-body" }, canvas, input.box, input.numbers, output.box, output.numbers)), sync };
}
