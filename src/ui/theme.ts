export type ShadeId = "dark" | "iron" | "steel" | "light";

export const SHADES: { id: ShadeId; label: string; checker: [string, string] }[] = [
  { id: "dark", label: "Dark", checker: ["#353535", "#1f1f1f"] },
  { id: "iron", label: "Iron", checker: ["#2d2d2d", "#3e3e3e"] },
  { id: "steel", label: "Steel", checker: ["#f5f5f5", "#b6b6b6"] },
  { id: "light", label: "Light", checker: ["#ffffff", "#cccccc"] },
];

export const ACCENTS: { id: string; label: string; color: string; swatch?: string }[] = [
  { id: "ash", label: "Ash", color: "#383e42" },
  { id: "brown", label: "Brown", color: "#715649" },
  { id: "coral", label: "Coral", color: "#f3764c" },
  { id: "pink", label: "Pink", color: "#f17686" },
  { id: "rose", label: "Rose", color: "#fe5151" },
  { id: "red", label: "Red", color: "#ba2b46" },
  { id: "plum", label: "Plum", color: "#5a354f" },
  { id: "maroon", label: "Maroon", color: "#a82068" },
  { id: "purple", label: "Purple", color: "#7d4199" },
  { id: "lavender", label: "Lavender", color: "#6d5dd2" },
  { id: "denim", label: "Denim", color: "#496171" },
  { id: "blue", label: "Blue", color: "#0099cc" },
  { id: "teal", label: "Teal", color: "#00a5a5" },
  { id: "green", label: "Green", color: "#48b07b" },
  { id: "lime", label: "Lime", color: "#95c20f" },
  { id: "mustard", label: "Mustard", color: "#cd9c00", swatch: "#f5bb00" },
];

const SHADE_KEY = "apix.theme";
const ACCENT_KEY = "apix.accent";
const DEFAULT_SHADE = SHADES[0];
const DEFAULT_ACCENT = ACCENTS.find((a) => a.id === "blue")!;

let shade = DEFAULT_SHADE;
let accent = DEFAULT_ACCENT;
const listeners = new Set<() => void>();

function apply() {
  document.body.dataset.shade = shade.id;
  const root = document.body.style;
  root.setProperty("--accent", accent.color);
  root.setProperty("--check-a", shade.checker[0]);
  root.setProperty("--check-b", shade.checker[1]);
  for (const fn of listeners) fn();
}

export const theme = {
  get shade() {
    return shade.id;
  },
  get accent() {
    return accent.id;
  },
  get accentColor() {
    return accent.color;
  },
  get checker() {
    return shade.checker;
  },
  load() {
    shade = SHADES.find((s) => s.id === localStorage.getItem(SHADE_KEY)) ?? DEFAULT_SHADE;
    accent = ACCENTS.find((a) => a.id === localStorage.getItem(ACCENT_KEY)) ?? DEFAULT_ACCENT;
    apply();
  },
  set(next: { shade?: ShadeId; accent?: string }) {
    shade = SHADES.find((s) => s.id === next.shade) ?? shade;
    accent = ACCENTS.find((a) => a.id === next.accent) ?? accent;
    localStorage.setItem(SHADE_KEY, shade.id);
    localStorage.setItem(ACCENT_KEY, accent.id);
    apply();
  },
  reset() {
    theme.set({ shade: DEFAULT_SHADE.id, accent: DEFAULT_ACCENT.id });
  },
  onChange(fn: () => void) {
    listeners.add(fn);
  },
};

export function checkerPattern(ctx: CanvasRenderingContext2D, square: number) {
  const tile = document.createElement("canvas");
  tile.width = tile.height = square * 2;
  const t = tile.getContext("2d") as CanvasRenderingContext2D;
  t.fillStyle = shade.checker[0];
  t.fillRect(0, 0, square * 2, square * 2);
  t.fillStyle = shade.checker[1];
  t.fillRect(0, 0, square, square);
  t.fillRect(square, square, square, square);
  return ctx.createPattern(tile, "repeat") as CanvasPattern;
}
