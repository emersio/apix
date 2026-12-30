import { invoke } from "@tauri-apps/api/core";
import license from "../../LICENSE?raw";
import exception from "../../LICENSE-EXCEPTION.txt?raw";
import { button, el } from "./controls";
import { openFrame } from "./dialogFrame";

export function licenseDialog(reportError: (err: unknown) => void) {
  const text = el("pre", { tabIndex: 0 }, `${exception.trimEnd()}\n\n\n${license.trimEnd()}`);
  const notices = () => void invoke("open_notices").catch(reportError);
  openFrame({ title: "License", cls: "license-dialog", body: [text], footer: (close) => [button("Third-Party Notices", notices), button("Close", () => close(null), "primary")] });
}
