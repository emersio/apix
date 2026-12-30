import { curveLut } from "../ops/curves";
import { histogram, type Img } from "../ops/img";
import type { Channel, CurveSet, Point } from "../ops/types";
import { el } from "./controls";
import { CHANNEL_DOTS, dotChoice } from "./dots";

const SIZE = 256;
const HIT = 7;

export function channelHistogram(source: Img, channel: Channel) {
  if (channel === "rgb") return histogram(source);
  const c = { r: 0, g: 1, b: 2 }[channel];
  const out = new Uint32Array(256);
  for (let i = 0; i < source.data.length; i += 4) if (source.data[i + 3]) out[source.data[i + c]]++;
  return out;
}

export function drawHistogram(ctx: CanvasRenderingContext2D, hist: Uint32Array, w: number, h: number, color: string) {
  const max = Math.log1p(Math.max(...hist)) || 1;
  ctx.save();
  ctx.globalAlpha = 0.45;
  ctx.fillStyle = color;
  for (let v = 0; v < 256; v++) {
    const bh = (Math.log1p(hist[v]) / max) * h;
    ctx.fillRect((v / 256) * w, h - bh, w / 256 + 0.5, bh);
  }
  ctx.restore();
}

export function curveEditor(curves: CurveSet, source: Img, onChange: () => void) {
  let channel: Channel = "rgb";
  let drag: number | null = null;
  const dpr = window.devicePixelRatio;
  const canvas = el("canvas", { class: "curve-canvas", width: SIZE * dpr, height: SIZE * dpr });
  const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
  const colorOf = () => CHANNEL_DOTS.find(([id]) => id === channel)![2];
  const dots = dotChoice(CHANNEL_DOTS, () => channel, (next) => {
    channel = next as Channel;
    draw();
  });

  const pts = () => curves[channel];

  function draw() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "#141518";
    ctx.fillRect(0, 0, SIZE, SIZE);
    drawHistogram(ctx, channelHistogram(source, channel), SIZE, SIZE, colorOf());
    ctx.strokeStyle = "rgba(255,255,255,0.08)";
    ctx.beginPath();
    for (const f of [0.25, 0.5, 0.75]) {
      ctx.moveTo(f * SIZE, 0);
      ctx.lineTo(f * SIZE, SIZE);
      ctx.moveTo(0, f * SIZE);
      ctx.lineTo(SIZE, f * SIZE);
    }
    ctx.moveTo(0, SIZE);
    ctx.lineTo(SIZE, 0);
    ctx.stroke();
    const lut = curveLut(pts());
    ctx.strokeStyle = colorOf();
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let x = 0; x < 256; x++) {
      const y = SIZE - 0.5 - lut[x];
      if (x === 0) ctx.moveTo(x + 0.5, y);
      else ctx.lineTo(x + 0.5, y);
    }
    ctx.stroke();
    ctx.fillStyle = colorOf();
    for (const [x, y] of pts()) ctx.fillRect(x - 3.5, SIZE - 1 - y - 3.5, 7, 7);
  }

  function pos(e: PointerEvent): Point {
    const r = canvas.getBoundingClientRect();
    const x = Math.round(((e.clientX - r.left) / r.width) * 255);
    const y = Math.round(255 - ((e.clientY - r.top) / r.height) * 255);
    return [Math.min(255, Math.max(0, x)), Math.min(255, Math.max(0, y))];
  }

  function sortPoints() {
    const moving = drag === null ? null : pts()[drag];
    pts().sort((a, b) => a[0] - b[0]);
    if (moving) drag = pts().indexOf(moving);
  }

  canvas.addEventListener("pointerdown", (e) => {
    canvas.setPointerCapture(e.pointerId);
    const [x, y] = pos(e);
    const hit = pts().findIndex(([px, py]) => Math.abs(px - x) <= HIT && Math.abs(py - y) <= HIT);
    if (hit >= 0) drag = hit;
    else {
      pts().push([x, y]);
      drag = pts().length - 1;
      sortPoints();
      onChange();
    }
    draw();
  });

  canvas.addEventListener("pointermove", (e) => {
    if (drag === null) return;
    const list = pts();
    const [x, y] = pos(e);
    const lo = drag > 0 ? list[drag - 1][0] + 1 : 0;
    const hi = drag < list.length - 1 ? list[drag + 1][0] - 1 : 255;
    list[drag] = [Math.min(hi, Math.max(lo, x)), y];
    draw();
    onChange();
  });

  canvas.addEventListener("pointerup", () => (drag = null));

  canvas.addEventListener("dblclick", (e) => {
    const [x, y] = pos(e as PointerEvent);
    const list = pts();
    const hit = list.findIndex(([px, py]) => Math.abs(px - x) <= HIT && Math.abs(py - y) <= HIT);
    if (hit > 0 && hit < list.length - 1) {
      list.splice(hit, 1);
      draw();
      onChange();
    }
  });

  draw();
  return {
    el: el("div", { class: "channel-editor" }, dots.el, el("div", { class: "curve-editor" }, canvas, el("p", { class: "hint" }, "Click to add a point, drag to shape, double-click to remove."))),
    sync: draw,
  };
}
