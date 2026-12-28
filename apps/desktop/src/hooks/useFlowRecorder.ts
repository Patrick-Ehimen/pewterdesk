import type { OrderBook, Trade, VenueId } from "@pewterdesk/core";
import {
  type BookSample,
  bookSample,
  type FlowMinute,
  flowMinute,
  largestOrders,
  MINUTE_MS,
  type MinuteTally,
  type OrderTally,
  tallyMinutes,
  tallyOrders,
} from "@pewterdesk/ui";
import { useEffect, useState } from "react";
import { venueClient } from "../api/venueClient";
import {
  BACKFILL_MS,
  BACKFILL_PAGES,
  BACKFILL_VENUES,
  BOOK_KEEP_MS,
  fetchMinutes,
  flowTrade,
  missingWindows,
  RECORD_KEEP_MS,
  RECORD_LEVELS,
  thinSamples,
} from "../lib/flowRecord";
import {
  loadMinutes,
  loadSamples,
  pruneAll,
  pruneStore,
  saveMinutes,
  saveSamples,
} from "../lib/flowStore";

// The order flow recorder: while the app runs, the market on screen and a
// few starred ones have their book sampled once a second and their trades
// added up by the minute, kept on this machine (`flowStore.ts`): the book
// for a week, the trades for six hours. So the chart's heatmap and footprint open on what was recorded
// before they were turned on, not on nothing. On Binance and Aster, whose
// past trades can be read by time, the footprint also fills the minutes
// that weren't recorded (`trades_between`), newest first. A chart drawing
// another market's trades (a CVD study, an order flow tool) has it recorded while it does.
// Public market data only: it reads no account and places nothing.

const SAMPLE_EVERY_MS = 1000;
const FLUSH_EVERY_MS = 10_000;
const PRUNE_EVERY_MS = 10 * 60_000;
/** A minute is done this long after it ends: a late trade still lands in it. */
const MINUTE_GRACE_MS = 5000;
/** Trade ids remembered, to drop the stream's repeats. */
const SEEN_KEEP_MS = 5 * 60_000;
const RESUBSCRIBE_MS = 5000;
const BACKFILL_EVERY_MS = 5 * 60_000;
/** Between a backfill's pages, to stay well inside the venue's limits. */
const PAGE_GAP_MS = 250;
/** Flushes further apart than this: the machine slept, and trades were missed. */
const ASLEEP_MS = 3 * 60_000;

const keyOf = (venue: VenueId, market: string) => `${venue}:${market}`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** What a chart draws from a recording. */
export interface RecordedFlow {
  samples: readonly BookSample[];
  minutes: readonly FlowMinute[];
}

const EMPTY: RecordedFlow = { samples: [], minutes: [] };

/**
 * Whether recordings are written to disk: only by the window that records
 * the market on screen. A popped-out chart reads what's there and keeps its
 * own in memory, so two windows never write over each other's minutes.
 */
let saves = false;

/** When the last pages of past trades were asked for, by any recording. */
let pagesAt: number[] = [];
/**
 * Waits until another page may be asked for: `BACKFILL_PAGES` a minute over
 * every recording, so a page of charts stays inside the venue's limits.
 */
export async function pageTurn() {
  for (;;) {
    await sleep(PAGE_GAP_MS);
    const now = Date.now();
    pagesAt = pagesAt.filter((at) => at > now - MINUTE_MS);
    if (pagesAt.length < BACKFILL_PAGES) {
      pagesAt.push(now);
      return;
    }
  }
}

class Recording {
  readonly key: string;
  /** Watched: the history in memory, loaded and live. */
  private samples: BookSample[] = [];
  private minutes = new Map<number, FlowMinute>();
  /** Not yet on disk. */
  private unsaved: BookSample[] = [];
  /** The minutes still being recorded live, by price. */
  private tally: MinuteTally = new Map();
  /** The same minutes' market orders, for the largest of each. */
  private orders: OrderTally = new Map();
  /** Minutes whose trades weren't all seen: the stream began, dropped or ended in them. */
  private broken = new Set<number>();
  private seen = new Map<string, number>();
  /** Trades before this aren't counted: the stream's opening snapshot reaches back. */
  private since = 0;
  private lastSample = 0;
  private lastPrune = 0;
  private lastFlush = 0;
  /**
   * The first minute not yet checked for having had no trades; unset until
   * the stream has sent something, as silence proves nothing before that.
   */
  private quietFrom?: number;
  private watchers = 0;
  private loaded = false;
  private loading?: Promise<void>;
  private changed = false;
  private backfilling = false;
  private view: RecordedFlow = EMPTY;
  private readonly listeners = new Set<() => void>();
  private stopTrades?: () => void;
  private stopBook?: () => void;
  private timer?: ReturnType<typeof setInterval>;
  private retry?: ReturnType<typeof setTimeout>;

  constructor(
    readonly venue: VenueId,
    readonly market: string,
  ) {
    this.key = keyOf(venue, market);
  }

  start() {
    this.subscribeTrades();
    let flushed = Date.now();
    this.timer = setInterval(() => {
      const now = Date.now();
      if (now - flushed >= FLUSH_EVERY_MS) {
        flushed = now;
        void this.flush(now);
      }
      if (this.changed) {
        this.changed = false;
        this.view = this.build();
        for (const l of this.listeners) l();
      }
    }, 1000);
  }

  stop() {
    this.quietFrom = undefined;
    clearInterval(this.timer);
    clearTimeout(this.retry);
    this.stopTrades?.();
    this.stopBook?.();
    this.stopTrades = undefined;
    this.stopBook = undefined;
    // The minute it stopped in wasn't seen to its end.
    this.broken.add(Math.floor(Date.now() / MINUTE_MS) * MINUTE_MS);
    void this.flush(Date.now() + MINUTE_MS + MINUTE_GRACE_MS);
  }

  /** Samples the book itself (a starred market), or is handed it (the one on screen). */
  setOwnBook(own: boolean) {
    if (own === Boolean(this.stopBook)) return;
    if (!own) {
      this.stopBook?.();
      this.stopBook = undefined;
      return;
    }
    this.stopBook = venueClient.subscribeOrderBook(this.venue, this.market, {
      onUpdate: (book) => this.addBook(book),
      onClosed: () => {},
      onError: () => {},
    });
  }

  addBook(book: OrderBook) {
    const now = Date.now();
    if (book.market !== this.market || now - this.lastSample < SAMPLE_EVERY_MS) return;
    if (book.bids.length === 0 && book.asks.length === 0) return;
    this.lastSample = now;
    const s = bookSample(book, now, RECORD_LEVELS);
    this.unsaved.push(s);
    if (this.watchers > 0) {
      this.samples.push(s);
      this.changed = true;
    }
  }

  private subscribeTrades() {
    this.since = Date.now();
    this.quietFrom = undefined;
    this.broken.add(Math.floor(this.since / MINUTE_MS) * MINUTE_MS);
    const lost = () => {
      // Whatever traded until it's back isn't counted.
      this.broken.add(Math.floor(Date.now() / MINUTE_MS) * MINUTE_MS);
      this.quietFrom = undefined;
      this.stopTrades?.();
      this.stopTrades = undefined;
      clearTimeout(this.retry);
      this.retry = setTimeout(() => this.subscribeTrades(), RESUBSCRIBE_MS);
    };
    this.stopTrades = venueClient.subscribeTrades(this.venue, this.market, {
      onUpdate: (batch) => this.addTrades(batch),
      onClosed: lost,
      onError: lost,
    });
  }

  private addTrades(batch: readonly Trade[]) {
    this.quietFrom ??= Math.floor(Date.now() / MINUTE_MS) * MINUTE_MS + MINUTE_MS;
    const fresh = [];
    for (const t of batch) {
      if (this.seen.has(t.id)) continue;
      this.seen.set(t.id, t.time);
      if (t.time < this.since) continue;
      const ft = flowTrade(t);
      if (ft) fresh.push(ft);
    }
    if (fresh.length === 0) return;
    tallyMinutes(fresh, this.tally);
    tallyOrders(fresh, this.orders);
    if (this.watchers > 0) this.changed = true;
  }

  /** A live minute as it stands: whole once it's over, unless it was broken. */
  private liveMinute(start: number, now: number): FlowMinute {
    const byPrice = this.tally.get(start) ?? new Map();
    const over = start + MINUTE_MS + MINUTE_GRACE_MS <= now;
    return flowMinute(
      start,
      byPrice,
      over && !this.broken.has(start),
      largestOrders(this.orders.get(start)),
    );
  }

  /** The minutes that passed with the stream up and nothing traded: whole, and empty. */
  private quietMinutes(now: number): FlowMinute[] {
    const out: FlowMinute[] = [];
    if (this.quietFrom === undefined) return out;
    let m = this.quietFrom;
    for (; m + MINUTE_MS + MINUTE_GRACE_MS <= now; m += MINUTE_MS) {
      if (!this.tally.has(m) && !this.broken.has(m)) out.push(flowMinute(m, new Map(), true));
    }
    this.quietFrom = m;
    return out;
  }

  /** Writes what's new to disk; minutes that are over leave the live tally. */
  private async flush(now: number) {
    const samples = this.unsaved;
    this.unsaved = [];
    if (this.lastFlush && now - this.lastFlush > ASLEEP_MS) this.quietFrom = undefined;
    this.lastFlush = now;
    const minutes = this.quietMinutes(now);
    if (this.watchers > 0 && minutes.length > 0) {
      for (const m of minutes) this.minutes.set(m.start, m);
      this.changed = true;
    }
    for (const start of [...this.tally.keys()]) {
      const m = this.liveMinute(start, now);
      // A minute already fetched whole isn't written over by a broken one.
      const fetched = this.minutes.get(start)?.complete && !m.complete;
      if (!fetched) minutes.push(m);
      if (start + MINUTE_MS + MINUTE_GRACE_MS <= now) {
        this.tally.delete(start);
        this.orders.delete(start);
        this.broken.delete(start);
        if (this.watchers > 0 && !fetched) this.minutes.set(start, m);
      }
    }
    for (const [id, time] of this.seen) if (time < now - SEEN_KEEP_MS) this.seen.delete(id);
    if (saves) {
      await saveSamples(this.key, samples);
      await saveMinutes(this.key, minutes);
    }
    if (now - this.lastPrune >= PRUNE_EVERY_MS) {
      this.lastPrune = now;
      if (saves) void pruneStore(this.key, now);
      if (this.watchers > 0) {
        this.samples = thinSamples(this.samples, now);
        const oldest = now - RECORD_KEEP_MS;
        for (const start of this.minutes.keys()) if (start < oldest) this.minutes.delete(start);
        this.changed = true;
      }
    }
  }

  private build(): RecordedFlow {
    const now = Date.now();
    const minutes = [...this.minutes.values()].filter((m) => !this.tally.has(m.start));
    for (const start of this.tally.keys()) minutes.push(this.liveMinute(start, now));
    minutes.sort((a, b) => a.start - b.start);
    return { samples: [...this.samples], minutes };
  }

  current(): RecordedFlow {
    return this.view;
  }

  /** Starts keeping the history in memory, read from disk, while something draws it. */
  watch(listener: () => void): () => void {
    this.listeners.add(listener);
    this.watchers++;
    if (this.watchers === 1) {
      this.samples = [...this.unsaved];
      this.minutes = new Map();
      this.loaded = false;
      this.loading = this.load();
    }
    return () => {
      this.listeners.delete(listener);
      this.watchers--;
      if (this.watchers === 0) {
        this.samples = [];
        this.minutes = new Map();
        this.view = EMPTY;
      }
    };
  }

  private async load() {
    const now = Date.now();
    const [samples, minutes] = await Promise.all([
      loadSamples(this.key, now - BOOK_KEEP_MS),
      loadMinutes(this.key, now - RECORD_KEEP_MS),
    ]);
    if (this.watchers === 0) return;
    const firstLive = this.samples[0]?.time ?? Number.POSITIVE_INFINITY;
    this.samples = [...samples.filter((s) => s.time < firstLive), ...this.samples];
    for (const m of minutes) {
      const had = this.minutes.get(m.start);
      // A fetched or finished minute already in memory is as good or better.
      if (!had || (!had.complete && m.complete)) this.minutes.set(m.start, m);
    }
    this.loaded = true;
    this.changed = true;
  }

  /**
   * Fills the minutes of the last `BACKFILL_MS` that weren't recorded whole
   * from the venue's past trades, newest first, `BACKFILL_PAGES` pages at
   * most a run. Binance and Aster only; a refusal ends the run quietly.
   */
  async backfill() {
    if (this.backfilling || !BACKFILL_VENUES.has(this.venue)) return;
    this.backfilling = true;
    try {
      await this.loading;
      if (!this.loaded) return;
      const now = Date.now();
      const complete = new Set<number>();
      // One recorded before big orders were kept is read again for them.
      for (const m of this.minutes.values()) if (m.complete && m.big) complete.add(m.start);
      // Not the minutes still being recorded: the live tally has them.
      let to = Math.floor(now / MINUTE_MS) * MINUTE_MS;
      for (const start of this.tally.keys()) if (!this.broken.has(start)) to = Math.min(to, start);
      const budget = { pages: BACKFILL_PAGES };
      const page = async (start: number, end: number) => {
        await pageTurn();
        return venueClient.tradesBetween(this.venue, this.market, start, end);
      };
      for (const [start, end] of missingWindows(complete, now - BACKFILL_MS, to)) {
        if (this.watchers === 0) break;
        const got = await fetchMinutes(page, start, end, budget);
        if (!got) break;
        const keep = got.filter((m) => !this.tally.has(m.start));
        for (const m of keep) this.minutes.set(m.start, m);
        if (saves) await saveMinutes(this.key, keep);
        this.changed = true;
      }
    } catch {
      // Unsupported, offline or limited: what's recorded stays as it is.
    } finally {
      this.backfilling = false;
    }
  }
}

const recordings = new Map<string, Recording>();
/** The markets recorded whatever is drawn: the one on screen and the starred. */
let kept: ReadonlySet<string> = new Set();
/** How many charts are drawing each market's recording. */
const drawing = new Map<string, number>();

function recordingOf(venue: VenueId, market: string): Recording {
  const key = keyOf(venue, market);
  let rec = recordings.get(key);
  if (!rec) {
    rec = new Recording(venue, market);
    recordings.set(key, rec);
    rec.start();
  }
  return rec;
}

/** Ends the recordings neither kept nor drawn; one only drawn stops reading its own book. */
function settleRecordings() {
  for (const [key, rec] of recordings) {
    if (kept.has(key)) continue;
    if (drawing.has(key)) {
      rec.setOwnBook(false);
      continue;
    }
    rec.stop();
    recordings.delete(key);
  }
}
let prunedAll = false;

/**
 * Records the market on screen (`screen`, its book handed over as `book`,
 * the one the app already reads) and up to a few `starred` markets (each
 * subscribing to its own book) on `venue`, while the app runs.
 */
export function useFlowRecorder(
  venue: VenueId,
  screen: string | undefined,
  book: OrderBook | undefined,
  starred: readonly string[],
) {
  const wanted = [screen, ...starred].filter((m): m is string => Boolean(m));
  const wantedKey = [...new Set(wanted)].join("|");

  useEffect(() => {
    if (!prunedAll) {
      prunedAll = true;
      void pruneAll(Date.now());
    }
    saves = true;
    const markets = wantedKey ? wantedKey.split("|") : [];
    kept = new Set(markets.map((m) => keyOf(venue, m)));
    settleRecordings();
    for (const market of markets) recordingOf(venue, market).setOwnBook(market !== screen);
  }, [venue, screen, wantedKey]);

  useEffect(() => {
    if (book && screen) recordings.get(keyOf(venue, screen))?.addBook(book);
  }, [venue, screen, book]);

  // Everything stops with the app's window.
  useEffect(
    () => () => {
      kept = new Set();
      for (const rec of recordings.values()) rec.stop();
      recordings.clear();
    },
    [],
  );
}

/**
 * What's been recorded of `market` on `venue`, as it grows, while
 * `enabled` (a market not recorded yet is, from then until it isn't
 * drawn); with `fill` on, the missing minutes of trades are fetched where the venue allows (now, then every five minutes).
 */
export function useRecordedFlow(
  venue: VenueId,
  market: string | undefined,
  enabled: boolean,
  fill: boolean,
): RecordedFlow {
  const [flow, setFlow] = useState<RecordedFlow>(EMPTY);
  useEffect(() => {
    setFlow(EMPTY);
    if (!enabled || !market) return;
    const key = keyOf(venue, market);
    drawing.set(key, (drawing.get(key) ?? 0) + 1);
    const rec = recordingOf(venue, market);
    const stop = rec.watch(() => setFlow(rec.current()));
    return () => {
      stop();
      const left = (drawing.get(key) ?? 1) - 1;
      if (left > 0) drawing.set(key, left);
      else drawing.delete(key);
      settleRecordings();
    };
  }, [venue, market, enabled]);

  useEffect(() => {
    if (!enabled || !fill || !market || !BACKFILL_VENUES.has(venue)) return;
    const run = () => void recordings.get(keyOf(venue, market))?.backfill();
    // Once the history has loaded from disk, so only what's missing is asked for.
    const first = setTimeout(run, 1000);
    const every = setInterval(run, BACKFILL_EVERY_MS);
    return () => {
      clearTimeout(first);
      clearInterval(every);
    };
  }, [venue, market, enabled, fill]);

  return flow;
}
