import type { Doc } from "../doc";
import { outputCanvas, saveBytes, scaledCopy, type SaveChoice, type SaveFormat } from "../project";
import { context } from "../doc";
import { button, checkbox, el, icon, slider } from "./controls";
import { cancelButton, openFrame } from "./dialogFrame";
import { icons } from "./icons";

const FORMATS: [SaveFormat, string, string, string][] = [
  ["jpg", "JPG", "Small files for photos and sharing", icons.photo],
  ["png", "PNG", "Lossless, with transparency; for graphics and icons", icons.shape],
  ["webp", "WebP", "Small files, with transparency", icons.browser],
  ["pdf", "PDF", "One page, for printing and documents", icons.document],
  ["ora", "OpenRaster", "Layered project; reopens in Apix, Krita and GIMP", icons.layers],
];

const QUALITY_PRESETS: [string, number][] = [
  ["Low", 50],
  ["Med", 70],
  ["High", 90],
];

const PREVIEW = 300;

function formatSize(bytes: number) {
  return bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function saveDialog(doc: Doc, format: SaveFormat = "png"): Promise<SaveChoice | null> {
  const c: SaveChoice = { name: doc.name, format, quality: 90, transparent: true, width: doc.width, height: doc.height };

  const preview = el("canvas", { class: "save-preview" });
  const info = el("p", { class: "save-info" });
  const ext = el("span", { class: "save-ext" });
  const nameInput = el("input", { type: "text", value: c.name });
  nameInput.addEventListener("input", () => (c.name = nameInput.value.trim()));
  const cards = el("div", { class: "save-formats" });

  let pending = 0;
  let generation = 0;
  const refresh = () => {
    ext.textContent = `.${c.format}`;
    const shown = scaledCopy(outputCanvas(doc, c), PREVIEW);
    preview.width = shown.width;
    preview.height = shown.height;
    preview.getContext("2d")!.drawImage(shown, 0, 0);
    const dims = c.format === "pdf" || c.format === "ora" ? `${doc.width} × ${doc.height} px` : `${c.width} × ${c.height} px`;
    info.textContent = `Format: ${c.format}\n${dims}`;
    window.clearTimeout(pending);
    if (c.format === "ora") return;
    const run = ++generation;
    pending = window.setTimeout(async () => {
      const size = await saveBytes(doc, c).then((bytes) => formatSize(bytes.length), () => "size unavailable");
      if (run === generation) info.textContent = `Format: ${c.format}, size: ${size}\n${dims}`;
    }, 250);
  };

  const sizeFields = () => {
    const w = el("input", { type: "number", min: "1", max: "16000", value: String(c.width), class: "num" });
    const h = el("input", { type: "number", min: "1", max: "16000", value: String(c.height), class: "num" });
    const link = (from: HTMLInputElement, to: HTMLInputElement, ratio: number, set: (a: number, b: number) => void) =>
      from.addEventListener("input", () => {
        const v = Math.round(+from.value);
        if (!(v >= 1 && v <= 16000)) return;
        const other = Math.max(1, Math.round(v * ratio));
        to.value = String(other);
        set(v, other);
        refresh();
      });
    link(w, h, doc.height / doc.width, (a, b) => ((c.width = a), (c.height = b)));
    link(h, w, doc.width / doc.height, (a, b) => ((c.height = a), (c.width = b)));
    const field = (label: string, input: HTMLInputElement) => el("label", { class: "field" }, el("span", { class: "field-label" }, label), input);
    return [field("Width", w), field("Height", h)];
  };

  const qualityFields = () => {
    const presets = QUALITY_PRESETS.map(([label, value]) => {
      const b = button(label, () => {
        c.quality = value;
        q.sync();
        mark();
        refresh();
      }, "seg");
      return b;
    });
    const mark = () => presets.forEach((b, i) => b.classList.toggle("active", QUALITY_PRESETS[i][1] === c.quality));
    const q = slider("Quality", 1, 100, () => c.quality, (v) => {
      c.quality = v;
      mark();
    }, "%", 1, refresh);
    mark();
    return [q.el, el("div", { class: "segmented" }, ...presets)];
  };

  const options = (): HTMLElement[] => {
    const transparent = checkbox("Transparent", () => c.transparent, (v) => ((c.transparent = v), refresh()));
    if (c.format === "jpg") return [...qualityFields(), ...sizeFields()];
    if (c.format === "webp") return [...qualityFields(), transparent, ...sizeFields()];
    if (c.format === "png") return [transparent, ...sizeFields()];
    return [];
  };

  const sample = scaledCopy(outputCanvas(doc, { ...c, transparent: true, format: "png" }), PREVIEW);
  const seen = context(sample).getImageData(0, 0, sample.width, sample.height).data;
  const recommended: SaveFormat = seen.some((v, i) => i % 4 === 3 && v < 250) ? "png" : "jpg";

  const renderCards = () => {
    cards.replaceChildren(
      ...FORMATS.map(([format, label, text, svg]) => {
        const active = format === c.format;
        const card = el("button", { type: "button", class: "save-format" }, icon(svg), el("span", { class: "save-label" }, el("strong", {}, label), el("span", {}, text)));
        if (format === recommended) card.append(el("span", { class: "save-badge" }, "Recommended"));
        card.addEventListener("click", () => {
          if (active) return;
          c.format = format;
          renderCards();
          refresh();
        });
        const settings = active ? options() : [];
        return el("div", { class: active ? "save-card active" : "save-card" }, card, ...(settings.length ? [el("div", { class: "op-controls save-options" }, ...settings)] : []));
      }),
    );
  };

  renderCards();
  const { result } = openFrame<SaveChoice>({
    title: "Save",
    cls: "save-dialog",
    body: [
      el(
        "div",
        { class: "save-body" },
        el("div", { class: "save-side" }, preview, info),
        el("div", { class: "save-main" }, el("label", { class: "field stacked" }, el("span", { class: "field-label" }, "Name"), el("span", { class: "save-name" }, nameInput, ext)), cards),
      ),
    ],
    footer: (close) => [cancelButton(close), button("Save", () => close({ ...c, name: c.name || "Untitled" }), "primary")],
    onClose: () => {
      window.clearTimeout(pending);
      generation++;
    },
  });
  refresh();
  return result;
}

export async function unsavedDialog(name: string): Promise<"save" | "discard" | "cancel"> {
  const answer = await openFrame<"save" | "discard">({
    title: "Unsaved changes",
    body: [el("p", { class: "dialog-text" }, `${name} has changes that are not saved as a project.`)],
    footer: (close) => [cancelButton(close), button("Don't save", () => close("discard")), button("Save…", () => close("save"), "primary")],
  }).result;
  return answer ?? "cancel";
}
