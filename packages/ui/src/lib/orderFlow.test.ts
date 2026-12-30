import type { OrderBook } from "@pewterdesk/core";
import { describe, expect, it } from "vitest";
import type { FlowTrade } from "./mapStats";
import {
  BookHistory,
  barIndexAt,
  deltaBars,
  flowBars,
  flowBarsFromMinutes,
  flowMinute,
  footprintBar,
  heatScale,
  mergeBooks,
  minuteDelta,
  rowTicksFor,
  shortVolume,
  tallyMinutes,
} from "./orderFlow";

const trade = (time: number, price: number, size: number, side: "buy" | "sell"): FlowTrade => ({
  id: `${time}-${price}-${side}`,
  time,
  price,
  size,
  side,
});

const book = (bids: [number, number][], asks: [number, number][]): OrderBook => ({
  market: "BTC",
  bids: bids.map(([p, s]) => ({ price: String(p), size: String(s) })),
  asks: asks.map(([p, s]) => ({ price: String(p), size: String(s) })),
  time: 0,
});

describe("footprint", () => {
  it("sorts trades into bars and ticks by side", () => {
    const bars = flowBars(
      [
        trade(60_000, 100, 1, "buy"),
        trade(61_000, 100, 2, "sell"),
        trade(119_000, 100.5, 3, "buy"),
        trade(120_000, 101, 4, "sell"),
      ],
      60,
      0.5,
    );
    expect([...bars.keys()]).toEqual([60, 120]);
    expect(bars.get(60)?.ticks.get(200)).toEqual([1, 2]);
    expect(bars.get(60)?.ticks.get(201)).toEqual([3, 0]);
    expect(bars.get(120)?.ticks.get(202)).toEqual([0, 4]);
  });

  it("rows highest first, with the point of control and diagonal imbalances", () => {
    // Ticks of 1, rows of 1: 102 buys 9 against 101's 2 sells (an imbalance);
    // 100 sells 12 against 101's 3 buys (an imbalance the other way).
    const [bar] = flowBars(
      [
        trade(0, 102, 9, "buy"),
        trade(0, 101, 3, "buy"),
        trade(0, 101, 2, "sell"),
        trade(0, 100, 12, "sell"),
        trade(0, 100, 1, "buy"),
      ],
      60,
      1,
    ).values();
    const fp = footprintBar(bar as never, 1, 1);
    expect(fp.cells.map((c) => c.price)).toEqual([102, 101, 100]);
    expect(fp.buy).toBe(13);
    expect(fp.sell).toBe(14);
    expect(fp.poc).toBe(2);
    expect(fp.cells[0]?.buyImbalance).toBe(true);
    expect(fp.cells[1]?.buyImbalance).toBe(false);
    expect(fp.cells[2]?.sellImbalance).toBe(true);
    expect(fp.cells[1]?.sellImbalance).toBe(false);
  });

  it("joins ticks into taller rows, filling gaps", () => {
    const [bar] = flowBars(
      [trade(0, 100, 1, "buy"), trade(0, 101, 1, "buy"), trade(0, 105, 2, "sell")],
      60,
      1,
    ).values();
    const fp = footprintBar(bar as never, 1, 2);
    // Rows of two ticks: 104-105, 102-103 (empty), 100-101.
    expect(fp.cells.map((c) => [c.price, c.buy, c.sell])).toEqual([
      [104, 0, 2],
      [102, 0, 0],
      [100, 2, 0],
    ]);
  });

  it("picks round rows about as tall as asked", () => {
    expect(rowTicksFor(0.5, 0.1, 14)).toBe(100);
    expect(rowTicksFor(0.001, 0.1, 14)).toBe(1);
  });

  it("writes volumes short", () => {
    expect(shortVolume(950)).toBe("950");
    expect(shortVolume(1234)).toBe("1.2K");
    expect(shortVolume(12_345_678)).toBe("12M");
    expect(shortVolume(0.0123)).toBe("0.012");
    expect(shortVolume(2.25)).toBe("2.3");
  });
});

describe("book history", () => {
  it("samples at most once a second and starts over on a new market", () => {
    const h = new BookHistory(3, 1000);
    const b = book([[99, 1]], [[101, 2]]);
    expect(h.add("a", b, 0)).toBe(true);
    expect(h.add("a", b, 500)).toBe(false);
    expect(h.add("a", b, 1000)).toBe(true);
    h.add("a", b, 2000);
    h.add("a", b, 3000);
    expect(h.samples.map((s) => s.time)).toEqual([1000, 2000, 3000]);
    expect(h.samples[0]?.bid).toBe(99);
    expect(h.samples[0]?.ask).toBe(101);
    h.add("b", b, 3100);
    expect(h.samples).toHaveLength(1);
  });

  it("lights fully at a high percentile, not the biggest wall", () => {
    const h = new BookHistory();
    const sizes: [number, number][] = Array.from({ length: 99 }, (_, i) => [90 - i * 0.1, 1]);
    h.add("a", book([...sizes, [1, 1000]], []), 0);
    expect(heatScale(h.samples)).toBe(1);
  });

  it("places a time between bars", () => {
    const times = [0, 60, 120];
    expect(barIndexAt(times, -1, 60)).toBeUndefined();
    expect(barIndexAt(times, 0, 60)).toBe(-0.5);
    expect(barIndexAt(times, 90, 60)).toBe(1);
    expect(barIndexAt(times, 150, 60)).toBe(2);
  });
});

describe("merged book", () => {
  it("adds venues at coin prices, bucketed away from the spread", () => {
    const merged = mergeBooks(
      [
        {
          venue: "hyperliquid",
          book: book(
            [
              [100.4, 1],
              [99.9, 2],
            ],
            [[100.6, 1]],
          ),
          units: 1,
        },
        // A 1000-coin contract: 100,450 per contract is 100.45 a coin.
        { venue: "bybit", book: book([[100_450, 0.003]], [[100_550, 0.002]]), units: 1000 },
      ],
      0.5,
    );
    expect(merged.bids.map((l) => [l.price, l.size])).toEqual([
      [100, 4],
      [99.5, 2],
    ]);
    expect(merged.bids[0]?.by.get("bybit")).toBe(3);
    expect(merged.asks.map((l) => [l.price, l.size])).toEqual([[101, 3]]);
    expect(merged.bestBid).toEqual({ price: 100.45, venue: "bybit" });
    expect(merged.bestAsk).toEqual({ price: 100.55, venue: "bybit" });
  });
});

describe("minutes of trades", () => {
  it("adds a minute's trades by price, and bars from minutes match bars from trades", () => {
    const trades = [
      trade(0, 100, 1, "buy"),
      trade(30_000, 100, 2, "sell"),
      trade(61_000, 100.5, 3, "buy"),
      trade(310_000, 101, 1, "sell"),
    ];
    const tally = tallyMinutes(trades);
    expect([...tally.keys()]).toEqual([0, 60_000, 300_000]);
    expect(tally.get(0)?.get(100)).toEqual([1, 2]);
    const minutes = [...tally].map(([start, byPrice]) => flowMinute(start, byPrice, true));
    // Five-minute bars: the first two minutes in one, the last in the next.
    const fromMinutes = flowBarsFromMinutes(minutes, 300, 0.5);
    const fromTrades = flowBars(trades, 300, 0.5);
    expect([...fromMinutes.keys()]).toEqual([...fromTrades.keys()]);
    for (const [start, bar] of fromTrades) {
      expect(Object.fromEntries(fromMinutes.get(start)?.ticks ?? [])).toEqual(
        Object.fromEntries(bar.ticks),
      );
    }
  });
});

describe("cumulative volume delta", () => {
  const minute = (at: number, delta: number) => ({ start: at * 60_000, delta });

  it("is a minute's buys less its sells", () => {
    const tally = tallyMinutes([
      trade(0, 100, 3, "buy"),
      trade(1000, 101, 1, "sell"),
      trade(2000, 100, 0.5, "sell"),
    ]);
    expect(minuteDelta(flowMinute(0, tally.get(0) ?? new Map(), true))).toEqual({
      start: 0,
      delta: 1.5,
    });
  });

  it("adds minutes up into bars, blank before and between recordings", () => {
    const times = [0, 300, 600, 900];
    const minutes = [minute(5, 2), minute(7, -5), minute(15, 1), minute(16, 0)];
    expect(deltaBars(minutes, times).close).toEqual([null, -3, null, -2]);
  });

  it("leaves out what is past the last bar, and before the first", () => {
    expect(deltaBars([minute(0, 9), minute(5, 1), minute(10, 4)], [300, 360]).close).toEqual([
      1,
      null,
    ]);
    expect(deltaBars([minute(1, 1)], []).close).toEqual([]);
  });

  it("draws nothing on bars that don't follow the clock", () => {
    expect(deltaBars([minute(0, 1)], [0, 0, 60]).close).toEqual([null, null, null]);
  });

  it("gives each bar its own delta, and the total's candle through its minutes", () => {
    const minutes = [minute(0, 4), minute(1, -6), minute(2, 3), minute(5, 2), minute(6, 1)];
    expect(deltaBars(minutes, [0, 300])).toEqual({
      delta: [1, 3],
      open: [0, 1],
      high: [4, 4],
      low: [-2, 1],
      close: [1, 4],
    });
  });

  it("counts the whole of a long month, and of a quarter", () => {
    const day = (iso: string) => Date.parse(iso) / 1000;
    const on = (iso: string) => ({ start: Date.parse(iso), delta: 1 });
    const months = [day("2026-02-01"), day("2026-03-01")];
    expect(deltaBars([on("2026-03-31")], months).delta).toEqual([null, 1]);
    const quarters = [day("2026-01-01"), day("2026-04-01"), day("2026-07-01")];
    expect(deltaBars([on("2026-09-30"), on("2026-10-01")], quarters).delta[2]).toBe(1);
  });
});
