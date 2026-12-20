import { describe, expect, it } from "vitest";
import {
  ASTER_LOGO_HOST,
  asterLogoOk,
  asterLogos,
  hyperliquidLogo,
  hyperliquidLogos,
  LOGO_HOST,
  type LogoIndex,
  logoUrl,
} from "./logos";
import type { Quote } from "./quotes";

const q = (
  coin: string,
  market: string,
  price: number,
  volume = 1,
  venue = "hyperliquid",
): Quote => ({
  venue: venue as Quote["venue"],
  market,
  symbol: market,
  coin,
  price,
  change: 0,
  funding: 0,
  fundingIntervalSecs: 3600,
  volume,
  oi: 0,
});

describe("logos", () => {
  const img = (name: string) => `${ASTER_LOGO_HOST}/image/${name}.png`;
  const index: LogoIndex = {
    hyperliquid: hyperliquidLogos([
      q("BTC", "BTC", 100_000),
      q("NVDA", "xyz:NVDA", 180),
      q("PEPE", "kPEPE", 0.00001),
      q("ETH", "abc:ETH", 3000, 50),
      q("ETH", "ETH", 3000, 10),
    ]),
    aster: asterLogos(
      {
        data: [
          { assetCode: "BTW", logoUrl: img("btw") },
          { assetCode: "RIVER", logoUrl: img("river") },
          { assetCode: "1000PEPE", logoUrl: img("kpepe") },
          { assetCode: "EVIL", logoUrl: "https://evil.example/x.png" },
          { assetCode: "UP", logoUrl: img("../up") },
        ],
      },
      [q("RIVER", "RIVERUSDT", 12, 1, "aster")],
    ),
    bundled: { AAL: "assets/AAL.png" },
  };

  it("names the coin's market on Hyperliquid", () => {
    expect(logoUrl(index, "BTC", 99_500)).toBe(`${LOGO_HOST}BTC.svg`);
    expect(logoUrl(index, "NVDA", 181)).toBe(`${LOGO_HOST}xyz:NVDA.svg`);
    expect(logoUrl(index, "PEPE")).toBe(`${LOGO_HOST}PEPE.svg`);
  });

  it("prefers Hyperliquid's own market to a builder's", () => {
    expect(logoUrl(index, "ETH")).toBe(`${LOGO_HOST}ETH.svg`);
  });

  it("names Hyperliquid's own markets by their ids, and refuses anything else", () => {
    expect(hyperliquidLogo("xyz:NVDA")).toBe(`${LOGO_HOST}xyz:NVDA.svg`);
    expect(hyperliquidLogo("../x")).toBeUndefined();
  });

  it("takes no logo for another asset of the same name, or one not listed", () => {
    expect(logoUrl(index, "NVDA", 0.4)).toBeUndefined();
    expect(logoUrl(index, "MMT", 1)).toBeUndefined();
  });

  it("falls back to Aster's logos at the same price, then the bundled ones", () => {
    expect(logoUrl(index, "BTW", 0.05)).toBe(img("btw"));
    expect(logoUrl(index, "RIVER", 12.3)).toBe(img("river"));
    expect(logoUrl(index, "RIVER", 2)).toBeUndefined();
    expect(logoUrl(index, "AAL", 11)).toBe("assets/AAL.png");
  });

  it("keeps only plain paths on Aster's logo host", () => {
    expect(logoUrl(index, "EVIL")).toBeUndefined();
    expect(logoUrl(index, "UP")).toBeUndefined();
    expect(asterLogoOk(`${ASTER_LOGO_HOST}/a/b-c_d.png`)).toBe(true);
    expect(asterLogoOk(`${ASTER_LOGO_HOST}/a.png?x=1`)).toBe(false);
    expect(asterLogoOk(`${ASTER_LOGO_HOST}.evil.com/a.png`)).toBe(false);
  });
});
