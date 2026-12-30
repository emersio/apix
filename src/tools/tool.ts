import type { Layer } from "../doc";

export interface ToolEvent {
  x: number;
  y: number;
  sx: number;
  sy: number;
  alt: boolean;
  shift: boolean;
  ctrl?: boolean;
  pressure?: number;
}

export interface Tool {
  id: string;
  label: string;
  key: string;
  icon: string;
  cursor: string;
  down?(e: ToolEvent): void;
  move?(e: ToolEvent): void;
  up?(e: ToolEvent): void;
  cursorAt?(e: ToolEvent): string;
  overlay?(ctx: CanvasRenderingContext2D): void;
  options?(): HTMLElement;
  optionsKey?(): string;
  activate?(): void;
  deactivate?(): void;
  reset?(): void;
  addCentered?(): void;
  edit?(layer: Layer): void;
  hover?(e: ToolEvent): void;
  keydown?(e: KeyboardEvent): boolean;
}
