import { describe, expect, it, vi } from "vitest";
import { buildActions, buildMenus, entriesOf, menuLabel, opActions, type Action, type Menu } from "../src/actions";
import type { Editor } from "../src/editor";
import { chooseAction, sizeAfterKey } from "../src/keys";
import { adjustments } from "../src/ops/adjustments";
import { filters } from "../src/ops/filters";
import { modeAt } from "../src/tools/select";
import { icons } from "../src/ui/icons";
import { previewSize, stepIcon } from "../src/ui/panelMath";
import { ACCENTS, SHADES } from "../src/ui/theme";
import { scrollThumb } from "../src/view";

vi.hoisted(() => vi.stubGlobal("window", { addEventListener: () => {} }));

const state = { selection: false, layers: 2 };
const layers = () => Array.from({ length: state.layers }, (_, id) => ({ id, visible: true, vector: null, mask: null, canvas: { width: 1, height: 1 } }));
const editor = {
  get doc() {
    return { width: 4, height: 4, layers: layers(), activeId: 0, selection: state.selection ? { mask: new Uint8Array(16).fill(255) } : null, savedSelection: null };
  },
  get layer() {
    return layers()[0];
  },
  tabs: [1, 2],
  history: { canUndo: true, canRedo: true },
} as unknown as Editor;

const actions = buildActions(editor, {} as never, () => {}, () => {});
const adjust = opActions(editor, adjustments, () => {});
const filter = opActions(editor, filters, () => {});
const menus = buildMenus(actions, adjust, filter, []);
const all: Action[] = [...Object.values(actions), ...adjust, ...filter];
const menu = (label: string) => menus.find((m) => m.label === label)!;
const labels = (m: Menu) => m.items.map((i) => (i === "-" ? "-" : menuLabel(i)));

describe("menus", () => {
  it("offers every adjustment and filter exactly once", () => {
    for (const [name, ops] of [["Adjustment", adjustments], ["Filter", filters]] as const) {
      const shown = entriesOf(menu(name)).map((a) => a.label);
      expect([...shown].sort()).toEqual(ops.map((o) => o.label).sort());
    }
  });

  it("groups related commands in submenus", () => {
    const sub = (top: string, label: string) => menu(top).items.find((i) => i !== "-" && "items" in i && i.label === label) as Menu;
    expect(labels(sub("File", "Export"))).toEqual(["Quick export image as PNG..", "Quick export layer as PNG.."]);
    expect(labels(sub("Image", "Canvas rotation"))).toEqual(["Rotate left / ccw", "Rotate right / cw", "Flip horizontal", "Flip vertical"]);
    expect(labels(sub("Layer", "More mask"))).toEqual(["Invert mask", "Extract mask as layer", "Convert mask to selection"]);
    expect(labels(sub("Filter", "Glitches"))).toEqual(["Fringe", "RGB Split", "Scanlines", "Interference", "Slice"]);
  });

  it("marks adjustments that open a dialog", () => {
    expect(labels(menu("Adjustment")).slice(0, 5)).toEqual(["Auto adjust", "Auto pop..", "Auto B&W..", "-", "Brightness and contrast.."]);
  });

  it("keeps every action in the menus, apart from the add menu, the AI button and one shortcut", () => {
    const inMenus = new Set(menus.flatMap(entriesOf).map((a) => a.label));
    const missing = all.map((a) => a.label).filter((label) => !inMenus.has(label));
    expect(missing).toEqual(["Selection to new layer", "Text", "Shape", "Frame", "Image", "AI prompt"]);
  });
});

describe("shortcuts", () => {
  const run = (keys: string) => chooseAction(all, keys)?.label;

  it("uses the new keys and keeps the ones that do not clash", () => {
    expect(["Ctrl+E", "Ctrl+N", "Ctrl+6", "Ctrl+7", "Ctrl+Shift+E", "Ctrl+8", "Ctrl+I", "Ctrl+Shift+I", "Ctrl+R", "Ctrl+T", "Ctrl+Y", "Ctrl+Shift+Z"].map(run)).toEqual([
      "New image", "New image", "Merge down", "Merge visible", "Merge visible", "Flatten image", "Invert selection", "Invert", "Free transform", "Free transform", "Redo", "Redo",
    ]);
  });

  it("acts on the selection when there is one and on the layer when there is not", () => {
    state.selection = true;
    expect(["Ctrl+D", "Ctrl+J", "Delete", "Backspace"].map(run)).toEqual(["Deselect", "Selection to new layer", "Clear", "Clear"]);
    state.selection = false;
    expect(["Ctrl+D", "Ctrl+J", "Delete", "Backspace"].map(run)).toEqual(["Duplicate layer", "Duplicate layer", "Delete layer", "Delete layer"]);
  });

  it("never deletes the only layer", () => {
    state.layers = 1;
    expect(chooseAction(all, "Delete")?.enabled()).toBe(false);
    state.layers = 2;
  });

  it("changes brush size by ten with , and . and in finer steps with [ and ]", () => {
    expect([sizeAfterKey(".", 40), sizeAfterKey(",", 40), sizeAfterKey("]", 40), sizeAfterKey("[", 40), sizeAfterKey(",", 5), sizeAfterKey(".", 995), sizeAfterKey("a", 40)]).toEqual([50, 30, 45, 35, 1, 1000, null]);
  });

  it("adds with Shift and subtracts with Ctrl or Alt while selecting", () => {
    const e = (held: object) => ({ x: 0, y: 0, sx: 0, sy: 0, alt: false, shift: false, ctrl: false, ...held });
    expect([modeAt(e({}), "new"), modeAt(e({ shift: true }), "new"), modeAt(e({ ctrl: true }), "new"), modeAt(e({ alt: true }), "new"), modeAt(e({ shift: true, alt: true }), "new")]).toEqual([
      "new", "add", "subtract", "subtract", "intersect",
    ]);
  });
});

describe("history icons", () => {
  it("shows the tool or kind of change behind each step", () => {
    const toolIcons = { Heal: "heal!" };
    expect(["Heal", "Open", "Layer opacity", "Select all", "Add text", "Curves", "Gaussian blur", "Move", "Crop", "Something else"].map((l) => stepIcon(l, toolIcons, ["Curves"], ["Gaussian blur"]))).toEqual([
      "heal!", icons.document, icons.layers, icons.marquee, icons.text, icons.toning, icons.wand, icons.move, icons.crop, icons.document,
    ]);
  });
});

describe("navigate preview", () => {
  it("fits the image shape without exceeding the panel", () => {
    expect([previewSize(1920, 1080), previewSize(640, 480), previewSize(100, 400), previewSize(4000, 10)]).toEqual([
      { w: 142, h: 80 }, { w: 141, h: 106 }, { w: 27, h: 106 }, { w: 142, h: 1 },
    ]);
  });
});

describe("canvas scrollbars", () => {
  it("shows none when the image fits", () => {
    expect(scrollThumb(50, 400, 500)).toBeNull();
  });

  it("sizes and places the thumb by what is in view", () => {
    expect(scrollThumb(-250, 1000, 500)).toEqual({ start: 0.25, length: 0.5 });
  });

  it("keeps the thumb inside the track when the image is panned out of view", () => {
    const t = scrollThumb(400, 1000, 500)!;
    expect(t.start).toBe(0);
    expect(t.start + t.length).toBeLessThanOrEqual(1);
  });
});

describe("theme", () => {
  it("offers four shades and sixteen accents", () => {
    expect(SHADES.map((s) => s.id)).toEqual(["dark", "iron", "steel", "light"]);
    expect(ACCENTS).toHaveLength(16);
  });
});
