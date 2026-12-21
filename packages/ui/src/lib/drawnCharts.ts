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

/** One drawing on a chart, as the list of a market's drawings shows it. */
export interface DrawingEntry {
  /** The drawing's id in its document. */
  id: string;
  /** The library's tool id ("trend-line", "rectangle"): its name and icon. */
  tool: string;
  /** UTC seconds of its earliest anchor: where the chart goes to show it. None for one pinned to the screen. */
  time?: number;
  /** Its own words, when it carries some (a label, a note's text), on one line. */
  label?: string;
  /** Hidden by the trader on the chart. */
  hidden?: boolean;
}

const LABEL_MAX = 60;

const record = (value: unknown): Record<string, unknown> | undefined =>
  typeof value === "object" && value !== null ? (value as Record<string, unknown>) : undefined;

/** The drawings in a stored document, in the order they were drawn; none for anything unreadable. */
export function drawingsOf(document: unknown): DrawingEntry[] {
  const list = record(document)?.drawings;
  if (!Array.isArray(list)) return [];
  const out: DrawingEntry[] = [];
  for (const item of list) {
    const drawing = record(item);
    const id = drawing?.id;
    const tool = drawing?.tool;
    if (typeof id !== "string" || typeof tool !== "string") continue;
    const entry: DrawingEntry = { id, tool };
    const points = Array.isArray(drawing?.points) ? drawing.points : [];
    const times = points
      .map((point) => record(point)?.time)
      .filter((time): time is number => typeof time === "number" && Number.isFinite(time));
    if (drawing?.space !== "viewport" && times.length > 0) entry.time = Math.min(...times);
    const text = record(drawing?.text)?.value;
    if (typeof text === "string") {
      const line = text.replace(/\s+/g, " ").trim();
      if (line) entry.label = line.length > LABEL_MAX ? `${line.slice(0, LABEL_MAX - 1)}…` : line;
    }
    if (drawing?.visible === false) entry.hidden = true;
    out.push(entry);
  }
  return out;
}

/**
 * `document` without the drawing `id`, taken out of any group too (a group
 * left with nobody in it goes); undefined when it isn't there.
 */
export function withoutDrawing<T>(document: T, id: string): T | undefined {
  const doc = record(document);
  const list = doc?.drawings;
  if (!doc || !Array.isArray(list)) return undefined;
  const drawings = list.filter((item) => record(item)?.id !== id);
  if (drawings.length === list.length) return undefined;
  const next: Record<string, unknown> = { ...doc, drawings };
  if (Array.isArray(doc.groups)) {
    next.groups = doc.groups
      .map((item) => {
        const group = record(item);
        const members = group?.members;
        return group && Array.isArray(members)
          ? { ...group, members: members.filter((member) => member !== id) }
          : item;
      })
      .filter((item) => {
        const members = record(item)?.members;
        return !Array.isArray(members) || members.length > 0;
      });
  }
  return next as T;
}
