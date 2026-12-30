import type { Bar } from "openalgo-charts";
import { gapAt } from "./priceAction";
import { type VolumeProfile, volumeProfile } from "./volumeProfile";

// The levels and structure the chart marks by itself: the last day's, week's
// and month's highs and lows, the trading sessions, the first hour's range,
// the prices past days traded most and haven't come back to, fair value
// gaps, each swing's volume profile and longer candles. Arithmetic over
// candles alone, all as of the newest candle given, so a replay sees nothing
// of what came next. Times are UTC seconds, days and weeks (from Monday) UTC.

const DAY = 86_400;
const HOUR = 3600;
const dayOf = (time: number) => Math.floor(time / DAY) * DAY;
/** 1970-01-01 was a Thursday. */
const weekOf = (time: number) => Math.floor((time / DAY + 3) / 7) * 7 * DAY - 3 * DAY;
const monthOf = (time: number, back = 0) => {
  const d = new Date(time * 1000);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - back, 1) / 1000;
};

/**
 * The moment a chart stands at, by its newest candle (`last` seconds, `width`
 * long): that candle's close, or now while it's still going.
 */
export const chartNow = (last: number, width: number) =>
  Math.min(last + width, Math.max(last, Math.floor(Date.now() / 1000)));

type Span = Pick<Bar, "time" | "high" | "low">;

function range(bars: readonly Span[], from: number, to: number) {
  let high = Number.NEGATIVE_INFINITY;
  let low = Number.POSITIVE_INFINITY;
  for (const b of bars) {
    if (b.time < from || b.time >= to) continue;
    high = Math.max(high, b.high);
    low = Math.min(low, b.low);
  }
  return high >= low ? { high, low } : undefined;
}

export type KeyLevelId = "dayHigh" | "dayLow" | "weekHigh" | "weekLow" | "monthHigh" | "monthLow";
export interface KeyLevel {
  id: KeyLevelId;
  price: number;
  /** Where the period after it began: it's drawn from there. */
  from: number;
}

/** The highs and lows of the day, week and month before the ones `now` is in, from daily candles. */
export function keyLevels(days: readonly Span[], now: number): KeyLevel[] {
  const day = dayOf(now);
  const week = weekOf(now);
  const month = monthOf(now);
  const out: KeyLevel[] = [];
  const add = (name: "day" | "week" | "month", start: number, end: number) => {
    // A market listed part way through has no whole one to go by.
    if (!days[0] || days[0].time > start) return;
    const r = range(days, start, end);
    if (!r) return;
    out.push({ id: `${name}High`, price: r.high, from: end });
    out.push({ id: `${name}Low`, price: r.low, from: end });
  };
  add("day", day - DAY, day);
  add("week", week - 7 * DAY, week);
  add("month", monthOf(now, 1), month);
  return out;
}

/** The sessions, in minutes of the UTC day: the same hours the Backtest page's session blocks use. */
export const SESSIONS = [
  { id: "asia", from: 0, to: 8 * 60 },
  { id: "europe", from: 7 * 60, to: 16 * 60 },
  { id: "us", from: 13 * 60 + 30, to: 20 * 60 },
] as const;
export type SessionId = (typeof SESSIONS)[number]["id"];

export interface SessionBox {
  id: SessionId;
  start: number;
  end: number;
  high: number;
  low: number;
}

/** Sessions, and the first hour's range, need candles no longer than this. */
export const SESSION_BAR = HOUR;
/** On longer ones, up to this, the sessions go by half-hour candles read for them. */
export const SESSION_MAX = 2 * HOUR;
export const SESSION_FINE = HOUR / 2;
export const sessionsByFine = (seconds: number) => seconds > SESSION_BAR && seconds <= SESSION_MAX;

/** Where `time` falls among candles `seconds` long opening at `times`: 2.5 is halfway through the third. */
export function placeOf(times: readonly number[], seconds: number, time: number): number {
  let lo = 0;
  let hi = times.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((times[mid] as number) <= time) lo = mid + 1;
    else hi = mid;
  }
  if (lo === 0) return 0;
  return lo - 1 + Math.min(1, (time - (times[lo - 1] as number)) / seconds);
}

/** Each session's range, as far back as the candles go, oldest first. */
export function sessionBoxes(bars: readonly Bar[], seconds: number): SessionBox[] {
  if (seconds > SESSION_BAR) return [];
  const out = new Map<string, SessionBox>();
  for (const b of bars) {
    const day = dayOf(b.time);
    for (const s of SESSIONS) {
      const start = day + s.from * 60;
      const end = day + s.to * 60;
      // By the candle's own opening: one that opened before the session isn't its.
      if (b.time < start || b.time >= end) continue;
      const box = out.get(`${day}${s.id}`);
      if (box) {
        box.high = Math.max(box.high, b.high);
        box.low = Math.min(box.low, b.low);
      } else out.set(`${day}${s.id}`, { id: s.id, start, end, high: b.high, low: b.low });
    }
  }
  return [...out.values()];
}

export interface OpeningRange {
  /** The day's start and end. */
  start: number;
  end: number;
  high: number;
  low: number;
}

/** The range of each UTC day's first hour (its initial balance), once that hour is over; oldest first. */
export function openingRanges(bars: readonly Bar[], seconds: number): OpeningRange[] {
  const first = bars[0];
  const last = bars.at(-1);
  if (!first || !last || seconds > SESSION_BAR) return [];
  const out: OpeningRange[] = [];
  for (const b of bars) {
    const start = dayOf(b.time);
    if (b.time >= start + HOUR) continue;
    // The chart begins inside the hour, or the hour isn't over.
    if (first.time > start || last.time + seconds < start + HOUR) continue;
    const day = out.at(-1);
    if (day?.start === start) {
      day.high = Math.max(day.high, b.high);
      day.low = Math.min(day.low, b.low);
    } else out.push({ start, end: start + DAY, high: b.high, low: b.low });
  }
  return out;
}

export interface NakedLevel {
  kind: "poc" | "valueHigh" | "valueLow";
  price: number;
  /** The stretch it's from: a day, or a few hours. */
  start: number;
  /** Its end. */
  from: number;
}

/**
 * How far back naked levels are looked for, and the stretches profiled over
 * it: days, but over a day or less, where there's no whole day, hours. Each
 * in candles short enough to profile.
 */
export const NAKED = {
  "4h": { block: HOUR, blocks: 4, interval: "1m" },
  "1d": { block: 4 * HOUR, blocks: 6, interval: "5m" },
  "3d": { block: DAY, blocks: 3, interval: "30m" },
  "1w": { block: DAY, blocks: 7, interval: "30m" },
  "2w": { block: DAY, blocks: 14, interval: "30m" },
  "30d": { block: DAY, blocks: 30, interval: "30m" },
} as const;
export type NakedBack = keyof typeof NAKED;
export const NAKED_BACKS = Object.keys(NAKED) as NakedBack[];

const PROFILE_ROWS = 48;
const VALUE_AREA = 0.7;
/** A stretch with less of itself than this in the candles isn't profiled; a quiet market skips minutes. */
const wholeFrom = (block: number) => (block < DAY ? 0.5 : 0.9);

/**
 * Where each of the last `blocks` stretches of `block` seconds (whole ones,
 * from midnight UTC) traded most, its point of control, and the edges of its
 * value area, for those no candle since has traded at. From candles shorter
 * than the stretch; oldest first.
 */
export function nakedLevels(
  bars: readonly Bar[],
  seconds: number,
  now: number,
  { block = DAY, blocks = Number.POSITIVE_INFINITY }: { block?: number; blocks?: number } = {},
): NakedLevel[] {
  const blockOf = (time: number) => Math.floor(time / block) * block;
  const current = blockOf(now);
  const since = current - blocks * block;
  const stretches = new Map<number, Bar[]>();
  for (const b of bars) {
    if (b.time > now || b.time < since) continue;
    const start = blockOf(b.time);
    const list = stretches.get(start);
    if (list) list.push(b);
    else stretches.set(start, [b]);
  }
  let out: NakedLevel[] = [];
  for (const [start, list] of stretches) {
    out = out.filter((l) => !list.some((b) => b.low <= l.price && b.high >= l.price));
    if (start === current || list.length * seconds < block * wholeFrom(block)) continue;
    const p = volumeProfile(list, PROFILE_ROWS, VALUE_AREA);
    const row = p?.rows[p.poc];
    const high = p?.rows[p.valueHigh]?.high;
    const low = p?.rows[p.valueLow]?.low;
    if (!row || high === undefined || low === undefined) continue;
    const at = { start, from: start + block };
    out.push({ kind: "poc", price: (row.low + row.high) / 2, ...at });
    out.push({ kind: "valueHigh", price: high, ...at });
    out.push({ kind: "valueLow", price: low, ...at });
  }
  return out;
}

/** The levels nearest `price`: `count` at most, half either side where there are that many. */
export function nearestLevels<T extends { price: number }>(
  levels: readonly T[],
  price: number,
  count: number,
): T[] {
  const by = (a: T, b: T) => Math.abs(a.price - price) - Math.abs(b.price - price);
  const half = Math.ceil(count / 2);
  return [
    ...levels
      .filter((l) => l.price >= price)
      .sort(by)
      .slice(0, half),
    ...levels
      .filter((l) => l.price < price)
      .sort(by)
      .slice(0, half),
  ];
}

/** The usual candle's range: the average over the last `count`. */
function usualRange(bars: readonly Bar[], count = 200): number {
  const from = Math.max(0, bars.length - count);
  let sum = 0;
  for (let i = from; i < bars.length; i++) sum += (bars[i] as Bar).high - (bars[i] as Bar).low;
  return bars.length > from ? sum / (bars.length - from) : 0;
}

export interface OpenGap {
  side: "bull" | "bear";
  top: number;
  bottom: number;
  /** The middle candle. */
  index: number;
}

/** A gap thinner than this share of the usual candle isn't marked. */
const GAP_SHARE = 0.15;

/**
 * The fair value gaps price hasn't traded through, newest last, `count` at
 * most. What price has been back into is taken off the gap. The newest
 * candle is still trading, so it makes none.
 */
export function openGaps(bars: readonly Bar[], count: number): OpenGap[] {
  const least = usualRange(bars) * GAP_SHARE;
  const out: OpenGap[] = [];
  // The nearest extremes after each gap say at once whether it was filled.
  let lowest = Number.POSITIVE_INFINITY;
  let highest = Number.NEGATIVE_INFINITY;
  const last = bars.length - 1;
  for (let i = last - 2; i >= 1 && out.length < count; i--) {
    const after = bars[i + 2];
    if (after) {
      lowest = Math.min(lowest, after.low);
      highest = Math.max(highest, after.high);
    }
    const gap = gapAt(bars, i);
    if (!gap || gap.top - gap.bottom < least) continue;
    if (gap.side === "bull") {
      if (lowest <= gap.bottom) continue;
      out.push({ side: "bull", top: Math.min(gap.top, lowest), bottom: gap.bottom, index: i });
    } else {
      if (highest >= gap.top) continue;
      out.push({ side: "bear", top: gap.top, bottom: Math.max(gap.bottom, highest), index: i });
    }
  }
  return out.reverse();
}

export interface Swing {
  /** The candles it runs between, both included. */
  from: number;
  to: number;
  up: boolean;
}

/** Price turning this many usual candles ends a swing. */
const TURN = 6;

/**
 * The chart's swings: price going one way until it comes back by several
 * usual candles' range. The last is the one under way.
 */
export function swings(bars: readonly Bar[], turn = TURN): Swing[] {
  const first = bars[0];
  const by = usualRange(bars) * turn;
  if (!first || !(by > 0)) return [];
  const out: Swing[] = [];
  let from = 0;
  let hi = 0;
  let lo = 0;
  let up: boolean | undefined;
  const at = (i: number) => bars[i] as Bar;
  for (let i = 1; i < bars.length; i++) {
    if (at(i).high > at(hi).high) hi = i;
    if (at(i).low < at(lo).low) lo = i;
    if (up !== false && at(hi).high - at(i).low >= by && hi < i) {
      if (hi > from) out.push({ from, to: hi, up: true });
      from = hi;
      up = false;
      lo = i;
    } else if (up !== true && at(i).high - at(lo).low >= by && lo < i) {
      if (lo > from) out.push({ from, to: lo, up: false });
      from = lo;
      up = true;
      hi = i;
    }
    // Only the extreme of the way it's going counts, from here on.
    if (up === true) lo = i;
    if (up === false) hi = i;
  }
  const end = bars.length - 1;
  if (up !== undefined && end > from) out.push({ from, to: end, up });
  return out;
}

export interface SwingProfile extends Swing {
  profile: VolumeProfile;
}

/** A swing shorter than this many candles gets no profile. */
const SWING_BARS = 5;

/** The volume at price of the last `count` swings. */
export function swingProfiles(bars: readonly Bar[], count: number, rows = 24): SwingProfile[] {
  return swings(bars)
    .filter((s) => s.to - s.from + 1 >= SWING_BARS)
    .slice(-count)
    .flatMap((s) => {
      const profile = volumeProfile(bars.slice(s.from, s.to + 1), rows, VALUE_AREA);
      return profile ? [{ ...s, profile }] : [];
    });
}

/** The longer candles that can be drawn behind the chart's, in seconds. */
export const LONGER = { "15m": 900, "1h": HOUR, "4h": 4 * HOUR, "1d": DAY, "1w": 7 * DAY } as const;
export type LongerInterval = keyof typeof LONGER;
export const LONGER_INTERVALS = Object.keys(LONGER) as LongerInterval[];

/** The longer candle that suits a chart by itself; none above a day's. */
export function longerFor(seconds: number): LongerInterval | undefined {
  if (seconds <= 60) return "15m";
  if (seconds <= 5 * 60) return "1h";
  if (seconds <= 30 * 60) return "4h";
  if (seconds <= 4 * HOUR) return "1d";
  return seconds <= DAY ? "1w" : undefined;
}

export interface LongerCandle {
  from: number;
  to: number;
  open: number;
  high: number;
  low: number;
  close: number;
}

/** `bars` put together into candles `length` seconds long, by their indexes. */
export function longerCandles(bars: readonly Bar[], length: number): LongerCandle[] {
  const out: LongerCandle[] = [];
  let key = Number.NaN;
  bars.forEach((b, i) => {
    const start = length >= 7 * DAY ? weekOf(b.time) : Math.floor(b.time / length) * length;
    const c = out.at(-1);
    if (!c || start !== key) {
      key = start;
      out.push({ from: i, to: i, open: b.open, high: b.high, low: b.low, close: b.close });
      return;
    }
    c.to = i;
    c.high = Math.max(c.high, b.high);
    c.low = Math.min(c.low, b.low);
    c.close = b.close;
  });
  return out;
}

/**
 * Another market's closes at each of the chart's candles, by opening time;
 * where it has none, its last before.
 */
export function closesAt(
  bars: readonly Pick<Bar, "time" | "close">[],
  times: readonly number[],
): (number | undefined)[] {
  let i = -1;
  return times.map((time) => {
    while (i + 1 < bars.length && (bars[i + 1] as Bar).time <= time) i++;
    return bars[i]?.close;
  });
}
