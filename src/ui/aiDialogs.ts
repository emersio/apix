import { withProgress } from "../ai";
import { autoRotate, smartLayout, superScaleAllowed, wholePlan } from "../aiGeometry";
import { applyFill, generateFill, generateWhole } from "../aiFeatures";
import { flatten } from "../compose";
import type { Rect } from "../geometry";
import type { Editor } from "../editor";
import { button, checkbox, el, icon, segmented } from "./controls";
import { cancelButton, openFrame } from "./dialogFrame";
import { icons } from "./icons";

const field = (label: string, control: HTMLElement) => el("label", { class: "field" }, el("span", { class: "field-label" }, label), control);

function numberInput(value: number, onInput: (v: number) => void) {
  const input = el("input", { type: "number", min: "1", max: "16000", value: String(value) });
  input.addEventListener("input", () => {
    const v = Math.round(+input.value);
    if (v >= 1 && v <= 16000) onInput(v);
  });
  return input;
}

export function superScaleDialog(w: number, h: number): Promise<number | null> {
  const factors = [2, 3, 4, 8];
  let factor = factors.find((f) => superScaleAllowed(w, h, f)) ?? 0;
  const rows = factors.map((f) => {
    const input = el("input", { type: "radio", name: "scale", checked: f === factor, disabled: !superScaleAllowed(w, h, f) });
    input.addEventListener("change", () => (factor = f));
    return el("label", { class: "radio-row" }, input, `Scale ${f}x (${w * f} × ${h * f} px)`);
  });
  return openFrame<number>({
    title: "AI super scale",
    body: [el("p", { class: "dialog-text" }, "Results are limited to about 25 megapixels."), ...rows],
    footer: (close) => [cancelButton(close), Object.assign(button("Scale up", () => close(factor), "primary"), { disabled: !factor })],
  }).result;
}

const SMART_PRESETS: [string, number, number, boolean][] = [
  ["Square", 1, 1, true],
  ["Wide", 16, 9, true],
  ["Tall", 9, 16, true],
  ["Landscape", 4, 3, true],
  ["Portrait", 3, 4, true],
  ["Tiktok video", 1080, 1920, false],
  ["Instagram square", 1080, 1080, false],
  ["Instagram post", 1080, 1350, false],
  ["Instagram story", 1080, 1920, false],
  ["Instagram reels", 1080, 1920, false],
  ["Facebook post", 1200, 630, false],
  ["Facebook story", 1080, 1920, false],
  ["Facebook reels", 1080, 1920, false],
  ["Facebook profile", 850, 850, false],
  ["Facebook event", 1920, 1005, false],
  ["X post", 1600, 900, false],
  ["X cover", 1500, 500, false],
  ["X profile", 400, 400, false],
  ["Youtube shorts", 1080, 1920, false],
  ["Youtube profile", 800, 800, false],
  ["Youtube thumbnail", 1280, 720, false],
  ["Youtube channel art", 2048, 1152, false],
  ["Pinterest pin", 1000, 1500, false],
  ["Pinterest square pin", 1000, 1000, false],
  ["Pinterest long pin", 1000, 2100, false],
  ["A6 (105 × 148 mm)", 1240, 1748, false],
  ["A5 (148 × 210 mm)", 1748, 2480, false],
  ["A4 (210 × 297 mm)", 2480, 3508, false],
  ["A3 (297 × 420 mm)", 3508, 4960, false],
  ["B5 (185 × 275 mm)", 2079, 2953, false],
  ["B4 (257 × 364 mm)", 2953, 4169, false],
  ["B3 (382 × 546 mm)", 4169, 5906, false],
  ["Flyer 4.25 × 5.5 in", 1275, 1650, false],
  ["Flyer 5.5 × 8.5 in", 1650, 2550, false],
  ["Flyer 8.5 × 11 in", 2550, 3300, false],
];

const aspectInside = (w: number, h: number, aw: number, ah: number) =>
  w / h > aw / ah ? { w: Math.round((h * aw) / ah), h } : { w, h: Math.round((w * ah) / aw) };

export interface SmartSize {
  width: number;
  height: number;
  method: "fill" | "fit";
  rotate: boolean;
}

const PREVIEW_SIDE = 620;

export function smartResizeDialog(image: HTMLCanvasElement): Promise<SmartSize | null> {
  const [w, h] = [image.width, image.height];
  const v = { width: w, height: h, lock: true, method: "fill" as "fill" | "fit", rotate: false };
  let ratio = w / h;
  let zoom = 1;
  const width = numberInput(w, (n) => {
    v.width = n;
    if (v.lock) height.value = String((v.height = Math.max(1, Math.round(n / ratio))));
    show();
  });
  const height = numberInput(h, (n) => {
    v.height = n;
    if (v.lock) width.value = String((v.width = Math.max(1, Math.round(n * ratio))));
    show();
  });
  const set = (nw: number, nh: number) => {
    width.value = String((v.width = nw));
    height.value = String((v.height = nh));
    ratio = nw / nh;
    show();
  };

  const canvas = el("canvas", {});
  const label = el("span", { class: "smart-size" });
  const show = () => {
    const size = v.rotate ? autoRotate(w, h, v.width, v.height) : { w: v.width, h: v.height };
    const layout = smartLayout(w, h, size.w, size.h, v.method);
    const s = (PREVIEW_SIDE / Math.max(size.w, size.h)) * zoom;
    canvas.width = Math.max(1, Math.round(size.w * s));
    canvas.height = Math.max(1, Math.round(size.h * s));
    const ctx = canvas.getContext("2d")!;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(image, layout.x * s, layout.y * s, w * layout.scale * s, h * layout.scale * s);
    label.textContent = `${size.w} × ${size.h} px`;
  };
  const range = el("input", { type: "range", min: "1", max: "4", step: "0.1", value: "1", ariaLabel: "Preview zoom" });
  range.addEventListener("input", () => {
    zoom = +range.value;
    show();
  });

  const preset = (name: string, size: string, a: number, b: number, run: () => void) => {
    const shape = el("span", { class: "smart-shape" });
    const s = 18 / Math.max(a, b);
    shape.style.width = `${Math.max(3, a * s)}px`;
    shape.style.height = `${Math.max(3, b * s)}px`;
    const row = el("button", { type: "button", class: "preset" }, el("span", { class: "smart-frame" }, shape), el("span", {}, name), el("span", { class: "unit" }, size));
    row.addEventListener("click", run);
    return row;
  };
  const presets = el(
    "div",
    { class: "preset-list" },
    preset("Original", `${w} × ${h}`, w, h, () => set(w, h)),
    ...SMART_PRESETS.map(([name, a, b, aspect]) => {
      const size = aspect ? aspectInside(w, h, a, b) : { w: a, h: b };
      return preset(name, aspect ? `${a}:${b}` : `${a} × ${b}`, a, b, () => set(size.w, size.h));
    }),
  );
  const lock = el("button", { type: "button", class: "icon-btn active", title: "Lock proportions", ariaPressed: "true" }, icon(icons.lock));
  lock.addEventListener("click", () => {
    v.lock = !v.lock;
    ratio = v.width / v.height;
    lock.classList.toggle("active", v.lock);
    lock.ariaPressed = String(v.lock);
  });
  show();
  return openFrame<SmartSize>({
    title: "Smart resize",
    cls: "smart-dialog",
    body: [
      el(
        "div",
        { class: "smart-body" },
        el(
          "div",
          { class: "smart-side" },
          el("div", { class: "smart-fields" }, width, lock, height),
          segmented([["fill", "Fill"], ["fit", "Fit"]], () => v.method, (m) => {
            v.method = m;
            show();
          }),
          checkbox("Auto rotate to best fit", () => v.rotate, (on) => {
            v.rotate = on;
            show();
          }),
          presets,
        ),
        el("div", { class: "smart-main" }, el("div", { class: "smart-preview" }, canvas), el("div", { class: "smart-zoom" }, label, el("span", { class: "spacer" }), "Zoom", range)),
      ),
    ],
    footer: (close) => [cancelButton(close), button("Apply", () => close({ width: v.width, height: v.height, method: v.method, rotate: v.rotate }), "primary")],
  }).result;
}

export function promptDialog(editor: Editor, title: string) {
  const doc = editor.doc!;
  const selected = !!doc.selection;
  const v = { prompt: "", asLayer: true };
  let result: { canvas: HTMLCanvasElement; rect: Rect } | null = null;
  const prompt = el("textarea", { rows: 3, placeholder: selected ? "Describe what to put in the selection" : "Describe how to change the image", ariaLabel: "Prompt" });
  prompt.addEventListener("input", () => (v.prompt = prompt.value));
  const preview = el("canvas", { class: "fill-preview", width: 1, height: 1, hidden: true });
  const status = el("p", { class: "dialog-text" });
  const notes = !selected && wholePlan(doc.width, doc.height).softer ? [el("p", { class: "dialog-text" }, "The image is larger than the service works at, so the result will be softer than the original.")] : [];
  let apply: HTMLButtonElement;
  const run = async () => {
    if (!v.prompt.trim()) return void (status.textContent = "Enter a prompt.");
    status.textContent = "";
    try {
      const next = await withProgress("Generating…", () => (selected ? generateFill : generateWhole)(editor, v.prompt.trim()));
      if (!next) return;
      result = next;
      preview.width = next.rect.w;
      preview.height = next.rect.h;
      const ctx = preview.getContext("2d")!;
      ctx.drawImage(flatten(doc, null), -next.rect.x, -next.rect.y);
      ctx.drawImage(next.canvas, 0, 0);
      preview.hidden = false;
      apply.disabled = false;
    } catch (err) {
      status.textContent = err instanceof Error ? err.message : String(err);
    }
  };
  openFrame<null>({
    title,
    cls: "prompt-dialog",
    low: true,
    body: [prompt, checkbox("As new layer", () => v.asLayer, (on) => (v.asLayer = on)), ...notes, preview, status],
    footer: (close) => {
      apply = button("Apply", () => {
        if (result) applyFill(editor, result, v.asLayer, selected ? "Generative fill" : "AI prompt");
        close(null);
      }, "primary");
      apply.disabled = true;
      return [cancelButton(close), button("Generate", run), apply];
    },
  });
  prompt.focus();
}

const aspectAround = (w: number, h: number, aw: number, ah: number) =>
  w / h > aw / ah ? { w, h: Math.round((w * ah) / aw) } : { w: Math.round((h * aw) / ah), h };

export function expandDialog(w: number, h: number): Promise<{ width: number; height: number; prompt: string } | null> {
  const v = { width: Math.round(w * 1.5), height: Math.round(h * 1.5), prompt: "" };
  const width = numberInput(v.width, (n) => (v.width = n));
  const height = numberInput(v.height, (n) => (v.height = n));
  const set = (s: { w: number; h: number }) => {
    width.value = String((v.width = s.w));
    height.value = String((v.height = s.h));
  };
  const presets: [string, { w: number; h: number }][] = [
    ["1.5x High", { w, h: Math.round(h * 1.5) }],
    ["1.5x Wide", { w: Math.round(w * 1.5), h }],
    ["1.5x Size", { w: Math.round(w * 1.5), h: Math.round(h * 1.5) }],
    ["2x Size", { w: w * 2, h: h * 2 }],
    ["Square", aspectAround(w, h, 1, 1)],
    ["Portrait", aspectAround(w, h, 3, 4)],
    ["Post", aspectAround(w, h, 4, 5)],
    ["Story", aspectAround(w, h, 9, 16)],
    ["Wide", aspectAround(w, h, 16, 9)],
  ];
  const prompt = el("textarea", { rows: 2, placeholder: "Optional: describe what to add around the image" });
  prompt.addEventListener("input", () => (v.prompt = prompt.value));
  const status = el("p", { class: "dialog-text" });
  return openFrame<{ width: number; height: number; prompt: string }>({
    title: "AI generative expand",
    body: [
      el("div", { class: "preset-grid" }, ...presets.map(([name, s]) => button(name, () => set(s), "preset"))),
      el("div", { class: "op-controls" }, field("Width", width), field("Height", height), prompt),
      status,
    ],
    footer: (close) => [
      cancelButton(close),
      button("Apply", () => {
        if (v.width < w || v.height < h || (v.width === w && v.height === h)) {
          status.textContent = `The new size must be at least ${w} × ${h} and larger in one direction.`;
          return;
        }
        close({ ...v });
      }, "primary"),
    ],
  }).result;
}
