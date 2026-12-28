import type { Market } from "@pewterdesk/core";
import { matchesSearch } from "./screener";

// What the compare popup lists, in order. Plain logic, no React.

/** Offered first before anything is typed. */
const MAJORS = ["BTC", "ETH", "SOL", "BNB", "XRP", "DOGE"];
const SHOWN = 40;

/**
 * The markets to compare `market` with that match `query`: a coin by that
 * name, then those that start with it, then the rest; the majors first with
 * nothing typed. Of one coin's, the one quoted as the chart is comes first.
 */
export function compareChoices(
  markets: readonly Market[],
  market: Pick<Market, "id" | "quote">,
  query: string,
): Market[] {
  const typed = query.trim().toUpperCase();
  const rank = (m: Market) => {
    const base = m.base.toUpperCase();
    if (!typed) {
      const major = MAJORS.indexOf(base);
      return major < 0 ? MAJORS.length : major;
    }
    if (base === typed) return 0;
    return base.startsWith(typed) ? 1 : 2;
  };
  const otherQuote = (m: Market) => Number(m.quote !== market.quote);
  return (
    markets
      .filter((m) => m.id !== market.id && matchesSearch(m, typed))
      .map((m) => ({ m, rank: rank(m) }))
      // Sorting keeps the venue's order where nothing here tells two apart.
      .sort(
        (a, b) =>
          a.rank - b.rank ||
          (typed ? a.m.base.length - b.m.base.length : 0) ||
          otherQuote(a.m) - otherQuote(b.m),
      )
      .slice(0, SHOWN)
      .map((x) => x.m)
  );
}
