import type { Market } from "@pewterdesk/core";
import { describe, expect, it } from "vitest";
import { compareChoices } from "./compareSearch";

const m = (base: string, quote = "USDT") =>
  ({ id: base + quote, base, quote, symbol: `${base}-${quote}` }) as Market;
const markets = [
  m("BTC"),
  m("AAVE"),
  m("ETHBTC"),
  m("ETHFI"),
  m("ETH", "USDC"),
  m("ETH"),
  m("SOL"),
];
const names = (query: string) => compareChoices(markets, m("BTC"), query).map((x) => x.symbol);

describe("the compare popup's list", () => {
  it("puts the coin itself first, in the chart's own quote", () => {
    expect(names("eth")).toEqual(["ETH-USDT", "ETH-USDC", "ETHFI-USDT", "ETHBTC-USDT"]);
    expect(names("btc")).toEqual(["ETHBTC-USDT"]);
    expect(names("zzz")).toEqual([]);
  });
  it("opens on the majors, without the chart's own market", () => {
    expect(names("")).toEqual([
      "ETH-USDT",
      "ETH-USDC",
      "SOL-USDT",
      "AAVE-USDT",
      "ETHBTC-USDT",
      "ETHFI-USDT",
    ]);
  });
});
