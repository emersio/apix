import { el } from "./controls";

export interface PopupItem {
  label: string;
  run: () => void;
  current?: boolean;
}

let closeOpen: (() => void) | null = null;

export function popupMenu(x: number, y: number, items: (PopupItem | "-")[]) {
  closeOpen?.();
  const panel = el("div", { class: "menu-panel popup-menu" });
  const close = () => {
    panel.remove();
    document.removeEventListener("mousedown", outside, true);
    document.removeEventListener("keydown", escape, true);
    closeOpen = null;
  };
  const outside = (e: MouseEvent) => {
    if (!panel.contains(e.target as Node)) close();
  };
  const escape = (e: KeyboardEvent) => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    e.stopPropagation();
    close();
  };
  for (const item of items) {
    if (item === "-") {
      panel.append(el("div", { class: "menu-sep" }));
      continue;
    }
    const row = el("button", { type: "button", class: item.current ? "menu-item current" : "menu-item" }, el("span", {}, item.label));
    row.addEventListener("click", () => {
      close();
      item.run();
    });
    panel.append(row);
  }
  document.body.append(panel);
  const r = panel.getBoundingClientRect();
  panel.style.left = `${Math.max(0, Math.min(x, window.innerWidth - r.width))}px`;
  panel.style.top = `${Math.max(0, Math.min(y, window.innerHeight - r.height))}px`;
  document.addEventListener("mousedown", outside, true);
  document.addEventListener("keydown", escape, true);
  closeOpen = close;
}
