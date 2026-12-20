import { describe, expect, it } from "vitest";
import { appLink } from "./appLink";

describe("appLink", () => {
  it("names the venue and market", () => {
    expect(appLink("bybit", "BTCUSDT")).toBe("pewterdesk://market?venue=bybit&id=BTCUSDT");
    expect(appLink("hyperliquid", "xyz:TSLA")).toBe(
      "pewterdesk://market?venue=hyperliquid&id=xyz%3ATSLA",
    );
  });

  it("refuses anything that isn't a venue and a market id", () => {
    expect(appLink("okx", "BTCUSDT")).toBeNull();
    expect(appLink("bybit", "")).toBeNull();
    expect(appLink("bybit", "BTC USDT")).toBeNull();
    expect(appLink("bybit", "BTC&side=buy")).toBeNull();
    expect(appLink("bybit", "A".repeat(49))).toBeNull();
    expect(appLink("bybit", 42)).toBeNull();
  });
});
