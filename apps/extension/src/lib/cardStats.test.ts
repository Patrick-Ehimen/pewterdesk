import { describe, expect, it } from "vitest";
import { assets, changeOver, dailyVolatility, every, inRange, nextFunding, rsi } from "./cardStats";
import type { Quote } from "./quotes";

const q = (venue: Quote["venue"], price: number, volume: number): Quote => ({
  venue,
  market: "SUN",
  symbol: "SUN",
  coin: "SUN",
  price,
  change: 0,
  funding: 0,
  fundingIntervalSecs: 3600,
  volume,
  oi: 0,
});

describe("card stats", () => {
  it("reads changes, RSI and volatility from hourly closes", () => {
    const up = Array.from({ length: 40 }, (_, i) => 100 + i);
    expect(changeOver(up, 1)).toBeCloseTo(139 / 138 - 1);
    expect(changeOver(up, 100)).toBeUndefined();
    expect(rsi(up)).toBe(100);
    expect(rsi([1, 2, 3])).toBeUndefined();
    const zig = Array.from({ length: 60 }, (_, i) => (i % 2 ? 101 : 100));
    expect(rsi(zig)).toBeGreaterThan(40);
    expect(rsi(zig)).toBeLessThan(60);
    expect(every([1, 2, 3, 4, 5, 6, 7, 8, 9], 4)).toEqual([1, 5, 9]);
    expect(dailyVolatility(zig)).toBeGreaterThan(0);
  });

  it("counts to the next funding on the UTC clock, and places a price in its range", () => {
    const hour = 3_600_000;
    expect(nextFunding(10 * hour + 36 * 60_000, 3600)).toBe(24 * 60_000);
    expect(nextFunding(9 * hour, 28_800)).toBe(7 * hour);
    expect(inRange(38.2, 35.62, 38.9)).toBeCloseTo(0.787, 2);
  });

  it("splits a cashtag that names different assets", () => {
    const one = assets([q("bybit", 0.0218, 9e6), q("binance", 0.0219, 5e6)]);
    expect(one).toHaveLength(1);
    const two = assets([q("bybit", 0.0218, 9e6), q("hyperliquid", 4.18, 2e7)]);
    expect(two.map((g) => g[0]?.venue)).toEqual(["hyperliquid", "bybit"]);
  });
});
