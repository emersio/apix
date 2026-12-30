import { keyLabel } from "../keys";
import { el } from "./controls";

export interface PopupItem {
  label: string;
  run: () => void;
  current?: boolean;
  keys?: string[];
  enabled?: () => boolean;
}

export interface PopupGroup {
  label: string;
  items: PopupItem[];
}

let closeOpen: (() => void) | null = null;

export function popupMenu(x: number, y: number, items: (PopupItem | PopupGroup | "-")[]) {
  closeOpen?.();
  const panel = el("div", { class: "menu-panel popup-menu" });
  const flyout = el("div", { class: "menu-panel popup-menu", hidden: true });
  const close = () => {
    panel.remove();
    flyout.remove();
    document.removeEventListener("pointerdown", outside, true);
    document.removeEventListener("keydown", escape, true);
    closeOpen = null;
  };
  const outside = (e: PointerEvent) => {
    if (!panel.contains(e.target as Node) && !flyout.contains(e.target as Node)) close();
  };
  const escape = (e: KeyboardEvent) => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    e.stopPropagation();
    close();
  };
  const place = (box: HTMLElement, left: number, top: number) => {
    const r = box.getBoundingClientRect();
    box.style.left = `${Math.max(0, Math.min(left, window.innerWidth - r.width))}px`;
    box.style.top = `${Math.max(0, Math.min(top, window.innerHeight - r.height))}px`;
  };
  const itemRow = (item: PopupItem) => {
    const row = el("button", { type: "button", class: item.current ? "menu-item current" : "menu-item", disabled: item.enabled?.() === false }, el("span", {}, item.label));
    if (item.keys) row.append(el("span", { class: "keys" }, keyLabel(item.keys[0])));
    row.addEventListener("click", () => {
      close();
      item.run();
    });
    return row;
  };
  const groupRow = (group: PopupGroup) => {
    const row = el("button", { type: "button", class: "menu-item", ariaHasPopup: "menu" }, el("span", {}, group.label), el("span", { class: "menu-arrow" }));
    const show = () => {
      flyout.replaceChildren(...group.items.map(itemRow));
      flyout.hidden = false;
      const r = row.getBoundingClientRect();
      const width = flyout.getBoundingClientRect().width;
      place(flyout, r.right + width > window.innerWidth ? r.left - width : r.right, r.top);
    };
    row.addEventListener("mouseenter", show);
    row.addEventListener("click", show);
    return row;
  };
  for (const item of items) {
    if (item === "-") panel.append(el("div", { class: "menu-sep" }));
    else if ("items" in item) panel.append(groupRow(item));
    else {
      const row = itemRow(item);
      row.addEventListener("mouseenter", () => (flyout.hidden = true));
      panel.append(row);
    }
  }
  document.body.append(panel, flyout);
  place(panel, x, y);
  document.addEventListener("pointerdown", outside, true);
  document.addEventListener("keydown", escape, true);
  closeOpen = close;
}
