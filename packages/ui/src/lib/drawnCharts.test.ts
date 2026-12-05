import { describe, expect, it } from "vitest";
import { drawingCount, drawnCharts, parseDrawingKey } from "./drawnCharts";

const doc = (n: number) => JSON.stringify({ version: 2, drawings: Array(n).fill({}) });

function storage(entries: Record<string, string>) {
  const names = Object.keys(entries);
  return {
    length: names.length,
    key: (i: number) => names[i] ?? null,
    getItem: (name: string) => entries[name] ?? null,
  };
}

describe("parseDrawingKey", () => {
  it("reads the venue and market", () => {
    expect(parseDrawingKey("bybit:BTCUSDT")).toEqual({ venue: "bybit", market: "BTCUSDT" });
  });
  it("decodes a market with a colon in it", () => {
    expect(parseDrawingKey("hyperliquid:XYZ%3ATSLA")).toEqual({
      venue: "hyperliquid",
      market: "XYZ:TSLA",
    });
  });
  it("splits off a chart's currency", () => {
    expect(parseDrawingKey("binance:BTCUSDT%40NGN")).toEqual({
      venue: "binance",
      market: "BTCUSDT",
      currency: "NGN",
    });
  });
  it("refuses a key with no venue", () => {
    expect(parseDrawingKey("BTC")).toBeUndefined();
    expect(parseDrawingKey(":BTC")).toBeUndefined();
    expect(parseDrawingKey("bybit:")).toBeUndefined();
  });
});

describe("drawingCount", () => {
  it("counts drawings and shrugs at anything else", () => {
    expect(drawingCount(doc(3))).toBe(3);
    expect(drawingCount("{}")).toBe(0);
    expect(drawingCount("not json")).toBe(0);
    expect(drawingCount(null)).toBe(0);
  });
});

describe("drawnCharts", () => {
  it("lists charts with drawings, sorted, the shared store first", () => {
    const found = drawnCharts(
      storage({
        "pd.drawings:bybit:ETHUSDT": doc(2),
        "pd.drawings:aster:BTCUSDT": doc(1),
        "pd.drawings:bybit:SOLUSDT": doc(0),
        "old:bybit:SOLUSDT": doc(4),
        "old:hyperliquid:HYPE": doc(5),
        "pd.theme": "dark",
      }),
      ["pd.drawings:", "old:"],
    );
    expect(found.map((c) => [c.venue, c.market, c.count])).toEqual([
      ["aster", "BTCUSDT", 1],
      ["bybit", "ETHUSDT", 2],
      ["hyperliquid", "HYPE", 5],
    ]);
  });
});
