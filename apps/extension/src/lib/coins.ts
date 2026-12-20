import type { Market } from "@pewterdesk/core";

// One coin across venues, whatever each calls it, and the coins named on a
// page. `coinOf` and `marketForCoin` follow the desktop's
// (apps/desktop/src/lib/multiVenue.ts), kept here so the extension doesn't
// load @pewterdesk/ui's whole index for two functions; the tests hold them to
// the same cases.

/** A market's coin, and how many of it one unit of the market is. */
export function coinOf(base: string): { coin: string; units: number } {
  const k = /^k([A-Z0-9][A-Za-z0-9]*)$/.exec(base);
  if (k?.[1]) return { coin: k[1].toUpperCase(), units: 1000 };
  const n = /^(1000000000|1000000|100000|10000|1000)([A-Za-z][A-Za-z0-9]*)$/.exec(base);
  if (n?.[1] && n[2]) return { coin: n[2].toUpperCase(), units: Number(n[1]) };
  return { coin: base.toUpperCase(), units: 1 };
}

/**
 * How much a venue's market is the one to show for its coin, lowest first:
 * its own (not a builder-deployed one), then quoted in USDT (where a venue
 * lists BTC-USDT and BTC-USDC, as Bybit does, USDT's is the main one), then
 * another dollar, then one per single coin.
 */
export function marketRank(m: Pick<Market, "listedBy" | "quote" | "base">): number {
  const quote = m.quote.toUpperCase();
  return (
    (m.listedBy ? 8 : 0) +
    (quote === "USDT" ? 0 : /^USD[C]?$/.test(quote) ? 1 : 4) +
    (coinOf(m.base).units === 1 ? 0 : 2)
  );
}

/** The market a venue lists `coin` on, by `marketRank`. */
export function marketForCoin(markets: readonly Market[], coin: string): Market | undefined {
  const wanted = coin.toUpperCase();
  return markets
    .filter((m) => coinOf(m.base).coin === wanted)
    .sort((a, b) => marketRank(a) - marketRank(b))[0];
}

/** A cashtag found in text: `$HYPE` at `index`, `length` characters long. */
export interface Cashtag {
  index: number;
  length: number;
  coin: string;
}

// `$` then a letter and up to nine more letters or digits, not inside a word
// or after another `$`, and not followed by more word characters (a price,
// `$100`, starts with a digit and isn't one).
const CASHTAG = /(?<![\w$])\$([A-Za-z][A-Za-z0-9]{1,9})(?![\w])/g;

export function cashtags(text: string): Cashtag[] {
  const found: Cashtag[] = [];
  for (const m of text.matchAll(CASHTAG)) {
    const coin = m[1];
    if (coin && m.index !== undefined) {
      found.push({ index: m.index, length: m[0].length, coin: coin.toUpperCase() });
    }
  }
  return found;
}
