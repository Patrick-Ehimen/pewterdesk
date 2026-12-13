import type { OrderBook, Trade, VenueId } from "@pewterdesk/core";
import {
  type BookSample,
  bookSample,
  type FlowMinute,
  flowMinute,
  MINUTE_MS,
  type MinuteTally,
  tallyMinutes,
} from "@pewterdesk/ui";
import { useEffect, useState } from "react";
import { venueClient } from "../api/venueClient";
import {
  BACKFILL_MS,
  BACKFILL_PAGES,
  BACKFILL_VENUES,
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
// added up by the minute, kept on this machine (`flowStore.ts`) for six
// hours. So the chart's heatmap and footprint open on what was recorded
// before they were turned on, not on nothing. On Binance and Aster, whose
// past trades can be read by time, the footprint also fills the minutes
// that weren't recorded (`trades_between`), newest first. Public market
// data only: it reads no account and places nothing.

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

const keyOf = (venue: VenueId, market: string) => `${venue}:${market}`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** What a chart draws from a recording. */
export interface RecordedFlow {
  samples: readonly BookSample[];
  minutes: readonly FlowMinute[];
}

const EMPTY: RecordedFlow = { samples: [], minutes: [] };

class Recording {
  readonly key: string;
  /** Watched: the history in memory, loaded and live. */
  private samples: BookSample[] = [];
  private minutes = new Map<number, FlowMinute>();
  /** Not yet on disk. */
  private unsaved: BookSample[] = [];
  /** The minutes still being recorded live, by price. */
  private tally: MinuteTally = new Map();
  /** Minutes whose trades weren't all seen: the stream began, dropped or ended in them. */
  private broken = new Set<number>();
  private seen = new Map<string, number>();
  /** Trades before this aren't counted: the stream's opening snapshot reaches back. */
  private since = 0;
  private lastSample = 0;
  private lastPrune = 0;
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
    this.broken.add(Math.floor(this.since / MINUTE_MS) * MINUTE_MS);
    const lost = () => {
      // Whatever traded until it's back isn't counted.
      this.broken.add(Math.floor(Date.now() / MINUTE_MS) * MINUTE_MS);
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
    if (this.watchers > 0) this.changed = true;
  }

  /** A live minute as it stands: whole once it's over, unless it was broken. */
  private liveMinute(start: number, now: number): FlowMinute {
    const byPrice = this.tally.get(start) ?? new Map();
    const over = start + MINUTE_MS + MINUTE_GRACE_MS <= now;
    return flowMinute(start, byPrice, over && !this.broken.has(start));
  }

  /** Writes what's new to disk; minutes that are over leave the live tally. */
  private async flush(now: number) {
    const samples = this.unsaved;
    this.unsaved = [];
    const minutes: FlowMinute[] = [];
    for (const start of [...this.tally.keys()]) {
      const m = this.liveMinute(start, now);
      // A minute already fetched whole isn't written over by a broken one.
      const fetched = this.minutes.get(start)?.complete && !m.complete;
      if (!fetched) minutes.push(m);
      if (start + MINUTE_MS + MINUTE_GRACE_MS <= now) {
        this.tally.delete(start);
        this.broken.delete(start);
        if (this.watchers > 0 && !fetched) this.minutes.set(start, m);
      }
    }
    for (const [id, time] of this.seen) if (time < now - SEEN_KEEP_MS) this.seen.delete(id);
    await saveSamples(this.key, samples);
    await saveMinutes(this.key, minutes);
    if (now - this.lastPrune >= PRUNE_EVERY_MS) {
      this.lastPrune = now;
      void pruneStore(this.key, now);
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
    const from = Date.now() - RECORD_KEEP_MS;
    const [samples, minutes] = await Promise.all([
      loadSamples(this.key, from),
      loadMinutes(this.key, from),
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
      for (const m of this.minutes.values()) if (m.complete) complete.add(m.start);
      // Not the minutes still being recorded: the live tally has them.
      let to = Math.floor(now / MINUTE_MS) * MINUTE_MS;
      for (const start of this.tally.keys()) if (!this.broken.has(start)) to = Math.min(to, start);
      const budget = { pages: BACKFILL_PAGES };
      const page = async (start: number, end: number) => {
        await sleep(PAGE_GAP_MS);
        return venueClient.tradesBetween(this.venue, this.market, start, end);
      };
      for (const [start, end] of missingWindows(complete, now - BACKFILL_MS, to)) {
        if (this.watchers === 0) break;
        const got = await fetchMinutes(page, start, end, budget);
        if (!got) break;
        const keep = got.filter((m) => !this.tally.has(m.start));
        for (const m of keep) this.minutes.set(m.start, m);
        await saveMinutes(this.key, keep);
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
    const keep = new Set(wantedKey ? wantedKey.split("|").map((m) => keyOf(venue, m)) : []);
    for (const [key, rec] of recordings) {
      if (keep.has(key)) continue;
      rec.stop();
      recordings.delete(key);
    }
    for (const market of wantedKey ? wantedKey.split("|") : []) {
      const key = keyOf(venue, market);
      let rec = recordings.get(key);
      if (!rec) {
        rec = new Recording(venue, market);
        recordings.set(key, rec);
        rec.start();
      }
      rec.setOwnBook(market !== screen);
    }
  }, [venue, screen, wantedKey]);

  useEffect(() => {
    if (book && screen) recordings.get(keyOf(venue, screen))?.addBook(book);
  }, [venue, screen, book]);

  // Everything stops with the app's window.
  useEffect(
    () => () => {
      for (const rec of recordings.values()) rec.stop();
      recordings.clear();
    },
    [],
  );
}

/**
 * What's been recorded of `market` on `venue`, as it grows, while
 * `enabled`; with `fill` on, the footprint's missing minutes are fetched
 * where the venue allows (now, then every five minutes).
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
    let stop: (() => void) | undefined;
    // The recording may start a moment after the chart: look again until it's there.
    const find = () => {
      const rec = recordings.get(keyOf(venue, market));
      if (!rec) return false;
      stop = rec.watch(() => setFlow(rec.current()));
      return true;
    };
    const again = find()
      ? undefined
      : setInterval(() => {
          if (find()) clearInterval(again);
        }, 500);
    return () => {
      clearInterval(again);
      stop?.();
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
