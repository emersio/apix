import { fillStyle, type Fill } from "./gradient";
import { hexToRgb } from "./ops/img";
import { shapePath, tracePath } from "./shapes";
import { newBend, newWarp, ringAngles, ringRadius, ringWidth, warpAnchor, warpGrowth, warpScale, type Bend, type Warp } from "./textEffects";
import type { Command } from "./history";
import { context, createCanvas, type Layer } from "./doc";

export interface Styles {
  outline: { on: boolean; color: string; width: number; dx: number; dy: number; punch: boolean };
  shadow: { on: boolean; color: string; blur: number; dx: number; dy: number; opacity: number };
}

export interface TextContent {
  kind: "text";
  text: string;
  font: string;
  size: number;
  color: Fill;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  caps: boolean;
  align: "left" | "center" | "right" | "justify";
  lineHeight: number;
  letterSpacing: number;
  bend: Bend;
  warp: Warp;
  background: { on: boolean; color: string; padding: number; type: "full" | "line" | "word"; punch: boolean };
}

export type ShapeType = "rect" | "rounded" | "ellipse" | "line" | "star" | "path";

export interface ShapeContent {
  kind: "shape";
  type: ShapeType;
  path: string;
  fill: Fill | null;
  radius: number;
  points: number;
  inner: number;
}

export interface FrameContent {
  kind: "frame";
  shape: Exclude<ShapeType, "line">;
  path: string;
  image: HTMLCanvasElement | null;
  fit: "cover" | "contain";
  zoom: number;
  panX: number;
  panY: number;
}

export type Vector = (TextContent | ShapeContent | FrameContent) & {
  w: number;
  h: number;
  rotation: number;
  flipX: boolean;
  flipY: boolean;
  styles: Styles;
};

export { newBend, newWarp };

export const FONTS = [
  "Arial", "Helvetica", "Verdana", "Tahoma", "Trebuchet MS", "Segoe UI", "Georgia", "Times New Roman",
  "Garamond", "Palatino Linotype", "Courier New", "Consolas", "Impact", "Comic Sans MS", "system-ui",
  "serif", "sans-serif", "monospace",
];

export const defaultStyles = (): Styles => ({
  outline: { on: false, color: "#000000", width: 4, dx: 0, dy: 0, punch: false },
  shadow: { on: false, color: "#000000", blur: 8, dx: 4, dy: 4, opacity: 100 },
});

export function upgradeVector(v: Vector): Vector {
  const base = defaultStyles();
  const styles = { outline: { ...base.outline, ...v.styles.outline }, shadow: { ...base.shadow, ...v.styles.shadow } };
  if (v.kind === "shape") return { ...v, path: v.path ?? "heart", styles };
  if (v.kind === "frame") return { ...v, path: v.path ?? "heart", zoom: v.zoom ?? 1, panX: v.panX ?? 0, panY: v.panY ?? 0, styles };
  const { curve, ...text } = v as typeof v & { curve?: number };
  const bend = text.bend ?? (curve ? { ...newBend(), on: true, amount: curve } : newBend());
  return { ...text, bend, warp: text.warp ?? newWarp(), background: { ...text.background, type: text.background.type ?? "full", punch: text.background.punch ?? false }, styles };
}

export interface Line {
  text: string;
  width: number;
  last: boolean;
}

export function wrapLines(text: string, width: number | ((line: number) => number), measure: (s: string) => number): Line[] {
  const lines: Line[] = [];
  const room = () => (typeof width === "number" ? width : width(lines.length));
  for (const paragraph of text.split("\n")) {
    const words = paragraph.split(/ +/).filter((w, _i, all) => w || all.length === 1);
    let current = "";
    const push = (s: string) => lines.push({ text: s, width: measure(s), last: false });
    for (let word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (measure(candidate) <= room()) {
        current = candidate;
        continue;
      }
      if (current) push(current);
      current = "";
      while (measure(word) > room() && word.length > 1) {
        let n = word.length - 1;
        while (n > 1 && measure(word.slice(0, n)) > room()) n--;
        push(word.slice(0, n));
        word = word.slice(n);
      }
      current = word;
    }
    lines.push({ text: current, width: measure(current), last: true });
  }
  return lines;
}

export function justifyGap(text: string, wordsWidth: number, maxWidth: number) {
  const gaps = (text.match(/ /g) ?? []).length;
  return gaps ? (maxWidth - wordsWidth) / gaps : 0;
}

export function starPoints(points: number, inner: number, w: number, h: number): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 ? inner : 1;
    const a = (i * Math.PI) / points - Math.PI / 2;
    out.push([w / 2 + (Math.cos(a) * r * w) / 2, h / 2 + (Math.sin(a) * r * h) / 2]);
  }
  return out;
}

export function fitRect(iw: number, ih: number, bw: number, bh: number, mode: "cover" | "contain") {
  const s = mode === "cover" ? Math.max(bw / iw, bh / ih) : Math.min(bw / iw, bh / ih);
  const w = iw * s;
  const h = ih * s;
  return { x: (bw - w) / 2, y: (bh - h) / 2, w, h };
}

export function framedImage(iw: number, ih: number, f: Pick<FrameContent, "fit" | "zoom" | "panX" | "panY"> & { w: number; h: number }) {
  const r = fitRect(iw, ih, f.w, f.h, f.fit);
  const [w, h] = [r.w * f.zoom, r.h * f.zoom];
  const place = (box: number, size: number, pan: number) => Math.min(Math.max(0, box - size), Math.max(Math.min(0, box - size), (box - size) / 2 + pan * box)) + 0;
  return { x: place(f.w, w, f.panX), y: place(f.h, h, f.panY), w, h };
}

export function rotatedSize(w: number, h: number, degrees: number) {
  const a = (degrees * Math.PI) / 180;
  const c = Math.abs(Math.cos(a));
  const s = Math.abs(Math.sin(a));
  return { w: w * c + h * s, h: w * s + h * c };
}

export const recenter = (start: number, oldSize: number, newSize: number) => Math.round(start + oldSize / 2 - newSize / 2);

const fontString = (t: TextContent, size = t.size) =>
  `${t.italic ? "italic " : ""}${t.bold ? "bold " : ""}${size}px ${/^[a-z-]+$/.test(t.font) ? t.font : `"${t.font}"`}`;

type LaidText = TextContent & { w: number; styles: Styles };

function textMetrics(t: TextContent & { w: number }) {
  const ctx = context(createCanvas(1, 1));
  ctx.font = fontString(t);
  ctx.letterSpacing = `${t.letterSpacing}px`;
  const shown = t.caps ? t.text.toUpperCase() : t.text;
  const lineHeight = t.size * t.lineHeight;
  const measure = (s: string) => ctx.measureText(s).width;
  if (t.bend.on && t.bend.type !== "arc") {
    const { type } = t.bend;
    const lines = wrapLines(shown, (i) => ringWidth(type, t.w, lineHeight, i), measure);
    return { lines, lineHeight, pad: 0, height: type === "circle" ? t.w : t.w / 2 + t.size * 0.3 };
  }
  const lines = wrapLines(shown, Math.max(t.size, t.w), measure);
  const pad = t.background.on ? Math.max(0, t.background.padding) : 0;
  return { lines, lineHeight, pad, height: lines.length * lineHeight + pad * 2 };
}

export function textHeight(t: TextContent & { w: number }) {
  return Math.ceil(textMetrics(t).height * warpGrowth(t.warp));
}

function pathFor(ctx: CanvasRenderingContext2D, shape: Exclude<ShapeType, "line">, w: number, h: number, v: { path: string; radius?: number; points?: number; inner?: number }) {
  ctx.beginPath();
  if (shape === "path") return tracePath(ctx, shapePath(v.path), w, h);
  if (shape === "rect") ctx.rect(0, 0, w, h);
  else if (shape === "rounded") ctx.roundRect(0, 0, w, h, Math.min(v.radius ?? 24, w / 2, h / 2));
  else if (shape === "ellipse") ctx.ellipse(w / 2, h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
  else starPoints(v.points ?? 5, v.inner ?? 0.45, w, h).forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
}

function applyShadow(ctx: CanvasRenderingContext2D, s: Styles) {
  if (!s.shadow.on) return;
  ctx.shadowColor = `rgba(${hexToRgb(s.shadow.color).join(",")},${s.shadow.opacity / 100})`;
  ctx.shadowBlur = s.shadow.blur;
  ctx.shadowOffsetX = s.shadow.dx;
  ctx.shadowOffsetY = s.shadow.dy;
}

type Metrics = ReturnType<typeof textMetrics>;

function eachGlyph(ctx: CanvasRenderingContext2D, t: LaidText, m: Metrics, glyph: (s: string, x: number, y: number) => void) {
  const inner = t.w - m.pad * 2;
  const { bend } = t;
  m.lines.forEach((line, i) => {
    const baseline = m.pad + i * m.lineHeight + (m.lineHeight + t.size * 0.7) / 2;
    const turned = (ch: string, cx: number, cy: number, angle: number, radius: number, up: number) => {
      ctx.save();
      ctx.translate(cx + Math.sin(angle) * radius, cy - Math.cos(angle) * radius * up);
      ctx.rotate(angle * up);
      glyph(ch, -ctx.measureText(ch).width / 2, 0);
      ctx.restore();
    };
    if (bend.on && bend.type !== "arc") {
      const letters = [...line.text];
      const radius = ringRadius(t.w, m.lineHeight, i, bend.flip);
      const angles = ringAngles(letters.map((ch) => ctx.measureText(ch).width), radius, bend.type, bend.spread);
      const cy = bend.type === "circle" || !bend.flip ? t.w / 2 : m.height - t.w / 2;
      letters.forEach((ch, k) => turned(ch, t.w / 2, cy, angles[k], radius, bend.flip ? -1 : 1));
      return;
    }
    const startX = t.align === "center" ? (inner - line.width) / 2 : t.align === "right" ? inner - line.width : 0;
    const x0 = m.pad + Math.max(0, startX);
    if (bend.on && bend.amount) {
      const span = (bend.amount / 100) * Math.PI;
      const up = Math.sign(bend.amount);
      const radius = (inner / Math.abs(span)) * (1 + (i * m.lineHeight) / Math.max(1, inner));
      let along = -line.width / 2;
      for (const ch of line.text) {
        const width = ctx.measureText(ch).width;
        turned(ch, m.pad + inner / 2, baseline + radius * up, (along + width / 2) / radius, radius, up);
        along += width;
      }
      return;
    }
    if (t.align === "justify" && !line.last) {
      const words = line.text.split(" ");
      const gap = justifyGap(line.text, words.reduce((sum, w) => sum + ctx.measureText(w).width, 0), inner);
      let x = m.pad;
      for (const word of words) {
        glyph(word, x, baseline);
        x += ctx.measureText(word).width + gap;
      }
    } else glyph(line.text, x0, baseline);
    if (t.underline) ctx.fillRect(t.align === "justify" && !line.last ? m.pad : x0, baseline + t.size * 0.1, t.align === "justify" && !line.last ? inner : line.width, Math.max(1, t.size / 15));
  });
}

function textBacking(ctx: CanvasRenderingContext2D, t: LaidText, m: Metrics) {
  const { background: b } = t;
  const grow = b.padding - m.pad;
  if (b.type === "full" || t.bend.on) return ctx.fillRect(-grow, -grow, t.w + grow * 2, m.height + grow * 2);
  const inner = t.w - m.pad * 2;
  m.lines.forEach((line, i) => {
    if (!line.text) return;
    const words = line.text.split(" ");
    const wide = t.align === "justify" && !line.last;
    const gap = wide ? justifyGap(line.text, words.reduce((sum, w) => sum + ctx.measureText(w).width, 0), inner) : ctx.measureText(" ").width;
    const start = m.pad + (wide ? 0 : Math.max(0, t.align === "center" ? (inner - line.width) / 2 : t.align === "right" ? inner - line.width : 0));
    const y = m.pad + i * m.lineHeight - b.padding / 2;
    const height = m.lineHeight + b.padding - Math.min(4, m.lineHeight * 0.06);
    if (b.type === "line") return ctx.fillRect(start - b.padding, y, (wide ? inner : line.width) + b.padding * 2, height);
    let x = start;
    for (const word of words) {
      const width = ctx.measureText(word).width;
      const side = Math.min(b.padding, gap * 0.4);
      ctx.fillRect(x - side, y, width + side * 2, height);
      x += width + gap;
    }
  });
}

function drawText(ctx: CanvasRenderingContext2D, t: LaidText, m: Metrics) {
  const { outline } = t.styles;
  const sheet = (draw: (c: CanvasRenderingContext2D) => void) => {
    const c = context(createCanvas(ctx.canvas.width, ctx.canvas.height));
    c.setTransform(ctx.getTransform());
    c.font = fontString(t);
    c.letterSpacing = `${t.letterSpacing}px`;
    c.textBaseline = "alphabetic";
    c.lineJoin = "round";
    draw(c);
    return c.canvas;
  };
  const stamp = (c: CanvasRenderingContext2D, image: HTMLCanvasElement, op: GlobalCompositeOperation = "source-over") => {
    c.save();
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.globalCompositeOperation = op;
    c.drawImage(image, 0, 0);
    c.restore();
  };
  const letters = sheet((c) => {
    c.fillStyle = "#000";
    eachGlyph(c, t, m, (s, x, y) => c.fillText(s, x, y));
    if (typeof t.color === "string") c.fillStyle = t.color;
    else c.fillStyle = fillStyle(c, t.color, t.w, m.height);
    c.globalCompositeOperation = "source-in";
    c.fillRect(-t.w, -m.height, t.w * 3, m.height * 3);
  });
  const face = sheet((c) => {
    if (outline.on) {
      c.save();
      c.translate(outline.dx, outline.dy);
      c.strokeStyle = outline.color;
      c.lineWidth = outline.width * 2;
      eachGlyph(c, { ...t, underline: false }, m, (s, x, y) => c.strokeText(s, x, y));
      c.restore();
    }
    const hollow = (outline.on && outline.punch) || (t.background.on && t.background.punch);
    stamp(c, letters, hollow ? "destination-out" : "source-over");
  });
  if (t.background.on) {
    stamp(ctx, sheet((c) => {
      c.fillStyle = t.background.color;
      textBacking(c, t, m);
      if (t.background.punch) stamp(c, letters, "destination-out");
    }));
  }
  ctx.save();
  applyShadow(ctx, t.styles);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(face, 0, 0);
  ctx.restore();
}

function warpedText(t: LaidText, m: Metrics, margin: number) {
  const growth = warpGrowth(t.warp);
  const detail = Math.min(3, Math.max(1, Math.ceil(growth)));
  const flat = createCanvas((Math.ceil(t.w) + margin * 2) * detail, (Math.ceil(m.height) + margin * 2) * detail);
  const fc = context(flat);
  fc.scale(detail, detail);
  fc.translate(margin, margin);
  drawText(fc, t, m);
  const edge = Math.ceil(margin * Math.max(1, growth));
  const height = m.height * growth;
  const out = createCanvas(flat.width / detail, Math.ceil(height) + edge * 2);
  const oc = context(out);
  oc.imageSmoothingQuality = "high";
  const anchor = warpAnchor(t.warp);
  for (let x = 0; x < out.width; x++) {
    const s = warpScale(t.warp, (x + 0.5 - margin) / t.w);
    const top = edge + anchor * (height - m.height * s) - margin * s;
    oc.drawImage(flat, x * detail, 0, detail, flat.height, x, top, 1, (flat.height / detail) * s);
  }
  return out;
}

function drawShape(ctx: CanvasRenderingContext2D, s: ShapeContent & { w: number; h: number; styles: Styles }) {
  applyShadow(ctx, s.styles);
  ctx.strokeStyle = s.styles.outline.color;
  ctx.lineWidth = s.styles.outline.width;
  if (s.type === "line") {
    ctx.lineCap = "round";
    ctx.lineWidth = s.h;
    ctx.strokeStyle = s.fill ? fillStyle(ctx, s.fill, s.w, s.h) : s.styles.outline.color;
    ctx.beginPath();
    ctx.moveTo(s.h / 2, s.h / 2);
    ctx.lineTo(s.w - s.h / 2, s.h / 2);
    ctx.stroke();
    return;
  }
  pathFor(ctx, s.type, s.w, s.h, s);
  if (s.fill) {
    ctx.fillStyle = fillStyle(ctx, s.fill, s.w, s.h);
    ctx.fill();
  }
  if (s.styles.outline.on) {
    if (s.fill) ctx.shadowColor = "transparent";
    ctx.stroke();
  }
}

function drawFrame(ctx: CanvasRenderingContext2D, f: FrameContent & { w: number; h: number; styles: Styles }) {
  pathFor(ctx, f.shape, f.w, f.h, { path: f.path, radius: 24, points: 5, inner: 0.45 });
  ctx.save();
  applyShadow(ctx, f.styles);
  ctx.fillStyle = "#b8b8bc";
  ctx.fill();
  ctx.restore();
  ctx.save();
  ctx.clip();
  if (f.image) {
    ctx.clearRect(0, 0, f.w, f.h);
    const r = framedImage(f.image.width, f.image.height, f);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(f.image, r.x, r.y, r.w, r.h);
  } else {
    const s = Math.min(f.w, f.h) * 0.12;
    ctx.fillStyle = "#e8e8ec";
    ctx.fillRect(f.w / 2 - s, f.h / 2 - s / 6, s * 2, s / 3);
    ctx.fillRect(f.w / 2 - s / 6, f.h / 2 - s, s / 3, s * 2);
  }
  ctx.restore();
  if (f.styles.outline.on) {
    ctx.strokeStyle = f.styles.outline.color;
    ctx.lineWidth = f.styles.outline.width;
    ctx.stroke();
  }
}

export const contentHeight = (v: Vector) => (v.kind === "text" ? textHeight(v as TextContent & { w: number }) : v.h);

function renderContent(v: Vector): HTMLCanvasElement {
  const { shadow, outline } = v.styles;
  const cast = shadow.on ? shadow.blur * 2 + Math.max(Math.abs(shadow.dx), Math.abs(shadow.dy)) : 0;
  const line = outline.on ? outline.width + Math.max(Math.abs(outline.dx), Math.abs(outline.dy)) : 0;
  const bend = v.kind === "text" && v.bend.on ? v.size * (v.bend.type === "arc" ? 2 + Math.abs(v.bend.amount) / 25 : 0.5) : 0;
  const backing = v.kind === "text" && v.background.on ? Math.max(0, v.background.padding) : 0;
  const margin = Math.ceil(cast + line + bend + backing + 2);
  const metrics = v.kind === "text" ? textMetrics(v) : null;
  if (v.kind === "text" && v.warp.on) return warpedText(v, metrics!, margin);
  const content = createCanvas(Math.max(1, Math.ceil(v.w) + margin * 2), Math.max(1, Math.ceil(metrics?.height ?? v.h) + margin * 2));
  const cc = context(content);
  cc.translate(margin, margin);
  if (v.kind === "text") drawText(cc, v, metrics!);
  else if (v.kind === "shape") drawShape(cc, v);
  else drawFrame(cc, v);
  return content;
}

export function renderVector(v: Vector): HTMLCanvasElement {
  const content = renderContent(v);
  if (!v.rotation && !v.flipX && !v.flipY) return content;
  const size = rotatedSize(content.width, content.height, v.rotation);
  const out = createCanvas(Math.ceil(size.w), Math.ceil(size.h));
  const oc = context(out);
  oc.save();
  oc.translate(out.width / 2, out.height / 2);
  oc.rotate((v.rotation * Math.PI) / 180);
  oc.scale(v.flipX ? -1 : 1, v.flipY ? -1 : 1);
  oc.imageSmoothingQuality = "high";
  oc.drawImage(content, -content.width / 2, -content.height / 2);
  oc.restore();
  return out;
}

export interface VectorState {
  vector: Vector | null;
  canvas: HTMLCanvasElement;
  x: number;
  y: number;
}

export const stateOf = (l: Layer): VectorState => ({ vector: l.vector, canvas: l.canvas, x: l.x, y: l.y });

export function rendered(l: Layer, vector: Vector): VectorState {
  const canvas = renderVector(vector);
  return { vector, canvas, x: recenter(l.x, l.canvas.width, canvas.width), y: recenter(l.y, l.canvas.height, canvas.height) };
}

export function applyState(l: Layer, s: VectorState) {
  l.vector = s.vector;
  l.canvas = s.canvas;
  l.x = s.x;
  l.y = s.y;
}

export function changeVector(label: string, layer: Layer, before: VectorState, after: VectorState): Command {
  return { label, redo: () => applyState(layer, after), undo: () => applyState(layer, before) };
}

export const kindName = (l: Layer) => (l.vector ? { text: "text", shape: "shape", frame: "frame" }[l.vector.kind] : "image");

export function transformVector(v: Vector, t: { sx?: number; sy?: number; rotate?: number; flipX?: boolean; flipY?: boolean }): Vector {
  const sx = t.sx ?? 1;
  const sy = t.sy ?? 1;
  const out = {
    ...v,
    w: Math.max(1, v.w * Math.abs(sx)),
    h: Math.max(1, v.h * Math.abs(sy)),
    rotation: (((v.rotation + (t.rotate ?? 0)) % 360) + 360) % 360,
    flipX: v.flipX !== (sx < 0) !== !!t.flipX,
    flipY: v.flipY !== (sy < 0) !== !!t.flipY,
  } as Vector;
  if (out.kind === "text") out.size = Math.max(1, (v as TextContent).size * Math.abs(sy));
  return out;
}
