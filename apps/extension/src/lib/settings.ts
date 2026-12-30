import type { VenueId } from "@pewterdesk/core";
import { DEFAULT_LISTS, STARRED, type WatchList } from "./lists";
import type { MoverScope, MoverSort } from "./moverList";
import { THEMES } from "./themes";

// What the extension keeps, all in `chrome.storage.local` on this machine:
// settings, the watchlist and its lists. Nothing secret - no
// key, no account, nothing about the pages visited.

export const VENUES: readonly VenueId[] = ["hyperliquid", "aster", "bybit", "binance", "blofin"];

export const VENUE_NAMES: Record<VenueId, string> = {
  hyperliquid: "Hyperliquid",
  aster: "Aster",
  bybit: "Bybit",
  binance: "Binance",
  blofin: "BloFin",
};

export type BadgeMode = "change" | "price" | "none";

export type WatchSort = "mine" | "change" | "volume" | "funding";
export type WatchFigure = "change" | "funding" | "oi";

export interface Settings {
  /** The app's `data-theme`; Monokai Pro to start, as in the app. */
  theme: string;
  colorblind: boolean;
  /** Venues prices come from; the cards compare all of them. */
  venues: VenueId[];
  /** The badge's and watchlist's venue. */
  mainVenue: VenueId;
  badge: BadgeMode;
  /** The coin the badge follows. */
  pinned: string;
  /** Origin patterns hover cards run on ("https://example.com/*"). */
  sites: string[];
  cards: {
    delay: "instant" | "hover" | "click";
    compact: boolean;
    underline: boolean;
    /** A pill over a selected ticker on the sites cards run on (design/extension 04h). */
    lookup: boolean;
  };
  /** Cashtags whose cards the trader hid. */
  hiddenTags: string[];
  /**
   * Which asset a cashtag that names several means, per site (one of
   * `sites`): its busiest venue (lib/cardStats.ts `groupKey`), or "ignore".
   */
  picks: Record<string, Record<string, VenueId | "ignore">>;
  /** The watchlist's order: as starred, or by a figure. */
  watchSort: WatchSort;
  /** The figure under each watchlist row's price. */
  watchFigure: WatchFigure;
  /** The Movers tab's venue (the main one when it isn't turned on), order and scope. */
  moversVenue: VenueId;
  moversSort: MoverSort;
  moversScope: MoverScope;
  /** The list the watchlist shows: `STARRED` or one of `lists`' ids. */
  watchList: string;
  /**
   * "Open in PewterDesk" buttons (lib/appLink.ts): a market opened in the
   * desktop app. Off for a trader without it, where they'd do nothing.
   */
  openInApp: boolean;
  /** Onboarding finished or skipped. */
  onboarded: boolean;
  /**
   * Which defaults these settings were made under. 2: the badge starts off,
   * the toolbar showing the logo alone; settings from before turn it off once.
   */
  version: number;
}

export const DEFAULT_SETTINGS: Settings = {
  theme: "monokai",
  colorblind: false,
  venues: ["hyperliquid", "aster", "bybit", "binance"],
  mainVenue: "hyperliquid",
  badge: "none",
  pinned: "BTC",
  sites: [],
  cards: { delay: "hover", compact: false, underline: true, lookup: false },
  hiddenTags: [],
  picks: {},
  watchSort: "mine",
  watchFigure: "change",
  watchList: STARRED,
  moversVenue: "hyperliquid",
  moversSort: "gainers",
  moversScope: "crypto",
  openInApp: true,
  onboarded: false,
  version: 2,
};

/** Everything kept, by its storage key. */
export interface Stored {
  settings: Settings;
  /** Coins, in the trader's order. */
  watchlist: string[];
  /** The trader's own lists, beside Starred. */
  lists: WatchList[];
}

export const DEFAULTS: Stored = {
  settings: DEFAULT_SETTINGS,
  watchlist: ["BTC", "ETH", "SOL", "HYPE"],
  lists: DEFAULT_LISTS,
};

export async function load<K extends keyof Stored>(key: K): Promise<Stored[K]> {
  const got = await chrome.storage.local.get(key);
  const value = got[key] as Stored[K] | undefined;
  if (value === undefined) return DEFAULTS[key];
  if (key === "settings") return withDefaults(value as Partial<Settings>) as Stored[K];
  return value;
}

/** Stored settings with those added in a later version at their defaults. */
export function withDefaults(stored: Partial<Settings> | undefined): Settings {
  if (!stored) return DEFAULT_SETTINGS;
  const settings = { ...DEFAULT_SETTINGS, ...stored };
  settings.cards = { ...DEFAULT_SETTINGS.cards, ...stored.cards };
  // One the app has since dropped.
  if (!THEMES.some((id) => id === settings.theme)) settings.theme = DEFAULT_SETTINGS.theme;
  if ((stored.version ?? 1) < 2) {
    settings.badge = "none";
    settings.version = 2;
  }
  return settings;
}

export function save<K extends keyof Stored>(key: K, value: Stored[K]): Promise<void> {
  return chrome.storage.local.set({ [key]: value });
}

export async function update<K extends keyof Stored>(
  key: K,
  change: (value: Stored[K]) => Stored[K],
): Promise<Stored[K]> {
  const next = change(await load(key));
  await save(key, next);
  return next;
}

/** A site's address as the origin pattern Chrome's permissions take, or null. */
export function sitePattern(input: string): string | null {
  const text = input.trim();
  if (!text) return null;
  try {
    const url = new URL(/^[a-z]+:\/\//i.test(text) ? text : `https://${text}`);
    if (url.protocol !== "https:" || !url.hostname.includes(".")) return null;
    return `https://${url.hostname}/*`;
  } catch {
    return null;
  }
}
