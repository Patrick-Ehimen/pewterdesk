import type { Asked } from "@pewterdesk/core";
import { describe, expect, it } from "vitest";
import { drift } from "./botDrift";

const buy = (time: number): Asked =>
  ({
    time,
    intent: { kind: "market", side: "buy", size: 1, reduceOnly: false },
  }) as unknown as Asked;
const sell = (time: number): Asked =>
  ({
    time,
    intent: { kind: "market", side: "sell", size: 1, reduceOnly: true },
  }) as unknown as Asked;

describe("a bot against its backtest", () => {
  it("agrees fully when it asked the same, candle by candle", () => {
    const d = drift([buy(1), sell(5)], [buy(1), sell(5)], 0, 10);
    expect(d).toMatchObject({ matched: 2, missed: 0, extra: 0, agreement: 1 });
  });

  it("counts what it missed and what it asked on its own", () => {
    // Paused over candle 5: it missed the sell; on its own it sold at 7.
    const d = drift([buy(1), sell(7)], [buy(1), sell(5)], 0, 10);
    expect(d).toMatchObject({ matched: 1, missed: 1, extra: 1 });
    expect(d.agreement).toBeCloseTo(1 / 3);
    expect(d.rows.map((r) => [r.ask.time, r.where])).toEqual([
      [7, "bot"],
      [5, "backtest"],
      [1, "both"],
    ]);
  });

  it("looks only at the candles it ran over", () => {
    const d = drift([buy(20)], [buy(1), buy(20)], 10, 30);
    expect(d).toMatchObject({ matched: 1, missed: 0, extra: 0 });
    expect(drift([], [], 0, 10).agreement).toBeUndefined();
  });
});
