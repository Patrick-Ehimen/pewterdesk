import { describe, expect, it } from "vitest";
import { searchCoin, suggestions } from "./Search";

describe("search", () => {
  it("reads a pair or cashtag as its coin", () => {
    expect(searchCoin("$btc")).toBe("BTC");
    expect(searchCoin("BTC-USDT")).toBe("BTC");
    expect(searchCoin("eth/usdc")).toBe("ETH");
    expect(searchCoin("SOLUSDT.P")).toBe("SOL");
    expect(searchCoin("1000PEPE")).toBe("PEPE");
    expect(searchCoin("usdt")).toBe("USDT");
    expect(searchCoin("riv")).toBe("RIV");
  });

  it("suggests coins a letter off, else the busiest", () => {
    const coins = new Map([
      ["BTC", 100],
      ["ETH", 50],
      ["RIVER", 5],
    ]);
    expect(suggestions("RIVR", coins)).toEqual(["RIVER"]);
    expect(suggestions("ZZZZZZ", coins)).toEqual(["BTC", "ETH", "RIVER"]);
  });
});
