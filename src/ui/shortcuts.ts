import { entriesOf, type Action, type Menu } from "../actions";
import { keyLabel } from "../keys";
import type { Tool } from "../tools/tool";
import { button, el } from "./controls";
import { openFrame } from "./dialogFrame";

const OTHER: [string, string][] = [
  ["Pan", "Space"],
  ["Brush size down / up by 10", ",  ."],
  ["Brush size down / up", "[  ]"],
  ["Brush softness up / down", "Shift+,  Shift+."],
  ["Swap colors", "X"],
  ["Move the layer by 1 px (Arrange)", "Arrow keys"],
  ["Move the layer by 10 px (Arrange)", "Shift+Arrow keys"],
  ["Add to the selection", "Hold Shift"],
  ["Subtract from the selection", "Hold Ctrl or Alt"],
  ["Keep where selections overlap", "Hold Shift+Alt"],
];

export function shortcutsDialog(menus: Menu[], tools: Tool[], unlisted: Action[]) {
  const keysOf = (a: Action) => a.keys!.map((k) => keyLabel(k)).join("  /  ");
  const section = (title: string, rows: [string, string][]) =>
    rows.length === 0
      ? []
      : [el("section", {}, el("h3", {}, title), el("dl", { class: "shortcut-list" }, ...rows.flatMap(([label, keys]) => [el("dt", {}, label), el("dd", {}, keys)])))];
  const toolRows = tools.filter((t) => t.key).map((t): [string, string] => [t.label, t.key.toUpperCase()]);
  const menuSections = menus.flatMap((m) =>
    section(m.label, entriesOf(m).flatMap((a): [string, string][] => (a.keys ? [[a.label, keysOf(a)]] : []))),
  );
  const others = [...unlisted.map((a): [string, string] => [a.label, keysOf(a)]), ...OTHER];
  openFrame({
    title: "Keyboard shortcuts",
    cls: "shortcuts-dialog",
    body: [el("div", { class: "shortcut-sections" }, ...section("Tools", toolRows), ...menuSections, ...section("Other", others))],
    footer: (close) => [button("Close", () => close(null), "primary")],
  });
}
