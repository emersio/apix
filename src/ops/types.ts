import type { GradientStop } from "../gradient";
import type { Img } from "./img";

export type Point = [number, number];
export type CurveSet = { rgb: Point[]; r: Point[]; g: Point[]; b: Point[] };
export interface Lut3D {
  size: number;
  data: Float32Array;
}

export type Channel = "rgb" | "r" | "g" | "b";
export interface ChannelLevels {
  inBlack: number;
  gamma: number;
  inWhite: number;
  outBlack: number;
  outWhite: number;
}
export type LevelsSet = Record<Channel, ChannelLevels>;

export type Param = { key: string; label: string; show?: (p: Params) => boolean } & (
  | { kind: "range"; min: number; max: number; value: number; step?: number; unit?: string; track?: string }
  | { kind: "select"; options: [string, string][]; value: string; sets?: Record<string, Params> }
  | { kind: "choice"; options: [value: string, label: string, color?: string][]; value: string }
  | { kind: "switch"; value: boolean }
  | { kind: "color"; value: string }
  | { kind: "gradient"; value: GradientStop[] }
  | { kind: "curves" }
  | { kind: "levels" }
  | { kind: "lut" }
  | { kind: "effects"; value: string }
);

export type Params = Record<string, any>;

export interface Op {
  id: string;
  label: string;
  keys?: string[];
  params: Param[];
  run(img: Img, p: Params): Img;
}

export const range = (key: string, label: string, min: number, max: number, value: number, unit = "", step = 1): Param => ({
  kind: "range",
  key,
  label,
  min,
  max,
  value,
  unit,
  step,
});

export const select = (key: string, label: string, options: [string, string][], value = options[0][0]): Param => ({
  kind: "select",
  key,
  label,
  options,
  value,
});

export const color = (key: string, label: string, value: string): Param => ({ kind: "color", key, label, value });

export const choice = (key: string, label: string, options: [string, string, string?][], value = options[0][0]): Param => ({ kind: "choice", key, label, options, value });

export const toggle = (key: string, label: string, value = false): Param => ({ kind: "switch", key, label, value });

export const when = (show: (p: Params) => boolean, ...params: Param[]): Param[] => params.map((p) => ({ ...p, show }));

export function identityLevels(): LevelsSet {
  const flat = (): ChannelLevels => ({ inBlack: 0, gamma: 1, inWhite: 255, outBlack: 0, outWhite: 255 });
  return { rgb: flat(), r: flat(), g: flat(), b: flat() };
}

export function identityCurves(): CurveSet {
  const line = (): Point[] => [[0, 0], [255, 255]];
  return { rgb: line(), r: line(), g: line(), b: line() };
}

export function defaults(params: Param[]): Params {
  const p: Params = {};
  for (const param of params) {
    if (param.kind === "curves") p[param.key] = identityCurves();
    else if (param.kind === "levels") p[param.key] = identityLevels();
    else if (param.kind === "lut") p[param.key] = null;
    else p[param.key] = param.value;
  }
  return p;
}
