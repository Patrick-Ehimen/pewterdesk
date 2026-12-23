import { describe, expect, it } from "vitest";
import { hourlyCells } from "./useFundingHeatmap";

const H = 3_600_000;
// 12 cells, the first starting at hour 100.
const start = 100 * H;
const now = start + 11 * H + 20 * 60_000;

describe("hourlyCells", () => {
  it("spreads an 8-hour venue's payments over every hour they cover", () => {
    const payments = [
      { time: 96 * H + 50, rate: "0.0008" }, // settles hours 88-95
      { time: 104 * H + 50, rate: "-0.0016" }, // settles hours 96-103
    ];
    const cells = hourlyCells(payments, 8, start, now, 0.0024);
    expect(cells.slice(0, 4)).toEqual([-0.0002, -0.0002, -0.0002, -0.0002]);
    // Hours 104 to now: the interval still running, at the current rate.
    expect(cells.slice(4)).toEqual(Array(8).fill(0.0003));
  });

  it("keeps Hyperliquid's hourly payments one per hour", () => {
    const payments = Array.from({ length: 12 }, (_, i) => ({
      time: (101 + i) * H + 10,
      rate: String((i + 1) / 1e6),
    }));
    const cells = hourlyCells(payments, 1, start, now);
    expect(cells[0]).toBeCloseTo(1e-6);
    expect(cells[10]).toBeCloseTo(11e-6);
    expect(cells.every((c) => c !== undefined)).toBe(true);
  });

  it("leaves hours with no record empty", () => {
    expect(hourlyCells([], 8, start, now, 0.001).every((c) => c === undefined)).toBe(true);
  });
});
