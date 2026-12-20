import type { Market } from "@pewterdesk/core";
import { describe, expect, it } from "vitest";
import { hasListingDates, moverRows } from "./moverList";
import type { Quote } from "./quotes";

const NOW = Date.UTC(2026, 11, 20);
const market = (id: string, extra: Partial<Market> = {}) =>
  ({ id, venue: "bybit", base: id, quote: "USDT", symbol: id, ...extra }) as Market;
const quote = (id: string, change: number, volume = 5e6, funding = 0.0001): Quote => ({
  venue: "bybit",
  market: id,
  symbol: id,
  coin: id,
  price: 1,
  change,
  funding,
  fundingIntervalSecs: 28_800,
  volume,
  oi: 0,
});

const markets = [
  market("PNUT", { listedAt: NOW - 3 * 86_400_000 }),
  market("BTC", { listedAt: NOW - 900 * 86_400_000 }),
  market("NVDA", { category: "stock" }),
  market("THIN"),
];
const quotes = [
  quote("PNUT", 0.31, 2e8, 0.0005),
  quote("BTC", 0.02, 9e9),
  quote("NVDA", -0.04, 3e7),
  quote("THIN", 0.9, 10_000),
];

describe("movers", () => {
  it("ranks gainers and losers above the volume floor", () => {
    expect(moverRows(quotes, markets, "gainers", "all", NOW).map((r) => r.quote.coin)).toEqual([
      "PNUT",
      "BTC",
    ]);
    expect(moverRows(quotes, markets, "losers", "all", NOW).map((r) => r.quote.coin)).toEqual([
      "NVDA",
    ]);
  });

  it("keeps stocks out of Crypto, and only recent listings in New", () => {
    expect(moverRows(quotes, markets, "losers", "crypto", NOW)).toEqual([]);
    expect(moverRows(quotes, markets, "volume", "new", NOW).map((r) => r.quote.coin)).toEqual([
      "PNUT",
    ]);
    expect(hasListingDates(markets)).toBe(true);
    expect(hasListingDates([market("X")])).toBe(false);
  });

  it("sorts by funding and volume, with bars against the largest", () => {
    const f = moverRows(quotes, markets, "funding", "all", NOW);
    expect(f[0]?.quote.coin).toBe("PNUT");
    expect(f[0]?.share).toBe(1);
    const v = moverRows(quotes, markets, "volume", "all", NOW);
    expect(v.map((r) => r.quote.coin)).toEqual(["BTC", "PNUT", "NVDA"]);
    expect(v[1]?.share).toBeCloseTo(2e8 / 9e9);
  });
});
