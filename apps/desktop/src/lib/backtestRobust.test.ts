import type { BotTrade, Cell, RunResult } from "@pewterdesk/core";
import { describe, expect, it } from "vitest";
import {
  bestTuned,
  compound,
  resample,
  thinValues,
  tradeReturns,
  windows,
  withoutBest,
} from "./backtestRobust";

const DAY = 86_400_000;

const trade = (n: number, openTime: number, pnl: number): BotTrade => ({
  n,
  side: "long",
  openTime,
  closeTime: openTime + 1,
  entry: 1,
  exit: 1,
  size: 1,
  pnl,
  r: 0,
  risk: 1,
  fees: 0,
  funding: 0,
  slippage: 0,
  exitReason: "stop",
  outOfSample: false,
  mfe: 0,
  mae: 0,
});

const run = (pnls: number[]): RunResult => {
  const bars = pnls.map((_, i) => ({ time: i * 10, open: 1, high: 1, low: 1, close: 1 }));
  let eq = 1000;
  const equity = [eq];
  for (const p of pnls.slice(1)) {
    eq += p;
    equity.push(eq);
  }
  return {
    bars,
    equity,
    buyHold: equity,
    holdOutFrom: bars.length,
    barsInMarket: 0,
    trades: pnls.map((p, i) => trade(i + 1, i * 10, p)),
    asked: [],
  };
};

describe("tradeReturns", () => {
  it("takes each trade on the equity before it", () => {
    expect(tradeReturns(run([100, 50]))).toEqual([0.1, 50 / 1000]);
  });
});

describe("resample", () => {
  it("draws the trades again, the same way every time", () => {
    const r = run([100, -50, 30, -20, 80, -10]);
    const a = resample(r, 500);
    const b = resample(r, 500);
    expect(a).toEqual(b);
    expect(a?.bands).toHaveLength(7);
    expect(a?.actual).toHaveLength(7);
    expect(a?.actual[0]).toBe(0);
    expect(a?.finals).toHaveLength(500);
    expect(a?.samples.length).toBeLessThanOrEqual(30);
    const band = a?.bands[6];
    expect(band && band.p5 <= band.p50 && band.p50 <= band.p95).toBe(true);
    expect(a && a.dd95 <= a.ddMedian).toBe(true);
    expect(resample(run([]))).toBeUndefined();
  });

  it("never loses when every trade wins", () => {
    expect(resample(run([10, 20, 30]), 200)?.losing).toBe(0);
  });
});

describe("withoutBest", () => {
  it("takes the best trade out of the return", () => {
    // 1000 → 1000 + 0 - 50 + 200: the last equity is 1150; without the 200, 950.
    expect(withoutBest(run([0, -50, 200]))).toBeCloseTo(-0.05);
  });
});

describe("windows", () => {
  it("tunes on three times what it trades, each trading after the last", () => {
    const { tradeDays, list } = windows(0, 70 * DAY, 4);
    expect(tradeDays).toBe(10);
    expect(list).toHaveLength(4);
    expect(list[0]).toEqual({ from: 0, trade: 30 * DAY, to: 39 * DAY });
    expect(list[1]?.trade).toBe(40 * DAY);
    expect(list[3]?.to).toBe(69 * DAY);
  });

  it("gives none for too short a period", () => {
    expect(windows(0, 10 * DAY).list).toEqual([]);
  });
});

describe("the walk-forward pick", () => {
  it("takes the best on the tuned-on days", () => {
    const cell = (x: number, retIn: number): Cell => ({
      x,
      summary: {
        ret: 0,
        retIn,
        retOut: 0,
        maxDrawdown: 0,
        trades: 1,
        tradesOut: 0,
        winRate: 0,
        avgR: 0,
        buyHold: 0,
      },
    });
    expect(bestTuned([cell(1, 0.1), cell(2, 0.3), { x: 3, error: "x" }])?.x).toBe(2);
  });

  it("thins values and compounds returns", () => {
    expect(thinValues([1, 2, 3, 4, 5, 6, 7, 8, 9], 3)).toEqual([1, 5, 9]);
    expect(compound([0.1, -0.1])).toBeCloseTo(-0.01);
  });
});
