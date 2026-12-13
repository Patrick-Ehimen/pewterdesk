import type { Market } from "@pewterdesk/core";
import { describe, expect, it } from "vitest";
import { dayChange, INSTRUMENTS, marketFor } from "./macro";

const market = (
  venue: Market["venue"],
  id: string,
  base: string,
  extra: Partial<Market> = {},
): Market => ({
  venue,
  id,
  symbol: id,
  base,
  quote: "USDT",
  tickSize: "0.01",
  sizeStep: "0.01",
  minSize: "0.01",
  maxLeverage: 20,
  ...extra,
});
const inst = (id: string) => {
  const found = INSTRUMENTS.find((i) => i.id === id);
  if (!found) throw new Error(id);
  return found;
};

describe("marketFor", () => {
  it("finds a builder's market on Hyperliquid and a TradFi one on Bybit, never a crypto coin", () => {
    const markets = {
      hyperliquid: [
        market("hyperliquid", "xyz:GOLD", "GOLD", { listedBy: "xyz" }),
        market("hyperliquid", "xyz:SP500", "SP500", { listedBy: "xyz" }),
      ],
      bybit: [
        market("bybit", "XAUUSDT", "XAU", { category: "commodity" }),
        market("bybit", "NGUSDT", "NG"),
      ],
    };
    // Binance has none here, so Hyperliquid comes before Bybit.
    expect(marketFor(inst("gold"), markets)?.id).toBe("xyz:GOLD");
    expect(marketFor(inst("spx"), markets)?.id).toBe("xyz:SP500");
    // Bybit's "NG" is a crypto coin, not natural gas.
    expect(marketFor(inst("gas"), markets)).toBeUndefined();
  });

  it("takes the first name a venue lists it under", () => {
    const bybit = [
      market("bybit", "SPYUSDT", "SPY", { category: "etf" }),
      market("bybit", "US500USDT", "US500", { category: "etf" }),
    ];
    expect(marketFor(inst("spx"), { bybit })?.id).toBe("US500USDT");
  });
});

describe("dayChange", () => {
  it("is the mark against the day before, in percent", () => {
    const summary = { market: "X", markPrice: "110", prevDayPrice: "100" } as never;
    expect(dayChange(summary)).toBeCloseTo(10);
    expect(dayChange(undefined)).toBeUndefined();
  });
});
