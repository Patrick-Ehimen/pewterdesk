import { describe, expect, it } from "vitest";
import { type AlertCandle, flowAlertRulesFrom, flowCandles, readFlowRule } from "./flowAlerts";

const candle = (i: number, over: Partial<AlertCandle> = {}): AlertCandle => ({
  time: i,
  open: 100,
  high: 101,
  low: 99,
  close: 100.5,
  volume: 100,
  delta: i % 2 ? 5 : -5,
  ...over,
});
const quiet = Array.from({ length: 40 }, (_, i) => candle(i));

describe("order flow alerts", () => {
  it("find a delta spike, by the market's own usual", () => {
    expect(readFlowRule("delta", quiet)).toBeUndefined();
    const spike = [...quiet, candle(40, { delta: 40 })];
    expect(readFlowRule("delta", spike)).toEqual({ side: "buy", delta: 40 });
    // Large against the usual, but nothing against what traded.
    expect(
      readFlowRule("delta", [...quiet, candle(40, { delta: 40, volume: 900 })]),
    ).toBeUndefined();
  });

  it("find selling that price didn't follow", () => {
    const held = [...quiet, candle(40, { delta: -40, close: 100.1 })];
    expect(readFlowRule("absorption", held)).toEqual({ side: "buy", delta: -40 });
    const fell = [...quiet, candle(40, { delta: -40, close: 98, low: 97 })];
    expect(readFlowRule("absorption", fell)).toBeUndefined();
  });

  it("find a new high buyers didn't follow", () => {
    const run = [
      ...quiet.slice(0, 30),
      candle(30, { high: 105, delta: 30 }),
      ...[31, 32, 33, 34].map((i) => candle(i, { delta: -15 })),
      candle(35, { high: 106, delta: 5 }),
    ];
    expect(readFlowRule("divergence", run)?.side).toBe("sell");
    const with_ = run.map((c, i) => (i > 30 ? { ...c, delta: 15 } : c));
    expect(readFlowRule("divergence", with_)).toBeUndefined();
  });

  it("say nothing on too few candles", () => {
    expect(readFlowRule("delta", [...quiet.slice(0, 5), candle(6, { delta: 90 })])).toBeUndefined();
  });

  it("read only candles that say who bought", () => {
    const base = { openTime: 1, open: "1", high: "2", low: "1", close: "2", volume: "10" };
    expect(flowCandles([base, { ...base, buyVolume: "7" }] as never).map((c) => c.delta)).toEqual([
      4,
    ]);
  });

  it("keep saved rules as far as they read", () => {
    expect(flowAlertRulesFrom({ on: ["delta", "nope"], bigMin: -1, interval: "1h" })).toEqual({
      on: ["delta"],
      bigMin: 250_000,
      interval: "1h",
    });
  });
});
