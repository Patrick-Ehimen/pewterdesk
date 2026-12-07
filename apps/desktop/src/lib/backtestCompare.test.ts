import type { BotTrade, RunResult } from "@pewterdesk/core";
import { describe, expect, it } from "vitest";
import {
  best,
  curve,
  figures,
  samePeriod,
  settings,
  sharedHoldOut,
  thinCurve,
  underwater,
  valueAt,
} from "./backtestCompare";
import type { LabStrategy } from "./backtestLab";

const trade = (closeTime: number, pnl: number, r: number): BotTrade => ({
  n: 1,
  side: "long",
  openTime: closeTime - 1,
  closeTime,
  entry: 1,
  exit: 1,
  size: 1,
  pnl,
  r,
  risk: 1,
  fees: 2,
  funding: 0,
  slippage: 1,
  exitReason: "stop",
  outOfSample: false,
  mfe: 0,
  mae: 0,
});

const run = (equity: number[], start = 0, holdOutFrom = equity.length): RunResult => ({
  bars: equity.map((_, i) => ({ time: start + i * 10, open: 1, high: 1, low: 1, close: 1 })),
  equity,
  buyHold: equity,
  holdOutFrom,
  barsInMarket: 0,
  trades: [trade(15, 100, 1), trade(25, -50, -0.5)],
  asked: [],
});

const strategy = (over: Partial<LabStrategy>): LabStrategy => ({
  id: "a",
  name: "A",
  active: true,
  venue: "bybit",
  market: "BTCUSDT",
  interval: "4h",
  period: "1y",
  holdOutDays: 60,
  capital: 1000,
  slippageBps: 5,
  strategy: {
    template: "ema",
    fast: 9,
    slow: 21,
    stopAtr: 2,
    risk: 0.01,
    maxLeverage: 3,
    direction: "both",
  },
  version: 1,
  updatedAt: 0,
  ...over,
});

describe("best", () => {
  it("marks the highest, or the lowest, and every tie", () => {
    expect([...best([0.1, 0.3, 0.2])]).toEqual([1]);
    expect([...best([5, 3, 3], true)]).toEqual([1, 2]);
  });

  it("marks none when all are the same or only one is known", () => {
    expect(best([1, 1]).size).toBe(0);
    expect(best([1, undefined]).size).toBe(0);
  });
});

describe("curve", () => {
  it("reads equity as dollars, a share, or R added up at each close", () => {
    const r = run([1000, 1100, 1050]);
    expect(curve(r, "usd").values).toEqual([1000, 1100, 1050]);
    expect(curve(r, "pct").values[1]).toBeCloseTo(0.1);
    expect(curve(r, "r")).toEqual({ times: [0, 15, 25], values: [0, 1, 0.5] });
  });

  it("finds a value at any time, and thins to a few points", () => {
    const c = curve(run([1000, 1100, 1050]), "usd");
    expect(valueAt(c, -1)).toBeUndefined();
    expect(valueAt(c, 14)).toBe(1100);
    expect(valueAt(c, 99)).toBe(1050);
    const long = { times: [...Array(1000).keys()], values: [...Array(1000).keys()] };
    const thin = thinCurve(long, 10);
    expect(thin.times).toHaveLength(10);
    expect(thin.times.at(-1)).toBe(999);
  });
});

describe("figures", () => {
  it("adds costs and divides return by drawdown", () => {
    const f = figures(run([1000, 1200, 900, 1100]));
    expect(f.costs).toBe(6);
    expect(f.ret).toBeCloseTo(0.1);
    expect(f.maxDrawdown).toBeCloseTo(-0.25);
    expect(f.calmar).toBeCloseTo(0.4);
    expect(f.heldOut).toBe(false);
  });

  it("falls from each run's own high", () => {
    expect(underwater([100, 120, 90, 130])).toEqual([0, 0, -0.25, 0]);
  });
});

describe("periods", () => {
  it("knows runs over the same days, and a shared hold-out", () => {
    const a = run([1, 2, 3], 0, 2);
    const b = run([1, 2, 3], 0, 2);
    expect(samePeriod([a, b])).toBe(true);
    expect(sharedHoldOut([a, b])).toBe(20);
    expect(samePeriod([a, run([1, 2, 3], 100)])).toBe(false);
    expect(sharedHoldOut([a, run([1, 2, 3], 0, 1)])).toBeUndefined();
  });
});

describe("settings", () => {
  it("marks what differs from the first", () => {
    const rows = settings([
      strategy({}),
      strategy({ id: "b", strategy: { ...strategy({}).strategy, stopAtr: 1.5 } as never }),
    ]);
    const stop = rows.find((r) => r.key === "stopAtr");
    expect(stop?.values).toEqual([2, 1.5]);
    expect(stop?.differs).toEqual([false, true]);
    expect(rows.find((r) => r.key === "market")?.differs).toEqual([false, false]);
  });
});
