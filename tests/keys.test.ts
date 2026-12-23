import { expect, test } from "vitest";
import { keyLabel } from "../src/keys";

test("shortcuts read as Mac keys on a Mac and unchanged elsewhere", () => {
  const keys = ["Ctrl+Z", "Ctrl+Shift+Z", "Ctrl+Alt+I", "Ctrl+-", "Ctrl+Tab", "Ctrl+Shift+Tab", "Shift+F5", "Tab"];
  expect(keys.map((k) => keyLabel(k, true))).toEqual(["⌘Z", "⇧⌘Z", "⌥⌘I", "⌘-", "⌃Tab", "⌃⇧Tab", "⇧F5", "Tab"]);
  expect(keys.map((k) => keyLabel(k, false))).toEqual(keys);
});
