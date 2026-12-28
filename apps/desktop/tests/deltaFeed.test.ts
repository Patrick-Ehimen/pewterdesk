import type { Candle } from "@pewterdesk/core";
import { describe, expect, it, vi } from "vitest";
import {
  CandleDeltaFeed,
  type DeltaClient,
  type DeltaMarket,
  PIECES,
  toDeltas,
} from "../src/lib/deltaFeed";

const MINUTE = 60_000;
const candle = (at: number, volume = 10, buy: number | undefined = 6): Candle =>
  ({
    openTime: at * MINUTE,
    open: "1",
    high: "1",
    low: "1",
    close: "1",
    volume: String(volume),
    ...(buy === undefined ? {} : { buyVolume: String(buy) }),
  }) as Candle;
const run = (from: number, to: number) =>
  Array.from({ length: to - from }, (_, i) => candle(from + i));
const OWN: DeltaMarket = { venue: "binance", market: "BTCUSDT", units: 1 };

function made(find: () => Promise<DeltaMarket | undefined> = async () => OWN, oldest = 0) {
  let live: (candles: Candle[]) => void = () => {};
  const stop = vi.fn();
  const client: DeltaClient = {
    find,
    candles: vi.fn(async (_from, before, count) => {
      const end = before / MINUTE;
      return run(Math.max(oldest, end - count), end);
    }),
    live: (_from, onCandles) => {
      live = onCandles;
      return stop;
    },
  };
  const feed = new CandleDeltaFeed(client, MINUTE);
  return { feed, client, stop, push: (candles: Candle[]) => live(candles) };
}
const settle = () => new Promise((r) => setTimeout(r, 0));
const starts = (feed: CandleDeltaFeed) => feed.deltas().map((d) => d.start / MINUTE);

describe("candles as deltas", () => {
  it("are what was bought less what was sold, in the chart's units", () => {
    expect(toDeltas([candle(1, 10, 6), candle(2, 10, 1)], 1)).toEqual([
      { start: MINUTE, delta: 2 },
      { start: 2 * MINUTE, delta: -8 },
    ]);
    expect(toDeltas([candle(1, 10, 6)], 1000)[0]?.delta).toBe(2000);
    const silent = { ...candle(1), buyVolume: undefined };
    expect(toDeltas([silent], 1)).toEqual([]);
  });

  it("read a chart's candle in more than one piece where there's a shorter one", () => {
    for (const [interval, piece] of Object.entries(PIECES)) {
      expect(piece === interval).toBe(interval === "1m");
    }
  });
});

describe("a delta feed", () => {
  it("pages back to where the chart starts, and stops at the venue's first candle", async () => {
    const { feed, client, push } = made(undefined, 100);
    feed.subscribe(() => {});
    await settle();
    push(run(5000, 5010));
    feed.reach(3500 * MINUTE);
    await settle();
    expect(starts(feed)[0]).toBe(3000);
    expect(client.candles).toHaveBeenCalledTimes(2);
    feed.reach(0);
    await settle();
    expect(starts(feed)).toEqual(Array.from({ length: 4910 }, (_, i) => 100 + i));
    const calls = vi.mocked(client.candles).mock.calls.length;
    push([candle(5010)]);
    await settle();
    expect(client.candles).toHaveBeenCalledTimes(calls);
  });

  it("replaces the candle being traded and adds the next", async () => {
    const { feed, push } = made();
    feed.subscribe(() => {});
    await settle();
    push([candle(1), candle(2)]);
    push([candle(2, 20, 20)]);
    push([candle(3)]);
    expect(feed.deltas().map((d) => d.delta)).toEqual([2, 20, 2]);
  });

  it("drops what's held rather than leave a hole", async () => {
    const { feed, push } = made();
    feed.subscribe(() => {});
    await settle();
    push(run(0, 5));
    push(run(50, 53));
    expect(starts(feed)).toEqual([50, 51, 52]);
  });

  it("says when nobody publishes the coin, and stops with its last chart", async () => {
    const none = made(async () => undefined);
    none.feed.subscribe(() => {});
    await settle();
    expect(none.feed.state()).toBe("none");

    const { feed, stop } = made();
    const heard = () => {};
    const [a, b] = [feed.subscribe(heard), feed.subscribe(heard)];
    await settle();
    a();
    expect(stop).not.toHaveBeenCalled();
    b();
    expect(stop).toHaveBeenCalledOnce();
  });
});
