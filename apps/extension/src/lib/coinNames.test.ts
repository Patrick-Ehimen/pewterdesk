import { describe, expect, it } from "vitest";
import { selectionCoin } from "./coinNames";

describe("selectionCoin", () => {
  it("reads tickers, cashtags and pairs", () => {
    expect(selectionCoin("SOL")).toBe("SOL");
    expect(selectionCoin(" $sol ")).toBe("SOL");
    expect(selectionCoin("SOL-USDT")).toBe("SOL");
    expect(selectionCoin("BTCUSDT")).toBe("BTC");
    expect(selectionCoin("ETH-PERP")).toBe("ETH");
    expect(selectionCoin("1000PEPE")).toBe("PEPE");
    expect(selectionCoin("kPEPE")).toBe("PEPE");
  });
  it("reads well-known names, whatever their case and spacing", () => {
    expect(selectionCoin("Bitcoin")).toBe("BTC");
    expect(selectionCoin("SOLANA")).toBe("SOL");
    expect(selectionCoin("Shiba   Inu")).toBe("SHIB");
    expect(selectionCoin("Hyperliquid")).toBe("HYPE");
  });
  it("names nothing for numbers, sentences or symbols", () => {
    expect(selectionCoin("2024")).toBeUndefined();
    expect(selectionCoin("the market is up")).toBeUndefined();
    expect(selectionCoin("$")).toBeUndefined();
    expect(selectionCoin("")).toBeUndefined();
    expect(selectionCoin("a")).toBeUndefined();
  });
  it("takes a lowercase word as a ticker only as a cashtag or a pair", () => {
    expect(selectionCoin("the")).toBeUndefined();
    expect(selectionCoin("THE")).toBe("THE");
    expect(selectionCoin("$the")).toBe("THE");
    expect(selectionCoin("sol-usdt")).toBe("SOL");
  });
});
