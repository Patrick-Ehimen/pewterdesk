import type { VenueId } from "@pewterdesk/core";

// Coin logos on the web. Hyperliquid's image host doesn't let another site's
// page read its files, so they come through this site's own /logos path,
// which forwards to that one folder (vercel.json; vite.config.ts in
// development). Public images only: nothing about the trader is in them.

/** Where the site forwards Hyperliquid's logos from. */
export const LOGO_PATH = "/logos/hyperliquid";
const MAX_LOGO_BYTES = 64 * 1024;

/**
 * A market's logo as SVG markup, or null when it has none. Only
 * Hyperliquid's: the app borrows them for the same coin on other venues.
 */
export async function marketIcon(venue: VenueId, market: string): Promise<string | null> {
  // A coin, or a builder's market (`xyz:TSLA`); nothing that could change the path.
  if (venue !== "hyperliquid" || !/^([a-z0-9]{1,12}:)?[A-Za-z0-9]{1,20}$/.test(market)) {
    return null;
  }
  // A thousand of a coin (`kPEPE`) has the coin's own logo.
  const name = market.replace(/^k(?=[A-Z])/, "");
  const response = await fetch(`${LOGO_PATH}/${name}.svg`);
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`the logo request returned ${response.status}`);
  if (!response.headers.get("content-type")?.startsWith("image/svg+xml")) return null;
  const svg = await response.text();
  return svg.length <= MAX_LOGO_BYTES ? svg : null;
}
