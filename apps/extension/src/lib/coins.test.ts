import type { Market } from "@pewterdesk/core";
import { describe, expect, it } from "vitest";
import { cashtags, coinOf, marketForCoin } from "./coins";

const market = (base: string, quote = "USDT", listedBy?: string): Market =>
  ({
    venue: "bybit",
    id: `${base}${quote}`,
    symbol: `${base}-${quote}`,
    base,
    quote,
    listedBy,
  }) as Market;

describe("coinOf", () => {
  // The desktop's cases (apps/desktop/src/lib/multiVenue.ts).
  it("names the coin and how many of it a unit is", () => {
    expect(coinOf("BTC")).toEqual({ coin: "BTC", units: 1 });
    expect(coinOf("kPEPE")).toEqual({ coin: "PEPE", units: 1000 });
    expect(coinOf("1000PEPE")).toEqual({ coin: "PEPE", units: 1000 });
    expect(coinOf("1000000MOG")).toEqual({ coin: "MOG", units: 1_000_000 });
    expect(coinOf("10000SATS")).toEqual({ coin: "SATS", units: 10_000 });
    expect(coinOf("eth")).toEqual({ coin: "ETH", units: 1 });
    expect(coinOf("1INCH")).toEqual({ coin: "1INCH", units: 1 });
  });
});

describe("marketForCoin", () => {
  it("prefers the venue's own, dollar-quoted, single-coin market", () => {
    const markets = [market("PEPE", "USDT", "xyz"), market("1000PEPE"), market("PEPE", "EUR")];
    expect(marketForCoin(markets, "pepe")?.id).toBe("1000PEPEUSDT");
    expect(marketForCoin(markets, "BTC")).toBeUndefined();
  });

  it("takes USDT's market over USDC's, whichever the venue lists first", () => {
    const markets = [market("BTC", "USDC"), market("BTC", "USDT")];
    expect(marketForCoin(markets, "BTC")?.id).toBe("BTCUSDT");
  });
});

describe("cashtags", () => {
  it("finds tags, not prices or words", () => {
    const text = "$HYPE funding up, $BTC flat, paid $100 for a$SOL and $$ETH. ($sui)";
    expect(cashtags(text).map((c) => c.coin)).toEqual(["HYPE", "BTC", "SUI"]);
  });

  it("says where each one is", () => {
    const [tag] = cashtags("watch $ENA now");
    expect(tag).toEqual({ index: 6, length: 4, coin: "ENA" });
  });
});
