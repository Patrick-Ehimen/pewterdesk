import { coinOf } from "./coins";
import type { Quote } from "./quotes";

// Coin logos, found the way the desktop app finds them
// (`marketLogo` in apps/desktop/src/lib/marketIcons.ts): Hyperliquid's web
// app first (a logo for nearly every coin, under its market names: `BTC`,
// `xyz:NVDA`), then Aster's logo list, then the logos that ship with the app
// (assets/tokens). A ticker alone doesn't make it the same asset (one venue's
// PURR is a memecoin, another's a company's shares), so another venue's logo
// is taken only where that venue lists the coin at about the same price; with
// no price on one side, the ticker is trusted, as the desktop trusts a coin's.

export const LOGO_HOST = "https://app.hyperliquid.xyz/coins/";
/** Where Aster's logos are; one anywhere else in its list is dropped. */
export const ASTER_LOGO_HOST = "https://static.astherus.finance";
/** Aster's list of every asset's logo (a POST with `{}`). */
export const ASTER_LOGO_LIST =
  "https://www.asterdex.com/bapi/futures/v1/public/future/asset/ae/all-asset-logo";

/** Prices this far apart aren't one asset's (venues differ by a percent or two). */
const SAME_PRICE = 0.2;

/** A coin as a venue lists it: its logo's address and one coin's price there. */
export interface LogoEntry {
  url: string;
  price?: number;
}

/** Each source's logos by coin, in the order they're tried. */
export interface LogoIndex {
  hyperliquid: Record<string, LogoEntry>;
  aster: Record<string, LogoEntry>;
  /** Shipped with the extension: no price, the ticker alone. */
  bundled: Record<string, string>;
}

export const NO_LOGOS: LogoIndex = { hyperliquid: {}, aster: {}, bundled: {} };

/**
 * Hyperliquid's logos by coin. Where it lists a coin twice (its own market
 * and a builder's), its own market, else the busiest.
 */
export function hyperliquidLogos(quotes: readonly Quote[]): Record<string, LogoEntry> {
  const best = new Map<string, Quote>();
  const builder = (m: string) => m.includes(":");
  for (const q of quotes) {
    if (!(q.price > 0)) continue;
    const had = best.get(q.coin);
    if (
      !had ||
      (builder(had.market) && !builder(q.market)) ||
      (builder(had.market) === builder(q.market) && q.volume > had.volume)
    ) {
      best.set(q.coin, q);
    }
  }
  const out: Record<string, LogoEntry> = {};
  for (const [coin, q] of best) {
    const url = hyperliquidLogo(q.market);
    if (url) out[coin] = { url, price: q.price };
  }
  return out;
}

/**
 * Aster's logos by coin, from its logo list (`data: [{assetCode, logoUrl}]`)
 * and its quotes for the prices. Only plain paths on its logo host are kept,
 * as its adapter keeps them (`logo_urls` in crates/exchange-aster/src/wire.rs).
 * Where a coin is listed plain and multiplied (`PEPE`, `1000PEPE`), the plain one.
 */
export function asterLogos(list: unknown, quotes: readonly Quote[]): Record<string, LogoEntry> {
  const prices = new Map<string, number>();
  for (const q of quotes) {
    if (q.price > 0 && !prices.has(q.coin)) prices.set(q.coin, q.price);
  }
  const data = (list as { data?: unknown } | null)?.data;
  const out: Record<string, LogoEntry> = {};
  const plain = new Set<string>();
  if (!Array.isArray(data)) return out;
  for (const e of data as { assetCode?: unknown; logoUrl?: unknown }[]) {
    if (typeof e?.assetCode !== "string" || typeof e.logoUrl !== "string") continue;
    if (!/^[A-Za-z0-9]{1,24}$/.test(e.assetCode) || !asterLogoOk(e.logoUrl)) continue;
    const { coin, units } = coinOf(e.assetCode);
    if (plain.has(coin)) continue;
    if (units === 1) plain.add(coin);
    out[coin] = { url: e.logoUrl, price: prices.get(coin) };
  }
  return out;
}

/** Whether a logo address from Aster's list is a plain path on its logo host. */
export function asterLogoOk(url: string): boolean {
  const prefix = `${ASTER_LOGO_HOST}/`;
  if (!url.startsWith(prefix) || url.length > 300) return false;
  const path = url.slice(prefix.length);
  return /^[A-Za-z0-9/_.-]+$/.test(path) && !path.includes("..");
}

/** Whether two prices of one coin are one asset's; true when either isn't known. */
function samePrice(ours: number | undefined, theirs: number | undefined): boolean {
  if (!ours || !theirs || !(ours > 0) || !(theirs > 0)) return true;
  return Math.abs(ours / theirs - 1) <= SAME_PRICE;
}

/**
 * The logo's address for `coin` (one coin's price `price`), from the first
 * source that lists it at about that price; undefined when none does.
 */
export function logoUrl(index: LogoIndex, coin: string, price?: number): string | undefined {
  for (const source of [index.hyperliquid, index.aster]) {
    const entry = source[coin];
    if (entry && samePrice(price, entry.price)) return entry.url;
  }
  return index.bundled[coin];
}

/** The logo of one of Hyperliquid's own markets (`BTC`, `xyz:NVDA`, `kPEPE`), by its id. */
export function hyperliquidLogo(market: string): string | undefined {
  // A thousand of a coin (`kPEPE`) has the coin's own logo.
  const name = market.replace(/^k(?=[A-Z])/, "");
  if (!/^([a-z0-9]{1,12}:)?[A-Za-z0-9]{1,20}$/.test(name)) return undefined;
  return `${LOGO_HOST}${name}.svg`;
}
