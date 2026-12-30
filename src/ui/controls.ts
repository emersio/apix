export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> & { class?: string } = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  const { class: cls, ...rest } = props;
  if (cls) node.className = cls;
  Object.assign(node, rest);
  node.append(...children);
  return node;
}

export function icon(svgPaths: string) {
  const span = el("span", { class: "icon" });
  span.innerHTML = `<svg viewBox="0 0 24 24" fill="currentColor">${svgPaths}</svg>`;
  return span;
}

function keepOffCanvas(e: PointerEvent) {
  if ((e.target as Element).id === "viewport") e.stopPropagation();
}

export function slider(label: string, min: number, max: number, get: () => number, set: (v: number) => void, unit = "", step = 1, commit?: () => void) {
  const attrs = { min: String(min), max: String(max), step: String(step), value: String(get()) };
  const range = el("input", { type: "range", ...attrs });
  const num = el("input", { type: "number", ...attrs, class: "num" });
  const decimals = (String(step).split(".")[1] ?? "").length;
  const snap = (v: number) => +(Math.round(v / step) * step).toFixed(decimals);
  const clamp = (v: number) => Math.min(max, Math.max(min, snap(v)));
  range.addEventListener("input", () => {
    set(clamp(+range.value));
    num.value = range.value;
  });
  num.addEventListener("input", () => {
    const v = +num.value;
    if (num.value !== "" && v >= min && v <= max) {
      set(snap(v));
      range.value = String(snap(v));
    }
  });
  num.addEventListener("change", () => {
    const v = clamp(num.value === "" ? min : +num.value);
    set(v);
    num.value = range.value = String(v);
    commit?.();
  });
  range.addEventListener("change", () => commit?.());
  const drop = el("button", { type: "button", class: "slider-drop", title: `${label} slider` });
  const pop = el("span", { class: "slider-pop" }, range);
  const wrap = el(
    "label",
    { class: "field slider-field" },
    el("span", { class: "field-label" }, label),
    el("span", { class: "slider-value" }, num, el("span", { class: "unit" }, unit), drop),
    pop,
  );
  const outside = (e: PointerEvent) => {
    if (wrap.contains(e.target as Node)) return;
    keepOffCanvas(e);
    shut();
  };
  const shut = () => {
    range.blur();
    wrap.classList.remove("open");
    document.removeEventListener("pointerdown", outside, true);
  };
  drop.addEventListener("click", (e) => {
    e.preventDefault();
    if (wrap.classList.contains("open")) return shut();
    wrap.classList.add("open");
    const r = drop.parentElement!.getBoundingClientRect();
    pop.style.left = `${Math.max(4, Math.min(r.right - pop.offsetWidth, window.innerWidth - pop.offsetWidth - 4))}px`;
    pop.style.top = `${r.bottom + 6}px`;
    document.addEventListener("pointerdown", outside, true);
    range.focus();
  });
  return { el: wrap, sync: () => (range.value = num.value = String(get())) };
}

export function button(label: string, onClick: () => void, cls = "") {
  const b = el("button", { type: "button", class: cls }, label);
  b.addEventListener("click", onClick);
  return b;
}

export function segmented<T extends string>(options: [T, string][], get: () => T, set: (v: T) => void) {
  const buttons = options.map(([value, label]) => {
    const b = el("button", { type: "button", class: value === get() ? "seg active" : "seg" }, label);
    b.addEventListener("click", () => {
      set(value);
      buttons.forEach((x, i) => x.classList.toggle("active", options[i][0] === value));
    });
    return b;
  });
  return el("div", { class: "segmented" }, ...buttons);
}

export function iconSegmented<T extends string>(options: [T, string, string][], get: () => T, set: (v: T) => void) {
  const group = segmented(options.map(([value]) => [value, ""] as [T, string]), get, set);
  options.forEach(([, label, svg], i) => {
    const b = group.children[i] as HTMLButtonElement;
    b.title = b.ariaLabel = label;
    b.append(icon(svg));
  });
  group.classList.add("glyphs");
  return group;
}

export function checkbox(label: string, get: () => boolean, set: (v: boolean) => void) {
  const input = el("input", { type: "checkbox", checked: get() });
  input.addEventListener("change", () => set(input.checked));
  return el("label", { class: "field" }, input, label);
}

export function popup(opener: HTMLButtonElement, content: () => HTMLElement[], cls = "popover") {
  let panel: HTMLElement | null = null;
  const close = () => {
    panel?.remove();
    panel = null;
    document.removeEventListener("pointerdown", outside, true);
  };
  const outside = (e: PointerEvent) => {
    const at = e.target as Element;
    if (opener.isConnected && (panel?.contains(at) || opener.contains(at) || at.closest("dialog"))) return;
    keepOffCanvas(e);
    close();
  };
  opener.addEventListener("click", () => {
    if (panel) return close();
    panel = el("div", { class: cls }, ...content());
    document.body.append(panel);
    const r = opener.getBoundingClientRect();
    panel.style.left = `${Math.max(4, Math.min(r.left, window.innerWidth - panel.offsetWidth - 4))}px`;
    panel.style.top = `${r.bottom + 4}px`;
    document.addEventListener("pointerdown", outside, true);
  });
}

export function section(label: string, get: () => boolean, set: (on: boolean) => void, body: (redraw: () => void) => HTMLElement[]) {
  const content = el("div", { class: "section-body" });
  const box = el("section", { class: "style-section" });
  const redraw = () => {
    box.classList.toggle("open", get());
    content.replaceChildren(...(get() ? body(redraw) : []));
  };
  const head = checkbox(label, get, (on) => {
    set(on);
    redraw();
  });
  head.classList.add("section-head");
  box.append(head, content);
  redraw();
  return box;
}

export function popover(label: string, content: () => HTMLElement[]) {
  const b = el("button", { type: "button", class: "popover-btn" }, label, " ▾");
  popup(b, content);
  return b;
}

export function toggle(label: string, title: string, get: () => boolean, set: (v: boolean) => void) {
  const b = el("button", { type: "button", class: get() ? "seg active" : "seg", title }, label);
  b.addEventListener("click", () => {
    set(!get());
    b.classList.toggle("active", get());
  });
  return b;
}

export function twoTone(ctx: CanvasRenderingContext2D, stroke: () => void) {
  ctx.save();
  ctx.setLineDash([]);
  ctx.strokeStyle = "#000";
  stroke();
  ctx.setLineDash([4, 4]);
  ctx.strokeStyle = "#fff";
  stroke();
  ctx.restore();
}
