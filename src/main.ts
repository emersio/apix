import "@fontsource-variable/dm-sans";
import { buildActions, buildMenus, opActions, type Action, type Menu } from "./actions";
import { hasFreshClip, pasteInternal } from "./edit";
import { Editor } from "./editor";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { confirmClose, importBlob, isProject, newDocument, openFiles, openWaitingFiles, pickCube, pickImageCanvas } from "./io";
import { chooseAction, isMac, keyLabel } from "./keys";
import { adjustments, filters } from "./ops/registry";
import { OpRunner } from "./ops/runner";
import type { Op } from "./ops/types";
import { prefs } from "./prefs";
import { onScaleChange, Renderer } from "./render";
import { cropTool } from "./tools/crop";
import { moveTool } from "./tools/move";
import { handTool, panner, zoomTool } from "./tools/navigate";
import { paintTool } from "./tools/paint";
import { frameTool } from "./tools/frameTool";
import { penTool } from "./tools/penTool";
import { shapeTool } from "./tools/shapeTool";
import { textTool } from "./tools/textTool";
import { disperseTool, focusTool } from "./tools/effectTools";
import { bucketTool, gradientTool, pickerTool } from "./tools/paintTools";
import { cloneTool, colorReplaceTool, detailTool, dodgeBurnTool, healTool, liquifyTool, spongeTool } from "./tools/retouchTools";
import { transformTool } from "./tools/freeTransform";
import { cutoutTool } from "./tools/cutoutTool";
import { lassoTool, marqueeTool, wandTool } from "./tools/select";
import type { ToolEvent } from "./tools/tool";
import { mountMenubar } from "./ui/menubar";
import { licenseDialog } from "./ui/license";
import { shortcutsDialog } from "./ui/shortcuts";
import { runOp } from "./ui/opDialog";
import { mountDock } from "./ui/dock";
import { dropDialog, newDocumentDialog } from "./ui/fileDialogs";
import { mountHistoryPanel, mountLayersPanel, mountNavigatorPanel } from "./ui/panels";
import { mountCanvasBars } from "./ui/canvasBars";
import { canvasMenu } from "./ui/canvasMenu";
import { theme } from "./ui/theme";
import { mountTabbar } from "./ui/tabbar";
import { mountOptionsbar, mountToolbar, swapColors } from "./ui/toolbar";
import { toDoc, zoomAt } from "./view";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

theme.load();
const editor = new Editor();
const runner = new OpRunner();
editor.tools = [
  moveTool(editor, (mode) => beginTransform(mode)),
  marqueeTool(editor),
  lassoTool(editor),
  wandTool(editor),
  cropTool(editor),
  cutoutTool(editor),
  liquifyTool(editor),
  healTool(editor),
  cloneTool(editor),
  detailTool(editor),
  focusTool(editor, runner),
  disperseTool(editor),
  dodgeBurnTool(editor),
  spongeTool(editor),
  penTool(editor),
  paintTool(editor, "brush"),
  paintTool(editor, "eraser"),
  colorReplaceTool(editor),
  bucketTool(editor),
  gradientTool(editor),
  frameTool(editor, pickImageCanvas),
  shapeTool(editor),
  textTool(editor),
  pickerTool(editor),
  zoomTool(editor),
  handTool(editor),
];
editor.tool = editor.tools.find((t) => t.id === "move")!;

const workspace = $<HTMLElement>("workspace");
const viewport = $<HTMLCanvasElement>("viewport");
const renderer = new Renderer(viewport, editor);

const reportError = (err: unknown) => editor.notify(`Error: ${err instanceof Error ? err.message : String(err)}`);

const showNewDialog = async () => {
  try {
    const choice = await newDocumentDialog();
    if (choice) newDocument(editor, choice.name, choice.width, choice.height, choice.background);
  } catch (err) {
    reportError(err);
  }
};

let resumeTool = editor.tool;
const transforms = {
  free: transformTool(editor, "free", () => editor.setTool(resumeTool)),
  distort: transformTool(editor, "distort", () => editor.setTool(resumeTool)),
};
editor.beforeSwitch = () => {
  if (editor.tool === transforms.free || editor.tool === transforms.distort) editor.setTool(resumeTool);
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
};
let pointerHeld = false;
document.addEventListener("pointerdown", () => (pointerHeld = true), true);
for (const type of ["pointerup", "pointercancel"] as const) window.addEventListener(type, () => (pointerHeld = false), true);
let refit = false;
const dock = mountDock(
  (fit) => {
    refit ||= fit;
    editor.requestRender();
  },
  { run: () => actions.save.run() },
);
function beginTransform(mode: "free" | "distort") {
  if (mode === "free" && !editor.doc?.selection) return editor.setTool(editor.tools.find((t) => t.id === "move")!);
  if (editor.tool !== transforms.free && editor.tool !== transforms.distort) resumeTool = editor.tool;
  editor.setTool(transforms[mode]);
}
const actions = buildActions(editor, dock, showNewDialog, beginTransform);
const openOp = (op: Op) => runOp(editor, runner, op, pickCube);
const adjustActions = opActions(editor, adjustments, openOp);
const filterActions = opActions(editor, filters, openOp);
const menus: Menu[] = buildMenus(actions, adjustActions, filterActions, [
  { label: "Keyboard shortcuts", opens: true, run: () => shortcutsDialog(menus, editor.tools, [actions.selectionToLayer]), enabled: () => true },
  { label: "Send feedback", opens: true, run: () => void invoke("open_feedback").catch(reportError), enabled: () => true },
  { label: "License", opens: true, run: () => licenseDialog(reportError), enabled: () => true },
  { label: "Privacy Policy", opens: true, run: () => void invoke("open_privacy").catch(reportError), enabled: () => true },
  { label: "Terms of Service", opens: true, run: () => void invoke("open_terms").catch(reportError), enabled: () => true },
]);
mountMenubar($("menubar"), menus);
mountToolbar($("toolbar"), editor, actions.aiPrompt);
mountOptionsbar($("optionsbar"), editor, () => showHome(!atHome));
mountNavigatorPanel($("navigator-panel"), editor);
mountLayersPanel($("layers-panel"), editor, actions);
mountHistoryPanel($("history-panel"), editor);
mountCanvasBars(workspace, editor);
mountTabbar($("tabbar"), editor, actions);
let tabbarShown = false;
editor.onTabsChange(() => {
  if (tabbarShown === editor.tabs.length > 1) return;
  tabbarShown = !tabbarShown;
  refit = true;
});

const empty = $<HTMLElement>("empty");
let atHome = false;
let homeTab = editor.active;
function showHome(on: boolean) {
  atHome = on;
  homeTab = editor.active;
  editor.changed();
}
editor.onTabsChange(() => {
  if (atHome && editor.active !== homeTab) showHome(false);
});
theme.onChange(() => editor.changed());
$("empty-open").addEventListener("click", actions.open.run);
$("empty-new").addEventListener("click", showNewDialog);
$("empty-paste").textContent = keyLabel("Ctrl+V");
editor.onChange(() => {
  empty.hidden = editor.doc !== null && !atHome;
  document.body.classList.toggle("has-doc", editor.doc !== null);
  $<HTMLButtonElement>("rail-save").disabled = editor.doc === null;
});

let firstSize = true;
new ResizeObserver(() => {
  editor.viewport = { w: workspace.clientWidth, h: workspace.clientHeight };
  renderer.resize(editor.viewport.w, editor.viewport.h);
  if (firstSize || refit) {
    firstSize = refit = false;
    editor.fitView();
  }
}).observe(workspace);
onScaleChange(() => {
  renderer.resize(editor.viewport.w, editor.viewport.h);
  editor.changed();
});

const pan = panner(editor);
let spaceHeld = false;
let toolDown = false;

function toolEvent(e: PointerEvent | MouseEvent): ToolEvent {
  const r = viewport.getBoundingClientRect();
  const sx = e.clientX - r.left;
  const sy = e.clientY - r.top;
  const d = toDoc(editor.view, sx, sy);
  return { x: d.x, y: d.y, sx, sy, alt: e.altKey, shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey, pressure: e instanceof PointerEvent && e.pointerType === "pen" ? e.pressure : 1 };
}

function updateCursor(e: ToolEvent) {
  if (pan.active) viewport.style.cursor = "grabbing";
  else if (spaceHeld) viewport.style.cursor = "grab";
  else viewport.style.cursor = editor.tool.cursorAt?.(e) ?? editor.tool.cursor;
}

viewport.addEventListener("pointerdown", (e) => {
  if (!editor.doc) return;
  viewport.setPointerCapture(e.pointerId);
  const te = toolEvent(e);
  if (e.button === 1 || (e.button === 0 && spaceHeld)) {
    pan.begin(te.sx, te.sy);
  } else if (e.button === 0) {
    toolDown = true;
    editor.tool.down?.(te);
  }
  editor.gesture = toolDown || pan.active;
  updateCursor(te);
});

viewport.addEventListener("pointermove", (e) => {
  if (!editor.doc) return;
  const te = toolEvent(e);
  editor.pointer = { x: te.x, y: te.y };
  if (pan.active) pan.drag(te.sx, te.sy);
  else if (toolDown) editor.tool.move?.(te);
  else editor.tool.hover?.(te);
  updateCursor(te);
  editor.requestRender();
});

const release = (e: PointerEvent) => {
  const te = toolEvent(e);
  if (pan.active) pan.end();
  else if (toolDown) {
    toolDown = false;
    editor.tool.up?.(te);
  }
  editor.gesture = false;
  updateCursor(te);
};
viewport.addEventListener("pointerup", release);
viewport.addEventListener("pointercancel", release);
viewport.addEventListener("contextmenu", (e) => {
  e.preventDefault();
  if (editor.tool.id !== "move" || !editor.doc || toolDown) return;
  const te = toolEvent(e);
  canvasMenu(editor, actions, { left: e.clientX, top: e.clientY, x: te.x, y: te.y });
});
viewport.addEventListener("pointerleave", () => {
  editor.pointer = null;
  editor.requestRender();
});

viewport.addEventListener(
  "wheel",
  (e) => {
    if (!editor.doc) return;
    e.preventDefault();
    const te = toolEvent(e);
    const { wheel } = prefs();
    if (!e.ctrlKey && wheel === "none") return;
    if (!e.ctrlKey && wheel === "move") {
      const [dx, dy] = e.shiftKey && !e.deltaX ? [e.deltaY, 0] : [e.deltaX, e.deltaY];
      editor.setView({ ...editor.view, panX: editor.view.panX - dx, panY: editor.view.panY - dy });
      return;
    }
    const factor = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015));
    editor.setView(zoomAt(editor.view, editor.view.zoom * factor, te.sx, te.sy));
  },
  { passive: false },
);

const allActions: Action[] = [...Object.values(actions), ...adjustActions, ...filterActions];

function combo(e: KeyboardEvent) {
  const key = e.code.startsWith("Key") ? e.code.slice(3) : e.code.startsWith("Digit") ? e.code.slice(5) : ({ Equal: "=", Minus: "-", BracketLeft: "[", BracketRight: "]", Tab: "Tab" } as Record<string, string>)[e.code] ?? e.key;
  const altGr = e.getModifierState("AltGraph");
  return `${e.ctrlKey || e.metaKey || altGr ? "Ctrl+" : ""}${e.shiftKey ? "Shift+" : ""}${e.altKey || altGr ? "Alt+" : ""}${key}`;
}

const dialogOpen = () => document.querySelector("dialog[open]") !== null;
editor.busy = () => pointerHeld || dialogOpen();

document.addEventListener("keydown", (e) => {
  const keys = combo(e);
  if (keys === "Ctrl+R") e.preventDefault();
  if (dialogOpen()) return;
  const target = e.target as HTMLElement;
  if (target.closest("input, select, textarea, dialog")) return;
  if (e.code === "Space") {
    e.preventDefault();
    if (!spaceHeld) {
      spaceHeld = true;
      viewport.style.cursor = "grab";
    }
    return;
  }
  if (toolDown) return;
  if (e.key === "Escape" && (dock.preview || (atHome && editor.doc))) {
    e.preventDefault();
    if (dock.preview) dock.togglePreview();
    else showHome(false);
    return;
  }
  const plain = !e.ctrlKey && !e.metaKey && !e.altKey && !e.getModifierState("AltGraph");
  if (plain && editor.doc && !atHome && editor.tool.keydown?.(e)) {
    e.preventDefault();
    return;
  }
  const action = chooseAction(allActions, keys);
  if (action) {
    if (isMac && !action.enabled()) return;
    e.preventDefault();
    if (action.enabled()) action.run();
    return;
  }
  if (!plain) return;
  const tool = editor.tools.find((t) => t.key === e.key.toLowerCase());
  if (tool) editor.setTool(tool);
  else if (e.key.toLowerCase() === "x") swapColors(editor);
});

document.addEventListener("keyup", (e) => {
  if (e.code === "Space") {
    spaceHeld = false;
    viewport.style.cursor = editor.tool.cursor;
  }
});

function firstImage(files: Iterable<File | null>) {
  for (const f of files) if (f && f.type.startsWith("image/")) return f;
  return null;
}

async function importFile(file: File, name = file.name.replace(/\.[^.]+$/, "")) {
  try {
    await importBlob(editor, file, name, editor.active);
  } catch (err) {
    reportError(err);
  }
}

document.addEventListener("paste", (e) => {
  if (dialogOpen()) return;
  if ((e.target as HTMLElement).closest?.("input, textarea")) return;
  if (editor.doc && hasFreshClip()) {
    e.preventDefault();
    pasteInternal(editor);
    return;
  }
  const file = firstImage([...(e.clipboardData?.items ?? [])].map((i) => i.getAsFile()));
  if (file) {
    e.preventDefault();
    importFile(file, "Pasted image");
  }
});

workspace.addEventListener("dragover", (e) => {
  e.preventDefault();
  if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
});
workspace.addEventListener("drop", (e) => {
  e.preventDefault();
  const files = [...(e.dataTransfer?.files ?? [])];
  if (!editor.doc) {
    openFiles(editor, files).catch(reportError);
    return;
  }
  const images = files.filter((f) => f.type.startsWith("image/"));
  if (images.length)
    dropDialog(images.length)
      .then(async (answer) => {
        if (answer === "new") return openFiles(editor, images);
        if (answer === "add") for (const image of images) await importFile(image);
      })
      .catch(reportError);
  const projects = files.filter(isProject);
  if (projects.length) openFiles(editor, projects).catch(reportError);
});
for (const type of ["dragover", "drop"] as const)
  document.addEventListener(type, (e) => {
    if (e.defaultPrevented) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = "none";
  });

window.setInterval(() => {
  if (editor.doc?.selection) editor.requestRender();
}, 120);

let closing = false;
if (isTauri())
  getCurrentWindow().onCloseRequested(async (e) => {
    if (closing) {
      e.preventDefault();
      return;
    }
    closing = true;
    try {
      if (!(await confirmClose(editor, [...editor.tabs]))) e.preventDefault();
    } catch (err) {
      e.preventDefault();
      reportError(err);
    } finally {
      closing = false;
    }
  });

editor.changed();
if (isTauri()) {
  const openWaiting = () => openWaitingFiles(editor).catch(reportError);
  listen("open-files", openWaiting).then(openWaiting).catch(reportError);
}
