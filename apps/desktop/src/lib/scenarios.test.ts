import type { Position } from "@pewterdesk/core";
import { describe, expect, it } from "vitest";
import { btcExposure, runScenario } from "./scenarios";

const position = (
  market: string,
  side: "long" | "short",
  size: string,
  mark: string,
  liquidationPrice?: string,
): Position => ({
  venue: "bybit",
  market,
  side,
  size,
  entryPrice: mark,
  markPrice: mark,
  liquidationPrice,
  unrealizedPnl: "0",
  margin: "100",
});

describe("runScenario", () => {
  it("moves BTC by the move and others by their beta, and finds the liquidations", () => {
    const positions = [
      position("BTCUSDT", "long", "0.1", "100000", "85000"),
      position("SOLUSDT", "long", "10", "200", "160"),
      position("ETHUSDT", "short", "1", "4000", "4400"),
    ];
    const betas = new Map([
      ["SOLUSDT", 2],
      ["ETHUSDT", 1.2],
    ]);
    const s = runScenario(positions, 10_000, -10, betas, "BTCUSDT");
    const [btc, sol, eth] = s.rows;
    expect(btc?.price).toBeCloseTo(90_000);
    expect(btc?.pnl).toBeCloseTo(-1000);
    expect(btc?.liquidated).toBe(false);
    // SOL falls 20%, through its liquidation at 160.
    expect(sol?.price).toBeCloseTo(160);
    expect(sol?.liquidated).toBe(true);
    // The short makes 12% of 4,000.
    expect(eth?.pnl).toBeCloseTo(480);
    expect(s.pnl).toBeCloseTo(-1000 - 400 + 480);
    expect(s.equityAfter).toBeCloseTo(10_000 - 920);
    expect(s.liquidated).toBe(1);
  });

  it("a market with no beta moves with BTC, or stays, as asked", () => {
    const positions = [position("XUSDT", "long", "1", "10")];
    expect(runScenario(positions, 100, 10, new Map(), "BTCUSDT").rows[0]?.price).toBeCloseTo(11);
    const still = runScenario(positions, 100, 10, new Map(), "BTCUSDT", false).rows[0];
    expect(still?.price).toBe(10);
    expect(still?.measured).toBe(false);
  });

  it("never takes a price below zero", () => {
    const s = runScenario(
      [position("XUSDT", "long", "1", "10")],
      100,
      -60,
      new Map([["XUSDT", 3]]),
      "B",
    );
    expect(s.rows[0]?.price).toBe(0);
  });
});

describe("btcExposure", () => {
  it("adds each notional times its beta, long less short, in dollars and BTC", () => {
    const positions = [
      position("BTCUSDT", "long", "0.1", "100000"),
      position("SOLUSDT", "short", "10", "200"),
    ];
    const s = runScenario(positions, 5_000, 0, new Map([["SOLUSDT", 2]]), "BTCUSDT");
    const e = btcExposure(s, 5_000, 100_000);
    expect(e.value).toBeCloseTo(10_000 - 4_000);
    expect(e.btc).toBeCloseTo(0.06);
    expect(e.leverage).toBeCloseTo(1.2);
  });
});
