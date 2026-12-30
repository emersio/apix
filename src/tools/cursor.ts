import type { Brush } from "../brush";
import type { Editor } from "../editor";
import { toScreen } from "../view";

export function brushCursor(ctx: CanvasRenderingContext2D, editor: Editor, radius: number, tip?: Brush) {
  const p = editor.pointer;
  if (!p) return;
  const s = toScreen(editor.view, p.x, p.y);
  const r = radius * editor.view.zoom;
  if (r < 2) return;
  const ring = (grow: number) => {
    ctx.beginPath();
    ctx.ellipse(s.x, s.y, r + grow, ((r + grow) * (tip?.roundness ?? 100)) / 100, ((tip?.angle ?? 0) * Math.PI) / 180, 0, Math.PI * 2);
    ctx.stroke();
  };
  ctx.lineWidth = 1;
  ctx.strokeStyle = "rgba(0,0,0,0.7)";
  ring(0);
  ctx.strokeStyle = "rgba(255,255,255,0.8)";
  ring(1);
}
