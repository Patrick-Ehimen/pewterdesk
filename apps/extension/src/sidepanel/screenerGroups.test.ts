import type { Market } from "@pewterdesk/core";
import { describe, expect, it } from "vitest";
import type { Quote } from "../lib/quotes";
import { breadthOf, groupsOn, marketsIn } from "./screenerGroups";

const NOW = Date.UTC(2026, 11, 20);

const market = (id: string, base: string, quote: string, extra: Partial<Market> = {}): Market =>
  ({ venue: "bybit", id, symbol: id, base, quote, maxLeverage: 50, ...extra }) as Market;

const quote = (m: Market, change: number, volume = 5e6, funding = 0.0001): Quote => ({
  venue: m.venue,
  market: m.id,
  symbol: m.symbol,
  coin: m.base,
  price: 1,
  change,
  funding,
  fundingIntervalSecs: 8 * 3600,
  volume,
  oi: 0,
});

const btcT = market("BTCUSDT", "BTC", "USDT");
const btcC = market("BTCPERP", "BTC", "USDC");
const fresh = market("NEWUSDT", "NEW", "USDT", { listedAt: NOW - 86_400_000 });
const tsla = market("TSLAUSDT", "TSLA", "USDT", { category: "stock" });
const openai = market("OPENAIUSDT", "OPENAI", "USDT", { category: "stock", preMarket: true });
const all = [btcT, btcC, fresh, tsla];
const quotes = new Map(all.map((m) => [m.id, quote(m, 0.01)] as const));

describe("marketsIn", () => {
  it("keeps one market a coin, the USDT one first", () => {
    const got = marketsIn("all", all, quotes, NOW);
    expect(got.filter((m) => m.base === "BTC").map((m) => m.id)).toEqual(["BTCUSDT"]);
  });
  it("keeps a settlement asset's own markets", () => {
    expect(marketsIn("usdc", all, quotes, NOW).map((m) => m.id)).toEqual(["BTCPERP"]);
  });
  it("finds new and categorised markets", () => {
    expect(marketsIn("new", all, quotes, NOW).map((m) => m.id)).toEqual(["NEWUSDT"]);
    expect(marketsIn("stock", all, quotes, NOW).map((m) => m.id)).toEqual(["TSLAUSDT"]);
  });
});

describe("groupsOn", () => {
  it("offers only the chips with markets in them", () => {
    expect(groupsOn(all, NOW)).toEqual(["all", "usdt", "usdc", "trending", "new", "stock"]);
    expect(groupsOn([btcT], NOW)).toEqual(["all", "trending"]);
    expect(groupsOn([btcT, openai], NOW)).toEqual(["all", "trending", "preMarket", "stock"]);
    expect(marketsIn("preMarket", [btcT, openai], quotes, NOW).map((m) => m.id)).toEqual([
      "OPENAIUSDT",
    ]);
  });
});

describe("breadthOf", () => {
  it("counts up, flat and down, and finds the top mover", () => {
    const qs = [
      quote(btcT, 0.05),
      quote(btcC, 0.001),
      quote(fresh, -0.2, 2e6),
      quote(tsla, -0.5, 10),
    ];
    const b = breadthOf(qs);
    expect([b.up, b.flat, b.down, b.total]).toEqual([1, 1, 2, 4]);
    expect(b.top?.market).toBe("NEWUSDT");
    expect(b.avgFunding).toBeCloseTo(0.0001 / 8);
  });
});
