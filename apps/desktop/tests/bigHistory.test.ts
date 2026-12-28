import type { Candle, Market } from "@pewterdesk/core";
import { MINUTE_MS } from "@pewterdesk/ui";
import { describe, expect, it } from "vitest";
import {
  type BigDay,
  bigSources,
  busiestMinutes,
  daySpan,
  fromSource,
  minutesOver,
  openDates,
  pastDates,
} from "../src/lib/bigHistory";

const market = (id: string, base: string, quote = "USDT") => ({ id, base, quote }) as Market;
const binance = [
  market("BTCUSDT", "BTC"),
  market("BTCUSDC", "BTC", "USDC"),
  market("1000PEPEUSDT", "1000PEPE"),
];
const now = Date.parse("2026-12-26T05:30:00Z");
const day = (date: string, whole: boolean): BigDay => ({ date, whole, orders: [], minutes: [] });

describe("where past big trades come from", () => {
  it("is the venue itself where it has them", () => {
    const { files, pages } = bigSources("binance", binance[0] as Market, []);
    expect(files).toEqual({ venue: "binance", market: "BTCUSDT", units: 1, elsewhere: false });
    expect(pages).toEqual(files);
  });

  it("is Binance for what the venue lacks", () => {
    const bybit = bigSources("bybit", market("BTCUSDT", "BTC"), binance);
    expect([bybit.files?.venue, bybit.pages?.venue]).toEqual(["bybit", "binance"]);
    const aster = bigSources("aster", market("BTCUSDT", "BTC"), binance);
    expect([aster.files?.venue, aster.pages?.venue]).toEqual(["binance", "aster"]);
    const hl = bigSources("hyperliquid", market("BTC", "BTC", "USDC"), binance);
    expect(hl.files).toMatchObject({ market: "BTCUSDT", elsewhere: true });
    expect(bigSources("hyperliquid", market("ZZZ", "ZZZ"), binance)).toEqual({});
  });

  it("puts another venue's units into the market's own", () => {
    const order = { time: 0, side: "buy" as const, price: 0.01, size: 5 };
    const thousand = bigSources("hyperliquid", market("kPEPE", "kPEPE"), binance).files;
    expect(thousand?.units).toBe(1);
    const single = bigSources("blofin", market("PEPE-USDT", "PEPE"), binance).files;
    if (!single) throw new Error("no source");
    const [got] = fromSource([order], single, "Binance");
    expect(got?.price).toBeCloseTo(0.00001);
    expect(got).toMatchObject({ size: 5000, venue: "Binance" });
  });
});

describe("which days and minutes are read", () => {
  it("counts whole UTC days back from yesterday", () => {
    expect(pastDates(now, 3)).toEqual(["2026-12-25", "2026-12-24", "2026-12-23"]);
  });

  it("reads yesterday by the minute until its file is up", () => {
    expect(openDates(now, new Map())).toEqual(["2026-12-26", "2026-12-25"]);
    const days = new Map([["2026-12-25", day("2026-12-25", true)]]);
    expect(openDates(now, days)).toEqual(["2026-12-26"]);
  });

  it("measures a part-read day by how much of it has passed", () => {
    expect(minutesOver("2026-12-26", now)).toBe(330);
    expect(minutesOver("2026-12-25", now)).toBe(1440);
    const source = { venue: "binance" as const, market: "X", units: 1, elsewhere: false };
    expect(daySpan(day("2026-12-26", false), source, "", now).minutes).toBe(330);
    expect(daySpan(day("2026-12-25", true), source, "", now).minutes).toBe(1440);
  });

  it("takes the busiest minutes not read or recorded yet", () => {
    const candles = Array.from(
      { length: 120 },
      (_, i) => ({ openTime: i * MINUTE_MS, volume: String(i) }) as Candle,
    );
    const end = 120 * MINUTE_MS;
    const at = (m: number) => m * MINUTE_MS;
    expect(busiestMinutes(candles, end, new Set(), new Set())).toEqual(
      [119, 118, 117, 116, 115].map(at),
    );
    expect(busiestMinutes(candles, end, new Set([at(119)]), new Set([at(117)]))).toEqual(
      [118, 116, 115].map(at),
    );
    // A minute still trading isn't read.
    expect(busiestMinutes(candles, end - 1, new Set(), new Set())[0]).toBe(at(118));
  });
});
