import { afterEach, describe, expect, it, vi } from "vitest";
import { onScaleChange } from "../src/render";

afterEach(() => vi.unstubAllGlobals());

describe("display scale", () => {
  it("reports every change of scale, not only the first", () => {
    const queries: { media: string; fire: () => void }[] = [];
    const win = {
      devicePixelRatio: 1,
      matchMedia: (media: string) => ({ addEventListener: (_: string, fn: () => void) => queries.push({ media, fire: fn }) }),
    };
    vi.stubGlobal("window", win);
    const seen: number[] = [];
    onScaleChange(() => seen.push(win.devicePixelRatio));
    for (const scale of [1.5, 1]) {
      const query = queries[queries.length - 1];
      expect(query.media).toBe(`(resolution: ${win.devicePixelRatio}dppx)`);
      win.devicePixelRatio = scale;
      query.fire();
    }
    expect(seen).toEqual([1.5, 1]);
  });
});
