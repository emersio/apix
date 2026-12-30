export const isMac = /Mac/.test(navigator.platform);

export const altKey = isMac ? "Option" : "Alt";

export function keyLabel(keys: string, mac = isMac) {
  if (!mac) return keys;
  const parts = keys.split("+");
  const key = parts.pop()!;
  const control = parts.includes("Ctrl");
  return [control && key === "Tab" && "⌃", parts.includes("Alt") && "⌥", parts.includes("Shift") && "⇧", control && key !== "Tab" && "⌘", key].filter(Boolean).join("");
}

export function chooseAction<T extends { keys?: string[]; native?: boolean; enabled: () => boolean }>(actions: T[], keys: string): T | undefined {
  const matching = actions.filter((a) => !a.native && a.keys?.includes(keys));
  return matching.find((a) => a.enabled()) ?? matching[0];
}

export function sizeAfterKey(key: string, size: number): number | null {
  const fine = size < 10 ? 1 : size < 50 ? 5 : 10;
  const change = ({ ",": -10, ".": 10, "[": -fine, "]": fine } as Record<string, number>)[key];
  return change === undefined ? null : Math.min(1000, Math.max(1, size + change));
}

export function softnessAfterKey(code: string, shift: boolean, softness: number): number | null {
  const change = shift ? ({ Comma: 10, Period: -10 } as Record<string, number>)[code] : undefined;
  return change === undefined ? null : Math.min(100, Math.max(0, softness + change));
}
