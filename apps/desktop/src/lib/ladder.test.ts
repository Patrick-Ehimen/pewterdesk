import type { Market, Order, OrderBook } from "@pewterdesk/core";
import { describe, expect, it } from "vitest";
import { buildLadder, clickOrder, movesTo, rowOf, stepDecimals } from "./ladder";

const book = (bids: [number, number][], asks: [number, number][]): OrderBook => ({
  market: "BTC",
  bids: bids.map(([p, s]) => ({ price: String(p), size: String(s) })),
  asks: asks.map(([p, s]) => ({ price: String(p), size: String(s) })),
  time: 0,
});

const market = {
  id: "BTC",
  tickSize: "0.5",
  sizeStep: "0.001",
  minSize: "0.001",
} as Market;

const order = (side: "buy" | "sell", price: string): Order =>
  ({ id: `${side}-${price}`, market: "BTC", side, price, size: "1" }) as Order;

describe("ladder", () => {
  it("puts bids down and asks up into their rows", () => {
    expect(rowOf(100.4, 0.5, "bid")).toBe(200);
    expect(rowOf(100.4, 0.5, "ask")).toBe(201);
    expect(rowOf(100.5, 0.5, "ask")).toBe(201);
    expect(stepDecimals(0.5)).toBe(1);
    expect(stepDecimals(0.0001)).toBe(4);
    expect(stepDecimals(1e-7)).toBe(7);
  });

  it("lays the book, the tape and the trader's orders around the mid", () => {
    const ladder = buildLadder({
      book: book(
        [
          [100, 2],
          [99.5, 3],
        ],
        [
          [100.5, 1],
          [101, 4],
        ],
      ),
      tick: 0.5,
      group: 1,
      orders: [order("buy", "99.5"), order("sell", "101")],
      trades: [
        { id: "1", time: 0, price: 100, size: 0.3, side: "sell" },
        { id: "2", time: 0, price: 100.5, size: 0.2, side: "buy" },
      ],
      half: 2,
    });
    expect(ladder.rows.map((r) => [r.price, r.bid, r.ask])).toEqual([
      [101, 0, 4],
      [100.5, 0, 1],
      [100, 2, 0],
      [99.5, 3, 0],
      [99, 0, 0],
    ]);
    expect(ladder.bidRow).toBe(200);
    expect(ladder.askRow).toBe(201);
    expect(ladder.most).toBe(4);
    expect(ladder.rows[2]?.sold).toBe(0.3);
    expect(ladder.rows[1]?.bought).toBe(0.2);
    expect(ladder.rows[0]?.orders.map((o) => o.id)).toEqual(["sell-101"]);
    expect(ladder.rows[3]?.orders.map((o) => o.id)).toEqual(["buy-99.5"]);
  });

  it("groups ticks into wider rows", () => {
    const ladder = buildLadder({
      book: book(
        [
          [100, 1],
          [99.5, 1],
          [97, 1],
        ],
        [[101, 1]],
      ),
      tick: 0.5,
      group: 5,
      orders: [],
      half: 1,
    });
    // Rows of 2.5: a bid goes down to its row (99.5 to 97.5), an ask up (101 to 102.5).
    expect(ladder.rows.map((r) => [r.price, r.bid, r.ask])).toEqual([
      [102.5, 0, 1],
      [100, 1, 0],
      [97.5, 1, 0],
    ]);
  });
});

describe("a click on the ladder", () => {
  const top = book([[100, 1]], [[100.5, 1]]);
  const base = { market, postOnly: true, reduceOnly: false, book: top };

  it("rests a limit order, on the size step", () => {
    const made = clickOrder({ ...base, side: "buy", price: 99.5, size: 0.0127 });
    expect(made).toEqual({
      request: {
        market: "BTC",
        side: "buy",
        size: "0.012",
        reduceOnly: false,
        type: "limit",
        price: "99.5",
        timeInForce: "postOnly",
      },
    });
  });

  it("never crosses the spread", () => {
    expect(clickOrder({ ...base, side: "buy", price: 100.5, size: 1 })).toEqual({
      refused: "crosses",
    });
    expect(clickOrder({ ...base, side: "sell", price: 100, size: 1 })).toEqual({
      refused: "crosses",
    });
    expect(clickOrder({ ...base, side: "sell", price: 100.5, size: 1 })).toHaveProperty("request");
  });

  it("refuses a size it can't place, or no book", () => {
    expect(clickOrder({ ...base, side: "buy", price: 99, size: 0 })).toEqual({ refused: "size" });
    expect(clickOrder({ ...base, side: "buy", price: 99, size: 0.0005 })).toEqual({
      refused: "size",
    });
    expect(clickOrder({ ...base, book: undefined, side: "buy", price: 99, size: 1 })).toEqual({
      refused: "noBook",
    });
  });

  it("moves an order only to another price", () => {
    expect(movesTo(order("buy", "99.5"), 99.5, 0.5)).toBe(false);
    expect(movesTo(order("buy", "99.5"), 99, 0.5)).toBe(true);
  });
});
