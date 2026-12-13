import type { Market, MarketSummary, VenueId } from "@pewterdesk/core";

// The macro monitor, in the spirit of Bloomberg's BTMM: stock indexes,
// commodities and currencies from the venues' own non-crypto perps
// (Hyperliquid's builder-deployed markets, Binance's, Bybit's and BloFin's
// TradFi ones), beside the week's economic calendar and each one's
// correlation to BTC. No new data source: the markets and summaries the
// app already reads.

export type MacroGroup = "indexes" | "commodities" | "rates" | "currencies";

export interface Instrument {
  id: string;
  group: MacroGroup;
  /**
   * The names venues list it under, as a market's base (after any "dex:"
   * prefix), the likeliest first: Hyperliquid's builders' (SP500, XYZ100,
   * BRENTOIL, 10Y), Bybit's and Binance's (XAU, BZ, USDJPY, SPY).
   */
  names: readonly string[];
}

export const INSTRUMENTS: readonly Instrument[] = [
  { id: "spx", group: "indexes", names: ["SP500", "SPX", "US500", "SPY"] },
  { id: "ndx", group: "indexes", names: ["XYZ100", "NDX", "NAS100", "US100", "QQQ"] },
  { id: "dji", group: "indexes", names: ["DJI", "US30", "DIA"] },
  { id: "rut", group: "indexes", names: ["RUT", "US2000", "IWM"] },
  { id: "nikkei", group: "indexes", names: ["JP225", "NIKKEI", "NI225"] },
  { id: "kospi", group: "indexes", names: ["KR200", "KOSPI", "KODEX200"] },
  { id: "gold", group: "commodities", names: ["XAU", "GOLD"] },
  { id: "silver", group: "commodities", names: ["XAG", "SILVER"] },
  { id: "wti", group: "commodities", names: ["CL", "WTI", "USOIL"] },
  { id: "brent", group: "commodities", names: ["BZ", "BRENTOIL", "BRENT", "UKOIL"] },
  { id: "gas", group: "commodities", names: ["NATGAS", "NG"] },
  { id: "copper", group: "commodities", names: ["COPPER", "HG", "XCU"] },
  { id: "platinum", group: "commodities", names: ["PLATINUM", "XPT"] },
  { id: "us2y", group: "rates", names: ["2Y", "US2Y"] },
  { id: "us10y", group: "rates", names: ["10Y", "US10Y"] },
  { id: "us30y", group: "rates", names: ["30Y", "US30Y"] },
  { id: "tlt", group: "rates", names: ["TLT"] },
  { id: "dxy", group: "currencies", names: ["DXY", "USDX"] },
  { id: "eur", group: "currencies", names: ["EURUSD", "EUR"] },
  { id: "gbp", group: "currencies", names: ["GBPUSD", "GBP"] },
  { id: "jpy", group: "currencies", names: ["USDJPY", "JPY"] },
];

export const MACRO_GROUPS: readonly MacroGroup[] = [
  "indexes",
  "commodities",
  "rates",
  "currencies",
];

/** Venues tried for an instrument, in order: those with the deepest TradFi books first. */
export const MACRO_VENUES: readonly VenueId[] = [
  "binance",
  "hyperliquid",
  "bybit",
  "blofin",
  "aster",
];

/** A market's base without a builder's "dex:" prefix, upper case. */
const nameOf = (m: Market) =>
  (m.base.includes(":") ? (m.base.split(":").pop() ?? "") : m.base).toUpperCase();

/** Whether `m` is an instrument market at all: crypto coins share tickers (a "GAS" token). */
function tradfi(m: Market) {
  return (
    Boolean(m.listedBy) ||
    m.category === "commodity" ||
    m.category === "forex" ||
    m.category === "etf" ||
    m.category === "stock"
  );
}

/**
 * `instrument`'s market on the first venue of `MACRO_VENUES` that lists it
 * as a TradFi market (not a crypto coin of the same name), by the first of
 * its names that venue uses.
 */
export function marketFor(
  instrument: Instrument,
  markets: Partial<Record<VenueId, readonly Market[]>>,
): Market | undefined {
  for (const venue of MACRO_VENUES) {
    const list = (markets[venue] ?? []).filter(tradfi);
    for (const name of instrument.names) {
      const found = list.find((m) => nameOf(m) === name);
      if (found) return found;
    }
  }
  return undefined;
}

/** The day's change of `market`, in percent; undefined without a summary. */
export function dayChange(summary: MarketSummary | undefined): number | undefined {
  const now = Number(summary?.markPrice);
  const before = Number(summary?.prevDayPrice);
  return now > 0 && before > 0 ? (now / before - 1) * 100 : undefined;
}
