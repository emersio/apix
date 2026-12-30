import { dabsBetween, newBrush, stampCanvas, stepOf, type Brush } from "../brush";
import { sizeAfterKey, softnessAfterKey } from "../keys";
import { el, icon, popup, slider } from "./controls";
import { icons } from "./icons";

const PREVIEW_COLOR = "#ffffff";

type Preset = Partial<Brush> & { size: number };
const circles = (sizes: number[], softness: number): Preset[] => sizes.map((size) => ({ size, softness, roundness: 100, angle: 0 }));
const SOFT_SIZES = [5, 10, 20, 30, 40, 50, 70, 100, 150, 200, 400, 500];
const GROUPS: [string, Preset[]][] = [
  ["Basic circular", [...circles([1, 5, 10, 15, 20, 30, 50, 70, 100, 200, 400, 500], 0), ...circles(SOFT_SIZES, 20), ...circles(SOFT_SIZES, 60)]],
  ["Basic shapes", [0, 45, 90, 135].flatMap((angle) => [20, 40, 80].map((size): Preset => ({ size, softness: 0, roundness: 25, angle })))],
];

export function brushKey(e: KeyboardEvent, brush: Brush, picker = true) {
  const softness = picker ? softnessAfterKey(e.code, e.shiftKey, brush.softness) : null;
  const size = softness === null ? sizeAfterKey(e.key, brush.size) : null;
  if (softness !== null) brush.softness = softness;
  if (size !== null) brush.size = size;
  return softness !== null || size !== null;
}

function drawTip(canvas: HTMLCanvasElement, brush: Brush, fit: number) {
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const size = Math.min(brush.size, fit);
  const stamp = stampCanvas({ ...brush, size }, PREVIEW_COLOR);
  ctx.drawImage(stamp, (canvas.width - stamp.width) / 2, (canvas.height - stamp.height) / 2);
}

function drawStroke(canvas: HTMLCanvasElement, brush: Brush) {
  const ctx = canvas.getContext("2d")!;
  const { width: w, height: h } = canvas;
  ctx.clearRect(0, 0, w, h);
  const small = { ...brush, size: Math.min(brush.size, 24) };
  const stamp = stampCanvas(small, PREVIEW_COLOR);
  const at = (t: number) => ({ x: 20 + t * (w - 40), y: h / 2 - Math.sin(t * Math.PI * 2) * (h / 4 - 4) });
  let last = at(0);
  let travelled = stepOf(small);
  for (let i = 1; i <= 80; i++) {
    const next = at(i / 80);
    const dabs = dabsBetween(last, next, stepOf(small), travelled);
    travelled = dabs.travelled;
    for (const p of dabs.points) ctx.drawImage(stamp, p.x - stamp.width / 2, p.y - stamp.height / 2);
    last = next;
  }
}

function dial(brush: Brush, onChange: () => void) {
  const svg = (tag: string, attrs: Record<string, string>) => {
    const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    return node;
  };
  const root = svg("svg", { viewBox: "-60 -60 120 120", class: "tip-dial" });
  const ring = svg("ellipse", { class: "dial-ring" });
  const axis = svg("path", { class: "dial-axis" });
  const turn = svg("path", { class: "dial-turn", d: "M54 -6 60 0 54 6z" });
  const squash = [svg("circle", { class: "dial-handle", r: "5" }), svg("circle", { class: "dial-handle", r: "5" })];
  root.append(ring, axis, turn, ...squash);
  const readout = el("span", { class: "dial-angle" });
  const R = 44;
  const show = () => {
    const ry = (R * brush.roundness) / 100;
    for (const node of [ring, axis, turn, ...squash]) node.setAttribute("transform", `rotate(${brush.angle})`);
    ring.setAttribute("rx", String(R));
    ring.setAttribute("ry", String(ry));
    axis.setAttribute("d", `M${-R} 0H${R}M0 ${-ry}V${ry}`);
    squash[0].setAttribute("cy", String(-ry));
    squash[1].setAttribute("cy", String(ry));
    readout.textContent = `${brush.angle}°`;
  };
  root.addEventListener("pointerdown", (event) => {
    const e = event as PointerEvent;
    e.preventDefault();
    const squashing = squash.includes(e.target as SVGElement);
    const box = root.getBoundingClientRect();
    const move = (m: PointerEvent) => {
      const x = m.clientX - box.left - box.width / 2;
      const y = m.clientY - box.top - box.height / 2;
      if (squashing) {
        const a = (brush.angle * Math.PI) / 180;
        const across = Math.abs(y * Math.cos(a) - x * Math.sin(a));
        brush.roundness = Math.round(Math.min(100, Math.max(5, (across / ((R / 120) * box.height)) * 100)));
      } else brush.angle = Math.round(((Math.atan2(y, x) * 180) / Math.PI + 360) % 360);
      onChange();
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    if (!squashing) move(e);
  });
  show();
  return { el: el("div", { class: "dial-box", title: "Drag to turn the tip. Drag a dot to flatten it." }, root as unknown as Node, readout), show };
}

export function brushPicker(brush: Brush, onChange: () => void) {
  const tip = el("canvas", { width: 26, height: 26, class: "brush-tip" });
  const size = el("span", { class: "brush-size" });
  const open = el("button", { type: "button", class: "brush-open", title: "Brush settings" }, tip, size);
  let refresh = () => {};

  const show = () => {
    drawTip(tip, brush, 22);
    size.textContent = String(brush.size);
    refresh();
  };
  const change = () => {
    show();
    onChange();
  };

  popup(open, () => {
    const preview = el("canvas", { width: 120, height: 120, class: "brush-preview" });
    const stroke = el("canvas", { width: 250, height: 60, class: "brush-stroke" });
    const set = (key: "size" | "softness" | "step") => (v: number) => {
      brush[key] = v;
      change();
    };
    const sliders = [
      slider("Size", 1, 1000, () => brush.size, set("size"), "px"),
      slider("Softness", 0, 100, () => brush.softness, set("softness"), "%"),
      slider("Step", 0, 300, () => brush.step, set("step"), "%"),
    ];
    const angle = dial(brush, change);
    refresh = () => {
      drawTip(preview, brush, 100);
      drawStroke(stroke, brush);
      angle.show();
      for (const s of sliders) s.sync();
    };
    refresh();
    const group = ([title, presets]: [string, Preset[]]) => {
      const tiles = presets.map((p) => {
        const c = el("canvas", { width: 28, height: 28 });
        drawTip(c, { ...newBrush(p.size), ...p }, 26);
        const b = el("button", { type: "button", class: "brush-preset", title: `${p.size} px, ${p.softness}% soft` }, c, String(p.size));
        b.addEventListener("click", () => {
          Object.assign(brush, p);
          change();
        });
        return b;
      });
      return el("details", { open: true, class: "brush-group" }, el("summary", {}, icon(icons.chevronDown), title), el("div", { class: "brush-presets" }, ...tiles));
    };
    return [
      el("div", { class: "brush-top" }, el("div", { class: "brush-sliders" }, ...sliders.map((s) => s.el)), preview, angle.el, stroke),
      el("div", { class: "brush-groups" }, ...GROUPS.map(group)),
    ];
  }, "popover brush-panel");
  show();
  return { el: el("span", { class: "field" }, el("span", { class: "field-label" }, "Brush"), open), sync: show };
}
