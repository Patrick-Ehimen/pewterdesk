import type { Market, MarketSummary, VenueId } from "@pewterdesk/core";
import { coinOf, marketForCoin } from "./coins";
import { dayChange, num } from "./format";

// A coin's figures on one venue, in coin units (`coinOf`: Hyperliquid's
// kPEPE and Bybit's 1000PEPE both read as PEPE), from the venue's market
// list and its summaries. Plain data, so the service worker can send it to a
// content script's card as it is.

export interface Quote {
  venue: VenueId;
  market: string;
  symbol: string;
  coin: string;
  price: number;
  /** The day's change, as a fraction. */
  change: number;
  /** The current interval's rate, as a fraction. */
  funding: number;
  fundingIntervalSecs: number;
  /** In the quote asset. */
  volume: number;
  /** Open interest in the quote asset. */
  oi: number;
}

export function quoteOf(market: Market, summary: MarketSummary): Quote {
  const { coin, units } = coinOf(market.base);
  const mark = num(summary.markPrice);
  return {
    venue: market.venue,
    market: market.id,
    symbol: market.symbol,
    coin,
    price: mark / units,
    change: dayChange(mark, num(summary.prevDayPrice)),
    funding: num(summary.fundingRate),
    fundingIntervalSecs: Number(summary.fundingIntervalSecs ?? 0),
    volume: num(summary.dayVolume),
    oi: num(summary.openInterest) * mark,
  };
}

/** `coin`'s quote on a venue, from its markets and summaries by market id. */
export function quoteFor(
  markets: readonly Market[],
  summaries: ReadonlyMap<string, MarketSummary>,
  coin: string,
): Quote | undefined {
  const market = marketForCoin(markets, coin);
  const summary = market && summaries.get(market.id);
  return market && summary ? quoteOf(market, summary) : undefined;
}

/** Every market with a summary, as quotes: for movers, the screener and funding. */
export function allQuotes(
  markets: readonly Market[],
  summaries: ReadonlyMap<string, MarketSummary>,
): Quote[] {
  const out: Quote[] = [];
  for (const market of markets) {
    const summary = summaries.get(market.id);
    if (summary) out.push(quoteOf(market, summary));
  }
  return out;
}

export const byMarket = (list: readonly MarketSummary[]) =>
  new Map(list.map((s) => [s.market, s] as const));

/** The day's biggest movers either way, above a volume floor so dust doesn't lead. */
export function movers(quotes: readonly Quote[], count = 5, minVolume = 1e6) {
  const liquid = quotes.filter((q) => q.volume >= minVolume && Number.isFinite(q.change));
  const sorted = [...liquid].sort((a, b) => b.change - a.change);
  return {
    up: sorted.slice(0, count).filter((q) => q.change > 0),
    down: sorted
      .slice(-count)
      .reverse()
      .filter((q) => q.change < 0),
  };
}
