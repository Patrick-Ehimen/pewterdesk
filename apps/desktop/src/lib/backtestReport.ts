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

// --- When trades were opened ----------------------------------------------------------

export interface Bucket {
  n: number;
  pnl: number;
}

/** P&L by the UTC hour each trade was opened in, 0 to 23. */
export function byHour(trades: readonly BotTrade[]): Bucket[] {
  const out = Array.from({ length: 24 }, () => ({ n: 0, pnl: 0 }));
  for (const t of trades) {
    const b = out[new Date(t.openTime).getUTCHours()];
    if (b) {
      b.n++;
      b.pnl += t.pnl;
    }
  }
  return out;
}

/** P&L by the UTC weekday each trade was opened on, Monday first. */
export function byWeekday(trades: readonly BotTrade[]): Bucket[] {
  const out = Array.from({ length: 7 }, () => ({ n: 0, pnl: 0 }));
  for (const t of trades) {
    const b = out[(new Date(t.openTime).getUTCDay() + 6) % 7];
    if (b) {
      b.n++;
      b.pnl += t.pnl;
    }
  }
  return out;
}

/** The edges of the holding-time buckets, ms: under 1h, 1-4h, 4-12h, 12-24h, 1-3d, 3-7d, a week and more. */
export const HELD_EDGES = [
  3_600_000,
  4 * 3_600_000,
  12 * 3_600_000,
  86_400_000,
  3 * 86_400_000,
  7 * 86_400_000,
];

/** P&L by how long each trade was held. */
export function byHeld(trades: readonly BotTrade[]): Bucket[] {
  const out = Array.from({ length: HELD_EDGES.length + 1 }, () => ({ n: 0, pnl: 0 }));
  for (const t of trades) {
    const ms = t.closeTime - t.openTime;
    const i = HELD_EDGES.findIndex((e) => ms < e);
    const b = out[i === -1 ? HELD_EDGES.length : i];
    if (b) {
      b.n++;
      b.pnl += t.pnl;
    }
  }
  return out;
}

// --- Month by month ---------------------------------------------------------------

export interface Month {
  at: number;
  ret: number;
  hold: number;
  heldOut: boolean;
}

/** Months laid out by year, January to December, a gap where a month wasn't in the run. */
/** A year's months compounded: what the year came to. */
export const yearReturn = (months: readonly (Month | undefined)[]) =>
  months.reduce((v, m) => v * (1 + (m?.ret ?? 0)), 1) - 1;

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

// --- Is the best of a sweep real? ---------------------------------------------------

/** The standard normal's cumulative probability. */
export function normCdf(x: number): number {
  // Abramowitz & Stegun 7.1.26 on erf, to about 1e-7.
  const z = Math.abs(x) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * z);
  const y =
    1 -
    ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) *
      t *
      Math.exp(-z * z);
  return x >= 0 ? (1 + y) / 2 : (1 - y) / 2;
}

/** The standard normal's quantile (Acklam's approximation), for 0 < p < 1. */
export function normInv(p: number): number {
  const a = [
    -39.6968302866538, 220.946098424521, -275.928510446969, 138.357751867269, -30.6647980661472,
    2.50662827745924,
  ];
  const b = [
    -54.4760987982241, 161.585836858041, -155.698979859887, 66.8013118877197, -13.2806815528857,
  ];
  const c = [
    -0.00778489400243029, -0.322396458041136, -2.40075827716184, -2.54973253934373,
    4.37466414146497, 2.93816398269878,
  ];
  const d = [0.00778469570904146, 0.32246712907004, 2.445134137143, 3.75440866190742];
  const lo = 0.02425;
  const poly = (k: number[], x: number) => k.reduce((acc, v) => acc * x + v, 0);
  if (p < lo) {
    const q = Math.sqrt(-2 * Math.log(p));
    return poly(c, q) / (poly(d, q) * q + 1);
  }
  if (p > 1 - lo) {
    const q = Math.sqrt(-2 * Math.log(1 - p));
    return -poly(c, q) / (poly(d, q) * q + 1);
  }
  const q = p - 0.5;
  const r = q * q;
  return (poly(a, r) * q) / (poly(b, r) * r + 1);
}

/** Spearman's rank correlation of two equal lists; undefined with fewer than three. */
export function spearman(xs: readonly number[], ys: readonly number[]): number | undefined {
  const n = Math.min(xs.length, ys.length);
  if (n < 3) return undefined;
  const rank = (vs: readonly number[]) => {
    const order = vs.map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v);
    const out = new Array<number>(vs.length);
    for (let k = 0; k < order.length; ) {
      let j = k;
      while (j + 1 < order.length && order[j + 1]?.v === order[k]?.v) j++;
      for (let m = k; m <= j; m++) out[(order[m] as { i: number }).i] = (k + j) / 2;
      k = j + 1;
    }
    return out;
  };
  const rx = rank(xs.slice(0, n));
  const ry = rank(ys.slice(0, n));
  const mean = (n - 1) / 2;
  let num = 0;
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < n; i++) {
    const a = (rx[i] ?? 0) - mean;
    const b = (ry[i] ?? 0) - mean;
    num += a * b;
    dx += a * a;
    dy += b * b;
  }
  return dx > 0 && dy > 0 ? num / Math.sqrt(dx * dy) : undefined;
}

export interface Luck {
  /** How many settings were tried, with trades enough to judge. */
  tries: number;
  /** The best cell's Sharpe ratio per trade, and what the best of that many tries would reach by luck alone. */
  sharpe: number;
  expected: number;
  /** The deflated Sharpe ratio: the chance the best's edge is real, after its tries. */
  real: number;
}

/**
 * How likely the best of a sweep's cells (by its tuned-on Sharpe ratio per
 * trade) is luck: Bailey and López de Prado's deflated Sharpe ratio. With
 * many settings tried, one of them looks good by chance; this asks whether
 * the best beats what the best of that many coin-flip strategies would.
 */
export function luckOf(cells: readonly Cell[]): Luck | undefined {
  const ms = cells.flatMap((c) => (c.summary?.moments ? [c.summary.moments] : []));
  const tries = ms.length;
  if (tries < 2) return undefined;
  const srs = ms.map((m) => m.sharpe);
  const mean = srs.reduce((a, b) => a + b, 0) / tries;
  const variance = srs.reduce((a, b) => a + (b - mean) ** 2, 0) / (tries - 1);
  const best = ms.reduce((b, m) => (m.sharpe > b.sharpe ? m : b));
  const gamma = 0.5772156649;
  const expected =
    Math.sqrt(variance) *
    ((1 - gamma) * normInv(1 - 1 / tries) + gamma * normInv(1 - 1 / (tries * Math.E)));
  const sr = best.sharpe;
  const spread = 1 - best.skew * sr + ((best.kurtosis - 1) / 4) * sr * sr;
  const real =
    best.n > 1 && spread > 0
      ? normCdf(((sr - expected) * Math.sqrt(best.n - 1)) / Math.sqrt(spread))
      : 0;
  return { tries, sharpe: sr, expected, real };
}
