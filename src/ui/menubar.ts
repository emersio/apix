import { isMenu, menuLabel, type Action, type Menu } from "../actions";
import { keyLabel } from "../keys";
import { el } from "./controls";

export function mountMenubar(root: HTMLElement, menus: Menu[]) {
  let openIndex = -1;
  const tops: HTMLButtonElement[] = [];
  const panel = el("div", { class: "menu-panel", hidden: true });
  const flyout = el("div", { class: "menu-panel", hidden: true });

  function close() {
    openIndex = -1;
    panel.hidden = flyout.hidden = true;
    tops.forEach((t) => t.classList.remove("open"));
  }

  function closeFlyout() {
    flyout.hidden = true;
    panel.querySelector(".menu-item.open")?.classList.remove("open");
  }

  function actionRow(item: Action) {
    const row = el("button", { type: "button", class: "menu-item", disabled: !item.enabled() }, el("span", {}, menuLabel(item)), el("span", { class: "keys" }, item.keys ? keyLabel(item.keys[0]) : ""));
    row.addEventListener("click", () => {
      close();
      item.run();
    });
    return row;
  }

  function submenuRow(menu: Menu) {
    const row = el("button", { type: "button", class: "menu-item", ariaHasPopup: "menu" }, el("span", {}, menu.label), el("span", { class: "menu-arrow" }));
    const show = () => {
      if (row.classList.contains("open")) return;
      closeFlyout();
      row.classList.add("open");
      flyout.replaceChildren(...rowsOf(menu));
      flyout.hidden = false;
      const r = row.getBoundingClientRect();
      const f = flyout.getBoundingClientRect();
      const left = r.right - 4;
      flyout.style.left = `${left + f.width > window.innerWidth ? r.left - f.width + 4 : left}px`;
      flyout.style.top = `${Math.max(0, Math.min(r.top, window.innerHeight - f.height))}px`;
    };
    row.addEventListener("mouseenter", show);
    row.addEventListener("click", show);
    return row;
  }

  function rowsOf(menu: Menu): HTMLElement[] {
    return menu.items.map((item) => {
      if (item === "-") return el("div", { class: "menu-sep" });
      if (isMenu(item)) return submenuRow(item);
      return actionRow(item);
    });
  }

  function show(i: number) {
    openIndex = i;
    flyout.hidden = true;
    tops.forEach((t, j) => t.classList.toggle("open", j === i));
    const rows = rowsOf(menus[i]);
    for (const row of rows) if (!row.querySelector(".menu-arrow")) row.addEventListener("mouseenter", closeFlyout);
    panel.replaceChildren(...rows);
    const r = tops[i].getBoundingClientRect();
    panel.style.left = `${r.left}px`;
    panel.style.top = `${r.bottom}px`;
    panel.hidden = false;
  }

  menus.forEach((menu, i) => {
    const top = el("button", { type: "button", class: "menu-top" }, menu.label);
    top.addEventListener("mousedown", (e) => {
      e.preventDefault();
      if (openIndex === i) close();
      else show(i);
    });
    top.addEventListener("mouseenter", () => {
      if (openIndex !== -1 && openIndex !== i) show(i);
    });
    tops.push(top);
  });

  root.append(...tops);
  document.body.append(panel, flyout);
  document.addEventListener("mousedown", (e) => {
    const inside = [root, panel, flyout].some((box) => box.contains(e.target as Node));
    if (openIndex !== -1 && !inside) close();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || openIndex === -1) return;
    e.preventDefault();
    e.stopPropagation();
    close();
  }, true);
}
