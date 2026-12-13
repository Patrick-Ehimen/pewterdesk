import type { Market } from "@pewterdesk/core";
import { describe, expect, it } from "vitest";
import { FUNCTION_CODES, matchFunctions } from "./functionCodes";

const market = (id: string, base: string, quote = "USDT"): Market => ({
  venue: "bybit",
  id,
  symbol: id,
  base,
  quote,
  tickSize: "0.1",
  sizeStep: "0.01",
  minSize: "0.01",
  maxLeverage: 50,
});
const markets = [market("BTCUSDT", "BTC"), market("SOLUSDT", "SOL"), market("OPUSDT", "OP")];
const sol = markets[1];

describe("matchFunctions", () => {
  it("reads a coin and a code, either way round, and their other names", () => {
    expect(matchFunctions("btc dom", markets)).toEqual([{ code: "DOM", market: markets[0] }]);
    expect(matchFunctions("OI sol", markets)).toEqual([{ code: "OI", market: sol }]);
    expect(matchFunctions("sol ladder", markets)[0]?.code).toBe("DOM");
    expect(matchFunctions("sol chart", markets)[0]?.code).toBe("GP");
  });

  it("a code alone is for the market on screen; a coin alone is nothing", () => {
    expect(matchFunctions("fund", markets, sol)).toEqual([{ code: "FUND", market: sol }]);
    expect(matchFunctions("fund", markets)).toEqual([]);
    // "OP" is a coin here, not the start of a code.
    expect(matchFunctions("op", markets, sol)).toEqual([]);
  });

  it("offers every code after a coin and a space, and those a start matches", () => {
    expect(matchFunctions("btc ", markets)).toHaveLength(FUNCTION_CODES.length);
    expect(matchFunctions("btc d", markets).map((m) => m.code)).toEqual(["DES", "DEPTH", "DOM"]);
  });

  it("leaves other lines alone", () => {
    expect(matchFunctions("buy 1 btc", markets)).toEqual([]);
    expect(matchFunctions("doge dom", markets)).toEqual([]);
  });
});
