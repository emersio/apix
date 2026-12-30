import { drawLayer } from "./compose";
import { context, createCanvas } from "./doc";
import type { Editor } from "./editor";
import { checkerPattern, theme } from "./ui/theme";

const CHECKER = 10;

export class Renderer {
  private ctx: CanvasRenderingContext2D;
  private checker: CanvasPattern;
  private pending = false;
  private layers = createCanvas(1, 1);

  constructor(
    private canvas: HTMLCanvasElement,
    private editor: Editor,
  ) {
    this.ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
    this.checker = checkerPattern(this.ctx, CHECKER);
    theme.onChange(() => (this.checker = checkerPattern(this.ctx, CHECKER)));
    editor.onRender(() => this.request());
  }

  resize(w: number, h: number) {
    const dpr = window.devicePixelRatio;
    this.canvas.width = this.layers.width = Math.round(w * dpr);
    this.canvas.height = this.layers.height = Math.round(h * dpr);
    this.draw();
  }

  request() {
    if (this.pending) return;
    this.pending = true;
    requestAnimationFrame(() => {
      this.pending = false;
      this.draw();
    });
  }

  private draw() {
    const { ctx, editor } = this;
    const dpr = window.devicePixelRatio;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    const doc = editor.doc;
    if (!doc) return;

    const { zoom, panX, panY } = editor.view;
    const w = doc.width * zoom;
    const h = doc.height * zoom;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = this.checker;
    ctx.fillRect(panX, panY, w, h);

    const lc = context(this.layers);
    lc.setTransform(1, 0, 0, 1, 0, 0);
    lc.clearRect(0, 0, this.layers.width, this.layers.height);
    lc.save();
    lc.setTransform(dpr * zoom, 0, 0, dpr * zoom, dpr * panX, dpr * panY);
    if (editor.tilt) {
      lc.translate(doc.width / 2, doc.height / 2);
      lc.rotate(editor.tilt);
      lc.translate(-doc.width / 2, -doc.height / 2);
    }
    lc.beginPath();
    lc.rect(0, 0, doc.width, doc.height);
    lc.clip();
    lc.imageSmoothingEnabled = zoom < 1 || editor.tilt !== 0;
    lc.imageSmoothingQuality = "high";
    if (doc.background) {
      lc.fillStyle = doc.background;
      lc.fillRect(0, 0, doc.width, doc.height);
    }
    for (const layer of doc.layers) {
      const live = editor.preview;
      if (layer.visible) drawLayer(lc, layer, live && (live.layerId === layer.id || live.also?.includes(layer.id)) ? live : null);
    }
    lc.restore();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.layers, 0, 0);

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.strokeStyle = "rgba(0,0,0,0.6)";
    ctx.lineWidth = 1;
    ctx.strokeRect(Math.round(panX) - 0.5, Math.round(panY) - 0.5, Math.round(w) + 1, Math.round(h) + 1);
    if (doc.selection && !editor.preview?.hidesSelection) {
      const { dx, dy } = editor.selectionOffset;
      drawAnts(ctx, doc.selection.segments, zoom, panX + dx * zoom, panY + dy * zoom);
    }
    editor.tool.overlay?.(ctx);
  }
}

export function onScaleChange(fn: () => void) {
  window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`).addEventListener(
    "change",
    () => {
      onScaleChange(fn);
      fn();
    },
    { once: true },
  );
}

export function drawAnts(ctx: CanvasRenderingContext2D, segs: ArrayLike<number>, zoom: number, panX: number, panY: number) {
  const ox = Math.round(panX) + 0.5;
  const oy = Math.round(panY) + 0.5;
  ctx.beginPath();
  for (let i = 0; i < segs.length; i += 4) {
    ctx.moveTo(Math.round(segs[i] * zoom) + ox, Math.round(segs[i + 1] * zoom) + oy);
    ctx.lineTo(Math.round(segs[i + 2] * zoom) + ox, Math.round(segs[i + 3] * zoom) + oy);
  }
  ctx.lineWidth = 1;
  ctx.setLineDash([]);
  ctx.strokeStyle = "#fff";
  ctx.stroke();
  ctx.setLineDash([4, 4]);
  ctx.lineDashOffset = -Math.floor(performance.now() / 120) % 8;
  ctx.strokeStyle = "#000";
  ctx.stroke();
  ctx.setLineDash([]);
}
