import { applyEffect, EFFECT_GROUPS, EFFECTS } from "../ops/effects";
import type { Img } from "../ops/img";
import { button, el } from "./controls";

const TILE = 96;

function squareOf(source: Img): Img {
  const side = Math.min(source.width, source.height);
  const [x0, y0] = [(source.width - side) / 2, (source.height - side) / 2];
  const data = new Uint8ClampedArray(TILE * TILE * 4);
  for (let y = 0; y < TILE; y++) {
    for (let x = 0; x < TILE; x++) {
      const from = (Math.floor(y0 + ((y + 0.5) * side) / TILE) * source.width + Math.floor(x0 + ((x + 0.5) * side) / TILE)) * 4;
      data.set(source.data.subarray(from, from + 4), (y * TILE + x) * 4);
    }
  }
  return { data, width: TILE, height: TILE };
}

export function effectGallery(source: Img, get: () => string, set: (id: string) => void) {
  const small = squareOf(source);
  const grid = el("div", { class: "effect-grid" });
  const heading = el("div", { class: "effect-heading", hidden: true });

  const tile = (label: string, effect: string, active: boolean, run: () => void) => {
    const canvas = el("canvas", { width: TILE, height: TILE });
    const shown = applyEffect({ ...small, data: small.data.slice() }, effect, 1);
    canvas.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(shown.data), TILE, TILE), 0, 0);
    const b = el("button", { type: "button", class: active ? "effect-tile active" : "effect-tile" }, canvas, el("span", {}, label));
    b.addEventListener("click", run);
    return b;
  };

  function showGroups() {
    heading.hidden = true;
    const chosen = EFFECTS.find((e) => e.id === get())?.group;
    grid.replaceChildren(...EFFECT_GROUPS.map(([id, label]) => tile(label, EFFECTS.find((e) => e.group === id)!.id, id === chosen, () => showGroup(id, label))));
  }

  function showGroup(id: string, label: string) {
    heading.replaceChildren(button("Back", showGroups), el("strong", {}, label));
    heading.hidden = false;
    const effects = EFFECTS.filter((e) => e.group === id);
    const tiles = effects.map((e) =>
      tile(e.label, e.id, e.id === get(), () => {
        set(e.id);
        tiles.forEach((t, i) => t.classList.toggle("active", effects[i].id === e.id));
      }),
    );
    grid.replaceChildren(...tiles);
  }

  showGroups();
  return { el: el("div", { class: "effect-gallery" }, heading, grid), sync: showGroups };
}
