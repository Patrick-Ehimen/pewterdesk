import type { CandleInterval } from "@pewterdesk/core";
import { readColor, writeColor } from "./chartColors";
import {
  LONGER_INTERVALS,
  type LongerInterval,
  NAKED_BACKS,
  type NakedBack,
  SESSIONS,
  type SessionId,
} from "./chartLevels";
import { ALL_INTERVALS } from "./indicators";
import type { FlowTrade } from "./mapStats";
import {
  type BigOrder,
  type FlowBar,
  type FlowMinute,
  footprintBar,
  MINUTE_MS,
  niceStep,
} from "./orderFlow";

// The chart's order flow tools, worked out from the trades the app records
// (`FlowMinute`): the large market orders, the price zones where one side
// traded far more than the other, and the highs and lows left with both
// sides still trading. Arithmetic only: `FlowToolLayers.ts` draws them.

/** How many big trades are shown: so many a day, or from a value the trader sets. */
export type BigSize = "many" | "some" | "few" | "custom";
export const BIG_SIZES: readonly BigSize[] = ["many", "some", "few", "custom"];

/** The past days to pick from. */
export const BIG_DAYS: readonly number[] = [1, 3, 7, 30];

/** The timeframes the order book heatmap can be kept to; past a day its week is a few candles. */
export const BOOK_INTERVALS: readonly CandleInterval[] = [
  "1m",
  "3m",
  "5m",
  "15m",
  "30m",
  "1h",
  "2h",
  "4h",
  "8h",
  "12h",
  "1d",
];

/** The key levels: each the high and low of the last whole one. */
export const KEY_PARTS = ["day", "week", "month"] as const;
export type KeyPart = (typeof KEY_PARTS)[number];
/** Those the trader hid, by the timeframe they're hidden on. */
export type KeyHidden = Readonly<Partial<Record<CandleInterval, readonly KeyPart[]>>>;

/** The parts of the levels that take a colour, but for the sessions. */
export const LEVEL_PARTS = [
  "day",
  "week",
  "month",
  "opening",
  "nakedPoc",
  "nakedValue",
  "gapUp",
  "gapDown",
  "swing",
  "swingPoc",
  "longerUp",
  "longerDown",
] as const;
export type LevelPart = (typeof LEVEL_PARTS)[number];
export type LevelColors = Readonly<Partial<Record<LevelPart, string>>>;
export type SessionColors = Readonly<Partial<Record<SessionId, string>>>;

/** Which order flow tools a chart has on, and how they're set. */
export interface FlowTools {
  big: boolean;
  bigSize: BigSize;
  /** The least value, in the quote currency, for `custom`. */
  bigMin: number;
  /** How many past days of them are loaded. */
  bigDays: number;
  zones: boolean;
  auctions: boolean;
  /** The last day's, week's and month's highs and lows. */
  keyLevels: boolean;
  keyHidden: KeyHidden;
  /** Asia, Europe and the US, each boxed over its range. */
  sessions: boolean;
  /** The colours the trader picked for them, their opacity the box's fill; the theme's for the rest. */
  sessionColors: SessionColors;
  /** The range of each day's first hour. */
  opening: boolean;
  /** Where past days traded most and price hasn't been back. */
  naked: boolean;
  nakedBack: NakedBack;
  /** The value area's edges too, not only where most traded. */
  nakedValue: boolean;
  /** Fair value gaps still open. */
  gaps: boolean;
  /** A volume profile over each swing. */
  swings: boolean;
  /** Longer candles behind the chart's. */
  longer: boolean;
  longerBy: LongerInterval | "auto";
  /** The colours the trader picked for the levels' parts; the theme's for the rest. */
  levelColors: LevelColors;
  /** Other markets of the venue drawn over this one, by id. */
  compare: readonly string[];
  /** The timeframes the order book heatmap shows on while it's on; none picked is every one. */
  bookOn: readonly CandleInterval[];
}

/** The most markets compared with one chart's. */
export const COMPARE_MAX = 3;

export const DEFAULT_FLOW_TOOLS: FlowTools = {
  big: false,
  bigSize: "some",
  bigMin: 100_000,
  bigDays: 3,
  zones: false,
  auctions: false,
  keyLevels: false,
  keyHidden: {},
  sessions: false,
  sessionColors: {},
  opening: false,
  naked: false,
  nakedBack: "30d",
  nakedValue: true,
  gaps: false,
  swings: false,
  longer: false,
  longerBy: "auto",
  levelColors: {},
  compare: [],
  bookOn: [],
};

const COLOR = /^(#[\da-f]{6}|rgba?\([\d\s.,]+\))$/i;

/** The colours of `ids` that can be read. */
function colorsFrom<Id extends string>(
  raw: unknown,
  ids: readonly Id[],
): Partial<Record<Id, string>> {
  const s = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};
  const out: Partial<Record<Id, string>> = {};
  for (const id of ids) {
    const color = s[id];
    if (typeof color === "string" && COLOR.test(color)) out[id] = writeColor(readColor(color));
  }
  return out;
}

function keyHiddenFrom(raw: unknown): KeyHidden {
  const s = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};
  const out: Partial<Record<CandleInterval, readonly KeyPart[]>> = {};
  for (const interval of ALL_INTERVALS) {
    const parts = s[interval];
    const hidden = Array.isArray(parts) ? KEY_PARTS.filter((p) => parts.includes(p)) : [];
    if (hidden.length > 0) out[interval] = hidden;
  }
  return out;
}

/** Saved settings, as far as they read; the default for the rest. */
export function flowToolsFrom(raw: unknown): FlowTools {
  const s = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};
  const min = s.bigMin;
  return {
    big: s.big === true,
    bigSize: BIG_SIZES.find((b) => b === s.bigSize) ?? DEFAULT_FLOW_TOOLS.bigSize,
    bigMin:
      typeof min === "number" && Number.isFinite(min) && min > 0 ? min : DEFAULT_FLOW_TOOLS.bigMin,
    bigDays: BIG_DAYS.find((d) => d === s.bigDays) ?? DEFAULT_FLOW_TOOLS.bigDays,
    zones: s.zones === true,
    auctions: s.auctions === true,
    keyLevels: s.keyLevels === true,
    keyHidden: keyHiddenFrom(s.keyHidden),
    sessions: s.sessions === true,
    sessionColors: colorsFrom(
      s.sessionColors,
      SESSIONS.map((x) => x.id),
    ),
    opening: s.opening === true,
    naked: s.naked === true,
    nakedBack: NAKED_BACKS.find((b) => b === s.nakedBack) ?? DEFAULT_FLOW_TOOLS.nakedBack,
    nakedValue: s.nakedValue !== false,
    gaps: s.gaps === true,
    swings: s.swings === true,
    longer: s.longer === true,
    longerBy: LONGER_INTERVALS.find((i) => i === s.longerBy) ?? "auto",
    levelColors: colorsFrom(s.levelColors, LEVEL_PARTS),
    compare: Array.isArray(s.compare)
      ? [...new Set(s.compare.filter((id): id is string => typeof id === "string"))].slice(
          0,
          COMPARE_MAX,
        )
      : [],
    bookOn: Array.isArray(s.bookOn)
      ? BOOK_INTERVALS.filter((i) => (s.bookOn as unknown[]).includes(i))
      : [],
  };
}

/** Whether a tool that reads the market's trades is on, so they're needed. The levels go by candles. */
export const flowToolsOn = (tools: FlowTools) => tools.big || tools.zones || tools.auctions;

/** Whether the order book heatmap shows on `interval`'s candles, while it's on. */
export const bookShownOn = (tools: FlowTools | undefined, interval: CandleInterval) =>
  !tools || tools.bookOn.length === 0 || tools.bookOn.includes(interval);

/** The picked timeframes with `interval` turned on or off, shortest first. */
export const withBookOn = (picked: readonly CandleInterval[], interval: CandleInterval) =>
  BOOK_INTERVALS.filter((i) => (i === interval ? !picked.includes(i) : picked.includes(i)));

/** `hidden` with one key level shown or hidden on `interval` alone. */
export function withKeyPart(
  hidden: KeyHidden,
  interval: CandleInterval,
  part: KeyPart,
  show: boolean,
): KeyHidden {
  const was = hidden[interval] ?? [];
  const { [interval]: _, ...rest } = hidden;
  const now = KEY_PARTS.filter((p) => (p === part ? !show : was.includes(p)));
  return now.length > 0 ? { ...rest, [interval]: now } : rest;
}

/** What `interval` hides, hidden on every timeframe, and nothing else. */
export function keyOnEvery(hidden: KeyHidden, interval: CandleInterval): KeyHidden {
  const parts = hidden[interval];
  return parts ? Object.fromEntries(ALL_INTERVALS.map((i) => [i, parts])) : {};
}

/** Whether every timeframe hides the same key levels. */
export const keySameOnEvery = (hidden: KeyHidden) =>
  new Set(ALL_INTERVALS.map((i) => (hidden[i] ?? []).join())).size === 1;

// Big trades.

/** The largest orders kept of each minute. */
export const BIG_KEPT = 12;

/** Trades by minute, those of one order together. */
export type OrderTally = Map<number, Map<string, BigOrder>>;

/**
 * Adds `trades` into `tally` as orders: one market order fills at several
 * prices as several trades with one time, so trades on the same side at the
 * same millisecond count as one. The venues don't name the order, so two
 * traders' at that very moment are counted together. `price` is held as the
 * average paid.
 */
export function tallyOrders(
  trades: readonly FlowTrade[],
  tally: OrderTally = new Map(),
): OrderTally {
  for (const tr of trades) {
    const minute = Math.floor(tr.time / MINUTE_MS) * MINUTE_MS;
    let orders = tally.get(minute);
    if (!orders) {
      orders = new Map();
      tally.set(minute, orders);
    }
    const key = `${tr.side}${tr.time}`;
    const was = orders.get(key);
    if (was) {
      const size = was.size + tr.size;
      was.price = (was.price * was.size + tr.price * tr.size) / size;
      was.size = size;
    } else {
      orders.set(key, { time: tr.time, side: tr.side, price: tr.price, size: tr.size });
    }
  }
  return tally;
}

export const orderValue = (o: BigOrder) => o.price * o.size;

/** The largest of a minute's orders by value, largest first. */
export function largestOrders(
  orders: ReadonlyMap<string, BigOrder> | undefined,
  keep = BIG_KEPT,
): BigOrder[] {
  if (!orders) return [];
  return [...orders.values()]
    .sort((a, b) => orderValue(b) - orderValue(a))
    .slice(0, keep)
    .map((o) => ({ ...o }));
}

/** A stretch of time's largest orders: a past day's, or the minutes recorded. */
export interface BigSpan {
  orders: readonly BigOrder[];
  /** How many minutes it covers. */
  minutes: number;
}

/** The orders a day each setting shows. */
const BIG_A_DAY: Record<Exclude<BigSize, "custom">, number> = { many: 600, some: 240, few: 80 };
/** The most drawn on one candle (or a few thin ones together), so it isn't a blob. */
export const BIG_A_CANDLE: Record<BigSize, number> = { many: 5, some: 3, few: 1, custom: 20 };
const DAY_MINUTES = 1440;

/**
 * The orders of `span` big enough for the settings, oldest first. Each span
 * is measured against itself: a quiet day has its big trades too, and so has
 * a venue that trades less than another.
 */
export function bigInSpan(span: BigSpan, size: BigSize, min: number): BigOrder[] {
  if (span.orders.length === 0) return [];
  let cut = min;
  if (size !== "custom") {
    const values = span.orders.map(orderValue).sort((a, b) => b - a);
    const wanted = Math.max(1, Math.ceil((BIG_A_DAY[size] * span.minutes) / DAY_MINUTES));
    cut = values[Math.min(values.length, wanted) - 1] as number;
  }
  return span.orders.filter((o) => orderValue(o) >= cut).sort((a, b) => a.time - b.time);
}

/** What's recorded, as a span. */
export const recordedSpan = (minutes: readonly FlowMinute[]): BigSpan => ({
  orders: minutes.flatMap((m) => m.big ?? []),
  minutes: minutes.length,
});

/** `past` without the orders of minutes recorded whole, whose own are drawn. */
export function beforeRecorded(
  past: readonly BigOrder[],
  minutes: readonly FlowMinute[],
): readonly BigOrder[] {
  const whole = new Set<number>();
  for (const m of minutes) if (m.complete && m.big) whole.add(m.start);
  if (whole.size === 0) return past;
  return past.filter((o) => !whole.has(Math.floor(o.time / MINUTE_MS) * MINUTE_MS));
}

/** How far outside its candle an order from another venue may be, as a share of the price. */
const ELSEWHERE_SLACK = 0.02;

/**
 * Whether an order belongs on a candle: always, for one from the chart's own
 * market; from another venue only at about the same price, or it's another
 * coin by the same name.
 */
export const fitsCandle = (o: BigOrder, c: { high: number; low: number }) =>
  !o.venue ||
  (o.price >= c.low * (1 - ELSEWHERE_SLACK) && o.price <= c.high * (1 + ELSEWHERE_SLACK));

// Imbalance zones and unfinished auctions, from each candle's footprint.

/** What the levels need of a candle; `time` in seconds, as the chart keys it. */
export interface FlowCandle {
  time: number;
  high: number;
  low: number;
}

/** A band of prices one side dominated in one candle. */
export interface FlowZone {
  side: "buy" | "sell";
  /** The candle's start, seconds. */
  time: number;
  top: number;
  bottom: number;
}

/** A high or low left with both sides still trading at it. */
export interface OpenAuction {
  at: "high" | "low";
  time: number;
  price: number;
}

/** Rows in a row that one side must dominate. */
export const ZONE_ROWS = 3;
/** Rows a typical candle's range is split into. */
const CANDLE_ROWS = 10;
/** The lesser side at an extreme is at least this share of the greater: both were trading. */
const BOTH_SIDES = 1 / 3;

/** The starts (seconds) of the candles `seconds` wide whose every minute was recorded whole. */
export function wholeCandles(minutes: readonly FlowMinute[], seconds: number): Set<number> {
  const need = Math.max(1, Math.round((seconds * 1000) / MINUTE_MS));
  const counts = new Map<number, number>();
  for (const m of minutes) {
    if (!m.complete) continue;
    const start = Math.floor(m.start / 1000 / seconds) * seconds;
    counts.set(start, (counts.get(start) ?? 0) + 1);
  }
  const out = new Set<number>();
  for (const [start, n] of counts) if (n >= need) out.add(start);
  return out;
}

/** Ticks to a row, from the candles' usual range: the same at any zoom. */
export function candleRowTicks(candles: readonly FlowCandle[], tick: number): number {
  const ranges = candles
    .map((c) => c.high - c.low)
    .filter((r) => r > 0)
    .sort((a, b) => a - b);
  const median = ranges[Math.floor(ranges.length / 2)] ?? 0;
  if (!(median > 0) || !(tick > 0)) return 1;
  return Math.max(1, Math.round(niceStep(median / CANDLE_ROWS) / tick));
}

/** Every zone and unfinished auction the candles made, whatever price did next. */
export function flowLevels(
  candles: readonly FlowCandle[],
  flow: ReadonlyMap<number, FlowBar>,
  tick: number,
  rowTicks: number,
): { zones: FlowZone[]; auctions: OpenAuction[] } {
  const zones: FlowZone[] = [];
  const auctions: OpenAuction[] = [];
  const row = rowTicks * tick;
  for (const c of candles) {
    const bar = flow.get(c.time);
    if (!bar) continue;
    const { cells, buy, sell } = footprintBar(bar, tick, rowTicks);
    if (cells.length === 0) continue;
    const usual = (buy + sell) / cells.length;
    for (const side of ["buy", "sell"] as const) {
      // Rows hardly traded in don't count: three contracts to none says nothing.
      const strong = (i: number) => {
        const cell = cells[i];
        if (!cell || cell[side] < usual / 2) return false;
        return side === "buy" ? cell.buyImbalance : cell.sellImbalance;
      };
      let from = -1;
      for (let i = 0; i <= cells.length; i++) {
        if (strong(i)) {
          if (from < 0) from = i;
          continue;
        }
        if (from >= 0 && i - from >= ZONE_ROWS) {
          zones.push({
            side,
            time: c.time,
            top: (cells[from]?.price ?? 0) + row,
            bottom: cells[i - 1]?.price ?? 0,
          });
        }
        from = -1;
      }
    }
    // One row says nothing about an extreme.
    if (cells.length < ZONE_ROWS) continue;
    const unfinished = (i: number) => {
      const cell = cells[i];
      if (!cell || cell.buy + cell.sell < usual) return false;
      return Math.min(cell.buy, cell.sell) >= BOTH_SIDES * Math.max(cell.buy, cell.sell);
    };
    if (unfinished(0)) auctions.push({ at: "high", time: c.time, price: c.high });
    if (unfinished(cells.length - 1)) auctions.push({ at: "low", time: c.time, price: c.low });
  }
  return { zones, auctions };
}

/**
 * Whether no candle after `from` has traded through a zone's far edge: a
 * buyers' zone holds until price is under it, a sellers' until it's over.
 */
export function zoneHolds(zone: FlowZone, candles: readonly FlowCandle[], from: number): boolean {
  for (let i = from + 1; i < candles.length; i++) {
    const c = candles[i] as FlowCandle;
    if (zone.side === "buy" ? c.low < zone.bottom : c.high > zone.top) return false;
  }
  return true;
}

/** Whether price hasn't been past an unfinished high or low since; not known until a candle has followed. */
export function auctionOpen(
  auction: OpenAuction,
  candles: readonly FlowCandle[],
  from: number,
): boolean {
  if (from + 1 >= candles.length) return false;
  for (let i = from + 1; i < candles.length; i++) {
    const c = candles[i] as FlowCandle;
    if (auction.at === "high" ? c.high > auction.price : c.low < auction.price) return false;
  }
  return true;
}
