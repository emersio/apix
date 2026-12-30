import { particleMask, PARTICLES, type Particle } from "../particles";
import { SHAPE_PATHS, shapePath, tracePath } from "../shapes";
import { starPoints } from "../vector";
import { el, popup } from "./controls";

export type Outline = { type: "rect" | "rounded" | "ellipse" | "star" | "path"; path: string };

function masked(size: number, draw: (ctx: CanvasRenderingContext2D, side: number) => void) {
  const side = Math.round(size * window.devicePixelRatio);
  const canvas = el("canvas", { width: side, height: side });
  draw(canvas.getContext("2d")!, side);
  const glyph = el("span", { class: "mask-glyph" });
  glyph.style.width = glyph.style.height = `${size}px`;
  glyph.style.maskImage = `url(${canvas.toDataURL()})`;
  return glyph;
}

function outlineGlyph({ type, path }: Outline, size: number) {
  return masked(size, (ctx, side) => {
    ctx.beginPath();
    if (type === "path") tracePath(ctx, shapePath(path), side, side);
    else if (type === "ellipse") ctx.ellipse(side / 2, side / 2, side / 2, side / 2, 0, 0, Math.PI * 2);
    else if (type === "star") starPoints(5, 0.45, side, side).forEach(([x, y]) => ctx.lineTo(x, y));
    else ctx.roundRect(0, 0, side, side, type === "rounded" ? side / 4 : 0);
    ctx.fill();
  });
}

const BASICS: [Outline["type"], string][] = [["rect", "Rectangle"], ["rounded", "Rounded"], ["ellipse", "Ellipse"], ["star", "Star"]];
const FROM_LIBRARY = SHAPE_PATHS.map(({ id, label }): [Outline, string] => [{ type: "path", path: id }, label]);

export function outlinePicker(basics: boolean, get: () => Outline, set: (outline: Outline) => void) {
  const options: [Outline, string][] = [...(basics ? BASICS.map(([type, label]): [Outline, string] => [{ type, path: "" }, label]) : []), ...FROM_LIBRARY];
  const same = (a: Outline, b: Outline) => a.type === b.type && (a.type !== "path" || a.path === b.path);
  const opener = el("button", { type: "button", class: "shape-open", title: "Shape", ariaLabel: "Shape" }, outlineGlyph(get(), 18));
  popup(
    opener,
    () => {
      const tiles = options.map(([outline, label]) => {
        const b = el("button", { type: "button", class: same(outline, get()) ? "shape-tile active" : "shape-tile", title: label, ariaLabel: label }, outlineGlyph(outline, 32));
        b.addEventListener("click", () => {
          set(outline);
          opener.replaceChildren(outlineGlyph(outline, 18));
          tiles.forEach((t) => t.classList.toggle("active", t === b));
        });
        return b;
      });
      return tiles;
    },
    "popover shape-grid",
  );
  return el("span", { class: "field" }, el("span", { class: "field-label" }, "Shape"), opener);
}

export function particleChoice(only: Particle[], get: () => string, set: (particle: Particle) => void) {
  const buttons = PARTICLES.filter(([id]) => only.includes(id)).map(([id, label]) => {
    const glyph = masked(16, (ctx, side) => {
      const image = new ImageData(side, side);
      particleMask(id, side, false).forEach((v, i) => (image.data[i * 4 + 3] = v));
      ctx.putImageData(image, 0, 0);
    });
    const b = el("button", { type: "button", class: id === get() ? "seg active" : "seg", title: label, ariaLabel: label }, glyph);
    b.addEventListener("click", () => {
      set(id);
      buttons.forEach((x) => x.classList.toggle("active", x === b));
    });
    return b;
  });
  return el("div", { class: "segmented glyphs particle-choice" }, ...buttons);
}
