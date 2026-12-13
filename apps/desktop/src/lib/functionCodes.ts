import type { Market } from "@pewterdesk/core";
import { findMarket } from "./commands";

// Function codes in the command palette, after Bloomberg's ("BTC GP",
// "ETH DES"): a coin and a short code open that market in one of the app's
// views. They only open things: nothing here trades.

export const FUNCTION_CODES = [
  "GP",
  "FUND",
  "DES",
  "DEPTH",
  "DOM",
  "MB",
  "OI",
  "LIQ",
  "VP",
  "CVD",
  "SEAS",
  "AI",
  "NEWS",
] as const;
export type FunctionCode = (typeof FUNCTION_CODES)[number];

/** Other names a code goes by. */
const ALIASES: Record<string, FunctionCode> = {
  CHART: "GP",
  FR: "FUND",
  FUNDING: "FUND",
  INFO: "DES",
  BOOK: "DEPTH",
  LADDER: "DOM",
  MERGED: "MB",
  LIQS: "LIQ",
  PROFILE: "VP",
  SEASON: "SEAS",
  N: "NEWS",
};

/** Where a code goes: the Trade page's chart panel, a panel it adds, a Maps view or a page. */
export type FunctionTarget =
  | { kind: "markets"; tab: "chart" | "overview" | "depth"; chart?: "standard" | "funding" }
  | { kind: "panel"; panel: "ladder" | "mergedBook" }
  | { kind: "maps"; view: "oi" | "liqmap" | "profile" | "cvd" | "season" }
  | { kind: "page"; page: "ai" | "news" };

export const FUNCTION_TARGET: Record<FunctionCode, FunctionTarget> = {
  GP: { kind: "markets", tab: "chart", chart: "standard" },
  FUND: { kind: "markets", tab: "chart", chart: "funding" },
  DES: { kind: "markets", tab: "overview" },
  DEPTH: { kind: "markets", tab: "depth" },
  DOM: { kind: "panel", panel: "ladder" },
  MB: { kind: "panel", panel: "mergedBook" },
  OI: { kind: "maps", view: "oi" },
  LIQ: { kind: "maps", view: "liqmap" },
  VP: { kind: "maps", view: "profile" },
  CVD: { kind: "maps", view: "cvd" },
  SEAS: { kind: "maps", view: "season" },
  AI: { kind: "page", page: "ai" },
  NEWS: { kind: "page", page: "news" },
};

const codeOf = (word: string): FunctionCode | undefined => {
  const w = word.toUpperCase();
  return FUNCTION_CODES.find((c) => c === w) ?? ALIASES[w];
};

export interface FunctionMatch {
  code: FunctionCode;
  market: Market;
}

/**
 * The function codes a palette line can mean: "btc dom" or "dom btc" (a
 * coin and a code), a code alone (the market on screen), or a coin and the
 * start of a code ("btc d": DOM, DES, DEPTH), or a coin and a space (every
 * code for it). Empty when the line isn't one.
 */
export function matchFunctions(
  line: string,
  markets: readonly Market[],
  current?: Market,
): FunctionMatch[] {
  const raw = line.trimStart();
  const words = raw.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0 || words.length > 2) return [];
  if (words.length === 1) {
    const [word] = words as [string];
    // A coin and a space: every code, for it.
    if (raw.endsWith(" ")) {
      const market = findMarket(word, markets, current);
      return market ? FUNCTION_CODES.map((code) => ({ code, market })) : [];
    }
    const code = codeOf(word);
    // Short words would catch coins ("OP"); a code alone needs the whole code.
    return code && current ? [{ code, market: current }] : [];
  }
  const [a, b] = words as [string, string];
  for (const [coin, word] of [
    [a, b],
    [b, a],
  ] as const) {
    const market = findMarket(coin, markets, current);
    if (!market) continue;
    const code = codeOf(word);
    if (code) return [{ code, market }];
    // The start of a code, typed after the coin.
    if (coin === a) {
      const start = word.toUpperCase();
      const some = FUNCTION_CODES.filter((c) => c.startsWith(start));
      if (some.length > 0) return some.map((code) => ({ code, market }));
    }
  }
  return [];
}
