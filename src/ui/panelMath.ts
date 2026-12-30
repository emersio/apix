import { icons } from "./icons";

const PREVIEW_W = 142;
const PREVIEW_H = 106;

export function previewSize(width: number, height: number) {
  const scale = Math.min(PREVIEW_W / width, PREVIEW_H / height);
  return { w: Math.max(1, Math.round(width * scale)), h: Math.max(1, Math.round(height * scale)) };
}

const STEP_ICONS: [RegExp, string][] = [
  [/select|wand/i, icons.marquee],
  [/mask/i, icons.cutout],
  [/^(move|resize|rotate|transform|distort|rotate layer|flip layer)$/i, icons.move],
  [/link layers/i, icons.link],
  [/layer|merge|flatten|paste|blend|add image/i, icons.layers],
  [/text|font|bold|italic|underline|caps|letter|line height/i, icons.text],
  [/frame|fit/i, icons.frame],
  [/shape|curve|corner|star|line|outline|shadow/i, icons.shape],
  [/crop|canvas|image|scale|expand|rotate|flip|trim/i, icons.crop],
];

export function stepIcon(label: string, tools: Record<string, string>, adjustments: string[], filters: string[]) {
  if (adjustments.includes(label)) return icons.toning;
  if (filters.includes(label)) return icons.wand;
  if (tools[label]) return tools[label];
  const known = STEP_ICONS.find(([pattern]) => pattern.test(label));
  if (known) return known[1];
  const tool = Object.keys(tools).find((name) => name.split(" ")[0] === label.split(" ")[0]);
  return tool ? tools[tool] : icons.document;
}
