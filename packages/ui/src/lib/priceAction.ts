// Price action read from the candles, for the chart's Fair Value Gap, Order
// Block and Liquidity tools (`components/trading/priceActionTools.ts`): where
// each sits, which way it faces, and whether price has since come back for
// it. Plain arithmetic over OHLC, oldest candle first; nothing here draws.

export interface Candle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
}

/** Bullish (a demand zone, below price) or bearish (a supply zone, above it). */
export type Side = "bull" | "bear";

/** The last candle at or before a time, or -1 when the time is before them all. */
export function barAt(bars: readonly Candle[], time: number): number {
  let lo = 0;
  let hi = bars.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const bar = bars[mid];
    if (bar && bar.time <= time) {
      found = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return found;
}

/** A three-candle imbalance: the range the first and third candles leave untraded. */
export interface Gap {
  side: Side;
  top: number;
  bottom: number;
  /** The middle (displacement) candle. */
  middle: number;
}

/** The gap with its middle candle at `i`, if those three candles leave one. */
export function gapAt(bars: readonly Candle[], i: number): Gap | undefined {
  const first = bars[i - 1];
  const third = bars[i + 1];
  if (!first || !third || !bars[i]) return undefined;
  if (third.low > first.high)
    return { side: "bull", top: third.low, bottom: first.high, middle: i };
  if (third.high < first.low)
    return { side: "bear", top: first.low, bottom: third.high, middle: i };
  return undefined;
}

/**
 * The gap at the candle picked, whichever of the three it is: as the middle
 * one first, then as the first, then as the third.
 */
export function findGap(bars: readonly Candle[], i: number): Gap | undefined {
  return gapAt(bars, i) ?? gapAt(bars, i + 1) ?? gapAt(bars, i - 1);
}

/** How far either side of a click a gap's middle candle is looked for, in candles. */
export const GAP_REACH = 5;

/**
 * The gap a click means: of the gaps whose middle candle is within `reach`
 * of candle `i`, the one whose range holds the price clicked, or else the
 * one nearest it in price; the nearest in time between equals. A click is
 * usually in the gap itself, beside or after the move that left it.
 */
export function gapNear(
  bars: readonly Candle[],
  i: number,
  price: number,
  reach = GAP_REACH,
): Gap | undefined {
  let best: { gap: Gap; off: number; away: number } | undefined;
  for (let m = Math.max(1, i - reach); m <= Math.min(bars.length - 2, i + reach); m++) {
    const gap = gapAt(bars, m);
    if (!gap) continue;
    const off = price > gap.top ? price - gap.top : price < gap.bottom ? gap.bottom - price : 0;
    const away = Math.abs(m - i);
    if (!best || off < best.off || (off === best.off && away < best.away)) {
      best = { gap, off, away };
    }
  }
  return best?.gap;
}

/** How far price has come back into a gap by candle `until` (inclusive). */
export interface Fill {
  /** The candle that first traded into it. */
  touched?: number;
  /** The candle that traded through all of it. */
  filled?: number;
}

export function gapFill(bars: readonly Candle[], gap: Gap, until = bars.length - 1): Fill {
  const out: Fill = {};
  const last = Math.min(until, bars.length - 1);
  for (let i = gap.middle + 2; i <= last; i++) {
    const bar = bars[i];
    if (!bar) continue;
    const into = gap.side === "bull" ? bar.low < gap.top : bar.high > gap.bottom;
    const through = gap.side === "bull" ? bar.low <= gap.bottom : bar.high >= gap.top;
    if (into && out.touched === undefined) out.touched = i;
    if (through) {
      out.filled = i;
      break;
    }
  }
  return out;
}

/** The last candle against a move: where the move's orders were filled. */
export interface Block {
  side: Side;
  top: number;
  bottom: number;
  index: number;
}

/** How far either side of the candle picked a swing is looked for, in candles. */
export const BLOCK_REACH = 3;
export const LEVEL_REACH = 5;
/** How far back from a swing its order block's candle is looked for. */
const BLOCK_BACK = 3;

/** Whether a price picked on a candle is nearer its high than its low. */
export const nearerHigh = (bar: Candle, price: number) =>
  Math.abs(bar.high - price) <= Math.abs(price - bar.low);

/** The swing near `i`: the highest high, or lowest low, within `reach` candles either side. */
export function swingNear(
  bars: readonly Candle[],
  i: number,
  side: "high" | "low",
  reach: number,
): number {
  let best = i;
  for (let j = Math.max(0, i - reach); j <= Math.min(bars.length - 1, i + reach); j++) {
    const bar = bars[j];
    const top = bars[best];
    if (!bar || !top) continue;
    if (side === "high" ? bar.high > top.high : bar.low < top.low) best = j;
  }
  return best;
}

/** The candle at `i` as a block facing `side`, over its wicks or its body. */
export function blockOf(
  bars: readonly Candle[],
  i: number,
  side: Side,
  body = false,
): Block | undefined {
  const bar = bars[i];
  if (!bar) return undefined;
  const top = body ? Math.max(bar.open, bar.close) : bar.high;
  const bottom = body ? Math.min(bar.open, bar.close) : bar.low;
  // A body of nothing is no zone: fall back to the wicks.
  if (top <= bottom) return { side, top: bar.high, bottom: bar.low, index: i };
  return { side, top, bottom, index: i };
}

/**
 * The candle at `i` as an order block: a down candle is a bullish block (the
 * last selling before a move up), an up candle a bearish one. A candle with no
 * body takes its side from the candle after it. `body` keeps the block to
 * the candle's body; otherwise it spans the wicks.
 */
export function blockAt(bars: readonly Candle[], i: number, body = false): Block | undefined {
  const bar = bars[i];
  if (!bar) return undefined;
  let side: Side;
  if (bar.close < bar.open) side = "bull";
  else if (bar.close > bar.open) side = "bear";
  else {
    const next = bars[i + 1];
    side = next && next.close < bar.close ? "bear" : "bull";
  }
  return blockOf(bars, i, side, body);
}

/**
 * The order block a click near candle `i` means. Near a low it's bullish: the
 * swing low close by, and the last down candle at it (or just before it),
 * where the buying began. Near a high it's bearish, the other way about.
 */
export function blockNear(
  bars: readonly Candle[],
  i: number,
  price: number,
  body = false,
): Block | undefined {
  const bar = bars[i];
  if (!bar) return undefined;
  const side: Side = nearerHigh(bar, price) ? "bear" : "bull";
  const swing = swingNear(bars, i, side === "bull" ? "low" : "high", BLOCK_REACH);
  let at = swing;
  for (let j = swing; j >= Math.max(0, swing - BLOCK_BACK); j--) {
    const candle = bars[j];
    if (!candle) continue;
    if (side === "bull" ? candle.close < candle.open : candle.close > candle.open) {
      at = j;
      break;
    }
  }
  return blockOf(bars, at, side, body);
}

/** The first candle after the block to close beyond its far edge, by `until`. */
export function blockBreak(
  bars: readonly Candle[],
  block: Block,
  until = bars.length - 1,
): number | undefined {
  const last = Math.min(until, bars.length - 1);
  for (let i = block.index + 1; i <= last; i++) {
    const bar = bars[i];
    if (!bar) continue;
    if (block.side === "bull" ? bar.close < block.bottom : bar.close > block.top) return i;
  }
  return undefined;
}

/**
 * The first candle to come back into a block once price has left it, by
 * `until`: for a bullish block, the first to trade down into it after one
 * has traded clear above it. Undefined while price hasn't left, or hasn't
 * come back.
 */
export function blockReturn(
  bars: readonly Candle[],
  block: Block,
  until = bars.length - 1,
): number | undefined {
  const last = Math.min(until, bars.length - 1);
  let left = false;
  for (let i = block.index + 1; i <= last; i++) {
    const bar = bars[i];
    if (!bar) continue;
    if (!left) {
      left = block.side === "bull" ? bar.low > block.top : bar.high < block.bottom;
      continue;
    }
    if (block.side === "bull" ? bar.low <= block.top : bar.high >= block.bottom) return i;
  }
  return undefined;
}

/**
 * A broken block turned over: the same range facing the other way, from the
 * candle that closed through it. A bullish block broken down is resistance
 * from then on, until a candle closes back up through it.
 */
export function breakerOf(block: Block, broke: number): Block {
  return { ...block, side: block.side === "bull" ? "bear" : "bull", index: broke };
}

/** Resting orders past a swing: buy stops over a high, sell stops under a low. */
export interface Level {
  /** "high": buy-side liquidity, over a high. "low": sell-side, under a low. */
  side: "high" | "low";
  price: number;
  index: number;
}

/** The candle at `i`'s high or low, whichever is nearer the price picked. */
export function levelAt(bars: readonly Candle[], i: number, price: number): Level | undefined {
  const bar = bars[i];
  if (!bar) return undefined;
  return levelOf(bars, i, nearerHigh(bar, price) ? "high" : "low");
}

/** The candle at `i`'s high or low, as a level. */
export function levelOf(
  bars: readonly Candle[],
  i: number,
  side: Level["side"],
): Level | undefined {
  const bar = bars[i];
  if (!bar) return undefined;
  return { side, price: side === "high" ? bar.high : bar.low, index: i };
}

/**
 * The level a click near candle `i` means: the swing high close by when the
 * click is nearer the candle's high, the swing low when nearer its low.
 */
export function levelNear(bars: readonly Candle[], i: number, price: number): Level | undefined {
  const bar = bars[i];
  if (!bar) return undefined;
  const side = nearerHigh(bar, price) ? "high" : "low";
  return levelOf(bars, swingNear(bars, i, side, LEVEL_REACH), side);
}

/** The first candle after the level to trade through it, by `until`. */
export function levelSweep(
  bars: readonly Candle[],
  level: Level,
  until = bars.length - 1,
): number | undefined {
  const last = Math.min(until, bars.length - 1);
  for (let i = level.index + 1; i <= last; i++) {
    const bar = bars[i];
    if (!bar) continue;
    if (level.side === "high" ? bar.high > level.price : bar.low < level.price) return i;
  }
  return undefined;
}
