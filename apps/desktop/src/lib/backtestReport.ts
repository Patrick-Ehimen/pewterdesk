import type { BotTrade, Cell } from "@pewterdesk/core";

/**
 * The Report and Optimize tabs' readings: plain arithmetic over a run's
 * trades and an optimizer's cells. Nothing here reads or sends anything.
 */

// --- What a trade looks like ---------------------------------------------------

export interface RBucket {
  /** The bucket's lower edge, in R. */
  from: number;
  n: number;
}

/** The trades' R in half-R buckets, from the worst to the best (each end bounded, the rest piled on it). */
export function rHistogram(trades: readonly BotTrade[], width = 0.5, lo = -3, hi = 10): RBucket[] {
  if (trades.length === 0) return [];
  const rs = trades.map((t) => t.r);
  const min = Math.max(lo, Math.floor(Math.min(...rs) / width) * width);
  const max = Math.min(hi, Math.floor(Math.max(...rs) / width) * width);
  const count = Math.round((max - min) / width) + 1;
  const out: RBucket[] = Array.from({ length: count }, (_, i) => ({ from: min + i * width, n: 0 }));
  for (const r of rs) {
    const i = Math.min(count - 1, Math.max(0, Math.floor((r - min) / width + 1e-9)));
    const b = out[i];
    if (b) b.n += 1;
  }
  return out;
}

export interface TradeShape {
  /** Trades of 2R or more. */
  big: number;
  /** What they made, as a share of every winner's P&L. */
  bigShare: number;
  losers: number;
  /** Losers that lost close to a whole R: the full stop. */
  fullStop: number;
}

export function tradeShape(trades: readonly BotTrade[]): TradeShape {
  const big = trades.filter((t) => t.r >= 2);
  const won = trades.filter((t) => t.pnl > 0).reduce((a, t) => a + t.pnl, 0);
  const losers = trades.filter((t) => t.pnl <= 0);
  return {
    big: big.length,
    bigShare: won > 0 ? big.reduce((a, t) => a + t.pnl, 0) / won : 0,
    losers: losers.length,
    fullStop: losers.filter((t) => t.r <= -0.9).length,
  };
}

// --- How far trades ran -----------------------------------------------------------

export interface Excursion {
  n: number;
  /** The best and worst the trade showed while open, in R (worst at or below zero). */
  best: number;
  worst: number;
  won: boolean;
}

/** Each trade with a risk to measure by: how far it ran each way, in R. */
export function excursions(trades: readonly BotTrade[]): Excursion[] {
  return trades
    .filter((t) => t.risk > 0)
    .map((t) => ({
      n: t.n,
      best: Math.max(0, t.mfe / t.risk),
      worst: Math.min(0, t.mae / t.risk),
      won: t.pnl > 0,
    }));
}

/** Losers that were `atR` or more in profit first. */
export const gaveBack = (xs: readonly Excursion[], atR = 1) =>
  xs.filter((x) => !x.won && x.best >= atR).length;

// --- Month by month ---------------------------------------------------------------

export interface Month {
  at: number;
  ret: number;
  hold: number;
  heldOut: boolean;
}

/** Months laid out by year, January to December, a gap where a month wasn't in the run. */
export function byYear(
  months: readonly Month[],
): { year: number; months: (Month | undefined)[] }[] {
  const years = new Map<number, (Month | undefined)[]>();
  for (const m of months) {
    const d = new Date(m.at);
    const y = d.getUTCFullYear();
    const row = years.get(y) ?? Array.from({ length: 12 }, () => undefined);
    row[d.getUTCMonth()] = m;
    years.set(y, row);
  }
  return [...years].sort((a, b) => a[0] - b[0]).map(([year, row]) => ({ year, months: row }));
}

// --- The optimizer's grid ---------------------------------------------------------

/** What a cell is coloured and ranked by: held out, or tuned on. */
export type Lens = "out" | "in";

export const cellValue = (c: Cell, lens: Lens, hasOut: boolean): number | undefined =>
  c.summary === undefined || c.summary === null
    ? undefined
    : !hasOut
      ? c.summary.ret
      : lens === "out"
        ? c.summary.retOut
        : c.summary.retIn;

export interface Grid {
  xs: number[];
  /** `[undefined]` with one setting varied. */
  ys: (number | undefined)[];
  at: (x: number, y: number | undefined) => Cell | undefined;
}

const near = (a: number, b: number) => Math.abs(a - b) < 1e-9;

export function grid(cells: readonly Cell[]): Grid {
  const xs = [...new Set(cells.map((c) => c.x))].sort((a, b) => a - b);
  const ys = [...new Set(cells.map((c) => c.y ?? undefined))].sort((a, b) => (a ?? 0) - (b ?? 0));
  return {
    xs,
    ys,
    at: (x, y) =>
      cells.find(
        (c) => near(c.x, x) && (y === undefined ? c.y == null : c.y != null && near(c.y, y)),
      ),
  };
}

/** The cells around one (the eight beside it, or two with one setting varied) that ran. */
export function neighbours(g: Grid, cell: Cell): Cell[] {
  const xi = g.xs.findIndex((v) => near(v, cell.x));
  const yi = g.ys.findIndex((v) =>
    v === undefined ? cell.y == null : cell.y != null && near(v, cell.y),
  );
  const out: Cell[] = [];
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (dx === 0 && dy === 0) continue;
      const x = g.xs[xi + dx];
      if (x === undefined || yi + dy < 0 || yi + dy >= g.ys.length) continue;
      const c = g.at(x, g.ys[yi + dy]);
      if (c?.summary) out.push(c);
    }
  }
  return out;
}

/** A cell's place among those that ran, 1 the best, by `value`; undefined if it didn't run. */
export function placeOf(
  cells: readonly Cell[],
  cell: Cell,
  value: (c: Cell) => number | undefined,
): number | undefined {
  const v = value(cell);
  if (v === undefined) return undefined;
  return cells.filter((c) => (value(c) ?? Number.NEGATIVE_INFINITY) > v).length + 1;
}

/** Values in `bins` equal buckets from the lowest to the highest. */
export function histogram(
  values: readonly number[],
  bins = 16,
): { from: number; to: number; n: number }[] {
  if (values.length === 0) return [];
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const w = hi > lo ? (hi - lo) / bins : 1;
  const out = Array.from({ length: hi > lo ? bins : 1 }, (_, i) => ({
    from: lo + i * w,
    to: lo + (i + 1) * w,
    n: 0,
  }));
  for (const v of values) {
    const b = out[Math.min(out.length - 1, Math.floor((v - lo) / w))];
    if (b) b.n += 1;
  }
  return out;
}
