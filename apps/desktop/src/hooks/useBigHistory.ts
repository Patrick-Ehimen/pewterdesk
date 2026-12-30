import type { Market, VenueId } from "@pewterdesk/core";
import { type BigSpan, type FlowHistory, type FlowMinute, MINUTE_MS } from "@pewterdesk/ui";
import { useEffect, useMemo, useReducer, useRef, useState } from "react";
import { hasBackend, isWeb } from "../api/shell";
import { archiveClient, venueClient } from "../api/venueClient";
import {
  type BigDay,
  type BigSource,
  bigSources,
  busiestMinutes,
  DAY_MS,
  daySpan,
  FREE_BYTES,
  LOOK_EVERY_MS,
  needsBinance,
  openDates,
  pastDates,
  recordedMinutes,
} from "../lib/bigHistory";
import { loadBigDays, saveBigDay } from "../lib/bigStore";
import { binanceMarkets } from "../lib/binanceMarkets";
import { showsDemoData } from "../lib/demoData";
import { fetchMinutes } from "../lib/flowRecord";
import { VENUES } from "../lib/venues";
import { pageTurn } from "./useFlowRecorder";

// Past days' big trades, for the charts: each day's largest orders out of
// the venue's own daily file, read in Rust and kept on this machine
// (`bigStore.ts`), and for the hours no file covers yet, the busiest
// minutes' trades. A venue with neither (Hyperliquid, BloFin; Aster's past
// days, Bybit's latest hours) is filled from Binance's market for the same
// coin, and says so. A run downloads `FREE_BYTES` at most; the trader asks
// for the rest. Public market data only: it reads no account.

/** Pages one busy minute may take. */
const MINUTE_PAGES = 10;
/** Candles asked for at a time. */
const CANDLE_PAGE = 1000;

/** One market's past orders, shared by every chart that draws them. */
class Past {
  readonly key: string;
  readonly days = new Map<string, BigDay>();
  /** Days with no file, though later ones have: from before the market was listed. */
  private readonly none = new Set<string>();
  readonly listeners = new Set<() => void>();
  private read?: Promise<void>;
  private readonly busy = new Set<"files" | "minutes">();
  /** The day being downloaded. */
  loading?: { date: string; bytes: number };
  /** Files over what a run may take, by day. */
  readonly waiting = new Map<string, number>();
  failed = false;

  constructor(
    readonly venue: VenueId,
    readonly market: string,
  ) {
    this.key = `${venue}:${market}`;
  }

  private tell() {
    for (const l of this.listeners) l();
  }

  private open(): Promise<void> {
    this.read ??= loadBigDays(this.key).then((days) => {
      for (const d of days) this.days.set(d.date, d);
      this.tell();
    });
    return this.read;
  }

  /** A day's file, asked for once more if a request is dropped. */
  private day(date: string, allowed: number) {
    const ask = () => archiveClient.day(this.venue, this.market, date, allowed);
    return ask().catch(ask);
  }

  private put(day: BigDay) {
    this.days.set(day.date, day);
    void saveBigDay(this.key, day);
    this.tell();
  }

  /** Downloads what's missing of the last `days` days, newest first, `allowed` bytes at most. */
  async files(days: number, allowed: number) {
    if (this.busy.has("files")) return;
    this.busy.add("files");
    this.failed = false;
    this.waiting.clear();
    let left = allowed;
    try {
      await this.open();
      const newest = pastDates(Date.now(), 1)[0];
      for (const date of pastDates(Date.now(), days)) {
        if (this.listeners.size === 0) return;
        if (this.days.get(date)?.whole || this.none.has(date)) continue;
        const { published, bytes } = await this.day(date, 0);
        if (!published) {
          // Yesterday's file comes in the morning: it's looked for again.
          if (date !== newest) this.none.add(date);
          continue;
        }
        if (bytes > left) {
          this.waiting.set(date, bytes);
          // The days after it wait too, so what's drawn has no hole in it.
          left = 0;
          this.tell();
          continue;
        }
        this.loading = { date, bytes };
        this.tell();
        const got = await this.day(date, bytes);
        left -= bytes;
        this.loading = undefined;
        if (!got.published || got.tooLarge) continue;
        const orders = got.orders.map(({ time, buy, price, size }) => ({
          time,
          side: buy ? ("buy" as const) : ("sell" as const),
          price,
          size,
        }));
        this.put({ date, orders, whole: true, minutes: [] });
      }
    } catch {
      this.failed = true;
    } finally {
      this.loading = undefined;
      this.busy.delete("files");
      this.tell();
    }
  }

  /** Reads the busiest minutes of the days in `dates` that weren't recorded. */
  async minutes(dates: readonly string[], recorded: () => ReadonlySet<number>) {
    if (this.busy.has("minutes")) return;
    this.busy.add("minutes");
    try {
      await this.open();
      for (const date of dates) {
        const start = Date.parse(date);
        // The minute being traded isn't over, and the last few may be recorded yet.
        const end = Math.min(start + DAY_MS, Date.now() - 5 * MINUTE_MS);
        const candles = [];
        for (let before = end; before > start; ) {
          const page = await venueClient.candles(
            this.venue,
            this.market,
            "1m",
            before,
            CANDLE_PAGE,
          );
          candles.push(...page.filter((c) => c.openTime >= start));
          const first = page[0]?.openTime;
          if (first === undefined || first >= before) break;
          before = first;
        }
        const done = new Set(this.days.get(date)?.minutes);
        for (const minute of busiestMinutes(candles, end, done, recorded())) {
          if (this.listeners.size === 0) return;
          const got = await fetchMinutes(
            async (from, to) => {
              await pageTurn();
              return venueClient.tradesBetween(this.venue, this.market, from, to);
            },
            minute,
            minute + MINUTE_MS,
            { pages: MINUTE_PAGES },
          );
          const had = this.days.get(date);
          if (had?.whole) break;
          this.put({
            date,
            whole: false,
            minutes: [...(had?.minutes ?? []), minute],
            orders: [...(had?.orders ?? []), ...(got?.flatMap((m) => m.big ?? []) ?? [])],
          });
        }
      }
    } catch {
      // Offline or limited: what's read stays, and it looks again later.
    } finally {
      this.busy.delete("minutes");
    }
  }
}

const pasts = new Map<string, Past>();
function pastOf(source: BigSource): Past {
  const key = `${source.venue}:${source.market}`;
  let past = pasts.get(key);
  if (!past) {
    past = new Past(source.venue, source.market);
    pasts.set(key, past);
  }
  return past;
}

export interface BigHistory {
  /** Each past day's largest orders; none while the tool is off. */
  past?: readonly BigSpan[];
  /** How the loading stands, for the chart's menu. */
  history?: FlowHistory;
}

const NOTHING: BigHistory = {};

/**
 * The largest orders of `market`'s last `days` days, while `enabled`.
 * `recorded` is what the app has recorded of it, which isn't read again.
 */
export function useBigHistory(
  venue: VenueId,
  market: Market | undefined,
  enabled: boolean,
  days: number,
  recorded: readonly FlowMinute[],
): BigHistory {
  const [changes, changed] = useReducer((n: number) => n + 1, 0);
  const [sources, setSources] = useState<ReturnType<typeof bigSources>>();
  const latest = useRef(recorded);
  latest.current = recorded;
  // Demo Trading's exchanges have prices of their own, and publish no files.
  const demo = showsDemoData(venue) || showsDemoData("binance");
  const possible = hasBackend() && !isWeb() && !demo;
  const on = enabled && possible && market !== undefined;
  const id = market?.id;
  const base = market?.base;

  useEffect(() => {
    setSources(undefined);
    if (!on || !id || !base) return;
    let gone = false;
    const find = needsBinance(venue) ? binanceMarkets().catch(() => []) : Promise.resolve([]);
    void find.then((list) => {
      if (!gone) setSources(bigSources(venue, { id, base }, list));
    });
    return () => {
      gone = true;
    };
  }, [on, venue, id, base]);

  useEffect(() => {
    if (!sources) return;
    const files = sources.files && pastOf(sources.files);
    const pages = sources.pages && pastOf(sources.pages);
    files?.listeners.add(changed);
    pages?.listeners.add(changed);
    const look = async () => {
      await files?.files(days, FREE_BYTES);
      await pages?.minutes(openDates(Date.now(), files?.days ?? new Map()), () =>
        recordedMinutes(latest.current),
      );
    };
    // Once what was recorded has been read back, so it isn't asked for again.
    const first = setTimeout(() => void look(), 1500);
    const every = setInterval(() => void look(), LOOK_EVERY_MS);
    changed();
    return () => {
      clearTimeout(first);
      clearInterval(every);
      files?.listeners.delete(changed);
      pages?.listeners.delete(changed);
    };
  }, [sources, days]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `changes` counts the stores' own changes
  return useMemo(() => {
    if (!enabled || !market) return NOTHING;
    if (!possible) return { history: { state: "unavailable" } };
    if (!sources) return { history: { state: "loading" } };
    const { files, pages } = sources;
    if (!files && !pages) return { history: { state: "unavailable" } };
    const now = Date.now();
    const label = VENUES.binance.label;
    const spans: BigSpan[] = [];
    const past = files && pastOf(files);
    const wanted = pastDates(now, days);
    if (files && past) {
      for (const date of wanted) {
        const day = past.days.get(date);
        if (day?.whole) spans.push(daySpan(day, files, label, now));
      }
    }
    if (pages) {
      const minutes = pastOf(pages).days;
      for (const date of openDates(now, past?.days ?? new Map())) {
        const day = minutes.get(date);
        if (day) spans.push(daySpan(day, pages, label, now));
      }
    }
    const waiting = [...(past?.waiting ?? [])].filter(([date]) => wanted.includes(date));
    const missing = past?.failed || waiting.length > 0;
    return {
      past: spans,
      history: {
        state: past?.loading ? "loading" : "ready",
        loading: past?.loading && {
          day: Date.parse(past.loading.date),
          bytes: past.loading.bytes,
        },
        waiting:
          waiting.length > 0
            ? { days: waiting.length, bytes: waiting.reduce((sum, [, b]) => sum + b, 0) }
            : undefined,
        failed: past?.failed,
        onLoad: missing
          ? () => void past?.files(days, waiting.length > 0 ? Number.POSITIVE_INFINITY : FREE_BYTES)
          : undefined,
        elsewhere: files?.elsewhere ? "all" : pages?.elsewhere ? "today" : undefined,
        venue: label,
      },
    };
  }, [enabled, possible, market, sources, days, changes]);
}
