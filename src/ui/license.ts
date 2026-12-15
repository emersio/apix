import { invoke } from "@tauri-apps/api/core";
import license from "../../LICENSE?raw";
import exception from "../../LICENSE-EXCEPTION.txt?raw";
import { button, el } from "./controls";

export function licenseDialog(reportError: (err: unknown) => void) {
  const text = el("pre", { tabIndex: 0 }, `${exception.trimEnd()}\n\n\n${license.trimEnd()}`);
  const dialog = el("dialog", { class: "license-dialog" });
  const close = () => {
    dialog.close();
    dialog.remove();
  };
  const notices = () => void invoke("open_notices").catch(reportError);
  dialog.append(
    el("h2", {}, "License"),
    text,
    el("div", { class: "row end" }, button("Third-Party Notices", notices), button("Close", close, "primary")),
  );
  dialog.addEventListener("cancel", (e) => {
    e.preventDefault();
    close();
  });
  document.body.append(dialog);
  dialog.showModal();
}
