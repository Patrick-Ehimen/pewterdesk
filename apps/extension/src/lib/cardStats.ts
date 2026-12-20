import type { Quote } from "./quotes";

// The hover card's arithmetic (design/extension 04): the Stats tab's
// readings from a market's hourly candles, the day's range, when funding is
// next paid, and whether a cashtag names one asset or several. Readings, not
// advice: no ratings, no "buy" or "sell".

/** Prices this far apart aren't one asset's (venues differ by a percent or two). */
const SAME_PRICE = 0.2;

/** The change over the last `hours` of hourly closes, as a fraction; undefined without enough. */
export function changeOver(closes: readonly number[], hours: number): number | undefined {
  const now = closes.at(-1);
  const then = closes.at(-1 - hours);
  return now !== undefined && then !== undefined && then > 0 ? now / then - 1 : undefined;
}

/** Wilder's RSI over `period` closes, 0 to 100; undefined without enough. */
export function rsi(closes: readonly number[], period = 14): number | undefined {
  if (closes.length <= period) return undefined;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= period; i++) {
    const d = (closes[i] ?? 0) - (closes[i - 1] ?? 0);
    if (d > 0) gain += d;
    else loss -= d;
  }
  gain /= period;
  loss /= period;
  for (let i = period + 1; i < closes.length; i++) {
    const d = (closes[i] ?? 0) - (closes[i - 1] ?? 0);
    gain = (gain * (period - 1) + Math.max(d, 0)) / period;
    loss = (loss * (period - 1) + Math.max(-d, 0)) / period;
  }
  if (loss === 0) return gain === 0 ? 50 : 100;
  return 100 - 100 / (1 + gain / loss);
}

/** Every `n`th close: hourly closes as 4-hour ones, the last one kept. */
export function every(closes: readonly number[], n: number): number[] {
  const out: number[] = [];
  for (let i = closes.length - 1; i >= 0; i -= n) out.unshift(closes[i] as number);
  return out;
}

/** A day's typical move over the last week: hourly returns' spread, scaled to a day. */
export function dailyVolatility(closes: readonly number[]): number | undefined {
  const last = closes.slice(-169);
  if (last.length < 25) return undefined;
  const r: number[] = [];
  for (let i = 1; i < last.length; i++) {
    const a = last[i - 1] as number;
    const b = last[i] as number;
    if (a > 0 && b > 0) r.push(Math.log(b / a));
  }
  const mean = r.reduce((s, x) => s + x, 0) / r.length;
  const variance = r.reduce((s, x) => s + (x - mean) ** 2, 0) / (r.length - 1);
  return Math.sqrt(variance) * Math.sqrt(24);
}

/** Milliseconds to the next funding, for a venue that pays every `intervalSecs` on the UTC clock. */
export function nextFunding(now: number, intervalSecs: number): number | undefined {
  if (!(intervalSecs > 0)) return undefined;
  const every = intervalSecs * 1000;
  return Math.ceil((now + 1) / every) * every - now;
}

/** Where `price` sits in [low, high], 0 to 1. */
export function inRange(price: number, low: number, high: number): number {
  return high > low ? Math.min(1, Math.max(0, (price - low) / (high - low))) : 0.5;
}

/**
 * A cashtag's quotes grouped by asset: one group when every venue prices it
 * alike, several when they don't (one venue's SUN isn't another's). Each
 * group's busiest first, the busiest group first.
 */
export function assets(quotes: readonly Quote[]): Quote[][] {
  const groups: Quote[][] = [];
  for (const q of [...quotes].sort((a, b) => b.volume - a.volume)) {
    const home = groups.find((g) => {
      const lead = g[0] as Quote;
      return lead.price > 0 && q.price > 0 && Math.abs(q.price / lead.price - 1) <= SAME_PRICE;
    });
    if (home) home.push(q);
    else groups.push([q]);
  }
  return groups;
}

/** A group's key, remembered for a site when the trader picks it: its busiest venue. */
export const groupKey = (group: readonly Quote[]) => group[0]?.venue ?? "";
