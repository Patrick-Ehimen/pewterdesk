import type { OrderBook } from "@pewterdesk/core";
import type { FlowTrade } from "./mapStats";

// Order flow, worked out from data the app already reads: a footprint
// (each candle's traded volume split into buyers and sellers at each price,
// from the trades stream), the order book's history as a heatmap (samples
// of the book stream), and one book merged from several venues. Plain
// arithmetic, no React and no drawing.

/** One price row of a footprint candle. */
export interface FootprintCell {
  /** The row's lower edge. */
  price: number;
  /** Taker buys (lifting the ask), in base units. */
  buy: number;
  /** Taker sells (hitting the bid). */
  sell: number;
  /** Buyers beat the sellers one row lower by the imbalance ratio. */
  buyImbalance: boolean;
  /** Sellers beat the buyers one row higher by it. */
  sellImbalance: boolean;
}

export interface FootprintBar {
  /** Highest price first. */
  cells: FootprintCell[];
  buy: number;
  sell: number;
  /** The row with the most volume (its index in `cells`). */
  poc: number;
}

/** A bar's trades by tick: how much was bought and sold at each. */
export interface FlowBar {
  /** Tick index (price / tick, rounded) to [buy, sell]. */
  ticks: Map<number, [number, number]>;
}

/** Buyers or sellers this many times the other side, diagonally, is an imbalance. */
export const IMBALANCE_RATIO = 3;

/**
 * `trades` sorted into bars `barSeconds` wide, by the bar's start (seconds,
 * as the chart keys its bars), each a tally by tick.
 */
export function flowBars(
  trades: readonly FlowTrade[],
  barSeconds: number,
  tick: number,
): Map<number, FlowBar> {
  const out = new Map<number, FlowBar>();
  if (!(barSeconds > 0) || !(tick > 0)) return out;
  for (const tr of trades) {
    const start = Math.floor(tr.time / 1000 / barSeconds) * barSeconds;
    let bar = out.get(start);
    if (!bar) {
      bar = { ticks: new Map() };
      out.set(start, bar);
    }
    const at = Math.round(tr.price / tick);
    const was = bar.ticks.get(at) ?? [0, 0];
    if (tr.side === "buy") was[0] += tr.size;
    else was[1] += tr.size;
    bar.ticks.set(at, was);
  }
  return out;
}

// The footprint's history, a minute at a time: every chart interval is a
// whole number of minutes, so a bar's tally is the sum of its minutes'.

export const MINUTE_MS = 60_000;

/** One minute of trades by price, as recorded or fetched. */
export interface FlowMinute {
  /** The minute's start, milliseconds since the epoch. */
  start: number;
  /** The prices traded at, each with what was bought and sold there. */
  prices: number[];
  buys: number[];
  sells: number[];
  /** Every trade of the minute is in it: false where recording began or stopped inside it. */
  complete: boolean;
  /** Its largest market orders; none on a minute recorded before they were kept. */
  big?: BigOrder[];
}

/** A market order, put together from its trades (`tallyOrders`). */
export interface BigOrder {
  /** Milliseconds since the epoch. */
  time: number;
  side: "buy" | "sell";
  /** The average price it traded at. */
  price: number;
  /** In base units. */
  size: number;
  /** The venue it traded on, where that isn't the chart's own market. */
  venue?: string;
}

/** Trades by minute and price: minute start to price to [buy, sell]. */
export type MinuteTally = Map<number, Map<number, [number, number]>>;

/** Adds `trades` into `tally` by minute and price. */
export function tallyMinutes(
  trades: readonly FlowTrade[],
  tally: MinuteTally = new Map(),
): MinuteTally {
  for (const tr of trades) {
    const start = Math.floor(tr.time / MINUTE_MS) * MINUTE_MS;
    let byPrice = tally.get(start);
    if (!byPrice) {
      byPrice = new Map();
      tally.set(start, byPrice);
    }
    const was = byPrice.get(tr.price) ?? [0, 0];
    if (tr.side === "buy") was[0] += tr.size;
    else was[1] += tr.size;
    byPrice.set(tr.price, was);
  }
  return tally;
}

/** A minute's tally as a `FlowMinute`. */
export function flowMinute(
  start: number,
  byPrice: Map<number, [number, number]>,
  complete: boolean,
  big: BigOrder[] = [],
): FlowMinute {
  const prices: number[] = [];
  const buys: number[] = [];
  const sells: number[] = [];
  for (const [price, [buy, sell]] of byPrice) {
    prices.push(price);
    buys.push(buy);
    sells.push(sell);
  }
  return { start, prices, buys, sells, complete, big };
}

/** What market buys came to over market sells in a minute, or in a short candle, in base units. */
export interface MinuteDelta {
  /** Milliseconds since the epoch. */
  start: number;
  delta: number;
}

/**
 * Where the delta studies read what was bought and sold at market when the
 * candles say it (Binance's and Aster's do): the chart's market, or the same
 * coin on another venue. The app implements it, a short candle to a
 * `MinuteDelta`, and it goes on by itself while anything is subscribed.
 */
export interface DeltaFeed {
  /** `none`: nobody publishes it for this coin. */
  state: () => "loading" | "ready" | "none";
  /** The other venue's name, where it isn't the chart's own market. */
  elsewhere: () => string | undefined;
  /** What's loaded, oldest first, with no holes. */
  deltas: () => readonly MinuteDelta[];
  /** Loads back to `from` (ms), if it isn't already. */
  reach: (from: number) => void;
  subscribe: (onChange: () => void) => () => void;
}

export function minuteDelta(m: FlowMinute): MinuteDelta {
  let delta = 0;
  for (let i = 0; i < m.prices.length; i++) delta += (m.buys[i] ?? 0) - (m.sells[i] ?? 0);
  return { start: m.start, delta };
}

const MONTH_S = 28 * 86_400;

type Column = (number | null)[];

/** Where a bar ends, `span` being the shortest on the chart: by the calendar for months and longer. */
function barEnd(start: number, span: number): number {
  if (span < MONTH_S || !Number.isFinite(span)) return start + span;
  const at = new Date(start * 1000);
  const months = Math.round(span / (30.4 * 86_400));
  return Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + months, 1) / 1000;
}

/** The delta of each bar, and the running total's open, high, low and close over it. */
export interface DeltaBars {
  delta: Column;
  open: Column;
  high: Column;
  low: Column;
  close: Column;
}

/**
 * Market buys less market sells for each bar starting at `times` (ascending,
 * seconds), and the cumulative volume delta over it as a candle: from where
 * the bar before left it, through every minute in turn. Null on a bar with
 * nothing recorded, so a gap in the recording shows as one, and everywhere
 * on bars that don't follow the clock (Renko's). Minutes before the first
 * bar or past the last one's end, as in a replay, aren't counted.
 */
export function deltaBars(minutes: readonly MinuteDelta[], times: readonly number[]): DeltaBars {
  const blank = (): Column => new Array(times.length).fill(null);
  const out = { delta: blank(), open: blank(), high: blank(), low: blank(), close: blank() };
  let span = Number.POSITIVE_INFINITY;
  for (let i = 1; i < times.length; i++) {
    const gap = (times[i] as number) - (times[i - 1] as number);
    if (gap <= 0) return out;
    span = Math.min(span, gap);
  }
  let at = 0;
  let sum = 0;
  for (const m of minutes) {
    const seconds = m.start / 1000;
    while (at + 1 < times.length && (times[at + 1] as number) <= seconds) at++;
    const start = times[at];
    if (start === undefined || seconds < start) continue;
    if (seconds >= barEnd(start, span)) continue;
    const before = sum;
    sum += m.delta;
    out.open[at] ??= before;
    out.delta[at] = (out.delta[at] ?? 0) + m.delta;
    out.high[at] = Math.max(out.high[at] ?? before, sum);
    out.low[at] = Math.min(out.low[at] ?? before, sum);
    out.close[at] = sum;
  }
  return out;
}

/** `minutes` added into bars `barSeconds` wide, as `flowBars` does trades. */
export function flowBarsFromMinutes(
  minutes: readonly FlowMinute[],
  barSeconds: number,
  tick: number,
): Map<number, FlowBar> {
  const out = new Map<number, FlowBar>();
  if (!(barSeconds > 0) || !(tick > 0)) return out;
  for (const m of minutes) {
    const start = Math.floor(m.start / 1000 / barSeconds) * barSeconds;
    let bar = out.get(start);
    if (!bar) {
      bar = { ticks: new Map() };
      out.set(start, bar);
    }
    for (let i = 0; i < m.prices.length; i++) {
      const at = Math.round((m.prices[i] as number) / tick);
      const was = bar.ticks.get(at) ?? [0, 0];
      was[0] += m.buys[i] ?? 0;
      was[1] += m.sells[i] ?? 0;
      bar.ticks.set(at, was);
    }
  }
  return out;
}

/**
 * A bar's tally in rows `rowTicks` ticks tall, highest first, with its
 * point of control and the diagonal imbalances (a row's buyers against the
 * sellers one row lower, as footprint charts compare them: the ask lifted
 * at a price against the bid hit a level below).
 */
export function footprintBar(
  bar: FlowBar,
  tick: number,
  rowTicks: number,
  ratio = IMBALANCE_RATIO,
): FootprintBar {
  const per = Math.max(1, Math.round(rowTicks));
  const rows = new Map<number, [number, number]>();
  for (const [at, [buy, sell]] of bar.ticks) {
    const row = Math.floor(at / per);
    const was = rows.get(row) ?? [0, 0];
    was[0] += buy;
    was[1] += sell;
    rows.set(row, was);
  }
  if (rows.size === 0) return { cells: [], buy: 0, sell: 0, poc: -1 };
  const keys = [...rows.keys()];
  const top = Math.max(...keys);
  const bottom = Math.min(...keys);
  const cells: FootprintCell[] = [];
  let buy = 0;
  let sell = 0;
  let poc = 0;
  let most = -1;
  for (let row = top; row >= bottom; row--) {
    const [b, s] = rows.get(row) ?? [0, 0];
    buy += b;
    sell += s;
    if (b + s > most) {
      most = b + s;
      poc = cells.length;
    }
    cells.push({
      price: row * per * tick,
      buy: b,
      sell: s,
      buyImbalance: false,
      sellImbalance: false,
    });
  }
  // cells[i + 1] is the row below cells[i].
  for (let i = 0; i < cells.length; i++) {
    const cell = cells[i] as FootprintCell;
    const below = cells[i + 1];
    const above = cells[i - 1];
    // Against nothing at all, any volume counts.
    cell.buyImbalance = below !== undefined && cell.buy > 0 && cell.buy >= ratio * below.sell;
    cell.sellImbalance = above !== undefined && cell.sell > 0 && cell.sell >= ratio * above.buy;
  }
  return { cells, buy, sell, poc };
}

/** 1, 2, 2.5 or 5 times a power of ten: the step nearest above `raw`. */
export function niceStep(raw: number): number {
  if (!(raw > 0)) return 1;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].find((m) => m * power >= raw) ?? 10;
  return step * power;
}

/**
 * How many ticks a footprint row spans, so rows on screen are about
 * `rowPx` tall: `pricePerPx` is the chart's price per pixel.
 */
export function rowTicksFor(pricePerPx: number, tick: number, rowPx = 14): number {
  if (!(tick > 0) || !(pricePerPx > 0)) return 1;
  const size = niceStep(pricePerPx * rowPx);
  return Math.max(1, Math.round(size / tick));
}

/** A volume in few characters: 950, 1.2K, 3.4M. */
export function shortVolume(value: number): string {
  const v = Math.abs(value);
  const sign = value < 0 ? "-" : "";
  if (v >= 1e9) return `${sign}${(v / 1e9).toFixed(v >= 1e10 ? 0 : 1)}B`;
  if (v >= 1e6) return `${sign}${(v / 1e6).toFixed(v >= 1e7 ? 0 : 1)}M`;
  if (v >= 1e3) return `${sign}${(v / 1e3).toFixed(v >= 1e4 ? 0 : 1)}K`;
  if (v >= 100) return `${sign}${Math.round(v)}`;
  if (v >= 1) return `${sign}${Number(v.toFixed(1))}`;
  if (v === 0) return "0";
  return `${sign}${Number(v.toPrecision(2))}`;
}

// The book's history, for the heatmap.

/** One look at the book: prices and sizes, both sides together. */
export interface BookSample {
  /** Milliseconds since the epoch. */
  time: number;
  prices: Float32Array | Float64Array;
  sizes: Float32Array | Float64Array;
  /** The best bid and ask then, for the line between them. */
  bid: number;
  ask: number;
}

/** The book's levels kept per side in a sample. */
export const HEAT_LEVELS = 150;
/** Samples kept: an hour at one a second. */
export const HEAT_KEEP = 3600;
/** The most often a sample is taken. */
export const HEAT_EVERY_MS = 1000;

/** The book as a sample: up to `levels` of each side. */
export function bookSample(book: OrderBook, time: number, levels = HEAT_LEVELS): BookSample {
  const bids = book.bids.slice(0, levels);
  const asks = book.asks.slice(0, levels);
  const n = bids.length + asks.length;
  // Single precision: plenty to draw by, and half the room an hour takes.
  const prices = new Float32Array(n);
  const sizes = new Float32Array(n);
  let i = 0;
  for (const level of [...bids, ...asks]) {
    prices[i] = Number(level.price);
    sizes[i] = Number(level.size);
    i++;
  }
  return {
    time,
    prices,
    sizes,
    bid: Number(bids[0]?.price ?? Number.NaN),
    ask: Number(asks[0]?.price ?? Number.NaN),
  };
}

/**
 * A market's book over time, a sample at most every `everyMs`, the oldest
 * dropped past `keep`. Starts over when the market changes.
 */
export class BookHistory {
  private key = "";
  samples: BookSample[] = [];
  constructor(
    private readonly keep = HEAT_KEEP,
    private readonly everyMs = HEAT_EVERY_MS,
  ) {}

  /** Takes `book` in, if it's been long enough since the last. Whether it did. */
  add(key: string, book: OrderBook, now: number): boolean {
    if (key !== this.key) {
      this.key = key;
      this.samples = [];
    }
    const last = this.samples[this.samples.length - 1];
    if (last && now - last.time < this.everyMs) return false;
    if (book.bids.length === 0 && book.asks.length === 0) return false;
    this.samples.push(bookSample(book, now));
    if (this.samples.length > this.keep) this.samples.splice(0, this.samples.length - this.keep);
    return true;
  }

  clear() {
    this.key = "";
    this.samples = [];
  }
}

/**
 * The size a heatmap cell is fully lit at: a high percentile of the sizes
 * in `samples`, so one wall doesn't leave the rest dark.
 */
export function heatScale(samples: readonly BookSample[], pct = 0.97): number {
  const all: number[] = [];
  const step = Math.max(1, Math.floor(samples.length / 300));
  for (let i = 0; i < samples.length; i += step) {
    const s = samples[i] as BookSample;
    for (const size of s.sizes) if (size > 0) all.push(size);
  }
  if (all.length === 0) return 0;
  all.sort((a, b) => a - b);
  return all[Math.min(all.length - 1, Math.floor(all.length * pct))] ?? 0;
}

/**
 * The fractional bar index of `seconds` among bars starting at `times`
 * (ascending, seconds), for placing a sample between bars; undefined
 * before the first.
 */
export function barIndexAt(times: readonly number[], seconds: number, barSeconds: number) {
  const n = times.length;
  if (n === 0 || seconds < (times[0] as number)) return undefined;
  let lo = 0;
  let hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if ((times[mid] as number) <= seconds) lo = mid;
    else hi = mid - 1;
  }
  const start = times[lo] as number;
  const end = lo + 1 < n ? (times[lo + 1] as number) : start + barSeconds;
  const span = end - start;
  // The bar's centre sits at its index: a bar runs from i - 0.5 to i + 0.5.
  return lo - 0.5 + (span > 0 ? Math.min(1, (seconds - start) / span) : 0);
}

// One book from several venues.

/** One venue's book for the merged view, with how its market counts the coin. */
export interface VenueBook {
  venue: string;
  book: OrderBook;
  /** Coins per contract unit: 1000 for 1000PEPE or kPEPE, else 1. */
  units: number;
}

/** A merged level: its price bucket, the total and each venue's share. */
export interface MergedLevel {
  price: number;
  size: number;
  /** Venue to size, in coins. */
  by: Map<string, number>;
}

export interface MergedBook {
  /** Best (highest) first. */
  bids: MergedLevel[];
  /** Best (lowest) first. */
  asks: MergedLevel[];
  /** The best bid and ask across venues, and whose they are. */
  bestBid?: { price: number; venue: string };
  bestAsk?: { price: number; venue: string };
}

/**
 * The venues' books as one, in coins at coin prices (a 1000PEPE level's
 * price divided by 1000, its size times it), each side bucketed by `step`:
 * bids down to their bucket, asks up to theirs, so a bucket never claims a
 * better price than its orders. `levels` buckets per side at most.
 */
export function mergeBooks(books: readonly VenueBook[], step: number, levels = 40): MergedBook {
  const bids = new Map<number, MergedLevel>();
  const asks = new Map<number, MergedLevel>();
  let bestBid: MergedBook["bestBid"];
  let bestAsk: MergedBook["bestAsk"];
  const add = (
    side: Map<number, MergedLevel>,
    bucket: number,
    price: number,
    venue: string,
    size: number,
  ) => {
    let level = side.get(bucket);
    if (!level) {
      level = { price, size: 0, by: new Map() };
      side.set(bucket, level);
    }
    level.size += size;
    level.by.set(venue, (level.by.get(venue) ?? 0) + size);
  };
  for (const { venue, book, units } of books) {
    const u = units > 0 ? units : 1;
    for (const level of book.bids) {
      const price = Number(level.price) / u;
      const size = Number(level.size) * u;
      if (!(price > 0) || !(size > 0)) continue;
      if (!bestBid || price > bestBid.price) bestBid = { price, venue };
      const bucket = step > 0 ? Math.floor(price / step + 1e-9) : price;
      add(bids, bucket, step > 0 ? bucket * step : price, venue, size);
    }
    for (const level of book.asks) {
      const price = Number(level.price) / u;
      const size = Number(level.size) * u;
      if (!(price > 0) || !(size > 0)) continue;
      if (!bestAsk || price < bestAsk.price) bestAsk = { price, venue };
      const bucket = step > 0 ? Math.ceil(price / step - 1e-9) : price;
      add(asks, bucket, step > 0 ? bucket * step : price, venue, size);
    }
  }
  return {
    bids: [...bids.values()].sort((a, b) => b.price - a.price).slice(0, levels),
    asks: [...asks.values()].sort((a, b) => a.price - b.price).slice(0, levels),
    bestBid,
    bestAsk,
  };
}

/** The cumulative size of `levels` from the best outward. */
export function cumulative(levels: readonly MergedLevel[]): number[] {
  let sum = 0;
  return levels.map((l) => {
    sum += l.size;
    return sum;
  });
}
