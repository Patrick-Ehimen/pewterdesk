import type { Candle, Trade } from "@pewterdesk/core";
import { type FlowRule, loadLocale } from "@pewterdesk/ui";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const MIN = 60_000;
const START = Date.parse("2026-12-23T10:00:00Z");

const fake = vi.hoisted(() => ({
  candles: {} as Record<string, unknown[]>,
  trades: undefined as undefined | ((batch: unknown[]) => void),
  told: [] as { title: string; body?: string }[],
}));
vi.mock("../src/api/venueClient", () => ({
  venueClient: {
    candles: async (_v: string, _m: string, interval: string) => fake.candles[interval] ?? [],
    subscribeTrades: (_v: string, _m: string, h: { onUpdate: (b: unknown[]) => void }) => {
      fake.trades = h.onUpdate;
      return () => {
        fake.trades = undefined;
      };
    },
  },
}));
vi.mock("../src/lib/notifications", () => ({
  notifyEvent: (n: { title: string; body?: string }) => fake.told.push(n),
}));

const { Watch } = await import("../src/hooks/useFlowAlerts");

const candle = (openTime: number, over: Partial<Candle> = {}): Candle => ({
  openTime,
  open: "100",
  high: "101",
  low: "99",
  close: "100.5",
  volume: "100",
  buyVolume: openTime % (30 * MIN) ? "52" : "48",
  ...over,
});
/** 15-minute candles, the last still trading at `now`. */
const quarters = (now: number, n = 60) =>
  Array.from({ length: n }, (_, i) =>
    candle(Math.floor(now / (15 * MIN)) * 15 * MIN - (n - 1 - i) * 15 * MIN),
  );
const watch = (on: FlowRule[]) =>
  new Watch("binance", "BTCUSDT", "BTC-USDT", { on, bigMin: 10_000, interval: "15m" });

describe("the order flow alert watch", () => {
  beforeAll(() => loadLocale("en"));
  beforeEach(() => {
    vi.useFakeTimers({ now: START });
    fake.candles = {};
    fake.told = [];
  });
  afterEach(() => vi.useRealTimers());

  it("tells of a spike once, and of nothing already there at the first look", async () => {
    const w = watch(["delta"]);
    const spiked = (now: number) => {
      const list = quarters(now);
      list[list.length - 2] = candle(list.at(-2)?.openTime ?? 0, { buyVolume: "90" });
      return list;
    };
    fake.candles["15m"] = spiked(START);
    await w.check();
    expect(fake.told).toEqual([]);
    vi.setSystemTime(START + 15 * MIN);
    fake.candles["15m"] = spiked(START + 15 * MIN);
    await w.check();
    await w.check();
    expect(fake.told.map((n) => n.title)).toEqual(["BTC-USDT: buyers stepped in (15m)"]);
    w.close();
  });

  it("tells of yesterday's high when price reaches it", async () => {
    const w = watch(["level"]);
    const day = 1440 * MIN;
    const today = Date.parse("2026-12-23T00:00:00Z");
    fake.candles["1d"] = [1, 0].map((n) => candle(today - n * day, { high: "110", low: "90" }));
    fake.candles["1m"] = [candle(START - MIN)];
    await w.check();
    vi.setSystemTime(START + MIN);
    fake.candles["1m"] = [candle(START, { high: "110.2" })];
    await w.check();
    vi.setSystemTime(START + 2 * MIN);
    fake.candles["1m"] = [candle(START + MIN, { high: "110.4" })];
    await w.check();
    expect(fake.told.map((n) => n.title)).toEqual(["BTC-USDT reached Day high"]);
    w.close();
  });

  it("adds up an order's trades, and leaves out those from before it began", () => {
    const w = watch(["big"]);
    const trade = (id: string, time: number, size: string): Trade =>
      ({ id, market: "BTCUSDT", side: "sell", price: "100", size, time }) as Trade;
    fake.trades?.([trade("old", START - 1000, "900")]);
    expect(fake.told).toEqual([]);
    // Neither is enough alone: one order filled in two.
    fake.trades?.([trade("a", START + 5, "60"), trade("b", START + 5, "60")]);
    fake.trades?.([trade("b", START + 5, "60")]);
    expect(fake.told.map((n) => n.title)).toEqual(["BTC-USDT: 12.00K sold at market"]);
    w.close();
    expect(fake.trades).toBeUndefined();
  });
});
