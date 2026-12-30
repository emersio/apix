import type { Action } from "../actions";
import { onProviderChange, providerReady } from "../ai";
import type { Editor } from "../editor";
import type { Tool } from "../tools/tool";
import { openColor } from "./colorPicker";
import { el, icon } from "./controls";
import { icons } from "./icons";

const TOOLTIP_DELAY = 600;

const HINTS: Record<string, string> = {
  move: "Move, resize and rotate layers, or move the pixels inside a selection.",
  marquee: "Select a rectangle or an ellipse. Edits then stay inside it.",
  lasso: "Draw around an area to select it, freehand or point by point.",
  wand: "Select neighboring pixels of a similar color with one click.",
  crop: "Trim the image to a frame. Set a ratio or an exact size if you need one.",
  cutout: "Hide parts of a layer behind a mask, and bring them back at any time.",
  liquify: "Push, grow, shrink or twist parts of the image as if it were liquid.",
  heal: "Paint over spots and unwanted objects to blend them away.",
  clone: "Copy one part of the image onto another. Set the source first.",
  detail: "Blur, sharpen or smudge just the area you brush.",
  focus: "Keep one area sharp and blur the rest, like a wide-open lens.",
  disperse: "Break the edge of a subject into scattered pieces.",
  toning: "Lighten or darken the area you brush.",
  temper: "Raise or lower color strength and warmth where you brush.",
  pen: "Sketch with lines that change character with speed and style.",
  brush: "Paint with the main color.",
  eraser: "Erase pixels from the active layer.",
  replace: "Swap the color under the brush for the main color and keep the shading.",
  fill: "Pour the main color into an area of similar color.",
  gradient: "Drag to blend from one color into another.",
  frame: "Add a shaped frame, place a picture inside it and drag it into position.",
  shape: "Add shapes that stay editable, or draw them straight onto a layer.",
  text: "Add text that stays editable. Click the image to start.",
  picker: "Take a color from the image. Hold Alt to set the alternate color.",
  zoom: "Click to zoom in. Hold Alt and click to zoom out.",
  hand: "Drag to move around the image.",
};

export function swapColors(editor: Editor) {
  [editor.primary, editor.secondary] = [editor.secondary, editor.primary];
  editor.changed();
}

function tooltips() {
  const card = el("div", { id: "tooltip", hidden: true });
  document.body.append(card);
  let timer = 0;
  const hide = () => {
    window.clearTimeout(timer);
    card.hidden = true;
  };
  return (button: HTMLElement, tool: Tool) => {
    button.addEventListener("pointerenter", () => {
      hide();
      timer = window.setTimeout(() => {
        card.replaceChildren(el("strong", {}, tool.label), el("p", {}, HINTS[tool.id]), el("span", {}, tool.key ? `Shortcut: ${tool.key.toUpperCase()}` : "Hold Space"));
        card.hidden = false;
        const r = button.getBoundingClientRect();
        card.style.left = `${r.right + 10}px`;
        card.style.top = `${Math.min(r.top, window.innerHeight - card.offsetHeight - 8)}px`;
      }, TOOLTIP_DELAY);
    });
    button.addEventListener("pointerleave", hide);
    button.addEventListener("pointerdown", hide);
  };
}

export function mountToolbar(root: HTMLElement, editor: Editor, prompt: Action) {
  const describe = tooltips();
  const buttons = editor.tools.map((tool) => {
    const b = el("button", { type: "button", class: "tool", ariaLabel: tool.key ? `${tool.label} (${tool.key.toUpperCase()})` : `${tool.label} (hold Space)` }, icon(tool.icon));
    b.addEventListener("click", () => editor.setTool(tool));
    describe(b, tool);
    return b;
  });

  const swatch = (which: "primary" | "secondary") => {
    const label = which === "primary" ? "Main color" : "Alternate color";
    const b = el("button", { type: "button", class: `swatch ${which}`, title: label, ariaLabel: label });
    b.addEventListener("click", async () => {
      const picked = await openColor(editor[which]);
      if (!picked) return;
      editor[which] = picked;
      editor.changed();
    });
    return b;
  };
  const primary = swatch("primary");
  const secondary = swatch("secondary");
  const swap = el("button", { type: "button", class: "swap", title: "Swap colors (X)" }, icon(icons.swap));
  swap.addEventListener("click", () => swapColors(editor));

  const ai = el("button", { type: "button", class: "ai-prompt", title: "AI prompt", ariaLabel: "AI prompt", hidden: true }, icon(icons.sparkle));
  ai.addEventListener("click", prompt.run);
  const showAi = () => providerReady().then((ready) => (ai.hidden = !ready), () => (ai.hidden = true));
  onProviderChange(showAi);
  showAi();
  root.append(...buttons, el("div", { class: "colors" }, secondary, primary, swap), ai);

  editor.onChange(() => {
    buttons.forEach((b, i) => b.classList.toggle("active", editor.tools[i] === editor.tool));
    ai.disabled = !prompt.enabled();
    primary.style.background = editor.primary;
    secondary.style.background = editor.secondary;
  });
}

export function mountOptionsbar(root: HTMLElement, editor: Editor, goHome: () => void) {
  const home = el("button", { type: "button", class: "home", title: "Start screen" }, icon(icons.home));
  home.addEventListener("click", goHome);
  const content = el("div", { class: "option-content" });
  root.append(home, content);
  let shown: unknown = null;
  let shownKey = "";
  editor.onChange(() => {
    const key = editor.tool.optionsKey?.() ?? "";
    if (shown === editor.tool && shownKey === key) return;
    shown = editor.tool;
    shownKey = key;
    const mark = icon(editor.tool.icon);
    mark.classList.add("tool-mark");
    mark.title = editor.tool.label;
    content.replaceChildren(mark, ...(editor.tool.options ? [editor.tool.options()] : []));
  });
}
