import { describe, expect, it } from "vitest";
import { depthOf, intervalOf, meanRate, withTotals } from "./marketMath";

const lv = (price: number, size: number) => ({ price: String(price), size: String(size) });

describe("withTotals", () => {
  it("runs the total out from the best price, in coin units", () => {
    const got = withTotals([lv(100, 1), lv(99, 2), lv(98, 3)], 2, 1000);
    expect(got.map((l) => l.total)).toEqual([1000, 3000]);
    expect(got[0]?.price).toBe(0.1);
  });
});

describe("depthOf", () => {
  it("keeps the book within the reach of the mid", () => {
    const d = depthOf([lv(99.9, 1), lv(98, 5)], [lv(100.1, 2), lv(102, 5)], 1, 0.01);
    expect(d?.mid).toBe(100);
    expect(d?.bids).toHaveLength(1);
    expect(d?.asks).toHaveLength(1);
  });

  it("reaches only as far as a short book does", () => {
    const d = depthOf([lv(99.9, 1), lv(99.8, 1)], [lv(100.1, 1)], 1, 0.01);
    expect(d?.reach).toBeCloseTo(0.002);
  });

  it("is undefined for an empty side", () => {
    expect(depthOf([], [lv(1, 1)])).toBeUndefined();
  });
});

describe("funding", () => {
  const at = (h: number, rate: number) => ({
    market: "X",
    rate: String(rate),
    time: h * 3_600_000,
  });
  it("reads the interval from the gaps", () => {
    expect(intervalOf([at(0, 0), at(8, 0), at(16, 0), at(23, 0)], 3600)).toBe(8 * 3600);
    expect(intervalOf([at(0, 0)], 3600)).toBe(3600);
  });
  it("averages the rate", () => {
    expect(meanRate([at(0, 0.001), at(1, 0.003)])).toBeCloseTo(0.002);
    expect(meanRate([])).toBeNaN();
  });
});
