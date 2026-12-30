import type { Trade } from "@pewterdesk/core";
import type { BookSample, FlowMinute, FlowTrade } from "@pewterdesk/ui";
import { flowMinute, largestOrders, MINUTE_MS, tallyMinutes, tallyOrders } from "@pewterdesk/ui";

// The order flow recorder's arithmetic: what's kept of a market's book and
// trades, how old samples are thinned, which minutes of trades are missing,
// and paging a venue's past trades into whole minutes. No storage, no
// subscriptions (those are `flowStore.ts` and `hooks/useFlowRecorder.ts`).

/** How long a recording's trades are kept. */
export const RECORD_KEEP_MS = 6 * 60 * 60_000;
/**
 * How long its book is: no venue serves a past one, so what isn't kept is
 * gone. A market recorded all week comes to some 30 MB.
 */
export const BOOK_KEEP_MS = 7 * 24 * 60 * 60_000;
/** Book samples newer than this stay one a second; older ones are thinned. */
export const RECORD_FULL_MS = 60 * 60_000;
/** How far apart samples past an hour are kept, and past `RECORD_KEEP_MS`. */
export const RECORD_THIN_MS = 10_000;
export const RECORD_SPARSE_MS = 60_000;

/** The slot a sample of `time` falls in at `now`, one kept to each; none within the last hour. */
export function thinSlot(time: number, now: number): string | undefined {
  if (time >= now - RECORD_FULL_MS) return undefined;
  const step = time >= now - RECORD_KEEP_MS ? RECORD_THIN_MS : RECORD_SPARSE_MS;
  return `${step}:${Math.floor(time / step)}`;
}
/** The book's levels kept per side in a recorded sample. */
export const RECORD_LEVELS = 100;
/** Starred markets recorded beside the market on screen. */
export const STARRED_RECORDED = 4;

/** How far back the footprint fills from a venue's own trade history. */
export const BACKFILL_MS = 2 * 60 * 60_000;
/** The window one run fetches at a time, newest first. */
export const BACKFILL_WINDOW_MS = 5 * MINUTE_MS;
/** Pages one run may ask for (Binance weighs each at 20, of 2,400 a minute). */
export const BACKFILL_PAGES = 40;
/** A full page from `trades_between`: there are more after it. */
export const TRADE_PAGE = 1000;

/** Venues whose past trades can be read by time. */
export const BACKFILL_VENUES: ReadonlySet<string> = new Set(["binance", "aster"]);

/** `samples` (oldest first) as kept at `now`: none past the keep, and one to each `thinSlot`. */
export function thinSamples(samples: readonly BookSample[], now: number): BookSample[] {
  const oldest = now - BOOK_KEEP_MS;
  const out: BookSample[] = [];
  let last: string | undefined;
  for (const s of samples) {
    if (s.time < oldest) continue;
    const slot = thinSlot(s.time, now);
    if (slot !== undefined && slot === last) continue;
    last = slot;
    out.push(s);
  }
  return out;
}

/**
 * The windows of minutes between `from` and `to` that aren't whole in
 * `complete` (minute starts), `BACKFILL_WINDOW_MS` at most each, newest
 * first: so the candles nearest now fill first.
 */
export function missingWindows(
  complete: ReadonlySet<number>,
  from: number,
  to: number,
): Array<[number, number]> {
  const first = Math.ceil(from / MINUTE_MS) * MINUTE_MS;
  const out: Array<[number, number]> = [];
  let end: number | undefined;
  let start = 0;
  const close = () => {
    if (end !== undefined) out.push([start, end]);
    end = undefined;
  };
  for (let m = Math.floor(to / MINUTE_MS) * MINUTE_MS - MINUTE_MS; m >= first; m -= MINUTE_MS) {
    if (complete.has(m)) {
      close();
      continue;
    }
    if (end === undefined) end = m + MINUTE_MS;
    else if (end - m > BACKFILL_WINDOW_MS) {
      close();
      end = m + MINUTE_MS;
    }
    start = m;
  }
  close();
  return out;
}

/** A venue trade as the footprint counts it; undefined if it can't be. */
export function flowTrade(t: Trade): FlowTrade | undefined {
  const price = Number(t.price);
  const size = Number(t.size);
  if (!(price > 0) || !(size > 0)) return undefined;
  return { id: t.id, time: t.time, price, size, side: t.side };
}

/**
 * Every trade in `[start, end)` read a page at a time through `page`, made
 * into whole minutes; undefined if `budget` runs out first (a part-read
 * window is no use: its minutes wouldn't be whole). `budget.pages` counts
 * down as pages are asked for.
 */
export async function fetchMinutes(
  page: (start: number, end: number) => Promise<Trade[]>,
  start: number,
  end: number,
  budget: { pages: number },
): Promise<FlowMinute[] | undefined> {
  const seen = new Set<string>();
  const trades: FlowTrade[] = [];
  let from = start;
  for (;;) {
    if (budget.pages <= 0) return undefined;
    budget.pages--;
    const got = await page(from, end - 1);
    let last = from;
    for (const t of got) {
      last = Math.max(last, t.time);
      if (seen.has(t.id) || t.time < start || t.time >= end) continue;
      seen.add(t.id);
      const ft = flowTrade(t);
      if (ft) trades.push(ft);
    }
    if (got.length < TRADE_PAGE) break;
    // The next page from the last one's time (the ids above drop repeats),
    // a millisecond on if a whole page shared it.
    from = last > from ? last : from + 1;
    if (from >= end) break;
  }
  const tally = tallyMinutes(trades);
  const orders = tallyOrders(trades);
  const out: FlowMinute[] = [];
  for (let m = start; m < end; m += MINUTE_MS) {
    out.push(flowMinute(m, tally.get(m) ?? new Map(), true, largestOrders(orders.get(m))));
  }
  return out;
}
