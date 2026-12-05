/**
 * Which charts hold drawings: every market's entry in the shared drawings
 * store (`pd.drawings:`), read back into a venue, a market and a count, so a
 * line left on a chart nobody opens any more can be found again.
 */

/** A chart in another currency is a symbol of its own ("BTC@NGN"). */
const CURRENCY_MARK = "@";

export interface DrawnChart {
  /** The store's key, without its prefix: what clearing it names. */
  key: string;
  /** The venue's id, as the chart named its exchange. */
  venue: string;
  /** The market as the chart named it (upper case: the library's own). */
  market: string;
  /** Set when the drawings are on the market shown in another currency. */
  currency?: string;
  /** Drawings in it. */
  count: number;
}

/** The three members of a web storage this reads. */
export interface DrawnChartStorage {
  readonly length: number;
  key(index: number): string | null;
  getItem(key: string): string | null;
}

/**
 * A key as the library builds it, `exchange:symbol`, each part URI-encoded
 * (`instrumentDrawingsKey`); undefined for one that names no venue.
 */
export function parseDrawingKey(
  key: string,
): Pick<DrawnChart, "venue" | "market" | "currency"> | undefined {
  const at = key.indexOf(":");
  if (at <= 0 || at === key.length - 1) return undefined;
  try {
    const venue = decodeURIComponent(key.slice(0, at)).toLowerCase();
    const symbol = decodeURIComponent(key.slice(at + 1));
    const [market = symbol, currency] = symbol.split(CURRENCY_MARK);
    if (!market) return undefined;
    return currency ? { venue, market, currency } : { venue, market };
  } catch {
    return undefined;
  }
}

/** How many drawings a stored document holds; 0 for anything unreadable. */
export function drawingCount(text: string | null): number {
  if (!text) return 0;
  try {
    const document: unknown = JSON.parse(text);
    const drawings = (document as { drawings?: unknown } | null)?.drawings;
    return Array.isArray(drawings) ? drawings.length : 0;
  } catch {
    return 0;
  }
}

/**
 * Every chart with at least one drawing, by venue then market. `prefixes`
 * are read in order, and a key found under an earlier one wins (the shared
 * store before the old per-chart name it replaced).
 */
export function drawnCharts(storage: DrawnChartStorage, prefixes: readonly string[]): DrawnChart[] {
  const found = new Map<string, DrawnChart>();
  const keys: string[] = [];
  for (let i = 0; i < storage.length; i++) {
    const name = storage.key(i);
    if (name) keys.push(name);
  }
  for (const prefix of prefixes) {
    for (const name of keys) {
      if (!name.startsWith(prefix)) continue;
      const key = name.slice(prefix.length);
      if (found.has(key)) continue;
      const parsed = parseDrawingKey(key);
      if (!parsed) continue;
      const count = drawingCount(storage.getItem(name));
      // Seen, even empty: an older copy under a later prefix doesn't count.
      found.set(key, { key, ...parsed, count });
    }
  }
  return [...found.values()]
    .filter((chart) => chart.count > 0)
    .sort(
      (a, b) =>
        a.venue.localeCompare(b.venue) ||
        a.market.localeCompare(b.market) ||
        (a.currency ?? "").localeCompare(b.currency ?? ""),
    );
}
