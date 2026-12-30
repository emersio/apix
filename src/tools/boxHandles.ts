import { corners, EDGES, rotate, SIGNS, type Box } from "../box";
import type { Editor } from "../editor";
import { theme } from "../ui/theme";
import { toScreen } from "../view";
import type { ToolEvent } from "./tool";

export type Grab = { su: number; sv: number } | "rotate";

const REACH = 8;
const STEM = 20;
const CURSORS = ["ew-resize", "nwse-resize", "ns-resize", "nesw-resize"];

function spots(editor: Editor, box: Box) {
  const q = corners(box).map(([x, y]) => toScreen(editor.view, x, y));
  const middle = (i: number) => ({ x: (q[i].x + q[(i + 1) % 4].x) / 2, y: (q[i].y + q[(i + 1) % 4].y) / 2 });
  const center = toScreen(editor.view, box.cx, box.cy);
  const top = middle(box.h < 0 ? 2 : 0);
  const knob = { x: top.x + Math.sin(box.rot) * STEM, y: top.y - Math.cos(box.rot) * STEM };
  return { q, edges: EDGES.map((_, i) => middle(i)), top, knob, center };
}

export function grabAt(editor: Editor, box: Box, e: ToolEvent, parts: { edges: boolean; knob: boolean }): Grab | null {
  const { q, edges, knob } = spots(editor, box);
  const [lx, ly] = rotate(e.x - box.cx, e.y - box.cy, -box.rot);
  const across = Math.abs(box.w);
  const down = Math.abs(box.h);
  const inside = Math.abs(lx) < across / 2 && Math.abs(ly) < down / 2;
  const reach = inside ? Math.min(REACH, (Math.min(across, down) * editor.view.zoom) / 3) : REACH;
  const near = (p: { x: number; y: number }, r: number) => Math.hypot(p.x - e.sx, p.y - e.sy) <= r;
  if (parts.knob && near(knob, REACH)) return "rotate";
  for (const [list, signs] of [[q, SIGNS], ...(parts.edges ? [[edges, EDGES]] : [])] as [typeof q, [number, number][]][]) {
    const i = list.findIndex((p) => near(p, reach));
    if (i >= 0) return { su: signs[i][0], sv: signs[i][1] };
  }
  return null;
}

export function grabCursor(editor: Editor, box: Box, grab: Grab, e: ToolEvent) {
  if (grab === "rotate") return "grab";
  const { center } = spots(editor, box);
  const turn = Math.round(Math.atan2(e.sy - center.y, e.sx - center.x) / (Math.PI / 4));
  if (!grab.su || !grab.sv) return CURSORS[((Math.round(box.rot / (Math.PI / 4)) + (grab.su ? 0 : 2)) % 4 + 4) % 4];
  return CURSORS[((turn % 4) + 4) % 4];
}

export function drawBox(ctx: CanvasRenderingContext2D, editor: Editor, box: Box, parts: { handles: boolean; edges: boolean; knob: boolean }) {
  const { q, edges, top, knob } = spots(editor, box);
  ctx.save();
  ctx.strokeStyle = theme.accentColor;
  ctx.fillStyle = "#fff";
  ctx.lineWidth = 2;
  ctx.beginPath();
  q.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  ctx.closePath();
  if (parts.handles && parts.knob) {
    ctx.moveTo(top.x, top.y);
    ctx.lineTo(knob.x, knob.y);
  }
  ctx.stroke();
  if (parts.handles) {
    ctx.lineWidth = 1.5;
    for (const p of parts.edges ? [...q, ...edges] : q) {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(box.rot);
      ctx.fillRect(-4, -4, 8, 8);
      ctx.strokeRect(-4, -4, 8, 8);
      ctx.restore();
    }
    if (parts.knob) {
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(knob.x, knob.y, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }
  ctx.restore();
}
