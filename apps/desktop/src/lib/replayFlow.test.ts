import { describe, expect, it } from "vitest";
import {
  dayMinutes,
  minutesFrom,
  replayDate,
  replaySlot,
  spansWith,
  withReplay,
} from "./replayFlow";

const at = (iso: string) => Date.parse(`${iso}Z`);
const minute = (start: number, buy = 1) => ({
  start,
  prices: [10],
  buys: [buy],
  sells: [2],
  complete: true,
});

describe("a replay's trades", () => {
  it("are the day's whose candle has just closed", () => {
    expect(replayDate(at("2026-12-20T00:00"))).toBe("2026-12-19");
    expect(replayDate(at("2026-12-20T00:05"))).toBe("2026-12-20");
    expect(replaySlot(at("2026-12-20T10:30"))).toBe(at("2026-12-20T10:00"));
  });

  it("count a minute the file leaves out as whole and empty", () => {
    const start = at("2026-12-20T00:00");
    const day = dayMinutes("2026-12-20", { minutes: [minute(start + 60_000)] });
    expect(day).toHaveLength(1440);
    expect(day[0]).toEqual({ start, prices: [], buys: [], sells: [], complete: true });
    expect(day[1]?.prices).toEqual([10]);
  });

  it("come in the chart's own units from another venue", () => {
    const source = {
      venue: "binance" as const,
      market: "1000PEPEUSDT",
      units: 1000,
      elsewhere: true,
    };
    expect(minutesFrom([minute(0)], source, "Binance")[0]).toMatchObject({
      prices: [0.01],
      buys: [1000],
      sells: [2000],
    });
  });

  it("stand in for what was recorded, without counting a minute or a day twice", () => {
    const got = withReplay([minute(60_000), minute(120_000)], [minute(0), minute(60_000, 9)]);
    expect(got.map((m) => [m.start, m.buys[0]])).toEqual([
      [0, 1],
      [60_000, 9],
      [120_000, 1],
    ]);
    const span = (iso: string) => ({
      orders: [{ time: at(iso), side: "buy" as const, price: 1, size: 1 }],
      minutes: 1440,
    });
    const spans = spansWith(
      [span("2026-12-20T01:00"), span("2026-12-19T01:00")],
      [span("2026-12-20T03:00")],
    );
    expect(spans).toHaveLength(2);
  });
});
