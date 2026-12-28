import type { Candle, Market, VenueId } from "@pewterdesk/core";
import type { BigOrder, BigSpan, FlowMinute } from "@pewterdesk/ui";
import { MINUTE_MS } from "@pewterdesk/ui";
import { coinOf, marketForCoin } from "./multiVenue";

// Past days' big trades: which venue's trades a chart's market is filled
// from, which days and minutes are wanted, and turning another venue's
// orders into the market's own units. No storage and no requests: those are
// `bigStore.ts` and `hooks/useBigHistory.ts`.

export const DAY_MS = 24 * 60 * MINUTE_MS;

/** Venues that publish a file of each day's trades (`trade_archive.rs`). */
const FILE_VENUES: ReadonlySet<VenueId> = new Set<VenueId>(["binance", "bybit"]);
/** Venues whose past trades can be asked for by time: for the hours no file has yet. */
const PAGE_VENUES: ReadonlySet<VenueId> = new Set<VenueId>(["binance", "aster"]);

/** Bytes downloaded without asking, each time the history is loaded. */
export const FREE_BYTES = 50 * 1024 * 1024;
/** Minutes a day read for the hours no file has yet: the busiest, where the big orders are. */
export const SCAN_A_DAY = 60;
/** Between looks at what's missing. */
export const LOOK_EVERY_MS = 30 * MINUTE_MS;

/** A market the past orders are read from. */
export interface BigSource {
  venue: VenueId;
  market: string;
  /** Its units to one of the chart's market: 1000 where it's 1000PEPE to a plain PEPE. */
  units: number;
  /** Not the chart's own market. */
  elsewhere: boolean;
}

/**
 * Where a market's past days come from (`files`) and its latest hours
 * (`pages`): itself where its venue has them, else Binance's market for the
 * same coin. `binance` is Binance's markets; empty where it isn't needed.
 */
export function bigSources(
  venue: VenueId,
  market: Pick<Market, "id" | "base">,
  binance: readonly Market[],
): { files?: BigSource; pages?: BigSource } {
  const own: BigSource = { venue, market: market.id, units: 1, elsewhere: false };
  const { coin, units } = coinOf(market.base);
  const there =
    FILE_VENUES.has(venue) && PAGE_VENUES.has(venue)
      ? undefined
      : marketForCoin(binance, coin, "USDT");
  const other: BigSource | undefined = there && {
    venue: "binance",
    market: there.id,
    units: coinOf(there.base).units / units,
    elsewhere: true,
  };
  return {
    files: FILE_VENUES.has(venue) ? own : other,
    pages: PAGE_VENUES.has(venue) ? own : other,
  };
}

/** Whether a market's history needs Binance's list of markets. */
export const needsBinance = (venue: VenueId) => !(FILE_VENUES.has(venue) && PAGE_VENUES.has(venue));

/** A source's orders in the chart's market's own units and prices, named where they're another venue's. */
export function fromSource(
  orders: readonly BigOrder[],
  source: BigSource,
  label: string,
): readonly BigOrder[] {
  if (!source.elsewhere) return orders;
  return orders.map((o) => ({
    ...o,
    price: o.price / source.units,
    size: o.size * source.units,
    venue: label,
  }));
}

const dayOf = (time: number) => new Date(time).toISOString().slice(0, 10);

/** The last `days` whole UTC days before `now`, newest first, as `YYYY-MM-DD`. */
export function pastDates(now: number, days: number): string[] {
  const today = Math.floor(now / DAY_MS) * DAY_MS;
  return Array.from({ length: days }, (_, i) => dayOf(today - (i + 1) * DAY_MS));
}

/** What's kept of one market's day. */
export interface BigDay {
  /** `YYYY-MM-DD`, UTC. */
  date: string;
  orders: BigOrder[];
  /** From the day's own file; else only `minutes` were read. */
  whole: boolean;
  /** The starts of the minutes read. */
  minutes: number[];
}

/** The days no file covers yet, today first: today, and yesterday until its file is up. */
export function openDates(now: number, days: ReadonlyMap<string, BigDay>): string[] {
  const yesterday = dayOf(now - DAY_MS);
  return [dayOf(now), ...(days.get(yesterday)?.whole ? [] : [yesterday])];
}

/** The part of `date` that's over by `end`, in minutes. */
export function minutesOver(date: string, end: number): number {
  const start = Date.parse(date);
  return Math.max(0, Math.floor((Math.min(end, start + DAY_MS) - start) / MINUTE_MS));
}

/**
 * The minutes worth reading of one day's `candles` (one a minute): its
 * busiest, `SCAN_A_DAY` for a whole day and fewer for part of one, busiest
 * first, without those already read (`done`) or recorded.
 */
export function busiestMinutes(
  candles: readonly Candle[],
  end: number,
  done: ReadonlySet<number>,
  recorded: ReadonlySet<number>,
): number[] {
  const over = candles.filter((c) => c.openTime + MINUTE_MS <= end && Number(c.volume) > 0);
  const wanted = Math.ceil((SCAN_A_DAY * over.length) / 1440);
  return over
    .sort((a, b) => Number(b.volume) - Number(a.volume))
    .slice(0, wanted)
    .map((c) => c.openTime)
    .filter((m) => !done.has(m) && !recorded.has(m));
}

/** The minutes recorded whole, with their big orders. */
export function recordedMinutes(minutes: readonly FlowMinute[]): Set<number> {
  const out = new Set<number>();
  for (const m of minutes) if (m.complete && m.big) out.add(m.start);
  return out;
}

/** A kept day as the chart measures it. */
export const daySpan = (day: BigDay, source: BigSource, label: string, now: number): BigSpan => ({
  orders: fromSource(day.orders, source, label),
  minutes: day.whole ? 1440 : minutesOver(day.date, now),
});
