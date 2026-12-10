/**
 * Trading quotes, shown as a notification (`quote`) at least every 6 hours
 * while the app runs: a built-in set, plus the trader's own - every line of
 * their notes written as a quote ("> Cut losses, let winners run"). Nothing
 * runs with the app quit. Plain logic, no React.
 */

import { lineMark } from "./notes";

/** How long between two quotes. */
export const QUOTE_EVERY_MS = 6 * 60 * 60 * 1000;
/** After the app opens, a moment before a due quote shows, so it isn't lost in the start. */
export const QUOTE_START_DELAY_MS = 60 * 1000;
/** Quotes shown lately, not picked again while another is left. */
const RECENT = 12;
const KEY = "pd.quotes";

/**
 * The built-in quotes: their words are `quote.<id>` in the catalogue
 * (`locales/quotes/en.ts`); the source is a name, not translated.
 */
export const QUOTES = [
  { id: "sitting", source: "Reminiscences of a Stock Operator" },
  { id: "nothingNew", source: "Reminiscences of a Stock Operator" },
  { id: "sitTight", source: "Reminiscences of a Stock Operator" },
  { id: "cuttingLosses", source: "Ed Seykota" },
  { id: "getWhatTheyWant", source: "Ed Seykota" },
  { id: "protect", source: "Paul Tudor Jones" },
  { id: "rightOrWrong", source: "George Soros" },
  { id: "onePercent", source: "Larry Hite" },
  { id: "predeterminedStop", source: "Bruce Kovner" },
  { id: "anythingCanHappen", source: "Mark Douglas, Trading in the Zone" },
  { id: "dontNeedToKnow", source: "Mark Douglas, Trading in the Zone" },
  { id: "edge", source: "Mark Douglas, Trading in the Zone" },
  { id: "uniqueMoment", source: "Mark Douglas, Trading in the Zone" },
  { id: "loseLeast", source: "William O'Neil" },
  { id: "worstEnemy", source: "Benjamin Graham, The Intelligent Investor" },
  { id: "riskComes", source: "Warren Buffett" },
  { id: "ruleOne", source: "Warren Buffett" },
] as const;
export type QuoteId = (typeof QUOTES)[number]["id"];

/** One quote to show: a built-in one by id, or the trader's own words. */
export type Quote =
  | { kind: "builtin"; id: QuoteId; source: string }
  | { kind: "own"; text: string; source?: string };

/** The longest of the trader's own lines taken as a quote. */
const MAX_OWN = 280;

/**
 * The trader's own quotes: each line of their notes written as a quote
 * ("> ..."). A trailing "- Name" or "— Name" is its source.
 */
export function ownQuotes(texts: readonly string[]): Quote[] {
  const seen = new Set<string>();
  const out: Quote[] = [];
  for (const text of texts) {
    for (const line of text.split("\n")) {
      const mark = lineMark(line);
      if (mark?.kind !== "quote") continue;
      let words = line
        .slice(mark.indent.length + mark.mark.length)
        .trim()
        .replace(/^["“]|["”]$/g, "")
        .trim();
      if (!words) continue;
      let source: string | undefined;
      // "... — Mark Douglas": the last dash with a capitalized name after it.
      const by = /^(.*\S)\s+(?:—|–|--?)\s*(\p{Lu}[^—–]{0,59})$/u.exec(words);
      if (by?.[1] && by[2]) {
        words = by[1].replace(/["”]$/, "").trim();
        source = by[2].trim();
      }
      if (words.length > MAX_OWN) words = `${words.slice(0, MAX_OWN - 1)}…`;
      const key = words.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ kind: "own", text: words, source });
    }
  }
  return out;
}

/** What a quote is known by, for "not again so soon". */
export const quoteKey = (q: Quote): string =>
  q.kind === "builtin" ? `b:${q.id}` : `o:${q.text.toLowerCase()}`;

/** Every built-in quote, hidden or not. */
export const builtinQuotes = (): Quote[] =>
  QUOTES.map((q): Quote => ({ kind: "builtin", id: q.id, source: q.source }));

/**
 * Every quote there is to show: the built-in ones but those the trader
 * hid, and the trader's own.
 */
export function quotePool(noteTexts: readonly string[], hidden: readonly string[] = []): Quote[] {
  return [
    ...builtinQuotes().filter((q) => q.kind === "builtin" && !hidden.includes(q.id)),
    ...ownQuotes(noteTexts),
  ];
}

/**
 * One quote from `pool`, at random, leaving out those shown lately while
 * any other is left. Nothing when the pool is empty.
 */
export function pickQuote(
  pool: readonly Quote[],
  recent: readonly string[],
  random: () => number = Math.random,
): Quote | undefined {
  const fresh = pool.filter((q) => !recent.includes(quoteKey(q)));
  const from = fresh.length > 0 ? fresh : pool;
  if (from.length === 0) return undefined;
  return from[Math.min(from.length - 1, Math.floor(random() * from.length))];
}

/** When the last quote showed, which ones lately, and the built-in ones hidden. */
export interface QuoteState {
  last: number;
  recent: string[];
  /** Built-in quotes' ids the trader doesn't want shown. */
  hidden: string[];
}

const isQuoteId = (v: unknown): v is QuoteId => QUOTES.some((q) => q.id === v);

/** `state` with the built-in quote `id` hidden, or shown again. */
export function withHidden(state: QuoteState, id: QuoteId, hide: boolean): QuoteState {
  const rest = state.hidden.filter((h) => h !== id);
  return { ...state, hidden: hide ? [...rest, id] : rest };
}

/** Whether a quote is due: none yet, or the last one 6 hours or more ago. */
export const quoteDue = (state: QuoteState, now: number): boolean =>
  state.last <= 0 || state.last > now || now - state.last >= QUOTE_EVERY_MS;

/** The state after `shown` showed at `now`. */
export function afterShown(state: QuoteState, shown: Quote, now: number): QuoteState {
  const key = quoteKey(shown);
  return {
    ...state,
    last: now,
    recent: [key, ...state.recent.filter((k) => k !== key)].slice(0, RECENT),
  };
}

type Store = Pick<Storage, "getItem" | "setItem">;

function storage(): Store | undefined {
  try {
    return localStorage;
  } catch {
    return undefined;
  }
}

export function loadQuoteState(store: Store | undefined = storage()): QuoteState {
  try {
    const raw = JSON.parse(store?.getItem(KEY) ?? "null") as Partial<QuoteState> | null;
    const last = typeof raw?.last === "number" && Number.isFinite(raw.last) ? raw.last : 0;
    const recent = Array.isArray(raw?.recent)
      ? raw.recent.filter((k): k is string => typeof k === "string").slice(0, RECENT)
      : [];
    const hidden = Array.isArray(raw?.hidden) ? [...new Set(raw.hidden.filter(isQuoteId))] : [];
    return { last, recent, hidden };
  } catch {
    return { last: 0, recent: [], hidden: [] };
  }
}

export function saveQuoteState(state: QuoteState, store: Store | undefined = storage()) {
  try {
    store?.setItem(KEY, JSON.stringify(state));
  } catch {
    // Full or off: this session only.
  }
}
