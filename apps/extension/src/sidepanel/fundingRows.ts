import type { VenueId } from "@pewterdesk/core";
import { apr } from "../lib/format";
import type { Quote } from "../lib/quotes";

export interface FundingRow {
  coin: string;
  /** Annualised, as fractions, by venue. */
  rates: Map<VenueId, number>;
  /** Each venue's quote, for its interval and open interest. */
  quotes: Map<VenueId, Quote>;
  high: number;
  low: number;
  spread: number;
}

/**
 * Coins on two or more of `venues`, widest spread between venues first. A
 * venue's market trading under `minVolume` a day is left out: a thin market's
 * rate swings to thousands of percent a year and would lead the list.
 */
export function fundingRows(
  venues: readonly VenueId[],
  byVenue: ReadonlyMap<VenueId, ReadonlyMap<string, Quote>>,
  minVolume = 1_000_000,
): FundingRow[] {
  const rates = new Map<string, Map<VenueId, number>>();
  const kept = new Map<string, Map<VenueId, Quote>>();
  for (const venue of venues) {
    for (const [coin, q] of byVenue.get(venue) ?? []) {
      const rate = apr(q.funding, q.fundingIntervalSecs);
      if (!Number.isFinite(rate) || !(q.volume >= minVolume)) continue;
      const row = rates.get(coin) ?? new Map<VenueId, number>();
      row.set(venue, rate);
      rates.set(coin, row);
      kept.set(coin, (kept.get(coin) ?? new Map()).set(venue, q));
    }
  }
  const rows: FundingRow[] = [];
  for (const [coin, row] of rates) {
    if (row.size < 2) continue;
    const values = [...row.values()];
    const high = Math.max(...values);
    const low = Math.min(...values);
    rows.push({
      coin,
      rates: row,
      quotes: kept.get(coin) ?? new Map(),
      high,
      low,
      spread: high - low,
    });
  }
  return rows.sort((a, b) => b.spread - a.spread);
}

/** A venue's coins whose funding pays one way the most, as APR: positive (longs pay) or negative (shorts pay). */
export function extremes(
  quotes: Iterable<Quote>,
  side: "longs" | "shorts",
  count = 5,
  minVolume = 1_000_000,
): Quote[] {
  const sign = side === "longs" ? 1 : -1;
  return [...quotes]
    .filter((q) => q.volume >= minVolume && sign * apr(q.funding, q.fundingIntervalSecs) > 0)
    .sort(
      (a, b) =>
        sign * (apr(b.funding, b.fundingIntervalSecs) - apr(a.funding, a.fundingIntervalSecs)),
    )
    .slice(0, count);
}
