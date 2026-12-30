import {
  clearKey,
  downloadModel,
  keyState,
  megabytes,
  modelsStatus,
  providerSettings,
  removeModel,
  saveProviderSettings,
  setKey,
  type KeyState,
  type ModelStatus,
} from "../ai";
import { prefs, setPref, type Prefs } from "../prefs";
import { button, checkbox, el, icon } from "./controls";
import { openFrame } from "./dialogFrame";
import { icons } from "./icons";
import { ACCENTS, SHADES, theme } from "./theme";

function themeSection() {
  const pick = (kind: "shade" | "accent", id: string, label: string, color?: string) => {
    const b = el("button", { type: "button", class: `${kind}-choice`, title: label, ariaLabel: label }, ...(color ? [] : [label]));
    if (color) b.style.background = color;
    else b.dataset.shade = id;
    b.addEventListener("click", () => {
      theme.set({ [kind]: id });
      sync();
    });
    return { b, active: () => theme[kind] === id };
  };
  const accents = ACCENTS.map((a) => pick("accent", a.id, a.label, a.swatch ?? a.color));
  const shades = SHADES.map((s) => pick("shade", s.id, s.label));
  const sync = () => {
    for (const { b, active } of [...accents, ...shades]) {
      b.classList.toggle("active", active());
      b.ariaPressed = String(active());
    }
  };
  sync();
  const reset = button("Reset theme", () => {
    theme.reset();
    sync();
  });
  return [
    el("div", { class: "accent-grid" }, ...accents.map((x) => x.b)),
    el("div", { class: "shade-row" }, ...shades.map((x) => x.b)),
    el("div", { class: "row" }, reset),
  ];
}

function editorSection() {
  const flag = (label: string, key: "guides" | "snap" | "smooth" | "askResize") => checkbox(label, () => prefs()[key], (on) => setPref(key, on));
  const wheel = el("select", { ariaLabel: "Use scroll wheel to" });
  for (const [value, label] of [["zoom", "Zoom"], ["move", "Move"], ["none", "None"]]) wheel.append(el("option", { value }, label));
  wheel.value = prefs().wheel;
  wheel.addEventListener("change", () => setPref("wheel", wheel.value as Prefs["wheel"]));
  return [
    flag("Ask to resize very large images", "askResize"),
    flag("Show guides", "guides"),
    flag("Snap to guides", "snap"),
    flag("Smooth scaling", "smooth"),
    el("label", { class: "field" }, el("span", { class: "field-label" }, "Use scroll wheel to"), wheel),
  ];
}

export type PrefsTab = "editor" | "theme" | "ai";

export async function preferencesDialog(tab: PrefsTab = "editor", note = "") {
  const settings = providerSettings();
  const baseUrl = el("input", { type: "url", value: settings.baseUrl, placeholder: "https://api.example.com/v1" });
  const model = el("input", { type: "text", value: settings.model, placeholder: "model id" });
  const key = el("input", { type: "password", placeholder: "paste a key to replace", autocomplete: "off" });
  const keyLabel = el("span", { class: "unit" });
  const status = el("p", { class: "dialog-text" });
  const keyLabels: Record<KeyState, string> = {
    saved: "Key saved",
    session: "Key kept until Apix quits",
    none: "No key",
  };
  const showKeyState = (state: KeyState) => (keyLabel.textContent = keyLabels[state]);
  const refreshKeyState = async () => showKeyState(await keyState());
  const report = (err: unknown) => (status.textContent = err instanceof Error ? err.message : String(err));

  const saveKey = button("Save key", async () => {
    try {
      showKeyState(await setKey(key.value));
      key.value = "";
    } catch (err) {
      report(err);
    }
  });
  const clear = button("Clear key", async () => {
    try {
      await clearKey();
      showKeyState("none");
    } catch (err) {
      report(err);
    }
  });

  const modelRows = el("div", { class: "model-rows" });
  const renderModels = async () => {
    const list = await modelsStatus();
    modelRows.replaceChildren(...list.map(modelRow));
  };
  const modelRow = (m: ModelStatus) => {
    const state = el("span", { class: "unit" }, m.present ? "Downloaded" : megabytes(m.size));
    const bar = el("progress", { max: 1, value: 0, hidden: true });
    const action = button(m.present ? "Remove" : "Download", async () => {
      action.disabled = true;
      try {
        if (m.present) await removeModel(m.id);
        else {
          bar.hidden = false;
          await downloadModel(m.id, (f) => (bar.value = f));
        }
        await renderModels();
      } catch (err) {
        report(err);
        action.disabled = false;
        bar.hidden = true;
      }
    });
    return el("div", { class: "model-row" }, el("span", { class: "field-label" }, m.name), state, bar, action);
  };

  const field = (label: string, input: HTMLElement) => el("label", { class: "field" }, el("span", { class: "field-label" }, label), input);
  const sections: Record<PrefsTab, [label: string, svg: string, content: () => HTMLElement[]]> = {
    editor: ["Editor", icons.pen, editorSection],
    theme: ["Theme", icons.fill, themeSection],
    ai: ["AI", icons.sparkle, () => [
      ...(note ? [el("p", { class: "dialog-text note" }, note)] : []),
      el("h3", {}, "AI provider"),
      el("p", { class: "dialog-text" }, "Generative fill, generative expand and the AI prompt use an OpenAI-compatible image-edit endpoint (/images/edits) with your own key. The key is kept on this computer, protected by your system's credential store."),
      field("Base URL", baseUrl),
      field("Model", model),
      field("API key", key),
      el("div", { class: "row" }, keyLabel, saveKey, clear),
      el("h3", {}, "On-device models"),
      el("p", { class: "dialog-text" }, "Subject selection, AI masks, extract layers and super scale run on this computer. Models are downloaded from huggingface.co only when you choose. The high-quality subject model is used instead of the standard one when present."),
      modelRows,
      status,
    ]],
  };
  const page = el("div", { class: "prefs-page op-controls" });
  const tabs = (Object.keys(sections) as PrefsTab[]).map((id) => {
    const [label, svg] = sections[id];
    const b = el("button", { type: "button", class: "prefs-tab" }, icon(svg), label);
    b.addEventListener("click", () => show(id));
    return { id, b };
  });
  const show = (id: PrefsTab) => {
    for (const t of tabs) t.b.classList.toggle("active", t.id === id);
    page.replaceChildren(...sections[id][2]());
  };
  show(tab);
  const { result } = openFrame<null>({
    title: "Preferences",
    cls: "prefs-dialog",
    body: [el("div", { class: "prefs-body" }, el("nav", { class: "prefs-tabs" }, ...tabs.map((t) => t.b)), page)],
    onClose: () => saveProviderSettings({ baseUrl: baseUrl.value, model: model.value }),
  });
  await Promise.all([refreshKeyState(), renderModels()]).catch(report);
  await result;
}
