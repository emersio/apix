import { el } from "./controls";

export const CHANNEL_DOTS: [string, string, string][] = [["rgb", "All channels", "#d0d0d0"], ["r", "Red", "#dd4814"], ["g", "Green", "#9ba61d"], ["b", "Blue", "#3a78b5"]];

export function dotChoice(options: [value: string, label: string, color?: string][], get: () => string, set: (value: string) => void) {
  const dots = options.map(([value, label, color]) => {
    const b = el("button", { type: "button", class: "dot", title: label, ariaLabel: label });
    b.style.setProperty("--dot", color!);
    b.addEventListener("click", () => {
      set(value);
      sync();
    });
    return b;
  });
  const sync = () =>
    dots.forEach((b, i) => {
      b.classList.toggle("active", options[i][0] === get());
      b.ariaPressed = String(options[i][0] === get());
    });
  sync();
  return { el: el("div", { class: "dots" }, ...dots), sync };
}
