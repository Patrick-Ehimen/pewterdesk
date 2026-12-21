import { describe, expect, it } from "vitest";
import {
  drawingCount,
  drawingsOf,
  drawnCharts,
  parseDrawingKey,
  withoutDrawing,
} from "./drawnCharts";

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

describe("a chart's drawings", () => {
  const doc = {
    version: 2,
    drawings: [
      {
        id: "a",
        tool: "trend-line",
        points: [
          { time: 200, price: 1 },
          { time: 100, price: 2 },
        ],
      },
      {
        id: "b",
        tool: "text",
        points: [{ time: 50, price: 1 }],
        text: { value: "  Range\nhigh " },
      },
      { id: "c", tool: "watermark", space: "viewport", points: [], visible: false },
      { tool: "broken" },
    ],
    groups: [
      { id: "g1", name: "Pair", members: ["a", "b"] },
      { id: "g2", name: "Solo", members: ["a"] },
    ],
  };

  it("lists each with its tool, earliest time and words", () => {
    expect(drawingsOf(doc)).toEqual([
      { id: "a", tool: "trend-line", time: 100 },
      { id: "b", tool: "text", time: 50, label: "Range high" },
      { id: "c", tool: "watermark", hidden: true },
    ]);
  });

  it("reads nothing from what isn't a document", () => {
    expect(drawingsOf(null)).toEqual([]);
    expect(drawingsOf({ drawings: "x" })).toEqual([]);
  });

  it("takes one out, and out of its groups", () => {
    const next = withoutDrawing(doc, "a");
    expect(next?.drawings.map((d) => (d as { id?: string }).id)).toEqual(["b", "c", undefined]);
    expect(next?.groups).toEqual([{ id: "g1", name: "Pair", members: ["b"] }]);
  });

  it("says when the drawing isn't there", () => {
    expect(withoutDrawing(doc, "zz")).toBeUndefined();
  });
});
