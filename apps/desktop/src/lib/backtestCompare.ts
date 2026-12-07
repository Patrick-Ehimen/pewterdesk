import type { RunResult } from "@pewterdesk/core";
import { combine, getParam, type LabStrategy, type Part, paramSpecs, stats } from "./backtestLab";

/**
 * The Compare tab's arithmetic: strategies' last runs side by side, on one
 * time axis. Plain numbers; nothing here reads or sends anything.
 */

/** The most runs compared at once. */
export const MAX_COMPARE = 4;

/** What a run is compared on: the account in a shared one, else its first market. */
export function runOf(
  s: Pick<LabStrategy, "account">,
  parts: readonly Part[],
): RunResult | undefined {
  const first = parts[0];
  if (!first) return undefined;
  return parts.length > 1 && s.account === "shared" ? combine(parts) : first.run;
}

export interface Figures {
  ret: number;
  retOut: number;
  /** Whether the run held anything out. */
  heldOut: boolean;
  maxDrawdown: number;
  /** Return over the deepest drawdown; undefined with none. */
  calmar?: number;
  profitFactor?: number;
  winRate: number;
  avgR: number;
  trades: number;
  /** Fees, funding and slippage together, paid as positive. */
  costs: number;
  inMarket: number;
}

export function figures(run: RunResult): Figures {
  const s = stats(run);
  return {
    ret: s.ret,
    retOut: s.retOut,
    heldOut: run.holdOutFrom < run.equity.length,
    maxDrawdown: s.maxDrawdown,
    calmar: s.maxDrawdown < 0 ? s.ret / -s.maxDrawdown : undefined,
    profitFactor: s.profitFactor,
    winRate: s.winRate,
    avgR: s.avgR,
    trades: s.trades,
    costs: s.fees + s.funding + s.slippage,
    inMarket: s.inMarket,
  };
}

/**
 * Which of the values are best (higher, or lower with `low`), by index: all
 * that tie for it. None when fewer than two are known or all are the same.
 */
export function best(values: readonly (number | undefined)[], low = false): Set<number> {
  const known = values.flatMap((v, i) =>
    v === undefined || !Number.isFinite(v) ? [] : [{ v, i }],
  );
  if (known.length < 2) return new Set();
  const pick = low ? Math.min(...known.map((k) => k.v)) : Math.max(...known.map((k) => k.v));
  const tied = known.filter((k) => Math.abs(k.v - pick) < 1e-9);
  return tied.length === known.length ? new Set() : new Set(tied.map((k) => k.i));
}

export type Lens = "usd" | "pct" | "r";

export interface Curve {
  /** Times, ms, and the value at each. */
  times: number[];
  values: number[];
}

/** A run's equity as dollars, as a share gained from its start, or as R added up trade by trade. */
export function curve(run: RunResult, lens: Lens): Curve {
  if (lens === "r") {
    const start = run.bars[0]?.time ?? 0;
    const trades = [...run.trades].sort((a, b) => a.closeTime - b.closeTime);
    const times = [start];
    const values = [0];
    let sum = 0;
    for (const t of trades) {
      sum += t.r;
      times.push(t.closeTime);
      values.push(sum);
    }
    const end = run.bars.at(-1)?.time;
    if (end !== undefined && end > (times.at(-1) ?? 0)) {
      times.push(end);
      values.push(sum);
    }
    return { times, values };
  }
  const first = run.equity[0] ?? 0;
  const times = run.bars.map((b) => b.time).slice(0, run.equity.length);
  const values = run.equity
    .slice(0, times.length)
    .map((e) => (lens === "pct" ? (first > 0 ? e / first - 1 : 0) : e));
  return { times, values };
}

/** Each point's fall from the curve's own high so far (0 at a high). */
export function underwater(equity: readonly number[]): number[] {
  let peak = Number.NEGATIVE_INFINITY;
  return equity.map((v) => {
    peak = Math.max(peak, v);
    return peak > 0 ? v / peak - 1 : 0;
  });
}

/** The curve's value at a time: the last point at or before it, undefined before its first. */
export function valueAt(c: Curve, time: number): number | undefined {
  let lo = 0;
  let hi = c.times.length - 1;
  if (hi < 0 || (c.times[0] ?? Infinity) > time) return undefined;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if ((c.times[mid] ?? Infinity) <= time) lo = mid;
    else hi = mid - 1;
  }
  return c.values[lo];
}

/** At most `max` points of a curve, evenly picked, the last kept: enough for a chart. */
export function thinCurve(c: Curve, max = 600): Curve {
  const n = c.times.length;
  if (n <= max) return c;
  const idx = Array.from({ length: max }, (_, i) => Math.round((i / (max - 1)) * (n - 1)));
  return {
    times: idx.map((i) => c.times[i] as number),
    values: idx.map((i) => c.values[i] as number),
  };
}

/** Whether the runs cover the same days: their first and last candles within a candle of each other. */
export function samePeriod(runs: readonly RunResult[]): boolean {
  const ends = runs.map((r) => [r.bars[0]?.time ?? 0, r.bars.at(-1)?.time ?? 0] as const);
  const step = Math.max(
    ...runs.map((r) => (r.bars[1]?.time ?? 0) - (r.bars[0]?.time ?? 0) || 0),
    0,
  );
  const [a, z] = ends[0] ?? [0, 0];
  return ends.every(([x, y]) => Math.abs(x - a) <= step && Math.abs(y - z) <= step);
}

/** When the held-out part starts, if every run holds out from the same candle time. */
export function sharedHoldOut(runs: readonly RunResult[]): number | undefined {
  const at = runs.map((r) =>
    r.holdOutFrom < r.bars.length ? r.bars[r.holdOutFrom]?.time : undefined,
  );
  const first = at[0];
  return first !== undefined && at.every((x) => x === first) ? first : undefined;
}

export interface Setting {
  /** A key for the row: "market", "interval", "period", or a setting's name. */
  key: string;
  /** Its own label, where a graph node gave one. */
  label?: string;
  /** "pct" is shown ×100. */
  kind?: "count" | "num" | "pct";
  /** Each strategy's value, in the order given; undefined where it has no such setting. */
  values: (number | string | undefined)[];
  /** Which differ from the first strategy's. */
  differs: boolean[];
}

/**
 * What each strategy is set to, row by row: where it's tested, then every
 * setting the optimizer can vary that any of them has, each marked where it
 * differs from the first.
 */
export function settings(list: readonly LabStrategy[]): Setting[] {
  const rows: Omit<Setting, "differs">[] = [
    { key: "market", values: list.map((s) => `${s.venue}:${s.market}`) },
    { key: "interval", values: list.map((s) => s.interval) },
    { key: "period", values: list.map((s) => periodKey(s)) },
  ];
  const seen = new Map<string, { label?: string; kind: Setting["kind"] }>();
  for (const s of list) {
    for (const p of paramSpecs(s.strategy)) {
      if (!seen.has(p.name)) seen.set(p.name, { label: p.label, kind: p.kind });
    }
  }
  for (const [name, { label, kind }] of seen) {
    rows.push({
      key: name,
      label,
      kind,
      values: list.map((s) =>
        paramSpecs(s.strategy).some((p) => p.name === name)
          ? getParam(s.strategy, name)
          : undefined,
      ),
    });
  }
  return rows.map((r) => ({
    ...r,
    differs: r.values.map((v, i) => i > 0 && !same(v, r.values[0])),
  }));
}

const same = (a: unknown, b: unknown) =>
  typeof a === "number" && typeof b === "number" ? Math.abs(a - b) < 1e-9 : a === b;

/** A strategy's period as a comparable key: its kind, or a custom range's days. */
function periodKey(s: LabStrategy): string {
  return s.period === "custom" ? `custom:${s.from ?? ""}:${s.to ?? ""}` : s.period;
}
