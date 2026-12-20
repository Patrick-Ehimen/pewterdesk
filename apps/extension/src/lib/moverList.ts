import type { Market } from "@pewterdesk/core";
import type { Quote } from "./quotes";

// The Movers tab's list (design/extension 02a): a venue's day from its
// summaries, as gainers, losers, the most extreme funding or the busiest, in
// a scope (crypto coins, everything, or markets listed in the last 30 days),
// one row a coin. A volume floor keeps thin markets out.

export type MoverSort = "gainers" | "losers" | "funding" | "volume";
export type MoverScope = "crypto" | "all" | "new";

/** Thinner markets than this are left out (new listings excepted). */
export const MIN_VOLUME = 1_000_000;
/** How recent a listing counts as new, as the desktop's screener has it. */
export const NEW_DAYS = 30;
const DAY_MS = 86_400_000;
const MAX_ROWS = 30;

/** A crypto coin, as the desktop's `isCryptoMarket`: not a stock, ETF, commodity, forex, or a builder's market. */
export function isCrypto(m: Pick<Market, "listedBy" | "category">): boolean {
  return !m.listedBy && (!m.category || m.category === "innovation");
}

export function isNew(m: Pick<Market, "listedAt">, now: number): boolean {
  return m.listedAt !== undefined && now - m.listedAt < NEW_DAYS * DAY_MS;
}

/** Whether the venue says when its markets were listed (Hyperliquid and Aster don't). */
export const hasListingDates = (markets: readonly Market[]) =>
  markets.some((m) => m.listedAt !== undefined);

/** A funding rate as an hour's, so venues with 1h and 8h intervals compare. */
export const hourly = (q: Pick<Quote, "funding" | "fundingIntervalSecs">) =>
  q.funding * (3600 / (q.fundingIntervalSecs || 3600));

export interface MoverRow {
  quote: Quote;
  /** Its figure against the list's largest, 0 to 1, for the bar. */
  share: number;
}

export function moverRows(
  quotes: Iterable<Quote>,
  markets: readonly Market[],
  sort: MoverSort,
  scope: MoverScope,
  now: number,
): MoverRow[] {
  const byId = new Map(markets.map((m) => [m.id, m]));
  const kept = [...quotes].filter((q) => {
    const m = byId.get(q.market);
    if (!m || !(q.price > 0)) return false;
    if (scope === "crypto" && !isCrypto(m)) return false;
    if (scope === "new") return isNew(m, now);
    return q.volume >= MIN_VOLUME;
  });
  const figure = (q: Quote) =>
    sort === "volume" ? q.volume : sort === "funding" ? Math.abs(hourly(q)) : Math.abs(q.change);
  const rows =
    sort === "gainers"
      ? kept.filter((q) => q.change > 0).sort((a, b) => b.change - a.change)
      : sort === "losers"
        ? kept.filter((q) => q.change < 0).sort((a, b) => a.change - b.change)
        : kept.filter((q) => Number.isFinite(figure(q))).sort((a, b) => figure(b) - figure(a));
  const top = rows.slice(0, MAX_ROWS);
  const max = Math.max(0, ...top.map(figure));
  return top.map((quote) => ({ quote, share: max > 0 ? figure(quote) / max : 0 }));
}
