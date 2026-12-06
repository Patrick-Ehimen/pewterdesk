import type { Cell, RunResult } from "@pewterdesk/core";

/**
 * The Robustness tab's arithmetic: the same trades drawn again in other
 * orders and mixes, walk-forward windows, and a run without its best trade.
 * Plain numbers; nothing here reads or sends anything.
 */

const DAY = 86_400_000;

/** Each trade's return on the equity it was taken with, in order. */
export function tradeReturns(run: RunResult): number[] {
  return run.trades.map((t) => {
    const i = run.bars.findIndex((b) => b.time >= t.openTime);
    const eq = run.equity[Math.max(0, i - 1)] ?? run.equity[0] ?? 1;
    return eq > 0 ? t.pnl / eq : 0;
  });
}

export interface Band {
  p5: number;
  p25: number;
  p50: number;
  p75: number;
  p95: number;
}

export interface Resampled {
  draws: number;
  /** The return after each trade (index 0 is the start, 0), as it happened. */
  actual: number[];
  /** The spread of returns after each trade, across the draws. */
  bands: Band[];
  /** A few of the draws, to show their texture. */
  samples: number[][];
  /** Each draw's final return and its deepest drawdown, both sorted low to high. */
  finals: number[];
  drawdowns: number[];
  losing: number;
  bad: number;
  median: number;
  dd95: number;
  ddMedian: number;
}

const q = (xs: readonly number[], p: number) =>
  xs[Math.min(xs.length - 1, Math.max(0, Math.floor(p * xs.length)))] ?? 0;

/**
 * The run's trades drawn again at random (with replacement), `draws` times:
 * what else the same edge could have made. Seeded, so the same run gives
 * the same answer.
 */
export function resample(run: RunResult, draws = 2000, keep = 30): Resampled | undefined {
  const returns = tradeReturns(run);
  const n = returns.length;
  if (n === 0) return undefined;
  let seed = 7;
  const rnd = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };
  // Every draw's path, by trade: draws × (n + 1).
  const at: Float64Array[] = Array.from({ length: n + 1 }, () => new Float64Array(draws));
  const finals: number[] = [];
  const drawdowns: number[] = [];
  const samples: number[][] = [];
  for (let k = 0; k < draws; k++) {
    let v = 1;
    let peak = 1;
    let dd = 0;
    const path = keep > samples.length ? [0] : undefined;
    for (let j = 0; j < n; j++) {
      v *= 1 + (returns[Math.floor(rnd() * n)] ?? 0);
      peak = Math.max(peak, v);
      dd = Math.min(dd, v / peak - 1);
      (at[j + 1] as Float64Array)[k] = v - 1;
      path?.push(v - 1);
    }
    if (path) samples.push(path);
    finals.push(v - 1);
    drawdowns.push(dd);
  }
  finals.sort((a, b) => a - b);
  drawdowns.sort((a, b) => a - b);
  const bands = at.map((col) => {
    const s = Array.from(col).sort((a, b) => a - b);
    return { p5: q(s, 0.05), p25: q(s, 0.25), p50: q(s, 0.5), p75: q(s, 0.75), p95: q(s, 0.95) };
  });
  const actual = [0];
  let v = 1;
  for (const r of returns) {
    v *= 1 + r;
    actual.push(v - 1);
  }
  return {
    draws,
    actual,
    bands,
    samples,
    finals,
    drawdowns,
    losing: finals.filter((x) => x < 0).length / draws,
    bad: q(finals, 0.05),
    median: q(finals, 0.5),
    dd95: q(drawdowns, 0.05),
    ddMedian: q(drawdowns, 0.5),
  };
}

/** The run's return with its best trade taken out. */
export function withoutBest(run: RunResult): number {
  const first = run.equity[0] ?? 0;
  const last = run.equity.at(-1) ?? first;
  const best = run.trades.reduce((m, t) => Math.max(m, t.pnl), 0);
  return first > 0 ? (last - best) / first - 1 : 0;
}

export interface Window {
  /** First day tuned on, first day traded, last day traded: UTC midnights. */
  from: number;
  trade: number;
  to: number;
}

/**
 * `n` walk-forward windows over a period: each tunes on three times as many
 * days as it then trades, and each trades the days after the one before.
 */
export function windows(
  since: number,
  until: number,
  n = 4,
): { tradeDays: number; list: Window[] } {
  const start = Math.ceil(since / DAY) * DAY;
  const end = Math.floor(until / DAY) * DAY;
  const days = Math.floor((end - start) / DAY);
  const tradeDays = Math.floor(days / (n + 3));
  if (tradeDays < 3) return { tradeDays: 0, list: [] };
  const tune = tradeDays * 3;
  return {
    tradeDays,
    list: Array.from({ length: n }, (_, i) => {
      const from = start + i * tradeDays * DAY;
      const trade = from + tune * DAY;
      return { from, trade, to: trade + (tradeDays - 1) * DAY };
    }),
  };
}

/** The cell a window would have picked: the best on the days it tuned on. */
export function bestTuned(cells: readonly Cell[]): Cell | undefined {
  return cells
    .filter((c) => c.summary)
    .reduce<Cell | undefined>(
      (b, c) => (!b || (c.summary?.retIn ?? 0) > (b.summary?.retIn ?? 0) ? c : b),
      undefined,
    );
}

/** At most `max` values of `values`, evenly spaced, the ends kept. */
export function thinValues(values: readonly number[], max: number): number[] {
  if (values.length <= max) return [...values];
  return Array.from(
    { length: max },
    (_, i) => values[Math.round((i / (max - 1)) * (values.length - 1))] as number,
  );
}

/** Returns one after another: what they come to, compounded. */
export const compound = (rets: readonly number[]) => rets.reduce((v, r) => v * (1 + r), 1) - 1;
