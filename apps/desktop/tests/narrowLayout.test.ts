import { describe, expect, it } from "vitest";
import {
  DEFAULT_PRESET,
  GRID,
  narrowLayout,
  PRESETS,
  STATS_BAR_ID,
  STATS_BAR_ROWS,
} from "../src/lib/workspace";

const preset = (name: string) => {
  const found = PRESETS.find((p) => p.name === name);
  if (!found) throw new Error(name);
  return found.layout;
};

const overlaps = (a: { x: number; y: number; w: number; h: number }, b: typeof a) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

describe("narrowLayout", () => {
  it("stacks Default: chart, book beside ticket, positions, account", () => {
    const out = narrowLayout(DEFAULT_PRESET.layout);
    expect(out.map(({ i, x, w }) => [i, x, w])).toEqual([
      [STATS_BAR_ID, 0, 24],
      ["markets:markets", 0, 24],
      ["orderBook:orderBook", 0, 12],
      ["trade:trade", 12, 12],
      ["positions:positions", 0, 24],
      ["account:account", 0, 24],
    ]);
    expect(out[0]?.h).toBe(STATS_BAR_ROWS);
  });

  it("pairs narrow panels across a wide one between them", () => {
    const ids = narrowLayout(preset("Scalping")).map(({ i, x, w }) => `${i}@${x}/${w}`);
    expect(ids).toEqual([
      `${STATS_BAR_ID}@0/24`,
      "markets:markets@0/24",
      "orderBook:orderBook@0/12",
      "account:account@12/12",
      "positions:positions@0/24",
    ]);
  });

  it("keeps every panel, inside the columns, with nothing overlapping", () => {
    for (const { layout } of PRESETS) {
      const out = narrowLayout(layout);
      expect(out.map((p) => p.i).sort()).toEqual(layout.map((p) => p.i).sort());
      for (const p of out) expect(p.x + p.w).toBeLessThanOrEqual(GRID.cols);
      for (const [n, a] of out.entries()) {
        for (const b of out.slice(n + 1)) expect(overlaps(a, b)).toBe(false);
      }
    }
  });

  it("leaves the layout it was given alone", () => {
    const layout = structuredClone(DEFAULT_PRESET.layout);
    narrowLayout(layout);
    expect(layout).toEqual(DEFAULT_PRESET.layout);
  });
});
