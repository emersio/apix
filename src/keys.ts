export const isMac = /Mac/.test(navigator.platform);

export const altKey = isMac ? "Option" : "Alt";

export function keyLabel(keys: string, mac = isMac) {
  if (!mac) return keys;
  const parts = keys.split("+");
  const key = parts.pop()!;
  const control = parts.includes("Ctrl");
  return [control && key === "Tab" && "⌃", parts.includes("Alt") && "⌥", parts.includes("Shift") && "⇧", control && key !== "Tab" && "⌘", key].filter(Boolean).join("");
}
