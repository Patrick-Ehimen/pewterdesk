import type { BookLevel, FundingRate } from "@pewterdesk/core";
import { num } from "../lib/format";

// The side panel's market arithmetic (design/extension 06): the book's
// running totals, its depth near the mid, and a funding history's average.
// Plain functions of what the venue sent; display only.

export interface Level {
  price: number;
  size: number;
  /** The size from the best price out to this one. */
  total: number;
}

/** The first `count` levels of one side, best first, with running totals, in coin units. */
export function withTotals(levels: readonly BookLevel[], count: number, units = 1): Level[] {
  let total = 0;
  return levels.slice(0, count).map((l) => {
    const size = num(l.size) * units;
    total += size;
    return { price: num(l.price) / units, size, total };
  });
}

export interface Depth {
  mid: number;
  /** How far either side of the mid the chart reaches, as a fraction (0.01 is 1%). */
  reach: number;
  /** Best first, each with its running total, inside the reach. */
  bids: Level[];
  asks: Level[];
}

/**
 * The book within `maxReach` of the mid, cumulated: the depth chart. Where
 * the venue sends fewer levels than reach that far, the chart reaches only as
 * far as the book does.
 */
export function depthOf(
  bids: readonly BookLevel[],
  asks: readonly BookLevel[],
  units = 1,
  maxReach = 0.01,
): Depth | undefined {
  const b = withTotals(bids, bids.length, units);
  const a = withTotals(asks, asks.length, units);
  const bestBid = b[0]?.price ?? 0;
  const bestAsk = a[0]?.price ?? 0;
  if (!(bestBid > 0 && bestAsk > 0)) return undefined;
  const mid = (bestBid + bestAsk) / 2;
  const lo = mid * (1 - maxReach);
  const hi = mid * (1 + maxReach);
  const inBids = b.filter((l) => l.price >= lo);
  const inAsks = a.filter((l) => l.price <= hi);
  const far = Math.max(
    (mid - (inBids.at(-1)?.price ?? mid)) / mid,
    ((inAsks.at(-1)?.price ?? mid) - mid) / mid,
  );
  return { mid, reach: Math.min(maxReach, far > 0 ? far : maxReach), bids: inBids, asks: inAsks };
}

/**
 * How often a venue pays funding, in seconds, from the gaps between its
 * payments (the most common one); `fallback` with fewer than two.
 */
export function intervalOf(rates: readonly FundingRate[], fallback: number): number {
  const gaps = new Map<number, number>();
  const sorted = [...rates].sort((a, b) => a.time - b.time);
  sorted.forEach((r, i) => {
    const before = sorted[i - 1];
    if (!before) return;
    const gap = Math.round((r.time - before.time) / 60_000) * 60;
    if (gap > 0) gaps.set(gap, (gaps.get(gap) ?? 0) + 1);
  });
  let best = fallback;
  let seen = 0;
  for (const [gap, n] of gaps) {
    if (n > seen) {
      best = gap;
      seen = n;
    }
  }
  return best;
}

/** The mean rate per interval over `rates`, or NaN with none. */
export function meanRate(rates: readonly FundingRate[]): number {
  if (rates.length === 0) return Number.NaN;
  return rates.reduce((s, r) => s + num(r.rate), 0) / rates.length;
}
