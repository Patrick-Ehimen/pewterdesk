import type { VenueId } from "@pewterdesk/core";
import type { Quote } from "../lib/quotes";

// What the extension's pages and service worker say to the engine in the
// offscreen document, over a `chrome.runtime` port named `ENGINE_PORT`. The
// messages are the web terminal's worker protocol (`ToWorker` / `FromWorker`),
// so the offscreen document passes them through with only the ids changed.

export type {
  FromWorker as FromEngine,
  ToWorker as ToEngine,
} from "../../../terminal/src/engine/protocol";

/** The port name the offscreen document answers. */
export const ENGINE_PORT = "pd-engine";

/**
 * Commands that read market data and nothing else: what crates/wasm answers,
 * as the web terminal's client allows them. Everything else is refused in the
 * offscreen document before it reaches the worker. There is no command here
 * that trades, reads an account or takes a key, and none may be added without
 * a decision of its own (docs/adr/0007-chrome-extension.md).
 */
export const ALLOWED: ReadonlySet<string> = new Set([
  "markets",
  "order_book",
  "event_odds",
  "candles",
  "open_interest_history",
  "long_short_ratio",
  "funding_history",
  "subscribe_order_book",
  "subscribe_trades",
  "subscribe_market_stats",
  "subscribe_candles",
  "subscribe_market_summaries",
  "subscribe_market_history",
]);

/** The refusal for anything else, as a `VenueError`. */
export const UNSUPPORTED = { kind: "unsupported", detail: "the extension" } as const;

/** One message on a stream, as crates/wasm sends them. */
export type StreamEvent<T> = { event: "update"; data: T } | { event: "closed" };

/** Messages the pages send the service worker with `chrome.runtime.sendMessage`. */
export type ToBackground =
  /** Make sure the offscreen document is up before connecting to it. */
  | { type: "engine:ensure" }
  /** The offscreen document has had no port for a while. */
  | { type: "engine:idle" }
  /** A content script's hover card: the coin's quotes on every venue turned on. */
  | { type: "quote"; coin: string; site?: string }
  /** The Chart tab's day, the Stats tab's readings. */
  | { type: "card:chart"; venue: VenueId; market: string }
  | { type: "card:venue-logos" }
  | { type: "card:stats"; venue: VenueId; market: string; intervalSecs: number }
  /** The card's buttons and choices, each from a trusted click. */
  | { type: "card:star"; coin: string }
  | { type: "card:chart-panel"; venue: VenueId; coin: string }
  | { type: "card:pick"; coin: string; site: string; choice: VenueId | "ignore" }
  | { type: "card:hide"; coin: string }
  /** "Open in PewterDesk", from a card, the popup or the side panel, each on a trusted click. */
  | { type: "app:open"; venue: VenueId; market: string }
  /** A card's coin logo, as a `data:` image (lib/cardLogo.ts): the coin, its price, and Aster's quote for the price check. */
  | { type: "logo"; coin: string; price: number; aster?: Quote }
  /** Settings or the watchlist changed: re-register content scripts, paint the badge again. */
  | { type: "settings:changed" };

/** Where the side panel should open, kept in `chrome.storage.session`. */
export interface PanelTarget {
  venue: string;
  coin: string;
  /** The tab to show; the market's to start. */
  tab?: "market" | "screener";
}
export const PANEL_TARGET = "panel:target";
