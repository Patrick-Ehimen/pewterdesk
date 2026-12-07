import type { BotTrade, Cell, Summary } from "@pewterdesk/core";
import { describe, expect, it } from "vitest";
import {
  byHeld,
  byHour,
  byWeekday,
  byYear,
  cellValue,
  excursions,
  gaveBack,
  grid,
  histogram,
  luckOf,
  neighbours,
  normCdf,
  normInv,
  placeOf,
  rHistogram,
  spearman,
  tradeShape,
  yearReturn,
} from "./backtestReport";

const trade = (n: number, r: number, extra: Partial<BotTrade> = {}): BotTrade => ({
  n,
  side: "long",
  openTime: n,
  closeTime: n + 1,
  entry: 100,
  exit: 100,
  size: 1,
  pnl: r * 10,
  r,
  risk: 10,
  fees: 0,
  funding: 0,
  slippage: 0,
  exitReason: "stop",
  outOfSample: false,
  mfe: 0,
  mae: 0,
  ...extra,
});

const summary = (retIn: number, retOut: number): Summary => ({
  ret: retIn + retOut,
  retIn,
  retOut,
  maxDrawdown: -0.05,
  trades: 10,
  tradesOut: 3,
  winRate: 0.5,
  avgR: 0.1,
  buyHold: 0.2,
});
const cell = (x: number, y: number | undefined, retIn: number, retOut: number): Cell => ({
  x,
  y,
  summary: summary(retIn, retOut),
});

describe("rHistogram", () => {
  it("buckets by half an R and piles the far ends on the last bucket", () => {
    const h = rHistogram([
      trade(1, -1),
      trade(2, -0.9),
      trade(3, 0.2),
      trade(4, 2.4),
      trade(5, 40),
    ]);
    expect(h[0]).toEqual({ from: -1, n: 2 });
    expect(h.at(-1)).toEqual({ from: 10, n: 1 });
    expect(h.reduce((a, b) => a + b.n, 0)).toBe(5);
    expect(rHistogram([])).toEqual([]);
  });
});

describe("tradeShape", () => {
  it("counts the big winners, their share and the full stops", () => {
    const s = tradeShape([trade(1, -1), trade(2, -0.3), trade(3, 3), trade(4, 1)]);
    expect(s).toEqual({ big: 1, bigShare: 0.75, losers: 2, fullStop: 1 });
  });
});

describe("excursions", () => {
  it("reads each trade's run in R and finds the losers that gave it back", () => {
    const xs = excursions([
      trade(1, -1, { mfe: 15, mae: -10 }),
      trade(2, 2, { mfe: 25, mae: -2 }),
      trade(3, -1, { risk: 0 }),
    ]);
    expect(xs).toEqual([
      { n: 1, best: 1.5, worst: -1, won: false },
      { n: 2, best: 2.5, worst: -0.2, won: true },
    ]);
    expect(gaveBack(xs)).toBe(1);
  });
});

describe("byYear", () => {
  it("lays months out by year with gaps", () => {
    const rows = byYear([
      { at: Date.UTC(2025, 10, 1), ret: 0.01, hold: 0, heldOut: false },
      { at: Date.UTC(2026, 0, 1), ret: 0.02, hold: 0, heldOut: true },
    ]);
    expect(rows.map((r) => r.year)).toEqual([2025, 2026]);
    expect(rows[0]?.months[10]?.ret).toBe(0.01);
    expect(rows[0]?.months[0]).toBeUndefined();
  });
});

describe("the optimizer's grid", () => {
  const cells = [
    cell(5, 21, 0.1, 0.01),
    cell(9, 21, 0.2, 0.02),
    cell(12, 21, 0.05, -0.01),
    cell(5, 26, 0.03, 0.03),
    cell(9, 26, 0.04, -0.02),
    { x: 12, y: 26, error: "no trades" },
  ];
  const g = grid(cells);

  it("finds each cell by its settings", () => {
    expect(g.xs).toEqual([5, 9, 12]);
    expect(g.ys).toEqual([21, 26]);
    expect(g.at(9, 26)?.summary?.retIn).toBe(0.04);
  });

  it("takes the neighbours that ran", () => {
    const c = g.at(9, 21) as Cell;
    expect(neighbours(g, c).map((n) => `${n.x}/${n.y}`)).toEqual(["5/21", "12/21", "5/26", "9/26"]);
  });

  it("places a cell among the others", () => {
    const c = g.at(5, 26) as Cell;
    expect(placeOf(cells, c, (x) => cellValue(x, "out", true))).toBe(1);
    expect(placeOf(cells, c, (x) => cellValue(x, "in", true))).toBe(5);
    expect(cellValue(c, "out", false)).toBeCloseTo(0.06);
  });

  it("works with one setting varied", () => {
    const one = grid([
      cell(1, undefined, 0, 0),
      cell(2, undefined, 0, 0),
      cell(3, undefined, 0, 0),
    ]);
    expect(one.ys).toEqual([undefined]);
    expect(neighbours(one, one.at(2, undefined) as Cell)).toHaveLength(2);
  });
});

describe("histogram", () => {
  it("splits the range evenly", () => {
    const h = histogram([0, 1, 2, 3], 2);
    expect(h.map((b) => b.n)).toEqual([2, 2]);
    expect(histogram([5, 5])).toEqual([{ from: 5, to: 6, n: 2 }]);
  });
});

describe("when trades were opened", () => {
  // 2024-01-01 was a Monday.
  const mon9 = Date.UTC(2024, 0, 1, 9);
  const sun23 = Date.UTC(2024, 0, 7, 23);
  const trades = [
    trade(1, 1, { openTime: mon9, pnl: 50 }),
    trade(2, -1, { openTime: mon9 + 60_000, pnl: -20 }),
    trade(3, 1, { openTime: sun23, pnl: 10 }),
  ];

  it("adds P&L up by UTC hour", () => {
    const h = byHour(trades);
    expect(h).toHaveLength(24);
    expect(h[9]).toEqual({ n: 2, pnl: 30 });
    expect(h[23]).toEqual({ n: 1, pnl: 10 });
  });

  it("adds P&L up by weekday, Monday first", () => {
    const d = byWeekday(trades);
    expect(d[0]).toEqual({ n: 2, pnl: 30 });
    expect(d[6]).toEqual({ n: 1, pnl: 10 });
  });

  it("adds P&L up by time held", () => {
    const h = byHeld([
      trade(1, 1, { openTime: 0, closeTime: 30 * 60_000, pnl: 5 }),
      trade(2, 1, { openTime: 0, closeTime: 10 * 86_400_000, pnl: 7 }),
    ]);
    expect(h).toHaveLength(7);
    expect(h[0]).toEqual({ n: 1, pnl: 5 });
    expect(h[6]).toEqual({ n: 1, pnl: 7 });
  });

  it("compounds a year's months, gaps as flat", () => {
    const m = (ret: number) => ({ at: 0, ret, hold: 0, heldOut: false });
    expect(yearReturn([m(0.1), undefined, m(-0.1)])).toBeCloseTo(-0.01);
  });
});

describe("is the best of a sweep real", () => {
  it("has the normal's numbers", () => {
    expect(normCdf(0)).toBeCloseTo(0.5, 6);
    expect(normCdf(1.96)).toBeCloseTo(0.975, 3);
    expect(normInv(0.975)).toBeCloseTo(1.96, 3);
    expect(normInv(0.01)).toBeCloseTo(-2.326, 3);
  });

  it("ranks agreement between tuned-on and held-out", () => {
    expect(spearman([1, 2, 3, 4], [10, 20, 30, 40])).toBeCloseTo(1);
    expect(spearman([1, 2, 3, 4], [4, 3, 2, 1])).toBeCloseTo(-1);
    expect(spearman([1, 2], [1, 2])).toBeUndefined();
  });

  it("calls a lone good cell among many luck, and a clearly better one real", () => {
    const cell = (x: number, sharpe: number, n = 100): Cell => ({
      x,
      summary: {
        ret: 0,
        retIn: 0,
        retOut: 0,
        maxDrawdown: 0,
        trades: n,
        tradesOut: 0,
        winRate: 0,
        avgR: 0,
        buyHold: 0,
        moments: { n, sharpe, skew: 0, kurtosis: 3 },
      },
    });
    // 50 tries scattered around zero, the best barely above the rest.
    const noise = Array.from({ length: 50 }, (_, i) => cell(i, Math.sin(i * 12.9898) * 0.1));
    const luck = luckOf(noise);
    expect(luck?.tries).toBe(50);
    expect(luck && luck.real < 0.5).toBe(true);
    // One far clear of the pack.
    const real = luckOf([...noise.slice(0, 49), cell(99, 0.6)]);
    expect(real && real.real > 0.95).toBe(true);
    expect(luckOf([cell(1, 0.2)])).toBeUndefined();
  });
});
