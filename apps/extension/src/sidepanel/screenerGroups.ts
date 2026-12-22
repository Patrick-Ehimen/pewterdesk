import type { Market } from "@pewterdesk/core";
import { marketRank } from "../lib/coins";
import type { Quote } from "../lib/quotes";

// The side panel Screener's narrowing chips and its breadth card (design/
// extension 07a), after the app's Screener: tabs by settlement asset,
// Trending, New, Pre-market (Bybit's pre-market perpetuals), the venue's
// Innovation Zone and its TradFi categories.
// Arithmetic over the venue's market list and summaries; nothing new read.

export type Group =
  | "all"
  | "usdt"
  | "usdc"
  | "trending"
  | "new"
  | "preMarket"
  | "innovation"
  | "stock"
  | "etf"
  | "commodity"
  | "forex";

export const GROUPS: readonly Group[] = [
  "all",
  "usdt",
  "usdc",
  "trending",
  "new",
  "preMarket",
  "innovation",
  "stock",
  "etf",
  "commodity",
  "forex",
];

/** The busiest this many, by a day's volume. */
export const TRENDING = 30;
/** Listed within this long counts as new. */
export const NEW_MS = 30 * 86_400_000;

export const isNew = (m: Market, now: number) =>
  m.listedAt !== undefined && m.listedAt > 0 && now - m.listedAt < NEW_MS;

/** TradFi groups take every market; the rest keep to crypto. */
export const isTradfi = (g: Group) =>
  g === "stock" || g === "etf" || g === "commodity" || g === "forex";

/**
 * One market a coin (its main one, `marketRank`), except on the settlement
 * tabs, which keep that asset's own markets.
 */
export function marketsIn(
  group: Group,
  markets: readonly Market[],
  quotes: ReadonlyMap<string, Quote>,
  now: number,
): Market[] {
  if (group === "usdt" || group === "usdc") {
    const asset = group.toUpperCase();
    return markets.filter((m) => m.quote.toUpperCase() === asset);
  }
  const main = new Map<string, Market>();
  for (const m of markets) {
    const coin = quotes.get(m.id)?.coin ?? m.base;
    const had = main.get(coin);
    if (!had || marketRank(m) < marketRank(had)) main.set(coin, m);
  }
  const list = [...main.values()];
  switch (group) {
    case "all":
      return list;
    case "trending":
      return list
        .sort((a, b) => (quotes.get(b.id)?.volume ?? 0) - (quotes.get(a.id)?.volume ?? 0))
        .slice(0, TRENDING);
    case "new":
      return list.filter((m) => isNew(m, now));
    case "preMarket":
      return list.filter((m) => m.preMarket);
    default:
      return list.filter((m) => m.category === group);
  }
}

/** The groups worth a chip on this venue: those with a market in them, and settlement tabs only where there's a choice. */
export function groupsOn(markets: readonly Market[], now: number): Group[] {
  const quotes = new Set(markets.map((m) => m.quote.toUpperCase()));
  const categories = new Set(markets.map((m) => m.category));
  return GROUPS.filter((g) => {
    if (g === "all" || g === "trending") return true;
    if (g === "usdt" || g === "usdc") return quotes.size > 1 && quotes.has(g.toUpperCase());
    if (g === "new") return markets.some((m) => isNew(m, now));
    if (g === "preMarket") return markets.some((m) => m.preMarket);
    return categories.has(g);
  });
}

export interface Breadth {
  total: number;
  up: number;
  flat: number;
  down: number;
  /** The mean funding rate, as an hour's, so 1h and 8h venues add up. */
  avgFunding: number;
  top?: Quote;
}

/** Inside this either way, a day's move counts as flat. */
export const FLAT = 0.0025;

export function breadthOf(quotes: readonly Quote[], minVolume = 1_000_000): Breadth {
  let up = 0;
  let flat = 0;
  let down = 0;
  let funding = 0;
  let paid = 0;
  let top: Quote | undefined;
  for (const q of quotes) {
    if (!Number.isFinite(q.change)) continue;
    if (q.change > FLAT) up++;
    else if (q.change < -FLAT) down++;
    else flat++;
    if (q.fundingIntervalSecs > 0 && Number.isFinite(q.funding)) {
      funding += q.funding * (3600 / q.fundingIntervalSecs);
      paid++;
    }
    if (q.volume >= minVolume && (!top || Math.abs(q.change) > Math.abs(top.change))) top = q;
  }
  return {
    total: up + flat + down,
    up,
    flat,
    down,
    avgFunding: paid > 0 ? funding / paid : Number.NaN,
    top,
  };
}
