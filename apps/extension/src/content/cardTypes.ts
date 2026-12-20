import type { VenueId } from "@pewterdesk/core";
import type { Quote } from "../lib/quotes";

// What the service worker answers a hover card with. Plain data: the card
// draws it as text, numbers and its own shapes, never markup.

/** The card's words, in the trader's language, from the service worker (a content script has no catalogue). */
export const CARD_LABELS = [
  "perp",
  "sameCoin",
  "day",
  "tabChart",
  "tabVenues",
  "tabStats",
  "low",
  "high",
  "range",
  "funding1h",
  "oi",
  "vol",
  "venue",
  "price",
  "funding",
  "apr",
  "venuesNote",
  "changes",
  "rsi",
  "volatility",
  "perDay",
  "longShort",
  "oiChange",
  "nextFunding",
  "inMin",
  "inHours",
  "leverage",
  "star",
  "starred",
  "chart",
  "openApp",
  "loading",
  "ambiguous",
  "pickOne",
  "ignoreSite",
  "unlisted",
  "hide",
  "didYouMean",
  "onVenues",
  "panelHint",
  "noChart",
  "lookup",
  "expand",
  "noAnswer",
  "unreachable",
] as const;
export type CardLabel = (typeof CARD_LABELS)[number];
export type CardLabels = Record<CardLabel, string>;

export interface CardAnswer {
  coin: string;
  quotes: Quote[];
  /** Max leverage by venue, from the market lists. */
  leverage: Partial<Record<VenueId, number>>;
  /** The venues turned on, for "not listed on ...". */
  venues: VenueId[];
  starred: boolean;
  /** The asset picked for this site, when the tag names several; "ignore" when it's ignored here. */
  pick?: VenueId | "ignore";
  /** A listed coin a letter off, when this one isn't listed. */
  near?: string;
  /** Venues that didn't answer in time; the card asks again for them. */
  slow?: VenueId[];
  labels: CardLabels;
}

export interface CardChart {
  closes: number[];
  low: number;
  high: number;
}

export interface CardStats {
  change1h?: number;
  change7d?: number;
  change30d?: number;
  rsi1h?: number;
  rsi4h?: number;
  volatility?: number;
  longShort?: { ratio: number; venue: VenueId };
  oiChange?: { change: number; venue: VenueId };
  nextFundingMs?: number;
  leverage?: number;
}
