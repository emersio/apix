import { pixelEdit, pixelsOf } from "../commands";
import { context, createCanvas } from "../doc";
import type { Editor } from "../editor";
import type { Img } from "../ops/img";
import { PreviewSession, type OpRunner } from "../ops/runner";
import { cropMask, isEmpty } from "../selection";
import { defaults, type Op, type Params } from "../ops/types";
import { button, checkbox, el, icon } from "./controls";
import { cancelButton, openFrame } from "./dialogFrame";
import { icons } from "./icons";
import { buildControls, type PickLut } from "./paramControls";

export async function runOp(editor: Editor, runner: OpRunner, op: Op, pickLut: PickLut) {
  const layer = editor.pixelLayer(op.label);
  if (!layer) return;
  const { width: w, height: h } = layer.canvas;
  const doc = editor.doc!;
  const mask = doc.selection ? cropMask(doc.selection.mask, doc.width, doc.height, layer.x, layer.y, w, h) : null;
  if (mask && isEmpty(mask)) {
    editor.notify("The selection does not cover the active layer.");
    return;
  }
  const before = context(layer.canvas).getImageData(0, 0, w, h);
  runner.load({ data: before.data.slice(), width: w, height: h }, mask);

  const edit = (img: Img) => pixelEdit(op.label, pixelsOf(layer), { x: 0, y: 0, w, h }, before, new ImageData(new Uint8ClampedArray(img.data), w, h));
  const commit = (img: Img) => editor.exec(edit(img));

  if (op.params.length === 0) {
    const tab = editor.active!;
    editor.notify(`${op.label}…`);
    try {
      if (editor.deliver(tab, edit(await runner.run(op.id, {})))) editor.notify("");
    } catch (err) {
      editor.notify(`Error: ${(err as Error).message}`);
    }
    return;
  }

  const params: Params = defaults(op.params);
  const preview = createCanvas(w, h);
  let ready = false;
  let showPreview = true;
  const status = el("p", { class: "dialog-text op-status" });

  const session = new PreviewSession(
    runner,
    op.id,
    (img) => {
      context(preview).putImageData(new ImageData(new Uint8ClampedArray(img.data), w, h), 0, 0);
      ready = true;
      status.textContent = session.pending ? "Working…" : "";
      editor.requestRender();
    },
    (err) => {
      status.textContent = `Error: ${err.message}`;
    },
  );

  editor.preview = {
    layerId: layer.id,
    space: "layer",
    draw: (ctx, l) => ctx.drawImage(showPreview && ready ? preview : l.canvas, 0, 0),
  };

  const update = () => {
    status.textContent = "Working…";
    session.update(params);
  };

  const built = buildControls(op.params, params, update, {
    source: { data: before.data, width: w, height: h },
    pickLut,
    onError: (message) => (status.textContent = message),
  });

  let held = false;
  const show = () => {
    showPreview = previewInput.checked && !held;
    editor.requestRender();
  };
  const previewToggle = checkbox("Preview", () => true, show);
  const previewInput = previewToggle.querySelector("input")!;
  const compare = el("button", { type: "button", class: "icon-btn compare", title: "Compare (hold)" }, icon(icons.compare));
  const hold = (on: boolean) => () => {
    held = on;
    show();
  };
  compare.addEventListener("pointerdown", (e) => compare.setPointerCapture(e.pointerId));
  compare.addEventListener("pointerdown", hold(true));
  for (const type of ["pointerup", "pointercancel", "blur"]) compare.addEventListener(type, hold(false));
  compare.addEventListener("keydown", (e) => e.key === " " && hold(true)());
  compare.addEventListener("keyup", hold(false));

  const apply = async (close: (result: null) => void) => {
    applyBtn.disabled = true;
    status.textContent = "Working…";
    const result = await session.settled();
    if (!result) {
      applyBtn.disabled = false;
      return;
    }
    if (!dialog.isConnected) return;
    commit(result);
    close(null);
  };

  const reset = button("Reset", () => {
    built.reset();
    update();
  });

  let applyBtn: HTMLButtonElement;
  const { dialog } = openFrame<null>({
    title: op.label,
    cls: `op-dialog op-${op.id}`,
    low: true,
    body: [el("div", { class: "op-controls" }, ...built.controls), status],
    lead: [compare, previewToggle, reset],
    footer: (close) => [cancelButton(close), (applyBtn = button("Apply", () => apply(close), "primary"))],
    onClose: () => {
      editor.preview = null;
      editor.requestRender();
    },
  });
  update();
}
