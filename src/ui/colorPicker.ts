import { hexOf, hsvOf, hsvToRgb, parseHex } from "../color";
import { hexToRgb } from "../ops/img";
import { button, el, icon } from "./controls";
import { icons } from "./icons";

const RECENT_KEY = "apix.colors";
const RECENT_COUNT = 8;
const STARTERS = ["#d1495b", "#edae49", "#f4e285", "#8cb369", "#30a4a0", "#2e6f95", "#6a4c93", "#6b7280"];

export function recentColors(): string[] {
  const saved: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
  const kept = Array.isArray(saved) ? saved.flatMap((c) => (typeof c === "string" ? (parseHex(c) ?? []) : [])) : [];
  return [...new Set([...kept, ...STARTERS])].slice(0, RECENT_COUNT);
}

export function rememberColor(hex: string) {
  localStorage.setItem(RECENT_KEY, JSON.stringify([hex, ...recentColors().filter((c) => c !== hex)].slice(0, RECENT_COUNT)));
}

function dragOver(box: HTMLElement, set: (x: number, y: number) => void) {
  const at = (e: PointerEvent) => {
    const r = box.getBoundingClientRect();
    set(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)));
  };
  box.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    box.setPointerCapture(e.pointerId);
    at(e);
  });
  box.addEventListener("pointermove", (e) => {
    if (box.hasPointerCapture(e.pointerId)) at(e);
  });
}

export function colorArea(initial: string, onChange: (hex: string, hsv: [number, number, number]) => void, hueAxis: "x" | "y") {
  let hsv = hsvOf(initial);
  const dot = el("span", { class: "color-dot" });
  const square = el("div", { class: "color-square" }, dot);
  const mark = el("span", { class: "hue-mark" });
  const hue = el("div", { class: `hue-bar ${hueAxis}` }, mark);
  const show = () => {
    square.style.backgroundColor = hexOf(...hsvToRgb(hsv[0], 1, 1));
    dot.style.left = `${hsv[1] * 100}%`;
    dot.style.top = `${(1 - hsv[2]) * 100}%`;
    if (hueAxis === "x") mark.style.left = `${(hsv[0] / 360) * 100}%`;
    else mark.style.top = `${(1 - hsv[0] / 360) * 100}%`;
  };
  const change = (next: [number, number, number]) => {
    hsv = next;
    show();
    onChange(hexOf(...hsvToRgb(...hsv)), hsv);
  };
  dragOver(square, (x, y) => change([hsv[0], x, 1 - y]));
  dragOver(hue, (x, y) => change([(hueAxis === "x" ? x : 1 - y) * 359.9, hsv[1], hsv[2]]));
  show();
  return {
    square,
    hue,
    set(hex: string) {
      const next = hsvOf(hex);
      hsv = [next[1] && next[2] ? next[0] : hsv[0], next[2] ? next[1] : hsv[1], next[2]];
      show();
    },
    setHsv: change,
  };
}

export function hexField(get: () => string, set: (hex: string) => void) {
  const input = el("input", { type: "text", class: "hex", value: get().toUpperCase(), maxLength: 7, spellcheck: false, ariaLabel: "Hex color" });
  input.addEventListener("input", () => {
    const hex = parseHex(input.value);
    if (hex) set(hex);
  });
  input.addEventListener("change", () => (input.value = get().toUpperCase()));
  return input;
}

export function openColor(initial: string, live: (hex: string) => void = () => {}): Promise<string | null> {
  let hex = initial;
  const swatch = el("div", { class: "color-now" });
  const number = (label: string, max: number, get: () => number, set: (v: number) => void) => {
    const input = el("input", { type: "number", class: "num", min: "0", max: String(max) });
    input.addEventListener("input", () => {
      if (input.value !== "") set(Math.min(max, Math.max(0, +input.value)));
    });
    return { box: el("label", { class: "color-value" }, `${label}:`, input), input, get };
  };
  let hsv = hsvOf(hex);
  const area = colorArea(hex, (next, nextHsv) => {
    hsv = nextHsv;
    apply(next);
  }, "y");
  const byHsv = (i: number, scale: number) => (v: number) => area.setHsv(hsv.map((old, k) => (k === i ? v / scale : old)) as [number, number, number]);
  const byRgb = (i: number) => (v: number) => take(hexOf(...(hexToRgb(hex).map((old, k) => (k === i ? v : old)) as [number, number, number])));
  const values = [
    number("H", 360, () => hsv[0], byHsv(0, 1)),
    number("R", 255, () => hexToRgb(hex)[0], byRgb(0)),
    number("S", 100, () => hsv[1] * 100, byHsv(1, 100)),
    number("G", 255, () => hexToRgb(hex)[1], byRgb(1)),
    number("B", 100, () => hsv[2] * 100, byHsv(2, 100)),
    number("B", 255, () => hexToRgb(hex)[2], byRgb(2)),
  ];
  const hexInput = hexField(() => hex, (next) => take(next));

  function take(next: string) {
    area.set(next);
    const [h, s, v] = hsvOf(next);
    hsv = [s && v ? h : hsv[0], s, v];
    apply(next);
  }

  function apply(next: string) {
    hex = next;
    show();
    live(hex);
  }

  function show() {
    swatch.style.background = hex;
    for (const v of values) if (document.activeElement !== v.input) v.input.value = String(Math.round(v.get()));
    if (document.activeElement !== hexInput) hexInput.value = hex.toUpperCase();
  }
  show();

  const recent = recentColors().map((c) => {
    const b = el("button", { type: "button", class: "color-recent", title: c.toUpperCase(), ariaLabel: c });
    b.style.background = c;
    b.addEventListener("click", () => take(c));
    return b;
  });

  const dialog = el("dialog", { class: "color-dialog" });
  return new Promise((resolve) => {
    const close = (result: string | null) => {
      dialog.close();
      dialog.remove();
      if (result) rememberColor(result);
      resolve(result);
    };
    dialog.append(
      el("h2", {}, "Color picker"),
      el("div", { class: "color-body" }, area.square, area.hue, el("div", { class: "color-side" }, swatch, el("div", { class: "color-values" }, ...values.map((v) => v.box)), el("label", { class: "color-value" }, "HEX:", hexInput))),
      el("div", { class: "row end" }, el("div", { class: "color-recents" }, ...recent), button("Cancel", () => close(null)), button("OK", () => close(hex), "primary")),
    );
    dialog.addEventListener("cancel", (e) => {
      e.preventDefault();
      close(null);
    });
    dialog.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT") close(hex);
    });
    document.body.append(dialog);
    dialog.showModal();
  });
}

export function colorSwatch(get: () => string, live: (hex: string) => void, commit: () => void, cancel: () => void) {
  const b = el("button", { type: "button", class: "color-swatch", ariaLabel: "Color" });
  const sync = () => (b.style.background = get());
  sync();
  b.addEventListener("click", async (e) => {
    e.preventDefault();
    const picked = await openColor(get(), (hex) => {
      live(hex);
      sync();
    });
    if (picked) {
      live(picked);
      commit();
    } else cancel();
    sync();
  });
  return { el: b, sync };
}

export function colorField(label: string, get: () => string, live: (hex: string) => void, commit: () => void, cancel: () => void) {
  return el("label", { class: "field" }, el("span", { class: "field-label" }, label), colorSwatch(get, live, commit, cancel).el);
}

interface ScreenPicker {
  open(): Promise<{ sRGBHex: string }>;
}

export function eyedropper(set: (hex: string) => void) {
  const Picker = (window as unknown as { EyeDropper?: new () => ScreenPicker }).EyeDropper;
  if (!Picker) return [];
  const b = el("button", { type: "button", class: "icon-btn", title: "Pick a color from the screen" }, icon(icons.picker));
  b.addEventListener("click", async () => {
    const picked = await new Picker().open().catch(() => null);
    const hex = picked && parseHex(picked.sRGBHex);
    if (hex) set(hex);
  });
  return [b];
}
