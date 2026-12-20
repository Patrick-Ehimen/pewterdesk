import { describe, expect, it } from "vitest";
import type { Quote } from "../lib/quotes";
import { extremes, fundingRows } from "./fundingRows";

const q = (coin: string, funding: number, fundingIntervalSecs = 3600, volume = 5e6): Quote => ({
  venue: "hyperliquid",
  market: coin,
  symbol: coin,
  coin,
  price: 1,
  change: 0,
  funding,
  fundingIntervalSecs,
  volume,
  oi: 1,
});

describe("fundingRows", () => {
  it("compares venues' intervals as yearly rates, widest spread first", () => {
    const rows = fundingRows(
      ["hyperliquid", "bybit"],
      new Map([
        [
          "hyperliquid",
          new Map([
            ["BTC", q("BTC", 0.0000125)],
            ["ETH", q("ETH", 0.00005)],
            ["HYPE", q("HYPE", 0.0001)],
          ]),
        ],
        // An 8-hour 0.01% is an hourly 0.00125%: the same yearly rate.
        [
          "bybit",
          new Map([
            ["BTC", q("BTC", 0.0001, 28_800)],
            ["ETH", q("ETH", -0.0001, 28_800)],
          ]),
        ],
      ]),
    );
    expect(rows.map((r) => r.coin)).toEqual(["ETH", "BTC"]);
    expect(rows[1]?.spread).toBeCloseTo(0, 10);
    expect(rows[0]?.high).toBeCloseTo(0.438, 3);
  });

  it("leaves out a venue's thin market", () => {
    const rows = fundingRows(
      ["hyperliquid", "aster"],
      new Map([
        [
          "hyperliquid",
          new Map([
            ["BTW", q("BTW", -0.01, 3600, 40_000)],
            ["SOL", q("SOL", 0.0001)],
          ]),
        ],
        [
          "aster",
          new Map([
            ["BTW", q("BTW", -0.001)],
            ["SOL", q("SOL", 0.0002)],
          ]),
        ],
      ]),
    );
    expect(rows.map((r) => r.coin)).toEqual(["SOL"]);
  });
});

describe("extremes", () => {
  const q = (coin: string, funding: number, volume = 5e6): Quote => ({
    venue: "hyperliquid",
    market: coin,
    symbol: coin,
    coin,
    price: 1,
    change: 0,
    funding,
    fundingIntervalSecs: 3600,
    volume,
    oi: 0,
  });
  const list = [q("A", 0.0001), q("B", 0.0003), q("C", -0.0002), q("D", 0.01, 10), q("E", -0.0005)];
  it("puts the most paid first, either way, past the volume floor", () => {
    expect(extremes(list, "longs").map((x) => x.coin)).toEqual(["B", "A"]);
    expect(extremes(list, "shorts").map((x) => x.coin)).toEqual(["E", "C"]);
  });
});
