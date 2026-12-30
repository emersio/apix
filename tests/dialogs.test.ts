import { afterEach, describe, expect, it, vi } from "vitest";
import { wholePlan } from "../src/aiGeometry";
import { prefs, setPref } from "../src/prefs";
import { canvasSizeOf } from "../src/ui/sizeMath";

afterEach(() => vi.unstubAllGlobals());

describe("canvas size", () => {
  it("adds to the current size when relative, and never goes below one pixel", () => {
    expect(canvasSizeOf(640, 480, 20, -30, true)).toEqual({ width: 660, height: 450 });
    expect(canvasSizeOf(640, 480, -900, 0, true)).toEqual({ width: 1, height: 480 });
    expect(canvasSizeOf(640, 480, 20, 30, false)).toEqual({ width: 20, height: 30 });
  });
});

describe("whole-image prompt", () => {
  it("sends a frame that holds the whole image at a size the service accepts", () => {
    for (const [w, h] of [[640, 480], [3000, 500], [400, 2000], [1024, 1024]]) {
      const { rect, size } = wholePlan(w, h);
      expect(rect.x <= 0 && rect.y <= 0 && rect.x + rect.w >= w && rect.y + rect.h >= h).toBe(true);
      expect(Math.abs(rect.w / rect.h - size.w / size.h)).toBeLessThan(0.01);
    }
  });

  it("says when the result will be softer than the image", () => {
    expect(wholePlan(640, 480).softer).toBe(false);
    expect(wholePlan(4000, 3000).softer).toBe(true);
  });
});

describe("preferences", () => {
  const store = (initial: Record<string, string> = {}) => {
    const kept = { ...initial };
    vi.stubGlobal("localStorage", { getItem: (k: string) => kept[k] ?? null, setItem: (k: string, v: string) => (kept[k] = v) });
    return kept;
  };

  it("starts with guides, snapping and wheel zoom on", () => {
    store();
    expect(prefs()).toEqual({ guides: true, snap: true, smooth: true, askResize: true, wheel: "zoom" });
  });

  it("keeps a change and ignores damaged or unknown values", () => {
    const kept = store();
    setPref("snap", false);
    setPref("wheel", "move");
    expect(prefs()).toMatchObject({ snap: false, wheel: "move", guides: true });
    kept["apix.prefs"] = '{"wheel":"spin","snap":"no"}';
    expect(prefs()).toMatchObject({ wheel: "zoom", snap: true });
    kept["apix.prefs"] = "{oops";
    expect(prefs().guides).toBe(true);
  });
});
