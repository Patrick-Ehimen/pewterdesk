import type { VenueId } from "@pewterdesk/core";
import { VENUES } from "./settings";

// "Open in PewterDesk": a `pewterdesk://` link the desktop app takes
// (apps/desktop/src-tauri/src/deep_link.rs), naming one market. The app
// checks it again and only puts the market on screen; the link can't do
// more, and nothing else goes in it.

/** The app's market id check (`market_ok` in chart_window.rs). */
const MARKET_ID = /^[A-Za-z0-9:_.@/-]{1,48}$/;

/** The link that opens `market` on `venue` in the desktop app, or null if either isn't one. */
export function appLink(venue: unknown, market: unknown): string | null {
  if (!VENUES.includes(venue as VenueId)) return null;
  if (typeof market !== "string" || !MARKET_ID.test(market)) return null;
  const query = new URLSearchParams({ venue: venue as VenueId, id: market });
  return `pewterdesk://market?${query}`;
}
