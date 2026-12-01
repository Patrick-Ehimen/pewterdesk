import { describe, expect, it } from "vitest";
import {
  barAt,
  blockAt,
  blockBreak,
  blockNear,
  blockOf,
  blockReturn,
  breakerOf,
  type Candle,
  findGap,
  gapAt,
  gapFill,
  gapNear,
  levelAt,
  levelNear,
  levelSweep,
  swingNear,
} from "./priceAction";

const c = (time: number, open: number, high: number, low: number, close: number): Candle => ({
  time,
  open,
  high,
  low,
  close,
});

// A move up that leaves a gap between 102 (first's high) and 104 (third's low),
// then a pullback that trades into it, then through it.
const up = [
  c(0, 100, 102, 99, 101),
  c(60, 101, 108, 101, 107),
  c(120, 107, 110, 104, 109),
  c(180, 109, 109, 103, 104),
  c(240, 104, 105, 101, 102),
];

describe("barAt", () => {
  it("finds the last candle at or before a time", () => {
    expect(barAt(up, 0)).toBe(0);
    expect(barAt(up, 90)).toBe(1);
    expect(barAt(up, 999)).toBe(4);
    expect(barAt(up, -1)).toBe(-1);
    expect(barAt([], 10)).toBe(-1);
  });
});

describe("fair value gaps", () => {
  it("reads a bullish gap from the first candle's high to the third's low", () => {
    expect(gapAt(up, 1)).toEqual({ side: "bull", top: 104, bottom: 102, middle: 1 });
  });

  it("reads a bearish gap from the first candle's low to the third's high", () => {
    const down = [c(0, 110, 111, 108, 109), c(60, 109, 109, 100, 101), c(120, 101, 105, 99, 100)];
    expect(gapAt(down, 1)).toEqual({ side: "bear", top: 108, bottom: 105, middle: 1 });
  });

  it("has no gap where the first and third candles overlap", () => {
    expect(gapAt(up, 3)).toBeUndefined();
    expect(gapAt(up, 0)).toBeUndefined();
  });

  it("finds the gap whichever of its three candles is picked", () => {
    expect(findGap(up, 0)?.middle).toBe(1);
    expect(findGap(up, 1)?.middle).toBe(1);
    expect(findGap(up, 2)?.middle).toBe(1);
  });

  it("marks when price comes back into the gap and when it trades through", () => {
    const gap = gapAt(up, 1);
    if (!gap) throw new Error("no gap");
    expect(gapFill(up, gap)).toEqual({ touched: 3, filled: 4 });
    expect(gapFill(up, gap, 3)).toEqual({ touched: 3 });
    expect(gapFill(up, gap, 2)).toEqual({});
  });
});

describe("order blocks", () => {
  it("takes a down candle as a bullish block and an up candle as a bearish one", () => {
    expect(blockAt(up, 3)).toEqual({ side: "bull", top: 109, bottom: 103, index: 3 });
    expect(blockAt(up, 1)?.side).toBe("bear");
  });

  it("keeps to the body when asked", () => {
    expect(blockAt(up, 3, true)).toEqual({ side: "bull", top: 109, bottom: 104, index: 3 });
  });

  it("takes a candle with no body's side from the candle after it", () => {
    const bars = [c(0, 100, 101, 99, 100), c(60, 100, 100, 95, 96)];
    expect(blockAt(bars, 0)?.side).toBe("bear");
    expect(blockAt(bars, 0, true)).toEqual({ side: "bear", top: 101, bottom: 99, index: 0 });
  });

  it("breaks when a candle closes past the far edge, not when one only wicks there", () => {
    const bars = [c(0, 105, 106, 100, 101), c(60, 101, 104, 99, 103), c(120, 103, 103, 97, 98)];
    const block = blockAt(bars, 0);
    if (!block) throw new Error("no block");
    expect(blockBreak(bars, block)).toBe(2);
    expect(blockBreak(bars, block, 1)).toBeUndefined();
  });
});

describe("liquidity", () => {
  it("snaps to the high or the low, whichever is nearer the price picked", () => {
    expect(levelAt(up, 2, 109.5)).toEqual({ side: "high", price: 110, index: 2 });
    expect(levelAt(up, 2, 105)).toEqual({ side: "low", price: 104, index: 2 });
  });

  it("is swept by the first candle to trade through it", () => {
    const level = levelAt(up, 3, 103.2);
    if (!level) throw new Error("no level");
    expect(levelSweep(up, level)).toBe(4);
    expect(levelSweep(up, level, 3)).toBeUndefined();
    const high = levelAt(up, 2, 110);
    if (!high) throw new Error("no level");
    expect(levelSweep(up, high)).toBeUndefined();
  });
});

describe("swings near a click", () => {
  it("finds the highest high or lowest low close by", () => {
    expect(swingNear(up, 3, "high", 5)).toBe(2);
    expect(swingNear(up, 2, "low", 5)).toBe(0);
    expect(swingNear(up, 4, "low", 1)).toBe(4);
  });

  it("takes a click by a low to the swing low, not the candle clicked", () => {
    expect(levelNear(up, 1, 101.2)).toEqual({ side: "low", price: 99, index: 0 });
    expect(levelNear(up, 3, 108.8)).toEqual({ side: "high", price: 110, index: 2 });
  });

  // Selling into a low at 100, then a move up.
  const turn = [
    c(0, 105, 106, 103, 104),
    c(60, 104, 104.5, 100, 101),
    c(120, 101, 103, 100.5, 102.5),
    c(180, 102.5, 108, 102, 107.5),
  ];

  it("puts a bullish block on the last down candle at the swing low", () => {
    expect(blockNear(turn, 2, 100.6)).toEqual({ side: "bull", top: 104.5, bottom: 100, index: 1 });
    expect(blockNear(turn, 2, 100.6, true)).toEqual({
      side: "bull",
      top: 104,
      bottom: 101,
      index: 1,
    });
  });

  it("reads a click near a high as a bearish block at the swing high", () => {
    const block = blockNear(turn, 2, 102.9);
    expect(block?.side).toBe("bear");
    expect(block?.index).toBe(3);
  });
});

describe("the gap near a click", () => {
  it("finds a gap from a click inside it, candles after the move", () => {
    expect(gapNear(up, 4, 103)?.middle).toBe(1);
    expect(gapNear(up, 4, 103, 2)).toBeUndefined();
  });

  // Two moves up, each leaving a gap: 102 to 104, then 112 to 115.
  const two = [
    c(0, 100, 102, 99, 101),
    c(60, 101, 108, 101, 107),
    c(120, 107, 110, 104, 109),
    c(180, 109, 112, 108, 111),
    c(240, 111, 118, 109, 117),
    c(300, 117, 119, 115, 118),
  ];

  it("takes the gap that holds the price clicked over a nearer one", () => {
    expect(gapNear(two, 4, 103)?.middle).toBe(1);
    expect(gapNear(two, 1, 113)?.middle).toBe(4);
  });

  it("takes the nearest in price when the click is in neither", () => {
    expect(gapNear(two, 2, 106)?.middle).toBe(1);
    expect(gapNear(two, 2, 111)?.middle).toBe(4);
  });

  it("has nothing where no gap is within reach", () => {
    const flat = [c(0, 100, 101, 99, 100), c(60, 100, 101, 99, 100), c(120, 100, 101, 99, 100)];
    expect(gapNear(flat, 1, 100)).toBeUndefined();
  });
});

describe("where an order block ends", () => {
  // A bullish block 100 to 104.5; price leaves, comes back, breaks it, then
  // closes back up through it.
  const bars = [
    c(0, 105, 106, 103, 104),
    c(60, 104, 104.5, 100, 101),
    c(120, 101, 104, 100.5, 103.5),
    c(180, 103.5, 110, 105, 109),
    c(240, 109, 109, 103, 104),
    c(300, 104, 104, 97, 98),
    c(360, 98, 106, 98, 105.5),
  ];
  const block = blockOf(bars, 1, "bull");
  if (!block) throw new Error("no block");

  it("is not touched until price has left it and come back", () => {
    expect(blockReturn(bars, block)).toBe(4);
    expect(blockReturn(bars, block, 3)).toBeUndefined();
  });

  it("breaks on the first close through its far side", () => {
    expect(blockBreak(bars, block)).toBe(5);
  });

  it("turns into a breaker facing the other way, undone by a close back through", () => {
    const breaker = breakerOf(block, 5);
    expect(breaker).toEqual({ side: "bear", top: 104.5, bottom: 100, index: 5 });
    expect(blockBreak(bars, breaker)).toBe(6);
  });
});
