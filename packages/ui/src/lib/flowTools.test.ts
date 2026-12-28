import { describe, expect, it } from "vitest";
import {
  auctionOpen,
  beforeRecorded,
  bigInSpan,
  bookShownOn,
  candleRowTicks,
  DEFAULT_FLOW_TOOLS,
  fitsCandle,
  flowLevels,
  flowToolsFrom,
  flowToolsOn,
  keyOnEvery,
  keySameOnEvery,
  largestOrders,
  recordedSpan,
  tallyOrders,
  wholeCandles,
  withBookOn,
  withKeyPart,
  zoneHolds,
} from "./flowTools";
import type { FlowTrade } from "./mapStats";
import { isNewFeature, NEW_FOR_DAYS } from "./newFeatures";
import { type FlowBar, flowMinute, MINUTE_MS } from "./orderFlow";

const trade = (
  id: string,
  time: number,
  side: "buy" | "sell",
  price: number,
  size: number,
): FlowTrade => ({ id, time, side, price, size });

describe("big trades", () => {
  it("counts one order's fills together, at the average price", () => {
    const tally = tallyOrders([
      trade("a", 1000, "buy", 100, 1),
      trade("b", 1000, "buy", 102, 3),
      trade("c", 1000, "sell", 100, 1),
      trade("d", 1001, "buy", 100, 1),
    ]);
    const got = largestOrders(tally.get(0));
    expect(got).toHaveLength(3);
    expect(got[0]).toEqual({ time: 1000, side: "buy", price: 101.5, size: 4 });
  });

  it("adds an order's later batch, and keeps only the largest", () => {
    const tally = tallyOrders([trade("a", 5, "buy", 10, 1)]);
    tallyOrders([trade("b", 5, "buy", 10, 2), trade("c", 6, "buy", 10, 1)], tally);
    expect(largestOrders(tally.get(0), 1)).toEqual([{ time: 5, side: "buy", price: 10, size: 3 }]);
  });

  const orders = Array.from({ length: 1000 }, (_, i) => ({
    time: i,
    side: "buy" as const,
    price: 1,
    size: i + 1,
  }));

  it("shows so many a day, or from a value", () => {
    const day = { orders, minutes: 1440 };
    expect(bigInSpan(day, "many", 0)).toHaveLength(600);
    expect(bigInSpan(day, "some", 0)).toHaveLength(240);
    expect(bigInSpan(day, "few", 0).map((o) => o.size)[0]).toBe(921);
    expect(bigInSpan(day, "custom", 991)).toHaveLength(10);
    // Part of a day has its share of them, and one at the least.
    expect(bigInSpan({ orders, minutes: 360 }, "some", 0)).toHaveLength(60);
    expect(bigInSpan({ orders, minutes: 1 }, "few", 0)).toHaveLength(1);
    expect(bigInSpan({ orders: [], minutes: 1440 }, "many", 0)).toEqual([]);
  });

  it("reads a minute kept before big orders were", () => {
    const old = { start: 0, prices: [], buys: [], sells: [], complete: true };
    expect(recordedSpan([old])).toEqual({ orders: [], minutes: 1 });
  });

  it("leaves a minute recorded whole to the recording", () => {
    const past = [
      { time: 10, side: "buy" as const, price: 1, size: 1 },
      { time: MINUTE_MS + 10, side: "buy" as const, price: 1, size: 1 },
    ];
    expect(beforeRecorded(past, [flowMinute(0, new Map(), true)])).toEqual([past[1]]);
    expect(beforeRecorded(past, [flowMinute(0, new Map(), false)])).toEqual(past);
  });

  it("drops another venue's order far from the candle: another coin by that name", () => {
    const candle = { high: 101, low: 99 };
    const order = { time: 0, side: "buy" as const, price: 120, size: 1 };
    expect(fitsCandle(order, candle)).toBe(true);
    expect(fitsCandle({ ...order, venue: "Binance" }, candle)).toBe(false);
    expect(fitsCandle({ ...order, price: 101.5, venue: "Binance" }, candle)).toBe(true);
  });
});

describe("levels", () => {
  const bar = (rows: [number, number, number][]): FlowBar => ({
    ticks: new Map(rows.map(([at, buy, sell]) => [at, [buy, sell]])),
  });
  const candle = (time: number, low: number, high: number) => ({ time, low, high });

  it("finds three rows in a row that buyers dominated", () => {
    const flow = new Map([
      [
        0,
        bar([
          [104, 1, 0],
          [103, 30, 2],
          [102, 30, 2],
          [101, 30, 2],
          [100, 0, 9],
        ]),
      ],
    ]);
    const { zones } = flowLevels([candle(0, 100, 104)], flow, 1, 1);
    expect(zones).toEqual([{ side: "buy", time: 0, top: 104, bottom: 101 }]);
  });

  it("needs three, and real volume in each", () => {
    const two = new Map([
      [
        0,
        bar([
          [103, 30, 2],
          [102, 30, 2],
          [101, 5, 20],
          [100, 1, 9],
        ]),
      ],
    ]);
    expect(flowLevels([candle(0, 100, 103)], two, 1, 1).zones).toEqual([]);
    const thin = new Map([
      [
        0,
        bar([
          [105, 1, 0],
          [104, 1, 0],
          [103, 1, 0],
          [102, 90, 80],
          [101, 90, 80],
        ]),
      ],
    ]);
    expect(flowLevels([candle(0, 101, 105)], thin, 1, 1).zones).toEqual([]);
  });

  it("holds until price trades through the far edge", () => {
    const zone = { side: "buy" as const, time: 0, top: 104, bottom: 101 };
    expect(zoneHolds(zone, [candle(0, 100, 104), candle(1, 101, 106)], 0)).toBe(true);
    expect(zoneHolds(zone, [candle(0, 100, 104), candle(1, 100.5, 106)], 0)).toBe(false);
    const sellers = { ...zone, side: "sell" as const };
    expect(zoneHolds(sellers, [candle(0, 100, 104), candle(1, 90, 104)], 0)).toBe(true);
    expect(zoneHolds(sellers, [candle(0, 100, 104), candle(1, 90, 105)], 0)).toBe(false);
  });

  it("marks a high still trading both ways, not one that tapered off", () => {
    const flow = new Map([
      [
        0,
        bar([
          [103, 20, 18],
          [102, 10, 10],
          [101, 9, 9],
          [100, 0, 2],
        ]),
      ],
    ]);
    const { auctions } = flowLevels([candle(0, 100, 103)], flow, 1, 1);
    expect(auctions).toEqual([{ at: "high", time: 0, price: 103 }]);
  });

  it("stays open until price goes past it, and waits for the next candle", () => {
    const high = { at: "high" as const, time: 0, price: 103 };
    expect(auctionOpen(high, [candle(0, 100, 103)], 0)).toBe(false);
    expect(auctionOpen(high, [candle(0, 100, 103), candle(1, 99, 103)], 0)).toBe(true);
    expect(auctionOpen(high, [candle(0, 100, 103), candle(1, 99, 104)], 0)).toBe(false);
  });

  it("only takes candles recorded whole", () => {
    const m = (i: number, complete = true) => flowMinute(i * MINUTE_MS, new Map(), complete);
    const minutes = [m(0), m(1), m(2), m(3), m(4), m(5), m(6, false), m(7), m(8), m(9)];
    expect([...wholeCandles(minutes, 300)]).toEqual([0]);
  });

  it("splits a usual candle into about ten rows", () => {
    expect(candleRowTicks([candle(0, 100, 200), candle(1, 100, 200)], 0.1)).toBe(100);
    expect(candleRowTicks([], 0.1)).toBe(1);
  });
});

describe("settings", () => {
  it("reads what it can and leaves the rest at the default", () => {
    expect(flowToolsFrom({ big: true, bigSize: "few", bigMin: -1, zones: "yes" })).toEqual({
      ...DEFAULT_FLOW_TOOLS,
      big: true,
      bigSize: "few",
      bigMin: 100_000,
      bigDays: 3,
      zones: false,
      auctions: false,
    });
    expect(flowToolsFrom(null).big).toBe(false);
  });

  it("keeps the levels' settings, and needs no trades for them", () => {
    const tools = flowToolsFrom({
      keyLevels: true,
      longer: true,
      longerBy: "4h",
      compare: ["ETH", "ETH", 7, "SOL", "BTC", "XRP"],
    });
    expect(tools.compare).toEqual(["ETH", "SOL", "BTC"]);
    expect(tools.longerBy).toBe("4h");
    expect(flowToolsFrom({ longerBy: "2m" }).longerBy).toBe("auto");
    expect(flowToolsOn(tools)).toBe(false);
  });

  it("keeps the session colours it can read", () => {
    const { sessionColors } = flowToolsFrom({
      sessionColors: { asia: "#FF8800", europe: "rgba(1,2,3,0.4)", us: "url(x)", mars: "#ffffff" },
    });
    expect(sessionColors).toEqual({ asia: "#ff8800", europe: "rgba(1,2,3,0.4)" });
    expect(flowToolsFrom({ sessionColors: "red" }).sessionColors).toEqual({});
    const naked = flowToolsFrom({
      nakedBack: "3d",
      nakedValue: false,
      levelColors: { nakedPoc: "#abcdef", asia: "#ffffff" },
    });
    expect(naked).toMatchObject({ nakedBack: "3d", nakedValue: false });
    expect(naked.levelColors).toEqual({ nakedPoc: "#abcdef" });
    expect(flowToolsFrom({ nakedBack: "9y" })).toMatchObject({
      nakedBack: "30d",
      nakedValue: true,
    });
  });

  it("hides a key level on the timeframe it was hidden on alone", () => {
    const four = withKeyPart(withKeyPart({}, "4h", "month", false), "4h", "week", false);
    expect(four).toEqual({ "4h": ["week", "month"] });
    const both = withKeyPart(four, "1d", "month", false);
    expect(both).toEqual({ "4h": ["week", "month"], "1d": ["month"] });
    expect(flowToolsFrom({ keyHidden: both }).keyHidden).toEqual(both);
    expect(withKeyPart(both, "1d", "month", true)).toEqual(four);
    expect(keySameOnEvery({})).toBe(true);
    expect(keySameOnEvery(four)).toBe(false);
    const every = keyOnEvery(four, "4h");
    expect(every["1m"]).toEqual(["week", "month"]);
    expect(keySameOnEvery(every)).toBe(true);
    expect(keyOnEvery(four, "1h")).toEqual({});
    expect(flowToolsFrom({ keyHidden: { "4h": ["year"], "7m": ["day"] } }).keyHidden).toEqual({});
  });

  it("keeps the order book heatmap to the timeframes picked", () => {
    const all = DEFAULT_FLOW_TOOLS;
    expect(bookShownOn(all, "4h")).toBe(true);
    expect(bookShownOn(undefined, "1w")).toBe(true);
    const picked = withBookOn(withBookOn(all.bookOn, "15m"), "1m");
    expect(picked).toEqual(["1m", "15m"]);
    const some = flowToolsFrom({ bookOn: ["15m", "1m", "7m", 4] });
    expect(some.bookOn).toEqual(picked);
    expect(bookShownOn(some, "1m")).toBe(true);
    expect(bookShownOn(some, "4h")).toBe(false);
    expect(withBookOn(["1m"], "1m")).toEqual([]);
    expect(flowToolsFrom({ bookOn: "1m" }).bookOn).toEqual([]);
  });

  it("calls a feature new for 30 days after it was built, used or not", () => {
    const built = Date.parse("2026-12-26");
    expect(NEW_FOR_DAYS).toBe(30);
    expect(isNewFeature("flow.big", built)).toBe(true);
    expect(isNewFeature("flow.big", Date.parse("2027-01-24T23:59:59Z"))).toBe(true);
    expect(isNewFeature("flow.big", Date.parse("2027-01-25"))).toBe(false);
  });
});
