import type { BotTrade, RunResult, StrategyConfig } from "@pewterdesk/core";
import { cloudClient } from "../api/cloudClient";
import { type Figures, figures, runOf } from "./backtestCompare";
import type { LabStrategy, Part } from "./backtestLab";

/**
 * Every run of a strategy, in brief, kept in PewterDesk Cloud
 * (`backtest_history`, behind the Plan page's sign-in): its figures, a
 * thinned equity line, each trade's close and R, and the settings it ran
 * with - so Compare can set a run against an older one of the same strategy
 * after `backtest_runs` has replaced it. Market data and arithmetic only.
 */

/** Points kept of a run's equity line: enough for a chart. */
const CURVE_POINTS = 300;
/** Trades kept, for the R curve: the last ones, past this. */
const MAX_TRADES = 1500;

export interface HistoryRun {
  /** The record's id (a UUID). */
  id: string;
  strategyId: string;
  name: string;
  version: number;
  at: number;
  /** What it ran on and with. */
  venue: LabStrategy["venue"];
  market: string;
  extra?: string[];
  account?: LabStrategy["account"];
  interval: LabStrategy["interval"];
  period: LabStrategy["period"];
  from?: number;
  to?: number;
  holdOutDays: number;
  capital: number;
  strategy: StrategyConfig;
  figures: Figures;
  /** The equity line, thinned: candle times and equity. */
  times: number[];
  equity: number[];
  /** The first held-out point of the thinned line. */
  holdOutFrom: number;
  /** Each trade's close time and R. */
  rs: [number, number][];
}

/** A run of `s` in brief, for the history. */
export function historyOf(
  s: LabStrategy,
  parts: readonly Part[],
  at: number,
): Omit<HistoryRun, "id"> | undefined {
  const run = runOf(s, parts);
  if (!run) return undefined;
  const n = run.equity.length;
  const idx =
    n <= CURVE_POINTS
      ? Array.from({ length: n }, (_, i) => i)
      : Array.from({ length: CURVE_POINTS }, (_, i) =>
          Math.round((i / (CURVE_POINTS - 1)) * (n - 1)),
        );
  const holdAt = run.bars[run.holdOutFrom]?.time;
  const times = idx.map((i) => run.bars[i]?.time ?? 0);
  const firstOut = holdAt === undefined ? times.length : times.findIndex((t) => t >= holdAt);
  return {
    strategyId: s.id,
    name: s.name,
    version: s.version,
    at,
    venue: s.venue,
    market: s.market,
    ...(s.extra?.length && { extra: s.extra }),
    ...(s.account && { account: s.account }),
    interval: s.interval,
    period: s.period,
    ...(s.from !== undefined && { from: s.from }),
    ...(s.to !== undefined && { to: s.to }),
    holdOutDays: s.holdOutDays,
    capital: s.capital,
    strategy: s.strategy,
    figures: figures(run),
    times,
    equity: idx.map((i) => run.equity[i] ?? 0),
    holdOutFrom: firstOut === -1 ? times.length : firstOut,
    rs: run.trades.slice(-MAX_TRADES).map((t) => [t.closeTime, t.r]),
  };
}

/** A stored value as a history run, or undefined if it isn't one. */
export function asHistoryRun(id: string | undefined, v: unknown): HistoryRun | undefined {
  if (!id || typeof v !== "object" || v === null) return undefined;
  const r = v as Partial<HistoryRun>;
  const ok =
    typeof r.strategyId === "string" &&
    typeof r.at === "number" &&
    typeof r.version === "number" &&
    Array.isArray(r.times) &&
    Array.isArray(r.equity) &&
    r.times.length === r.equity.length &&
    typeof r.figures === "object" &&
    r.strategy !== undefined;
  return ok ? ({ ...r, id, rs: Array.isArray(r.rs) ? r.rs : [] } as HistoryRun) : undefined;
}

/** Every run kept, newest first. */
export async function loadHistory(): Promise<HistoryRun[]> {
  const rows = await cloudClient.list<unknown>("backtestHistory");
  return rows
    .flatMap((r) => {
      const h = asHistoryRun(r.id, r.data);
      return h ? [h] : [];
    })
    .sort((a, b) => b.at - a.at);
}

export async function saveHistory(run: Omit<HistoryRun, "id">): Promise<HistoryRun> {
  const id = crypto.randomUUID();
  await cloudClient.put("backtestHistory", { id, data: run });
  return { ...run, id };
}

export const removeHistory = (id: string) => cloudClient.remove("backtestHistory", id);

/** Each strategy's runs numbered from its first: #1 is the oldest. */
export function numbered(runs: readonly HistoryRun[]): Map<string, number> {
  const out = new Map<string, number>();
  const by = new Map<string, HistoryRun[]>();
  for (const r of runs) by.set(r.strategyId, [...(by.get(r.strategyId) ?? []), r]);
  for (const list of by.values()) {
    const oldest = [...list].sort((a, b) => a.at - b.at);
    for (const [i, r] of oldest.entries()) out.set(r.id, i + 1);
  }
  return out;
}

/** The strategy as it was for that run: what Compare's "What changed" reads. */
export function strategyAt(h: HistoryRun, label: string): LabStrategy {
  return {
    id: `run:${h.id}`,
    name: label,
    active: false,
    venue: h.venue,
    market: h.market,
    ...(h.extra && { extra: h.extra }),
    ...(h.account && { account: h.account }),
    interval: h.interval,
    period: h.period,
    ...(h.from !== undefined && { from: h.from }),
    ...(h.to !== undefined && { to: h.to }),
    holdOutDays: h.holdOutDays,
    capital: h.capital,
    slippageBps: 0,
    strategy: h.strategy,
    version: h.version,
    updatedAt: h.at,
  };
}

/**
 * The run rebuilt from its brief, enough for Compare's charts: the thinned
 * equity line, and each trade's close and R for the R view.
 */
export function runFrom(h: HistoryRun): RunResult {
  return {
    bars: h.times.map((time) => ({ time, open: 0, high: 0, low: 0, close: 0 })),
    equity: h.equity,
    buyHold: [],
    holdOutFrom: h.holdOutFrom,
    barsInMarket: 0,
    trades: h.rs.map(
      ([closeTime, r], i) => ({ n: i + 1, closeTime, openTime: closeTime, r }) as BotTrade,
    ),
    asked: [],
  };
}
