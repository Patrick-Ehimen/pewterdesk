import type { Market, Order, OrderBook, OrderRequest, Side } from "@pewterdesk/core";
import type { FlowTrade } from "@pewterdesk/ui";

// The price ladder (DOM), after Insilico's and Quantower's: one row per
// price, the book's size on each side, what traded there, and the trader's
// own orders, where a click places a limit order and a dragged order moves.
// This file is the arithmetic: the rows, which row a price falls in, and the
// order a click comes to. No React. Every order it builds goes through the
// same `placeOrder` / `amend` / `cancelOrder` as the ticket's.

/** How many ticks a row spans: the market's tick, or a multiple of it. */
export const LADDER_GROUPS = [1, 2, 5, 10, 25, 50, 100] as const;
export type LadderGroup = (typeof LADDER_GROUPS)[number];

/** Rows either side of the centre. */
export const LADDER_HALF = 60;

/** A row's index for `price`, with rows `step` apart: bids down, asks up, so a row never claims better. */
export function rowOf(price: number, step: number, side: "bid" | "ask" = "bid"): number {
  const r = price / step;
  return side === "bid" ? Math.floor(r + 1e-9) : Math.ceil(r - 1e-9);
}

export interface LadderRow {
  /** The row's price: a whole number of `step`s. */
  price: number;
  index: number;
  bid: number;
  ask: number;
  /** Traded there while the ladder was open: taker buys and sells. */
  bought: number;
  sold: number;
  /** The trader's own open orders resting in the row. */
  orders: Order[];
}

export interface Ladder {
  rows: LadderRow[];
  step: number;
  /** The best bid's and ask's rows. */
  bidRow?: number;
  askRow?: number;
  /** The largest size on a side, and traded, among the rows: for the bars. */
  most: number;
  mostTraded: number;
}

/** Decimals a price on `step` needs. */
export function stepDecimals(step: number): number {
  if (!(step > 0)) return 2;
  const text = step.toString();
  if (text.includes("e-")) return Number(text.split("e-")[1]);
  const dot = text.indexOf(".");
  return dot < 0 ? 0 : text.length - dot - 1;
}

/**
 * The ladder around `center` (a row index; the mid's when unset): `half`
 * rows either side, highest price first.
 */
export function buildLadder({
  book,
  tick,
  group,
  orders,
  trades,
  center,
  half = LADDER_HALF,
}: {
  book?: OrderBook;
  tick: number;
  group: number;
  orders: readonly Order[];
  trades?: readonly FlowTrade[];
  center?: number;
  half?: number;
}): Ladder {
  const step = tick * group;
  const decimals = stepDecimals(tick) + Math.max(0, Math.ceil(Math.log10(1 / group)));
  const bids = new Map<number, number>();
  const asks = new Map<number, number>();
  for (const l of book?.bids ?? []) {
    const r = rowOf(Number(l.price), step, "bid");
    bids.set(r, (bids.get(r) ?? 0) + Number(l.size));
  }
  for (const l of book?.asks ?? []) {
    const r = rowOf(Number(l.price), step, "ask");
    asks.set(r, (asks.get(r) ?? 0) + Number(l.size));
  }
  const top = (price: string | undefined, side: "bid" | "ask") =>
    price === undefined ? undefined : rowOf(Number(price), step, side);
  const bestBid = top(book?.bids[0]?.price, "bid");
  const bestAsk = top(book?.asks[0]?.price, "ask");
  const traded = new Map<number, [number, number]>();
  for (const tr of trades ?? []) {
    const r = rowOf(tr.price, step, "bid");
    const was = traded.get(r) ?? [0, 0];
    if (tr.side === "buy") was[0] += tr.size;
    else was[1] += tr.size;
    traded.set(r, was);
  }
  const mine = new Map<number, Order[]>();
  for (const o of orders) {
    if (!o.price) continue;
    const r = rowOf(Number(o.price), step, o.side === "buy" ? "bid" : "ask");
    mine.set(r, [...(mine.get(r) ?? []), o]);
  }
  const mid =
    center ??
    (bestBid !== undefined && bestAsk !== undefined
      ? Math.floor((bestBid + bestAsk) / 2)
      : (bestBid ?? bestAsk ?? 0));
  const rows: LadderRow[] = [];
  let most = 0;
  let mostTraded = 0;
  for (let index = mid + half; index >= mid - half; index--) {
    if (index < 0) break;
    const bid = bids.get(index) ?? 0;
    const ask = asks.get(index) ?? 0;
    const [bought, sold] = traded.get(index) ?? [0, 0];
    most = Math.max(most, bid, ask);
    mostTraded = Math.max(mostTraded, bought + sold);
    rows.push({
      price: Number((index * step).toFixed(decimals)),
      index,
      bid,
      ask,
      bought,
      sold,
      orders: mine.get(index) ?? [],
    });
  }
  return {
    rows,
    step,
    bidRow: bestBid,
    askRow: bestAsk,
    most,
    mostTraded,
  };
}

/** Why a click can't become an order, as a message key's suffix. */
export type LadderRefusal = "size" | "minSize" | "crosses" | "noBook";

/** `size` on the market's step, never rounded up. */
export function onStep(size: number, step: number): number {
  if (!(step > 0)) return size;
  return Math.floor(size / step + 1e-9) * step;
}

/**
 * The limit order a click at `price` on `side` comes to: a buy below the
 * best ask, a sell above the best bid. One that would cross the spread is
 * refused - a click on the ladder rests an order, it never takes - and the
 * ticket is there for that.
 */
export function clickOrder({
  market,
  side,
  price,
  size,
  postOnly,
  reduceOnly,
  book,
}: {
  market: Market;
  side: Side;
  price: number;
  size: number;
  postOnly: boolean;
  reduceOnly: boolean;
  book?: OrderBook;
}): { request: OrderRequest } | { refused: LadderRefusal } {
  const step = Number(market.sizeStep) || 0;
  const amount = onStep(size, step);
  if (!(amount > 0)) return { refused: "size" };
  if (amount < Number(market.minSize)) return { refused: "minSize" };
  const bestBid = Number(book?.bids[0]?.price);
  const bestAsk = Number(book?.asks[0]?.price);
  if (!(bestBid > 0) || !(bestAsk > 0)) return { refused: "noBook" };
  if ((side === "buy" && price >= bestAsk) || (side === "sell" && price <= bestBid)) {
    return { refused: "crosses" };
  }
  const decimals = stepDecimals(Number(market.tickSize));
  return {
    request: {
      market: market.id,
      side,
      size: amount.toFixed(stepDecimals(step)),
      reduceOnly,
      type: "limit",
      price: price.toFixed(decimals),
      timeInForce: postOnly ? "postOnly" : "gtc",
    },
  };
}

/** Whether moving `order` to `price` is a change worth sending. */
export function movesTo(order: Order, price: number, tick: number): boolean {
  const was = Number(order.price);
  return was > 0 && Math.abs(was - price) >= tick / 2;
}
