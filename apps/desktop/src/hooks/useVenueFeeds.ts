import type {
  AccountSnapshot,
  Announcement,
  Candle,
  CandleInterval,
  ClosedTrade,
  Fill,
  FundingPayment,
  FundingRate,
  Market,
  MarketStats,
  MarketSummary,
  Order,
  OrderBook,
  Trade,
  VenueId,
} from "@pewterdesk/core";
import { t } from "@pewterdesk/ui";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  type Article,
  type CalendarEvent,
  type CoinInfo,
  type CryptoOverview,
  calendarClient,
  coinClient,
  type EventOdds,
  type ExchangeNotice,
  type FearGreedDay,
  type NoticeExchange,
  newsClient,
  noticesClient,
  type StreamHandlers,
  sentimentClient,
  venueClient,
} from "../api/venueClient";
import { chartNews } from "../lib/calendar";
import { loadCandles, saveCandles } from "../lib/candleCache";
import { mergeCandles, prependCandles } from "../lib/candles";
import { showsDemoData } from "../lib/demoData";
import { RETRY_MS, useRetry } from "./useRetry";

/** How often a live series is written back to the cache, at most. */
const CACHE_SAVE_MS = 30_000;

export type Feed<T> =
  | { status: "idle" }
  | { status: "loading" }
  /** `closed`: the venue ended the stream; `data` is the last value it sent. */
  | { status: "live" | "closed"; data: T }
  | { status: "error"; message: string };

/** The venue's markets; idle while `venue` is unset. Retried if it fails. */
export function useMarkets(venue: VenueId | undefined): Feed<Market[]> {
  const [feed, setFeed] = useState<Feed<Market[]>>(
    venue ? { status: "loading" } : { status: "idle" },
  );
  const retry = useRetry(feed.status === "error");
  // biome-ignore lint/correctness/useExhaustiveDependencies: `retry` refetches after a failure
  useEffect(() => {
    if (!venue) {
      setFeed({ status: "idle" });
      return;
    }
    let current = true;
    setFeed({ status: "loading" });
    venueClient.markets(venue).then(
      (data) => current && setFeed({ status: "live", data }),
      (e: Error) => current && setFeed({ status: "error", message: e.message }),
    );
    return () => {
      current = false;
    };
  }, [venue, retry]);
  return feed;
}

/**
 * Keeps a subscription open while `key` is set and the component is mounted,
 * resubscribing whenever `key` changes, and after it fails or ends (see
 * `useRetry`). A retry keeps the last data on screen until fresh arrives.
 */
function useStream<T>(
  key: string | undefined,
  start: (handlers: StreamHandlers<T>) => () => void,
): Feed<T> {
  const [feed, setFeed] = useState<Feed<T>>({ status: "idle" });
  const retry = useRetry(feed.status === "error" || feed.status === "closed");
  const lastKey = useRef<string | undefined>(undefined);
  // `start` is rebuilt every render; `key` is what identifies the stream, and
  // `retry` resubscribes it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: see above
  useEffect(() => {
    if (key === undefined) {
      lastKey.current = undefined;
      setFeed({ status: "idle" });
      return;
    }
    const retrying = key === lastKey.current;
    lastKey.current = key;
    setFeed((prev) =>
      retrying && (prev.status === "live" || prev.status === "closed")
        ? { status: "closed", data: prev.data }
        : { status: "loading" },
    );
    return start({
      onUpdate: (data) => setFeed({ status: "live", data }),
      onClosed: () =>
        setFeed((prev) =>
          prev.status === "live"
            ? { status: "closed", data: prev.data }
            : { status: "error", message: t("error.feedClosed") },
        ),
      onError: (message) =>
        setFeed((prev) => (prev.status === "closed" ? prev : { status: "error", message })),
    });
  }, [key, retry]);
  return feed;
}

export function useOrderBook(venue: VenueId, market: string | undefined): Feed<OrderBook> {
  return useStream(market && `${venue}:${market}`, (handlers) =>
    venueClient.subscribeOrderBook(venue, market ?? "", handlers),
  );
}

/** Recent trades, newest first. Pass no market to stay unsubscribed. */
export function useTrades(venue: VenueId, market: string | undefined): Feed<Trade[]> {
  return useStream(market && `${venue}:${market}`, (handlers) =>
    venueClient.subscribeTrades(venue, market ?? "", handlers),
  );
}

/** Mark, index, the day's range and volume, open interest and funding. */
export function useMarketStats(venue: VenueId, market: string | undefined): Feed<MarketStats> {
  return useStream(market && `${venue}:${market}`, (handlers) =>
    venueClient.subscribeMarketStats(venue, market ?? "", handlers),
  );
}

/** Candles fetched per step back, when a chart is scrolled past its oldest. */
const OLDER_PAGE = 1000;

export interface CandleFeed {
  feed: Feed<Candle[]>;
  /**
   * Fetches the page before the oldest candle and joins it on. Safe to call
   * often: one fetch at a time, and none once the venue has no more.
   */
  loadOlder: () => void;
}

/**
 * A market's candles at `interval`, as one series: the history, then live
 * updates merged in, and older pages joined on when asked. Resubscribes when
 * the market or interval changes.
 *
 * The last series seen is cached on this machine, so the chart draws at once
 * (on launch, or back on a market) while the venue's history loads; the
 * history then replaces it.
 */
export function useCandles(
  venue: VenueId,
  market: string | undefined,
  interval: CandleInterval,
): CandleFeed {
  const [state, setState] = useState<{ key?: string; feed: Feed<Candle[]> }>({
    feed: { status: "idle" },
  });
  // The feed only ever belongs to the market and interval it was loaded for.
  // Right after a switch, before the effect below resets it, the last
  // market's candles would otherwise go out under the new one's name, and a
  // chart would then take the new history as a live update of them.
  const key = market === undefined ? undefined : `${venue}:${market}:${interval}`;
  const feed: Feed<Candle[]> =
    state.key === key ? state.feed : { status: key === undefined ? "idle" : "loading" };
  const setFeed = useCallback(
    (next: Feed<Candle[]> | ((prev: Feed<Candle[]>) => Feed<Candle[]>)) =>
      setState((prev) => ({
        key,
        feed:
          typeof next === "function"
            ? next(prev.key === key ? prev.feed : { status: "loading" })
            : next,
      })),
    [key],
  );
  // Shared by the stream and `loadOlder`; reset per market and interval.
  const series = useRef<Candle[] | undefined>(undefined);
  const loading = useRef(false);
  const exhausted = useRef(false);
  const generation = useRef(0);
  const retry = useRetry(feed.status === "error" || feed.status === "closed");

  // biome-ignore lint/correctness/useExhaustiveDependencies: `retry` resubscribes after a failure
  useEffect(() => {
    generation.current += 1;
    series.current = undefined;
    loading.current = false;
    exhausted.current = false;
    if (market === undefined) {
      setFeed({ status: "idle" });
      return;
    }
    const cached = loadCandles(venue, market, interval);
    setFeed(cached ? { status: "live", data: cached } : { status: "loading" });
    let savedAt = 0;
    const save = (force: boolean) => {
      const current = series.current;
      if (!current || (!force && Date.now() - savedAt < CACHE_SAVE_MS)) return;
      savedAt = Date.now();
      saveCandles(venue, market, interval, current);
    };
    const unsubscribe = venueClient.subscribeCandles(venue, market, interval, {
      onUpdate: (batch) => {
        // The first batch is the history, which replaces anything cached;
        // later ones are live candles.
        const first = series.current === undefined;
        series.current = first ? batch : mergeCandles(series.current ?? [], batch);
        setFeed({ status: "live", data: series.current });
        save(first);
      },
      onClosed: () =>
        setFeed(
          series.current
            ? { status: "closed", data: series.current }
            : { status: "error", message: t("error.feedClosed") },
        ),
      // Keep showing the cached candles rather than an error over nothing new.
      onError: (message) =>
        setFeed(cached ? { status: "closed", data: cached } : { status: "error", message }),
    });
    return () => {
      unsubscribe();
      save(true);
    };
  }, [venue, market, interval, retry, setFeed]);

  const loadOlder = useCallback(() => {
    const oldest = series.current?.[0];
    if (market === undefined || !oldest || loading.current || exhausted.current) return;
    loading.current = true;
    const asked = generation.current;
    venueClient.candles(venue, market, interval, oldest.openTime, OLDER_PAGE).then(
      (older) => {
        // A switch of market or interval since: this page belongs to neither.
        if (asked !== generation.current) return;
        loading.current = false;
        const joined = prependCandles(series.current ?? [], older);
        if (joined.added === 0) {
          exhausted.current = true;
          return;
        }
        series.current = joined.series;
        setFeed((prev) => ({
          status: prev.status === "closed" ? "closed" : "live",
          data: joined.series,
        }));
      },
      () => {
        if (asked === generation.current) loading.current = false;
      },
    );
  }, [venue, market, interval, setFeed]);

  return { feed, loadOlder };
}

/** A venue's announcements are re-read this often while the News page is open. */
const ANNOUNCEMENTS_REFRESH_MS = 5 * 60_000;
/** An account's history refreshes this often while its tab is open. */
const HISTORY_REFRESH_MS = 30_000;
/** Funding payments shown: the last 30 days. */
const ACCOUNT_FUNDING_DAYS = 30;

/**
 * Loads `load()` while `key` is set, then again every 30 seconds. A failed
 * refresh keeps the last data rather than replacing it with an error.
 */
function usePolled<T>(
  key: string | undefined,
  load: () => Promise<T>,
  everyMs = HISTORY_REFRESH_MS,
  /** A change of this reads again at once, keeping what's shown meanwhile. */
  nudge?: string,
  /**
   * A read that failed before any data arrived is tried again every
   * `RETRY_MS` (and when the network comes back), not only on the next poll.
   */
  retryFailed = false,
): Feed<T> {
  const [feed, setFeed] = useState<Feed<T>>({ status: "idle" });
  const runRef = useRef<(() => Promise<unknown>) | undefined>(undefined);
  const retry = useRetry(retryFailed && feed.status === "error");
  useEffect(() => {
    if (retry > 0) void runRef.current?.();
  }, [retry]);
  // `load` is rebuilt every render; `key` is what identifies the data.
  // biome-ignore lint/correctness/useExhaustiveDependencies: see above
  useEffect(() => {
    if (key === undefined) {
      setFeed({ status: "idle" });
      return;
    }
    let current = true;
    setFeed({ status: "loading" });
    const run = () =>
      load().then(
        (data) => current && setFeed({ status: "live", data }),
        (e: Error) =>
          current &&
          setFeed((prev) =>
            prev.status === "live" ? prev : { status: "error", message: e.message },
          ),
      );
    runRef.current = run;
    void run();
    const id = setInterval(run, everyMs);
    return () => {
      current = false;
      runRef.current = undefined;
      clearInterval(id);
    };
  }, [key]);
  // Skips the first render: the key's own effect has just read.
  const seenNudge = useRef(nudge);
  useEffect(() => {
    if (seenNudge.current === nudge) return;
    seenNudge.current = nudge;
    void runRef.current?.();
  }, [nudge]);
  return feed;
}

/**
 * The overview for a market's base coin while `base` is set: null when
 * CoinGecko doesn't list it. Re-asked every 30 seconds, which Rust's cache
 * answers for ten minutes at a time.
 */
export function useCoinInfo(base: string | undefined): Feed<CoinInfo | null> {
  return usePolled<CoinInfo | null>(base, () => coinClient.info(base ?? ""));
}

/** The connected account's fills, newest first, while `enabled`. */
export function useAccountFills(venue: VenueId, address: string | undefined, enabled: boolean) {
  return usePolled<Fill[]>(enabled && address ? `${venue}:${address}` : undefined, () =>
    venueClient.fills(venue, address ?? ""),
  );
}

/** Funding paid or received by the connected account in the last 30 days, while `enabled`. */
export function useAccountFunding(venue: VenueId, address: string | undefined, enabled: boolean) {
  return usePolled<FundingPayment[]>(enabled && address ? `${venue}:${address}` : undefined, () =>
    venueClient.fundingPayments(
      venue,
      address ?? "",
      Date.now() - ACCOUNT_FUNDING_DAYS * 86_400_000,
    ),
  );
}

/** The connected account's recently closed positions, while `enabled`. */
export function useClosedTrades(venue: VenueId, address: string | undefined, enabled: boolean) {
  return usePolled<ClosedTrade[]>(enabled && address ? `${venue}:${address}` : undefined, () =>
    venueClient.closedTrades(venue, address ?? ""),
  );
}

/** A longer history is many requests: it's re-read this often, not every 30 seconds. */
const CLOSED_HISTORY_REFRESH_MS = 5 * 60_000;

/**
 * The connected account's closed positions over the last `spanMs`, newest
 * first, while `enabled`: the Portfolio page's history.
 */
export function useClosedHistory(
  venue: VenueId,
  address: string | undefined,
  spanMs: number,
  enabled: boolean,
  /** Changes when the account's positions do, so a trade just closed shows without waiting for the poll. */
  nudge?: string,
) {
  return usePolled<ClosedTrade[]>(
    enabled && address ? `history:${venue}:${address}` : undefined,
    () => venueClient.closedTrades(venue, address ?? "", Date.now() - spanMs),
    CLOSED_HISTORY_REFRESH_MS,
    nudge,
  );
}

/** The connected account's recent orders in any state, while `enabled`. */
export function useOrderHistory(venue: VenueId, address: string | undefined, enabled: boolean) {
  return usePolled<Order[]>(enabled && address ? `${venue}:${address}` : undefined, () =>
    venueClient.orderHistory(venue, address ?? ""),
  );
}

/** Funding history shown in the Charts tab: the last 30 days. */
const FUNDING_DAYS = 30;
/** Payments are hourly, so this is plenty fresh. */
const FUNDING_REFRESH_MS = 10 * 60_000;

/**
 * A market's funding payments over the last 30 days, oldest first, refreshed
 * every 10 minutes while `market` is set. Keeps the last data on a failed
 * refresh.
 */
export function useFundingHistory(venue: VenueId, market: string | undefined): Feed<FundingRate[]> {
  const [feed, setFeed] = useState<Feed<FundingRate[]>>({ status: "idle" });
  useEffect(() => {
    if (market === undefined) {
      setFeed({ status: "idle" });
      return;
    }
    let current = true;
    setFeed({ status: "loading" });
    const load = () =>
      venueClient.fundingHistory(venue, market, Date.now() - FUNDING_DAYS * 86_400_000).then(
        (data) => current && setFeed({ status: "live", data }),
        (e: Error) =>
          current &&
          setFeed((prev) =>
            prev.status === "live" ? prev : { status: "error", message: e.message },
          ),
      );
    void load();
    const id = setInterval(load, FUNDING_REFRESH_MS);
    return () => {
      current = false;
      clearInterval(id);
    };
  }, [venue, market]);
  return feed;
}

/**
 * One summaries subscription per venue, shared by every component that
 * wants it (the screener, the market picker), so each extra user costs no
 * extra polling of the venue. Started by the first, stopped by the last.
 */
interface SharedSummaries {
  listeners: Set<(feed: Feed<MarketSummary[]>) => void>;
  last: Feed<MarketSummary[]>;
  stop?: () => void;
  /** When a failed stream was last started again, so listeners retry it once. */
  restartedAt?: number;
}
const sharedSummaries = new Map<string, SharedSummaries>();

/**
 * Every market's summary, for the screener and market picker; `enabled:
 * false` lets go of it. `mainnet` asks for Binance's or BloFin's mainnet figures while
 * its market data is Demo Trading's (a comparison across venues, where demo
 * funds' volume would mean nothing); elsewhere it changes nothing.
 */
/** Each summaries stream's last prices, kept after it stops. */
const summariesSeen = new Map<string, MarketSummary[]>();

export function useMarketSummaries(
  venue: VenueId,
  enabled: boolean,
  { mainnet = false }: { mainnet?: boolean } = {},
): Feed<MarketSummary[]> {
  const live = mainnet && showsDemoData(venue);
  const key = live ? `${venue}:mainnet` : venue;
  const [feed, setFeed] = useState<Feed<MarketSummary[]>>({ status: "idle" });
  const retry = useRetry(feed.status === "error" || feed.status === "closed");
  // biome-ignore lint/correctness/useExhaustiveDependencies: `retry` restarts a failed stream
  useEffect(() => {
    if (!enabled) {
      setFeed({ status: "idle" });
      return;
    }
    let shared = sharedSummaries.get(key);
    if (!shared) {
      // A stream started again (the market picker reopened) shows the last
      // prices it had at once; the stream's first update replaces them.
      const seen = summariesSeen.get(key);
      shared = {
        listeners: new Set(),
        last: seen ? { status: "live", data: seen } : { status: "loading" },
      };
      sharedSummaries.set(key, shared);
    }
    const stream = shared;
    const emit = (next: Feed<MarketSummary[]>) => {
      stream.last = next;
      if (next.status === "live") summariesSeen.set(key, next.data);
      for (const listener of stream.listeners) listener(next);
    };
    stream.listeners.add(setFeed);
    setFeed(stream.last);
    // Failed or ended: start it again, once however many listeners retry.
    const failed = stream.last.status === "error" || stream.last.status === "closed";
    if (failed && Date.now() - (stream.restartedAt ?? 0) > RETRY_MS / 2) {
      stream.stop?.();
      stream.stop = undefined;
      stream.restartedAt = Date.now();
    }
    stream.stop ??= venueClient.subscribeMarketSummaries(
      venue,
      {
        onUpdate: (data) => emit({ status: "live", data }),
        onClosed: () =>
          emit(
            stream.last.status === "live"
              ? { status: "closed", data: stream.last.data }
              : { status: "error", message: t("error.feedClosed") },
          ),
        onError: (message) => emit({ status: "error", message }),
      },
      live,
    );
    return () => {
      stream.listeners.delete(setFeed);
      if (stream.listeners.size === 0) {
        stream.stop?.();
        sharedSummaries.delete(key);
      }
    };
  }, [venue, key, live, enabled, retry]);
  return feed;
}

export function useAccount(venue: VenueId, address: string | undefined): Feed<AccountSnapshot> {
  return useStream(address && `${venue}:${address}`, (handlers) =>
    venueClient.subscribeAccount(venue, address ?? "", handlers),
  );
}

/** The news sites' latest headlines, newest first, while `enabled`. */
export function useNewsWire(enabled: boolean): Feed<Article[]> {
  return usePolled<Article[]>(
    enabled ? "wire" : undefined,
    () => newsClient.feed(),
    ANNOUNCEMENTS_REFRESH_MS,
  );
}

/** How often the calendar is asked for; Rust reads it afresh hourly at most. */
const CALENDAR_REFRESH_MS = 15 * 60_000;

/** This week's economic calendar, soonest first. */
export function useEconomicCalendar(): Feed<CalendarEvent[]> {
  return usePolled<CalendarEvent[]>("calendar", () => calendarClient.events(), CALENDAR_REFRESH_MS);
}

/** How often the outcome markets' odds are asked for. */
const ODDS_REFRESH_MS = 60_000;

/** Hyperliquid's outcome markets as odds, while `enabled`. */
export function useEventOdds(enabled: boolean): Feed<EventOdds[]> {
  return usePolled<EventOdds[]>(
    enabled ? "event-odds" : undefined,
    () => calendarClient.odds(),
    ODDS_REFRESH_MS,
  );
}

/** How often the notices are asked for; Rust keeps them 45 seconds. */
const NOTICES_REFRESH_MS = 45_000;

/** The exchanges' listing notices, newest first, while `enabled`. */
export function useExchangeNotices(
  enabled: boolean,
): Feed<{ items: ExchangeNotice[]; failed: NoticeExchange[] }> {
  return usePolled(
    enabled ? "notices" : undefined,
    () => noticesClient.latest(),
    NOTICES_REFRESH_MS,
  );
}

/** How often the index is asked for; Rust reads it afresh hourly at most. */
const FEAR_GREED_REFRESH_MS = 15 * 60_000;

/** The crypto Fear & Greed Index, today first. */
export function useFearGreed(): Feed<FearGreedDay[]> {
  return usePolled<FearGreedDay[]>(
    "fear-greed",
    () => sentimentClient.fearGreed(),
    FEAR_GREED_REFRESH_MS,
    undefined,
    true,
  );
}

/** CoinGecko keeps it 10 minutes in Rust; read again on that beat. */
const OVERVIEW_REFRESH_MS = 10 * 60_000;

/** The crypto market as a whole (market cap, its week, the altcoin index). */
export function useCryptoOverview(): Feed<CryptoOverview> {
  return usePolled<CryptoOverview>(
    "crypto-overview",
    () => coinClient.overview(),
    OVERVIEW_REFRESH_MS,
    undefined,
    true,
  );
}

/**
 * Market caps for `bases` (a venue's crypto markets' base coins), by base,
 * while `bases` is set: CoinGecko's, kept 10 minutes in Rust.
 */
export function useMarketCaps(
  venue: VenueId,
  bases: readonly string[] | undefined,
): Feed<Record<string, number>> {
  return usePolled<Record<string, number>>(
    bases && bases.length > 0 ? `caps:${venue}:${bases.join(",")}` : undefined,
    () => coinClient.marketCaps(bases ?? []),
    OVERVIEW_REFRESH_MS,
    undefined,
    true,
  );
}

/** The releases the charts mark, as the calendar has them. */
export function useChartNews() {
  const feed = useEconomicCalendar();
  const events = feed.status === "live" ? feed.data : undefined;
  return useMemo(() => events && chartNews(events, Date.now()), [events]);
}

/** A venue's latest announcements, newest first, while `enabled`. */
export function useAnnouncements(venue: VenueId, enabled: boolean): Feed<Announcement[]> {
  return usePolled<Announcement[]>(
    enabled ? venue : undefined,
    () => venueClient.announcements(venue),
    ANNOUNCEMENTS_REFRESH_MS,
  );
}
