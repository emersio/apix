import { invoke } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import { readFile, writeFile } from "@tauri-apps/plugin-fs";
import { addLayer } from "./commands";
import { compositeLayers, flatten } from "./compose";
import { context, createCanvas, createDoc, newLayer } from "./doc";
import { withProgress } from "./ai";
import type { Editor, Tab } from "./editor";
import { parseCube } from "./ops/curves";
import { prefs } from "./prefs";
import { openProject, pngBytes, saveBytes, scaledCopy, type SaveFormat } from "./project";
import { urlDialog } from "./ui/fileDialogs";
import { saveDialog, unsavedDialog } from "./ui/saveDialog";
import { largeImageDialog } from "./ui/sizeDialogs";
import { MAX_SIDE } from "./ui/sizeMath";

const OPEN_EXTENSIONS = ["png", "jpg", "jpeg", "webp", "gif", "bmp", "avif"];
const FORMAT_NAMES: Record<SaveFormat, string> = { jpg: "JPEG", png: "PNG", webp: "WebP", pdf: "PDF", ora: "OpenRaster" };

function fileName(path: string) {
  return path.split(/[\\/]/).pop() ?? path;
}

function baseName(path: string) {
  return fileName(path).replace(/\.[^.]+$/, "") || "Untitled";
}

export function isProject(file: File) {
  return /\.ora$/i.test(file.name);
}

async function decode(blob: Blob) {
  const bitmap = await createImageBitmap(blob);
  const canvas = createCanvas(bitmap.width, bitmap.height);
  context(canvas).drawImage(bitmap, 0, 0);
  bitmap.close();
  const side = Math.max(canvas.width, canvas.height);
  if (side <= MAX_SIDE || !prefs().askResize || (await largeImageDialog(canvas.width, canvas.height)) !== "fit") return canvas;
  return scaledCopy(canvas, MAX_SIDE);
}

export function newDocument(editor: Editor, name: string, width: number, height: number, fill: string | null) {
  const canvas = createCanvas(width, height);
  if (fill) {
    const ctx = context(canvas);
    ctx.fillStyle = fill;
    ctx.fillRect(0, 0, width, height);
  }
  const layer = newLayer("Background", canvas);
  editor.load(createDoc(name, width, height, layer), "New");
}

export async function importBlob(editor: Editor, blob: Blob, name: string, into: Tab | null) {
  const canvas = await decode(blob);
  if (!into) {
    const background = newLayer("Background", canvas);
    background.locked = true;
    editor.load(createDoc(name, canvas.width, canvas.height, background), "Open");
    return;
  }
  const doc = into.doc;
  const layer = newLayer(name, canvas, Math.round((doc.width - canvas.width) / 2), Math.round((doc.height - canvas.height) / 2));
  const above = doc.layers.findIndex((l) => l.id === doc.activeId) + 1;
  if (editor.deliver(into, addLayer("Add image", doc, layer, above)) && into !== editor.active) editor.notify(`Added to ${doc.name}`);
}

export async function pickImageCanvas() {
  const path = await open({ multiple: false, directory: false, filters: [{ name: "Images", extensions: OPEN_EXTENSIONS }] });
  if (!path) return null;
  return decode(new Blob([await readFile(path)]));
}

export async function openImage(editor: Editor, asLayer: boolean) {
  if (asLayer) {
    const into = editor.active;
    const path = await open({ multiple: false, directory: false, filters: [{ name: "Images", extensions: OPEN_EXTENSIONS }] });
    if (!path) return false;
    await importBlob(editor, new Blob([await readFile(path)]), baseName(path), into);
    return true;
  }
  const paths = await open({ multiple: true, directory: false, filters: [{ name: "Images", extensions: [...OPEN_EXTENSIONS, "ora"] }] });
  if (paths) await openEach(editor, paths, (path) => path, readFile);
  return paths !== null;
}

export async function openFiles(editor: Editor, files: Iterable<File>) {
  const wanted = [...files].filter((f) => isProject(f) || f.type.startsWith("image/"));
  await openEach(editor, wanted, (f) => f.name, async (f) => new Uint8Array(await f.arrayBuffer()));
}

async function openEach<T>(editor: Editor, items: T[], path: (item: T) => string, bytes: (item: T) => Promise<Uint8Array<ArrayBuffer>>) {
  const failed: string[] = [];
  for (const item of items) {
    try {
      await openBytes(editor, path(item), await bytes(item));
    } catch {
      failed.push(fileName(path(item)));
    }
  }
  if (failed.length) editor.notify(`Could not open ${failed.join(", ")}.`);
}

export async function openWaitingFiles(editor: Editor) {
  await openEach(editor, await invoke<string[]>("opened_files"), (path) => path, readFile);
}

async function openBytes(editor: Editor, path: string, bytes: Uint8Array<ArrayBuffer>) {
  if (path.toLowerCase().endsWith(".ora")) editor.load(await openProject(bytes, baseName(path)), "Open");
  else await importBlob(editor, new Blob([bytes]), baseName(path), null);
}

export async function pickCube() {
  const path = await open({ multiple: false, directory: false, filters: [{ name: "3D LUT", extensions: ["cube"] }] });
  if (!path) return null;
  const text = new TextDecoder().decode(await readFile(path));
  return { name: baseName(path), lut: parseCube(text) };
}

export async function saveDocument(editor: Editor, format?: SaveFormat) {
  const tab = editor.active;
  if (!tab) return false;
  const doc = tab.doc;
  const choice = await saveDialog(doc, format);
  if (!choice) return false;
  const path = await save({ defaultPath: `${choice.name}.${choice.format}`, filters: [{ name: FORMAT_NAMES[choice.format], extensions: [choice.format] }] });
  if (!path) return false;
  const at = await withProgress("Saving…", async () => {
    const at = tab.history.current;
    await writeFile(path, await saveBytes(doc, choice));
    return at;
  });
  doc.name = baseName(path);
  if (choice.format === "ora") editor.markSaved(tab, at);
  editor.tabsChanged();
  editor.notify(`Saved ${path}`);
  return true;
}

async function exportPng(editor: Editor, canvas: HTMLCanvasElement, name: string) {
  const path = await save({ defaultPath: `${name}.png`, filters: [{ name: "PNG", extensions: ["png"] }] });
  if (!path) return;
  await writeFile(path, await pngBytes(canvas));
  editor.notify(`Exported ${path}`);
}

export async function quickExportImage(editor: Editor) {
  const doc = editor.doc;
  if (doc) await exportPng(editor, flatten(doc, null), doc.name);
}

export async function quickExportLayer(editor: Editor) {
  const layer = editor.layer;
  const flat = layer && compositeLayers([layer]);
  if (flat) await exportPng(editor, flat.canvas, layer.name);
}

export async function confirmClose(editor: Editor, tabs: Tab[]) {
  if (editor.active && tabs.includes(editor.active)) editor.settle();
  for (const tab of tabs) {
    if (!editor.isDirty(tab)) continue;
    if (!editor.activate(tab)) return false;
    const answer = await unsavedDialog(tab.doc.name);
    if (answer === "cancel") return false;
    if (answer === "discard") continue;
    const written = await saveDocument(editor, "ora");
    if (editor.isDirty(tab)) {
      if (written) editor.notify("Only an OpenRaster project save keeps the layers; the changes still count as unsaved.");
      return false;
    }
  }
  return true;
}

export async function closeTabs(editor: Editor, tabs: Tab[]) {
  if (!(await confirmClose(editor, tabs))) return false;
  for (const tab of tabs) editor.closeTab(tab);
  return true;
}

export async function openUrl(editor: Editor, asLayer: boolean) {
  const into = asLayer ? editor.active : null;
  const url = await urlDialog();
  if (!url) return;
  editor.notify(`Loading ${url}`);
  const bytes = new Uint8Array(await invoke<ArrayBuffer>("fetch_url", { url }));
  const path = new URL(url).pathname;
  let name = path;
  try {
    name = decodeURIComponent(path);
  } catch {}
  await importBlob(editor, new Blob([bytes]), baseName(name), into);
}

export async function printImage(editor: Editor) {
  const doc = editor.doc;
  if (!doc) return;
  const url = URL.createObjectURL(new Blob([(await pngBytes(flatten(doc, null))) as BlobPart], { type: "image/png" }));
  const img = document.createElement("img");
  img.src = url;
  await img.decode();
  const sheet = document.createElement("div");
  sheet.id = "print-sheet";
  sheet.append(img);
  document.body.append(sheet);
  const cleanup = () => {
    sheet.remove();
    URL.revokeObjectURL(url);
  };
  window.addEventListener("afterprint", cleanup, { once: true });
  window.print();
}
