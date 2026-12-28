import type { Candle, CandleInterval, Market, VenueId } from "@pewterdesk/core";
import { type DeltaFeed, INTERVAL_MS, type MinuteDelta } from "@pewterdesk/ui";
import { venueClient } from "../api/venueClient";
import { binanceMarkets } from "./binanceMarkets";
import { showsDemoData } from "./demoData";
import { coinOf, marketForCoin } from "./multiVenue";
import { VENUES } from "./venues";

// What was bought and sold at market in each stretch of a chart, for its
// delta studies, out of candles that say so (`Candle.buyVolume`: Binance's
// and Aster's). They're read shorter than the chart's own, so a bar's CVD
// has a high and a low. A venue whose candles don't say is read from
// Binance's market for the same coin, by name. Public market data only.

/** Venues whose candles say how much was bought at market. */
const BUY_VOLUME_VENUES: ReadonlySet<VenueId> = new Set<VenueId>(["binance", "aster"]);

/** The candles read for each of the chart's: a few to a bar, or one where there's no shorter. */
export const PIECES: Record<CandleInterval, CandleInterval> = {
  "1m": "1m",
  "3m": "1m",
  "5m": "1m",
  "15m": "3m",
  "30m": "5m",
  "1h": "5m",
  "2h": "15m",
  "4h": "30m",
  "8h": "1h",
  "12h": "1h",
  "1d": "2h",
  "3d": "12h",
  "1w": "1d",
  "1M": "1d",
  "3M": "1d",
  "6M": "1d",
  "12M": "1d",
};

const PAGE = 1000;
/** Candles kept to one feed; bars older than that stay blank. */
export const MAX_PIECES = 40_000;
const RETRY_MS = 15_000;
/** The same coin trades within this much of itself on two venues; further off is another coin. */
const SAME_PRICE = 0.02;

/** Where a feed reads its candles. */
export interface DeltaMarket {
  venue: VenueId;
  market: string;
  /** The chart's units to one of this market's. */
  units: number;
  /** The venue's name, where it isn't the chart's. */
  elsewhere?: string;
}

export interface DeltaClient {
  /** The market to read, or undefined where nobody publishes it. Rejects when it can't be told yet. */
  find: () => Promise<DeltaMarket | undefined>;
  /** Up to `count` candles that opened before `before`, oldest first. */
  candles: (from: DeltaMarket, before: number, count: number) => Promise<Candle[]>;
  /** Live candles, the first batch the recent ones; `onEnd` when they stop by themselves. */
  live: (
    from: DeltaMarket,
    onCandles: (candles: Candle[]) => void,
    onEnd: () => void,
  ) => () => void;
}

/** Candles as deltas in the chart's units, leaving out any that don't say who bought. */
export function toDeltas(candles: readonly Candle[], units: number): MinuteDelta[] {
  return candles.flatMap((c) =>
    c.buyVolume === undefined
      ? []
      : [{ start: c.openTime, delta: (2 * Number(c.buyVolume) - Number(c.volume)) * units }],
  );
}

/** One market's deltas at one candle length, shared by the charts showing it. */
export class CandleDeltaFeed implements DeltaFeed {
  private held: MinuteDelta[] = [];
  private from?: DeltaMarket;
  private status: "loading" | "ready" | "none" = "loading";
  /** How far back the charts go. */
  private target = Number.POSITIVE_INFINITY;
  /** The venue has nothing older. */
  private whole = false;
  private paging = false;
  /** Counts starts, so what an earlier one still waits for is dropped. */
  private run = 0;
  private stopLive?: () => void;
  private timer?: ReturnType<typeof setTimeout>;
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly client: DeltaClient,
    /** The most time from one candle's opening to the next. */
    private readonly step: number,
  ) {}

  state = () => this.status;
  elsewhere = () => this.from?.elsewhere;
  deltas = () => this.held;
  get idle() {
    return this.listeners.size === 0;
  }

  reach = (from: number) => {
    if (from >= this.target) return;
    this.target = from;
    void this.page();
  };

  subscribe = (onChange: () => void) => {
    // Its own function, so one caller subscribed twice counts as two.
    const listener = () => onChange();
    this.listeners.add(listener);
    if (this.listeners.size === 1) void this.start();
    return () => {
      if (this.listeners.delete(listener) && this.idle) this.stop();
    };
  };

  private tell() {
    for (const l of this.listeners) l();
  }

  private stop() {
    this.run++;
    this.paging = false;
    clearTimeout(this.timer);
    this.stopLive?.();
    this.stopLive = undefined;
  }

  private again(run: number) {
    if (run !== this.run) return;
    this.stop();
    this.timer = setTimeout(() => void this.start(), RETRY_MS);
  }

  private async start() {
    const run = ++this.run;
    try {
      const from = this.from ?? (await this.client.find());
      if (run !== this.run) return;
      if (!from) {
        this.status = "none";
        this.tell();
        return;
      }
      this.from = from;
      this.stopLive = this.client.live(
        from,
        (candles) => run === this.run && this.merge(toDeltas(candles, from.units)),
        () => this.again(run),
      );
    } catch {
      this.again(run);
    }
  }

  /** The newest candles over what's held; what they don't meet up with is dropped, not left with a hole. */
  private merge(fresh: MinuteDelta[]) {
    const first = fresh[0];
    if (!first) return;
    const last = this.held.at(-1);
    if (!last || first.start - last.start > this.step) {
      this.held = fresh;
      this.whole = false;
    } else {
      let keep = this.held.length;
      while (keep > 0 && (this.held[keep - 1] as MinuteDelta).start >= first.start) keep--;
      // An older batch than what's held (a late one) leaves the newer candles be.
      const end = (fresh.at(-1) as MinuteDelta).start;
      const newer = this.held.slice(keep).filter((d) => d.start > end);
      this.held = [...this.held.slice(0, keep), ...fresh, ...newer];
    }
    this.status = "ready";
    this.tell();
    void this.page();
  }

  /** Reads older pages until the charts are covered. */
  private async page() {
    const { from, run } = this;
    if (this.paging || !from || this.idle) return;
    this.paging = true;
    try {
      while (!this.whole && this.held.length < MAX_PIECES) {
        const first = this.held[0];
        if (!first || first.start <= this.target) break;
        const candles = await this.client.candles(from, first.start, PAGE);
        if (run !== this.run) return;
        const older = toDeltas(candles, from.units).filter((d) => d.start < first.start);
        // The live candles may have started over while this page was read.
        if (this.held[0] !== first) continue;
        if (older.length === 0) this.whole = true;
        else this.held = [...older, ...this.held];
        this.tell();
      }
    } catch {
      // Offline or limited: what's read stays, and the rest is asked for again.
      this.again(run);
    } finally {
      if (run === this.run) this.paging = false;
    }
  }
}

/** Binance's market for the coin of `market`, if it trades at the same price there. */
async function onBinance(venue: VenueId, market: Market): Promise<DeltaMarket | undefined> {
  if (showsDemoData("binance")) return undefined;
  const { coin, units } = coinOf(market.base);
  const there = marketForCoin(await binanceMarkets(), coin, "USDT");
  if (!there) return undefined;
  const ratio = coinOf(there.base).units / units;
  const now = Date.now();
  const [ours, theirs] = await Promise.all([
    venueClient.candles(venue, market.id, "1h", now, 1),
    venueClient.candles("binance", there.id, "1h", now, 1),
  ]);
  const a = Number(ours.at(-1)?.close);
  const b = Number(theirs.at(-1)?.close) / ratio;
  if (!(Math.abs(a / b - 1) <= SAME_PRICE)) return undefined;
  return { venue: "binance", market: there.id, units: ratio, elsewhere: VENUES.binance.label };
}

/** Where who bought in a venue's market (by its id) can be read; undefined where nobody says. */
export async function deltaMarket(venue: VenueId, id: string): Promise<DeltaMarket | undefined> {
  if (BUY_VOLUME_VENUES.has(venue)) return { venue, market: id, units: 1 };
  const market = (await venueClient.markets(venue)).find((m) => m.id === id);
  return market && onBinance(venue, market);
}

/** Feeds kept once nothing draws them, so going back to a chart is quick. */
const KEPT = 8;
const feeds = new Map<string, CandleDeltaFeed>();

/** The deltas for a chart of `market` at `interval`. */
export function deltaFeed(venue: VenueId, market: Market, interval: CandleInterval): DeltaFeed {
  const pieces = PIECES[interval];
  const key = `${venue}:${market.id}:${pieces}`;
  let feed = feeds.get(key);
  if (!feed) {
    const own = BUY_VOLUME_VENUES.has(venue);
    feed = new CandleDeltaFeed(
      {
        find: () =>
          own ? Promise.resolve({ venue, market: market.id, units: 1 }) : onBinance(venue, market),
        candles: (from, before, count) =>
          venueClient.candles(from.venue, from.market, pieces, before, count),
        live: (from, onCandles, onEnd) =>
          venueClient.subscribeCandles(from.venue, from.market, pieces, {
            onUpdate: onCandles,
            onClosed: onEnd,
            onError: onEnd,
          }),
      },
      INTERVAL_MS[pieces],
    );
  }
  feeds.delete(key);
  feeds.set(key, feed);
  const idle = [...feeds].filter(([k, f]) => k !== key && f.idle);
  for (const [k] of idle.slice(0, Math.max(0, idle.length - KEPT))) feeds.delete(k);
  return feed;
}
