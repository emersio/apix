export interface Prefs {
  guides: boolean;
  snap: boolean;
  smooth: boolean;
  askResize: boolean;
  wheel: "zoom" | "move" | "none";
}

const KEY = "apix.prefs";
const DEFAULTS: Prefs = { guides: true, snap: true, smooth: true, askResize: true, wheel: "zoom" };
const WHEEL = ["zoom", "move", "none"];

export function prefs(): Prefs {
  let saved: Partial<Prefs> = {};
  try {
    saved = JSON.parse(localStorage.getItem(KEY) ?? "{}");
  } catch {}
  const flag = (key: "guides" | "snap" | "smooth" | "askResize") => (typeof saved[key] === "boolean" ? saved[key] : DEFAULTS[key]);
  return { guides: flag("guides"), snap: flag("snap"), smooth: flag("smooth"), askResize: flag("askResize"), wheel: WHEEL.includes(saved.wheel as string) ? saved.wheel! : DEFAULTS.wheel };
}

export function setPref<K extends keyof Prefs>(key: K, value: Prefs[K]) {
  localStorage.setItem(KEY, JSON.stringify({ ...prefs(), [key]: value }));
}
