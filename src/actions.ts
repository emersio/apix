import { getCurrentWindow } from "@tauri-apps/api/window";
import { addLayer, reorderLayer } from "./commands";
import { context, createCanvas, newLayer } from "./doc";
import type { Editor } from "./editor";
import { clear, copy, cut, cutLayer, fill, flipLayer, hasFreshClip, pasteInternal, rotateLayer, selectionToLayer, stroke } from "./edit";
import { canvasSize, changeBackground, cropToSelection, flipImage, resizeImage, rotateImage, trim } from "./image";
import { canMergeDown, deleteLayers, duplicate, flattenImage, mergeDown, mergeVisible } from "./layers";
import { addMask, applyMask, extractMask, invertLayerMask, maskToSelection, removeMask, selectionToMask } from "./masks";
import { isMac, keyLabel } from "./keys";
import { closeTabs, importBlob, openImage, openUrl, printImage, quickExportImage, quickExportLayer, saveDocument } from "./io";
import { color, range, select, type Op } from "./ops/types";
import { cropMask, decode, encode, invertMask } from "./selection";
import { changeVector, stateOf } from "./vector";
import { formDialog } from "./ui/formDialog";
import { canvasSizeDialog, imageSizeDialog } from "./ui/sizeDialogs";
import { cover, nextZoom, zoomAt } from "./view";
import { autoMask, extractLayers, generativeExpand, providerOrSetup, selectSubject, smartResize, superScale } from "./aiFeatures";
import { expandDialog, generativeFillDialog, smartResizeDialog, superScaleDialog } from "./ui/aiDialogs";
import { preferencesDialog } from "./ui/preferences";
import type { Dock } from "./ui/dock";

export interface Action {
  label: string;
  keys?: string[];
  opens?: boolean;
  native?: boolean;
  run: () => void;
  enabled: () => boolean;
}

export type Menu = { label: string; items: (Action | Menu | "-")[] };

export const isMenu = (item: Action | Menu): item is Menu => "items" in item;
export const menuLabel = (item: Action | Menu) => (!isMenu(item) && item.opens ? `${item.label}..` : item.label);
export const entriesOf = (menu: Menu): Action[] => menu.items.flatMap((i) => (i === "-" ? [] : isMenu(i) ? entriesOf(i) : [i]));

export function buildActions(editor: Editor, dock: Dock, showNewDialog: () => void, startTransform: (mode: "free" | "distort") => void) {
  const always = () => true;
  const hasDoc = () => editor.doc !== null;
  const hasSelection = () => !!editor.doc?.selection;
  const hasLayer = () => editor.layer !== null;
  const hasMask = () => !!editor.layer?.mask;
  const guard = (task: Promise<unknown>) =>
    task.catch((err) => editor.notify(`Error: ${err instanceof Error ? err.message : String(err)}`));

  const zoomCentered = (zoom: number) =>
    editor.setView(zoomAt(editor.view, zoom, editor.viewport.w / 2, editor.viewport.h / 2));

  const target = (delta: 1 | -1) => {
    const doc = editor.doc;
    const layer = editor.layer;
    if (!doc || !layer) return null;
    const to = doc.layers.indexOf(layer) + delta;
    return to >= 0 && to < doc.layers.length ? { doc, layer, to } : null;
  };

  const addWith = (id: string) => () => {
    const tool = editor.tools.find((t) => t.id === id)!;
    editor.setTool(tool);
    tool.addCentered!();
  };

  const reorder = (delta: 1 | -1) => () => {
    const t = target(delta);
    if (t) editor.exec(reorderLayer(t.doc, t.layer, t.to));
  };

  return {
    newDoc: { label: "New image", opens: true, keys: ["Ctrl+E", "Ctrl+N"], run: showNewDialog, enabled: always },
    open: { label: "Open image", opens: true, keys: ["Ctrl+O"], run: () => guard(openImage(editor, false)), enabled: always },
    openLayer: { label: "Add image as layer", opens: true, keys: ["Ctrl+Shift+O"], run: () => guard(openImage(editor, true)), enabled: hasDoc },
    openUrl: { label: "Open image URL", opens: true, run: () => guard(openUrl(editor, false)), enabled: always },
    layerFromUrl: { label: "Add URL as layer", opens: true, run: () => guard(openUrl(editor, true)), enabled: hasDoc },
    save: { label: "Save", opens: true, keys: ["Ctrl+S"], run: () => guard(saveDocument(editor)), enabled: hasDoc },
    print: { label: "Print", opens: true, keys: ["Ctrl+P"], run: () => guard(printImage(editor)), enabled: hasDoc },
    exportImage: { label: "Quick export image as PNG", opens: true, run: () => guard(quickExportImage(editor)), enabled: hasDoc },
    exportLayer: { label: "Quick export layer as PNG", opens: true, run: () => guard(quickExportLayer(editor)), enabled: hasLayer },
    close: { label: "Close", keys: isMac ? ["Ctrl+W"] : ["Ctrl+Q", "Ctrl+W"], run: () => guard(closeTabs(editor, editor.active ? [editor.active] : [])), enabled: hasDoc },
    closeAll: { label: "Close all", run: () => guard(closeTabs(editor, [...editor.tabs])), enabled: hasDoc },
    nextTab: { label: "Next tab", keys: ["Ctrl+Tab"], run: () => editor.cycleTab(1), enabled: () => editor.tabs.length > 1 },
    previousTab: { label: "Previous tab", keys: ["Ctrl+Shift+Tab"], run: () => editor.cycleTab(-1), enabled: () => editor.tabs.length > 1 },
    undo: { label: "Undo", keys: ["Ctrl+Z"], run: () => editor.history.undo(), enabled: () => hasDoc() && editor.history.canUndo },
    redo: { label: "Redo", keys: isMac ? ["Ctrl+Shift+Z", "Ctrl+Y"] : ["Ctrl+Y", "Ctrl+Shift+Z"], run: () => editor.history.redo(), enabled: () => hasDoc() && editor.history.canRedo },
    selectionToLayer: { label: "Selection to new layer", keys: ["Ctrl+J"], enabled: () => hasSelection() && hasLayer(), run: () => selectionToLayer(editor) },
    deselect: { label: "Deselect", keys: ["Ctrl+D"], enabled: hasSelection, run: () => editor.setSelection("Deselect", null) },
    clear: { label: "Clear", keys: ["Delete", "Backspace"], enabled: hasSelection, run: () => clear(editor) },
    newLayer: {
      label: "New layer",
      keys: ["Ctrl+Shift+N"],
      enabled: hasDoc,
      run: () => {
        const doc = editor.doc;
        if (!doc) return;
        const layer = newLayer(`Layer ${doc.layers.length + 1}`, createCanvas(doc.width, doc.height));
        const above = doc.layers.findIndex((l) => l.id === doc.activeId) + 1;
        editor.exec(addLayer("New layer", doc, layer, above));
      },
    },
    addText: { label: "Text", enabled: hasDoc, run: addWith("text") },
    addShape: { label: "Shape", enabled: hasDoc, run: addWith("shape") },
    addFrame: { label: "Frame", enabled: hasDoc, run: addWith("frame") },
    addImage: {
      label: "Image",
      enabled: hasDoc,
      run: () => guard(openImage(editor, true).then((added) => added && editor.setTool(editor.tools.find((t) => t.id === "move")!))),
    },
    deleteLayer: {
      label: "Delete layer",
      keys: ["Delete", "Backspace"],
      enabled: () => (editor.doc?.layers.length ?? 0) > 1,
      run: () => deleteLayers(editor),
    },
    duplicate: { label: "Duplicate layer", keys: ["Ctrl+D", "Ctrl+J"], enabled: hasLayer, run: () => duplicate(editor) },
    mergeDown: { label: "Merge down", keys: ["Ctrl+6"], enabled: () => canMergeDown(editor), run: () => mergeDown(editor) },
    mergeVisible: { label: "Merge visible", keys: ["Ctrl+7", "Ctrl+Shift+E"], enabled: () => (editor.doc?.layers.filter((l) => l.visible).length ?? 0) > 1, run: () => mergeVisible(editor) },
    flatten: { label: "Flatten image", keys: ["Ctrl+8"], enabled: hasDoc, run: () => flattenImage(editor) },
    rasterize: {
      label: "Rasterize layer",
      enabled: () => !!editor.layer?.vector,
      run: () => {
        const layer = editor.layer;
        if (layer?.vector) editor.exec(changeVector("Rasterize layer", layer, stateOf(layer), { ...stateOf(layer), vector: null }));
      },
    },
    addMask: { label: "Add mask", enabled: () => !!editor.layer && !editor.layer.mask, run: () => addMask(editor) },
    applyMask: { label: "Apply mask", enabled: hasMask, run: () => applyMask(editor) },
    removeMask: { label: "Remove mask", enabled: hasMask, run: () => removeMask(editor) },
    invertMask: { label: "Invert mask", enabled: hasMask, run: () => invertLayerMask(editor) },
    extractMask: { label: "Extract mask as layer", enabled: hasMask, run: () => extractMask(editor) },
    maskToSelection: { label: "Convert mask to selection", enabled: hasMask, run: () => maskToSelection(editor) },
    selectionToMask: { label: "Convert to mask", enabled: () => hasSelection() && hasLayer(), run: () => selectionToMask(editor) },
    layerUp: { label: "Bring forward / up", keys: ["Ctrl+4", "Ctrl+]"], run: reorder(1), enabled: () => target(1) !== null },
    layerDown: { label: "Send backward / down", keys: ["Ctrl+5", "Ctrl+["], run: reorder(-1), enabled: () => target(-1) !== null },
    cut: { label: "Cut", keys: ["Ctrl+X"], enabled: () => hasSelection() || (editor.doc?.layers.length ?? 0) > 1, run: () => (hasSelection() ? cut(editor) : cutLayer(editor)) },
    copy: { label: "Copy", keys: ["Ctrl+C"], enabled: hasLayer, run: () => copy(editor) },
    paste: {
      label: "Paste",
      keys: ["Ctrl+V"],
      native: true,
      enabled: hasDoc,
      run: () => {
        if (hasFreshClip()) return pasteInternal(editor);
        const into = editor.active;
        navigator.clipboard
          .read()
          .then(async (items) => {
            for (const item of items) {
              const type = item.types.find((t) => t.startsWith("image/"));
              if (type) return importBlob(editor, await item.getType(type), "Pasted image", into);
            }
            editor.notify("The clipboard has no image.");
          })
          .catch(() => editor.notify(`Press ${keyLabel("Ctrl+V")} to paste an image from another app.`));
      },
    },
    fill: {
      label: "Fill",
      opens: true,
      keys: ["Shift+F5"],
      enabled: hasLayer,
      run: async () => {
        const v = await formDialog("Fill", [color("color", "Color", "#000000"), range("opacity", "Opacity", 1, 100, 100, "%")], { color: editor.primary });
        if (v) fill(editor, v.color, v.opacity);
      },
    },
    stroke: {
      label: "Stroke",
      opens: true,
      enabled: () => hasSelection() && hasLayer(),
      run: async () => {
        const v = await formDialog(
          "Stroke",
          [
            color("color", "Color", "#000000"),
            range("width", "Width", 1, 250, 4, "px"),
            select("position", "Position", [["inside", "Inside"], ["center", "Center"], ["outside", "Outside"]], "center"),
          ],
          { color: editor.primary },
        );
        if (v) stroke(editor, v.color, v.width, v.position);
      },
    },
    freeTransform: { label: "Free transform", opens: true, keys: ["Ctrl+R", "Ctrl+T"], enabled: hasLayer, run: () => (hasSelection() ? editor.pixelLayer("Transform") : editor.unlocked("transform it")) && startTransform("free") },
    freeDistort: { label: "Free distort", opens: true, keys: ["Ctrl+K"], enabled: hasLayer, run: () => (hasSelection() || editor.unlocked("distort it")) && editor.pixelLayer("Distort") && startTransform("distort") },
    rotateLayerLeft: { label: "Rotate left / ccw", enabled: hasLayer, run: () => rotateLayer(editor, "ccw") },
    rotateLayerRight: { label: "Rotate right / cw", enabled: hasLayer, run: () => rotateLayer(editor, "cw") },
    flipLayerH: { label: "Flip horizontal", enabled: hasLayer, run: () => flipLayer(editor, "h") },
    flipLayerV: { label: "Flip vertical", enabled: hasLayer, run: () => flipLayer(editor, "v") },
    imageSize: {
      label: "Image size",
      opens: true,
      keys: ["Ctrl+Alt+I"],
      enabled: hasDoc,
      run: async () => {
        const doc = editor.doc;
        if (!doc) return;
        const v = await imageSizeDialog(doc.width, doc.height);
        if (v) resizeImage(editor, v.width, v.height);
      },
    },
    canvasSize: {
      label: "Canvas size",
      opens: true,
      keys: ["Ctrl+Alt+C"],
      enabled: hasDoc,
      run: async () => {
        const doc = editor.doc;
        if (!doc) return;
        const v = await canvasSizeDialog(doc.width, doc.height);
        if (v) canvasSize(editor, v.width, v.height, v.anchor);
      },
    },
    background: {
      label: "Canvas background",
      opens: true,
      enabled: hasDoc,
      run: async () => {
        const doc = editor.doc;
        if (!doc) return;
        const v = await formDialog(
          "Canvas background",
          [select("kind", "Background", [["color", "Color"], ["none", "None (transparent)"]]), color("color", "Color", "#ffffff")],
          { kind: doc.background ? "color" : "none", color: doc.background ?? "#ffffff" },
        );
        if (v) changeBackground(editor, v.kind === "color" ? v.color : null);
      },
    },
    rotateLeft: { label: "Rotate left / ccw", enabled: hasDoc, run: () => rotateImage(editor, "ccw") },
    rotateRight: { label: "Rotate right / cw", enabled: hasDoc, run: () => rotateImage(editor, "cw") },
    flipH: { label: "Flip horizontal", enabled: hasDoc, run: () => flipImage(editor, "h") },
    flipV: { label: "Flip vertical", enabled: hasDoc, run: () => flipImage(editor, "v") },
    crop: { label: "Crop", enabled: hasSelection, run: () => cropToSelection(editor) },
    trim: { label: "Trim", enabled: hasDoc, run: () => trim(editor) },
    selectAll: {
      label: "Select all",
      keys: ["Ctrl+A"],
      enabled: hasDoc,
      run: () => editor.doc && editor.setSelection("Select all", new Uint8Array(editor.doc.width * editor.doc.height).fill(255)),
    },
    invertSelection: {
      label: "Invert selection",
      keys: ["Ctrl+I"],
      enabled: hasDoc,
      run: () => {
        const doc = editor.doc;
        if (doc) editor.setSelection("Invert selection", invertMask(doc.selection?.mask ?? new Uint8Array(doc.width * doc.height)));
      },
    },
    selectPixels: {
      label: "Select pixels",
      enabled: () => editor.layer !== null,
      run: () => {
        const doc = editor.doc;
        const layer = editor.layer;
        if (!doc || !layer) return;
        const { width: lw, height: lh } = layer.canvas;
        const d = context(layer.canvas).getImageData(0, 0, lw, lh).data;
        const alpha = new Uint8Array(lw * lh);
        for (let i = 0; i < alpha.length; i++) alpha[i] = d[i * 4 + 3];
        editor.setSelection("Select layer pixels", cropMask(alpha, lw, lh, -layer.x, -layer.y, doc.width, doc.height));
      },
    },
    saveSelection: {
      label: "Save selection",
      enabled: hasSelection,
      run: () => {
        const doc = editor.doc;
        if (!doc?.selection) return;
        doc.savedSelection = { runs: encode(doc.selection.mask), width: doc.width, height: doc.height };
        editor.notify("Selection saved");
      },
    },
    restoreSelection: {
      label: "Restore selection",
      enabled: () => {
        const doc = editor.doc;
        return !!doc?.savedSelection && doc.savedSelection.width === doc.width && doc.savedSelection.height === doc.height;
      },
      run: () => {
        const doc = editor.doc;
        if (doc?.savedSelection) editor.setSelection("Restore selection", decode(doc.savedSelection.runs, doc.width * doc.height));
      },
    },
    preferences: { label: "Preferences", opens: true, enabled: always, run: () => guard(preferencesDialog()) },
    generativeFill: {
      label: "AI Generative fill",
      opens: true,
      enabled: () => hasSelection() && hasLayer(),
      run: () => {
        const tab = editor.active;
        guard(providerOrSetup("AI Generative fill").then((ok) => ok && editor.active === tab && generativeFillDialog(editor)));
      },
    },
    smartResize: {
      label: "Smart resize",
      opens: true,
      enabled: hasDoc,
      run: async () => {
        const doc = editor.doc;
        if (!doc) return;
        const v = await smartResizeDialog(doc.width, doc.height);
        if (v) smartResize(editor, v.width, v.height, v.method, v.rotate);
      },
    },
    superScale: {
      label: "AI super scale",
      opens: true,
      enabled: hasDoc,
      run: async () => {
        const doc = editor.doc;
        if (!doc) return;
        const factor = await superScaleDialog(doc.width, doc.height);
        if (factor) await guard(superScale(editor, factor));
      },
    },
    generativeExpand: {
      label: "AI generative expand",
      opens: true,
      enabled: hasDoc,
      run: () => {
        const tab = editor.active;
        guard(
          providerOrSetup("AI generative expand").then(async (ok) => {
            const doc = editor.doc;
            if (!ok || !doc || editor.active !== tab) return;
            const v = await expandDialog(doc.width, doc.height);
            if (v) await generativeExpand(editor, v.width, v.height, v.prompt);
          }),
        );
      },
    },
    aiMask: { label: "AI Auto Mask", enabled: hasLayer, run: () => autoMask(editor) },
    extractLayers: { label: "AI extract layers", enabled: hasLayer, run: () => extractLayers(editor) },
    selectSubject: { label: "Select subject", enabled: hasLayer, run: () => selectSubject(editor) },
    zoomIn: { label: "Zoom in", keys: ["Ctrl+="], run: () => zoomCentered(nextZoom(editor.view.zoom, 1)), enabled: hasDoc },
    zoomOut: { label: "Zoom out", keys: ["Ctrl+-"], run: () => zoomCentered(nextZoom(editor.view.zoom, -1)), enabled: hasDoc },
    fit: { label: "Fit screen", keys: ["Ctrl+0"], run: () => editor.fitView(true), enabled: hasDoc },
    fillScreen: {
      label: "Fill screen",
      keys: ["Ctrl+2"],
      run: () => editor.doc && editor.setView(cover(editor.doc.width, editor.doc.height, editor.viewport.w, editor.viewport.h)),
      enabled: hasDoc,
    },
    actual: { label: "100%", keys: ["Ctrl+1"], run: () => zoomCentered(1), enabled: hasDoc },
    zoom200: { label: "200%", run: () => zoomCentered(2), enabled: hasDoc },
    zoom300: { label: "300%", keys: ["Ctrl+3"], run: () => zoomCentered(3), enabled: hasDoc },
    floatingPanels: { label: "Toggle floating panels", run: () => dock.toggleFloating(), enabled: always },
    restorePanels: { label: "Restore all panels", run: () => dock.restore(), enabled: always },
    quicklinks: { label: "Quicklink bar", run: () => dock.toggleQuicklinks(), enabled: always },
    navigatorPanel: { label: "Navigator panel", run: () => dock.togglePanel("navigator-panel"), enabled: always },
    layersPanel: { label: "Layers panel", run: () => dock.togglePanel("layers-panel"), enabled: always },
    historyPanel: { label: "History panel", run: () => dock.togglePanel("history-panel"), enabled: always },
    preview: { label: "Toggle preview mode", keys: ["Tab"], run: () => dock.togglePreview(), enabled: always },
    fullScreen: {
      label: "Toggle full screen",
      keys: isMac ? undefined : ["F11"],
      enabled: always,
      run: () => {
        const win = getCurrentWindow();
        guard(win.isFullscreen().then((on) => win.setFullscreen(!on)));
      },
    },
    theme: { label: "Change theme / colors", enabled: always, run: () => guard(preferencesDialog()) },
  } satisfies Record<string, Action>;
}

export type Actions = ReturnType<typeof buildActions>;

export function opActions(editor: Editor, ops: Op[], open: (op: Op) => void): Action[] {
  return ops.map((op) => ({ label: op.label, opens: op.params.length > 0, keys: op.keys, run: () => open(op), enabled: () => editor.layer !== null }));
}

export function buildMenus(a: Actions, adjust: Action[], filter: Action[], help: Action[]): Menu[] {
  const from = (list: Action[]) => (labels: string) => labels.split(", ").map((label) => list.find((x) => x.label === label)!);
  const adjustments = from(adjust);
  const filters = (labels: string) => from(filter)(labels).map((x) => ({ ...x, opens: false }));
  return [
    {
      label: "File",
      items: [
        a.newDoc, a.open, a.openUrl, "-",
        a.save, { label: "Export", items: [a.exportImage, a.exportLayer] }, a.print, a.close, a.closeAll,
      ],
    },
    {
      label: "Edit",
      items: [
        a.undo, a.redo, "-",
        a.cut, a.copy, a.clear, a.paste, "-",
        a.freeTransform, a.freeDistort, { label: "Transform", items: [a.rotateLayerLeft, a.rotateLayerRight, a.flipLayerH, a.flipLayerV] }, "-",
        a.stroke, a.fill, a.generativeFill, "-",
        a.preferences,
      ],
    },
    {
      label: "Image",
      items: [
        a.imageSize, a.canvasSize, a.smartResize, a.superScale, a.generativeExpand, "-",
        a.background, { label: "Canvas rotation", items: [a.rotateLeft, a.rotateRight, a.flipH, a.flipV] }, "-",
        a.crop, a.trim,
      ],
    },
    {
      label: "Layer",
      items: [
        a.newLayer, a.duplicate, a.openLayer, a.layerFromUrl, a.deleteLayer, "-",
        a.rasterize, "-",
        a.mergeDown, a.mergeVisible, a.flatten, "-",
        a.layerUp, a.layerDown, "-",
        a.aiMask, a.extractLayers, a.addMask, a.applyMask, a.removeMask,
        { label: "More mask", items: [a.invertMask, a.extractMask, a.maskToSelection] },
      ],
    },
    { label: "Select", items: [a.selectAll, a.selectPixels, a.selectSubject, a.deselect, a.invertSelection, a.selectionToMask, "-", a.saveSelection, a.restoreSelection] },
    {
      label: "Adjustment",
      items: [
        ...adjustments("Auto adjust, Auto pop, Auto B&W"), "-",
        ...adjustments("Brightness and contrast, Temperature and tint, Hue and saturation, Vibrance, Mimic HDR, Color balance, Color lookup, Monochrome"), "-",
        ...adjustments("Highlights and shadows, Exposure"), "-",
        ...adjustments("Curves, Levels"), "-",
        ...adjustments("Threshold, Threshold Alpha, Posterize, Desaturate, Invert, Solarize"),
      ],
    },
    {
      label: "Filter",
      items: [
        ...from(filter)("Effect library"), "-",
        {
          label: "Details",
          items: filters("Sharpen, Unsharp mask, Clarity, Blur, Gaussian blur, Motion blur, Radial blur, Zoom blur, Smooth, Grain, Add noise, Remove noise, Reduce color noise"),
        }, "-",
        { label: "Glitches", items: filters("Fringe, RGB Split, Scanlines, Interference, Slice") },
        { label: "Creative", items: filters("Wave, Reflect, Fish Eye, Kaleidoscope, Polar Coordinates") }, "-",
        ...filters("Vignette, Bloom, Glamour, Dehaze"), "-",
        ...filters("Inner glow, Outer glow, Outline, Drop shadow, Bevel"), "-",
        ...filters("Find edges, Pixelate, Mosaic, Halftone"),
      ],
    },
    {
      label: "View",
      items: [
        a.floatingPanels, a.restorePanels, "-",
        a.quicklinks, a.navigatorPanel, a.layersPanel, a.historyPanel, "-",
        a.zoomIn, a.zoomOut, "-",
        a.fit, a.fillScreen, "-",
        a.actual, a.zoom200, a.zoom300, "-",
        a.nextTab, a.previousTab, "-",
        a.preview, a.fullScreen, a.theme,
      ],
    },
    { label: "Help", items: help },
  ];
}
