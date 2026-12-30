import { button, el, icon } from "./controls";
import { icons } from "./icons";

const LOW_GAP = 250;
const EDGE = 12;

export interface FrameOptions<T> {
  title: string;
  cls?: string;
  low?: boolean;
  body: HTMLElement[];
  footer?: (close: (result: T | null) => void) => HTMLElement[];
  lead?: HTMLElement[];
  onClose?: () => void;
}

function draggable(dialog: HTMLDialogElement, handle: HTMLElement) {
  handle.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    handle.setPointerCapture(e.pointerId);
    const r = dialog.getBoundingClientRect();
    const [dx, dy] = [e.clientX - r.left, e.clientY - r.top];
    const move = (m: PointerEvent) => place(dialog, m.clientX - dx, m.clientY - dy);
    const stop = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", stop);
      handle.removeEventListener("pointercancel", stop);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", stop);
    handle.addEventListener("pointercancel", stop);
  });
}

function place(dialog: HTMLDialogElement, left: number, top: number) {
  dialog.style.margin = "0";
  dialog.style.left = `${Math.min(window.innerWidth - 80, Math.max(80 - dialog.offsetWidth, left))}px`;
  dialog.style.top = `${Math.min(window.innerHeight - 40, Math.max(0, top))}px`;
}

export function openFrame<T>(o: FrameOptions<T>) {
  const dialog = el("dialog", { class: `frame${o.low ? " low" : ""}${o.cls ? ` ${o.cls}` : ""}` });
  const heading = el("h2", {}, o.title);
  let resolve: (result: T | null) => void;
  const result = new Promise<T | null>((done) => (resolve = done));
  const close = (value: T | null) => {
    if (!dialog.isConnected) return;
    dialog.close();
    dialog.remove();
    o.onClose?.();
    resolve(value);
  };
  const cross = el("button", { type: "button", class: "icon-btn frame-close", title: "Close" }, icon(icons.close));
  cross.addEventListener("click", () => close(null));
  const footer = o.footer?.(close) ?? [];
  const lead = o.lead ?? [];
  dialog.append(heading, el("div", { class: "frame-body" }, ...o.body));
  if (footer.length || lead.length) dialog.append(el("div", { class: "frame-footer" }, ...lead, el("span", { class: "spacer" }), ...footer));
  dialog.append(cross);
  dialog.addEventListener("cancel", (e) => {
    e.preventDefault();
    close(null);
  });
  draggable(dialog, heading);
  document.body.append(dialog);
  dialog.showModal();
  if (o.low) {
    place(dialog, (window.innerWidth - dialog.offsetWidth) / 2, Math.max(EDGE, window.innerHeight - LOW_GAP - dialog.offsetHeight));
    new ResizeObserver(() => {
      const r = dialog.getBoundingClientRect();
      const lowest = window.innerHeight - EDGE - r.height;
      if (r.top > lowest) place(dialog, r.left, Math.max(EDGE, lowest));
    }).observe(dialog);
  }
  return { dialog, close, result };
}

export const cancelButton = (close: (result: null) => void) => button("Cancel", () => close(null));

export function askFrame(title: string, text: string, confirm: string) {
  return openFrame<true>({
    title,
    body: [el("p", { class: "dialog-text" }, text)],
    footer: (close) => [cancelButton(close), button(confirm, () => close(true), "primary")],
  }).result.then((answer) => answer === true);
}
