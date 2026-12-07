import type { RunResult } from "@pewterdesk/core";
import { describe, expect, it } from "vitest";
import { asHistoryRun, historyOf, numbered, runFrom, strategyAt } from "./backtestHistory";
import type { LabStrategy } from "./backtestLab";

const H = 3_600_000;
const run = (n: number): RunResult => ({
  bars: Array.from({ length: n }, (_, i) => ({ time: i * H, open: 1, high: 1, low: 1, close: 1 })),
  equity: Array.from({ length: n }, (_, i) => 1000 + i),
  buyHold: Array.from({ length: n }, () => 1000),
  holdOutFrom: Math.floor(n * 0.8),
  barsInMarket: 0,
  trades: [],
  asked: [],
});
const strategy = {
  id: "s1",
  name: "EMA",
  version: 3,
  venue: "bybit",
  market: "BTCUSDT",
  interval: "1h",
  period: "90d",
  holdOutDays: 7,
  capital: 1000,
  strategy: { template: "ema" },
} as unknown as LabStrategy;

describe("run history", () => {
  it("keeps a run in brief: a thinned line, its hold-out and settings", () => {
    const h = historyOf(strategy, [{ market: "BTCUSDT", run: run(2000) }], 5);
    expect(h?.times).toHaveLength(300);
    expect(h?.equity).toHaveLength(300);
    expect(h?.holdOutFrom).toBeGreaterThan(230);
    expect(h?.holdOutFrom).toBeLessThan(250);
    expect(h?.version).toBe(3);
    expect(h?.figures.ret).toBeCloseTo(1999 / 1000);
    // Small enough for a cloud record (256 KB).
    expect(JSON.stringify(h).length).toBeLessThan(100_000);
  });

  it("reads back only what's a run, and numbers each strategy's from its first", () => {
    const brief = historyOf(strategy, [{ market: "BTCUSDT", run: run(10) }], 5);
    expect(asHistoryRun("a", brief)?.id).toBe("a");
    expect(asHistoryRun("a", { at: 1 })).toBeUndefined();
    expect(asHistoryRun(undefined, brief)).toBeUndefined();
    const a = { ...asHistoryRun("a", { ...brief, at: 20 }) } as never;
    const b = { ...asHistoryRun("b", { ...brief, at: 10 }) } as never;
    const nums = numbered([a, b]);
    expect(nums.get("b")).toBe(1);
    expect(nums.get("a")).toBe(2);
  });

  it("stands in for the strategy and its run in Compare", () => {
    const h = asHistoryRun("x", historyOf(strategy, [{ market: "BTCUSDT", run: run(10) }], 5));
    if (!h) throw new Error("no run");
    expect(strategyAt(h, "EMA #1")).toMatchObject({
      id: "run:x",
      name: "EMA #1",
      market: "BTCUSDT",
    });
    expect(runFrom(h).equity).toEqual(h.equity);
  });
});
