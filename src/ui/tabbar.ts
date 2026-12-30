import type { Actions } from "../actions";
import { cloneDoc } from "../clone";
import type { Editor, Tab } from "../editor";
import { closeTabs, openFiles } from "../io";
import { el, icon } from "./controls";
import { icons } from "./icons";
import { popupMenu, type PopupItem } from "./popupMenu";

const DRAG_START = 4;

export function mountTabbar(root: HTMLElement, editor: Editor, actions: Actions) {
  const strip = el("div", { class: "tabs" });
  const list = el("button", { type: "button", class: "icon-btn tab-list", title: "All open images" }, icon(icons.windows), icon(icons.chevronDown));
  root.append(strip, list);
  const nodes = new Map<Tab, HTMLElement>();
  let shownActive: Tab | null = null;
  let swallowClick = false;

  const guard = (task: Promise<unknown>) => task.catch((err) => editor.notify(`Error: ${err instanceof Error ? err.message : String(err)}`));
  const close = (tabs: Tab[]) => guard(closeTabs(editor, tabs));

  function menu(tab: Tab): (PopupItem | "-")[] {
    return [
      { label: "Close", run: () => close([tab]) },
      {
        label: "Close others",
        run: () => guard(closeTabs(editor, editor.tabs.filter((t) => t !== tab)).then((done) => done && editor.activate(tab))),
      },
      { label: "Close all", run: () => close([...editor.tabs]) },
      "-",
      {
        label: "Duplicate",
        run: () => {
          editor.settle();
          editor.load(cloneDoc(tab.doc, `${tab.doc.name} copy`), "Duplicate", { unsaved: true, after: tab });
        },
      },
      "-",
      { label: "Save..", run: () => editor.activate(tab) && actions.save.run() },
      { label: "Quick export image as PNG..", run: () => editor.activate(tab) && actions.exportImage.run() },
    ];
  }

  function dragToReorder(tab: Tab, node: HTMLElement, start: PointerEvent) {
    let dragging = false;
    const move = (e: PointerEvent) => {
      if (!dragging && Math.abs(e.clientX - start.clientX) < DRAG_START) return;
      dragging = true;
      const others = [...strip.children].filter((c) => c !== node);
      const index = others.filter((c) => {
        const r = c.getBoundingClientRect();
        return r.left + r.width / 2 < e.clientX;
      }).length;
      if (editor.tabs.indexOf(tab) !== index) editor.moveTab(tab, index);
    };
    const end = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      swallowClick = dragging;
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
  }

  function nodeFor(tab: Tab) {
    const known = nodes.get(tab);
    if (known) return known;
    const closer = el("button", { type: "button", class: "icon-btn tab-close", title: "Close" }, icon(icons.close));
    const node = el("div", { class: "tab" }, el("span", { class: "tab-dot" }), el("span", { class: "tab-name" }), closer);
    node.dataset.tab = String(tab.id);
    node.addEventListener("pointerdown", (e) => {
      swallowClick = false;
      if (e.button === 1) e.preventDefault();
      if (e.button === 0 && !closer.contains(e.target as Node)) dragToReorder(tab, node, e);
    });
    node.addEventListener("click", (e) => {
      if (swallowClick) {
        swallowClick = false;
        return;
      }
      if (closer.contains(e.target as Node)) close([tab]);
      else editor.activate(tab);
    });
    node.addEventListener("auxclick", (e) => {
      if (e.button === 1) close([tab]);
    });
    node.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      popupMenu(e.clientX, e.clientY, menu(tab));
    });
    nodes.set(tab, node);
    return node;
  }

  function redraw() {
    root.hidden = editor.tabs.length < 2;
    for (const tab of nodes.keys()) if (!editor.tabs.includes(tab)) nodes.delete(tab);
    const order = editor.tabs.map(nodeFor);
    if (order.some((node, i) => strip.children[i] !== node) || strip.children.length !== order.length) strip.replaceChildren(...order);
    for (const tab of editor.tabs) {
      const node = nodes.get(tab)!;
      node.classList.toggle("active", tab === editor.active);
      node.classList.toggle("dirty", editor.isDirty(tab));
      node.title = tab.doc.name;
      node.querySelector(".tab-name")!.textContent = tab.doc.name;
    }
    if (editor.active !== shownActive) {
      shownActive = editor.active;
      if (shownActive) nodes.get(shownActive)!.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  }

  list.addEventListener("click", () => {
    const r = list.getBoundingClientRect();
    popupMenu(
      r.right,
      r.bottom,
      editor.tabs.map((t) => ({ label: `${editor.isDirty(t) ? "● " : ""}${t.doc.name}`, current: t === editor.active, run: () => editor.activate(t) })),
    );
  });
  strip.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      strip.scrollLeft += e.deltaY + e.deltaX;
    },
    { passive: false },
  );
  root.addEventListener("dragover", (e) => {
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
  });
  root.addEventListener("drop", (e) => {
    e.preventDefault();
    guard(openFiles(editor, e.dataTransfer?.files ?? []));
  });
  editor.onTabsChange(redraw);
  redraw();
}
