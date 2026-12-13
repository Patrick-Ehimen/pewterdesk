import type { EventOdds } from "../api/venueClient";

// Hyperliquid's HIP-4 outcome markets read as odds, laid out for the Calendar
// panel's Odds view: rate decisions, a price's ranges at a time, and a price
// above or touching levels by a time. Rust reads and filters them
// (`outcomes.rs`); this only groups and orders what came back. Read-only.

/** One answer and the probability the market gives it, 0 to 1. */
export interface OddsRow {
  id: number;
  /** A level (above / touch), a range's ends, or a rate move. */
  low?: number;
  high?: number;
  rate?: EventOdds["rate"];
  yes?: number;
}

/** A set of rows that answer one question, or one subject's levels. */
export interface OddsSet {
  key: string;
  kind: EventOdds["kind"];
  /** A market ("BTC", "CL") or a central bank. */
  subject: string;
  label?: string;
  time: number;
  rows: OddsRow[];
}

/** What a perp's name says without its exchange prefix ("xyz:CL" → "CL"). */
export function subjectName(subject: string) {
  const at = subject.lastIndexOf(":");
  return at < 0 ? subject : subject.slice(at + 1);
}

const RATE_ORDER = { cut: 0, hold: 1, hike: 2 } as const;
const KIND_ORDER = { rate: 0, range: 1, above: 2, touch: 3 } as const;

/**
 * Groups the odds into sets, dropping those already settled: a question's
 * outcomes together; levels by subject, kind and settlement time. Rate
 * decisions first, then by time, then by subject.
 */
export function oddsSets(odds: readonly EventOdds[], now: number): OddsSet[] {
  const sets = new Map<string, OddsSet>();
  for (const o of odds) {
    if (o.time <= now) continue;
    const key = o.question !== undefined ? `q${o.question}` : `${o.kind}:${o.subject}:${o.time}`;
    let set = sets.get(key);
    if (!set) {
      set = { key, kind: o.kind, subject: o.subject, label: o.label, time: o.time, rows: [] };
      sets.set(key, set);
    }
    set.rows.push({ id: o.id, low: o.low, high: o.high, rate: o.rate, yes: o.yes });
  }
  for (const set of sets.values()) {
    set.rows.sort((a, b) =>
      set.kind === "rate"
        ? RATE_ORDER[a.rate ?? "hold"] - RATE_ORDER[b.rate ?? "hold"]
        : (a.low ?? Number.NEGATIVE_INFINITY) - (b.low ?? Number.NEGATIVE_INFINITY),
    );
  }
  return [...sets.values()].sort(
    (a, b) =>
      Number(b.kind === "rate") - Number(a.kind === "rate") ||
      a.time - b.time ||
      KIND_ORDER[a.kind] - KIND_ORDER[b.kind] ||
      a.subject.localeCompare(b.subject),
  );
}

/** The likeliest row of a set, where any is quoted. */
export function favourite(set: OddsSet): OddsRow | undefined {
  let best: OddsRow | undefined;
  for (const row of set.rows) {
    if (row.yes !== undefined && (best?.yes === undefined || row.yes > best.yes)) best = row;
  }
  return best;
}

/** The subjects a set list covers, for the filter chips, most sets first. */
export function subjects(sets: readonly OddsSet[]): string[] {
  const count = new Map<string, number>();
  for (const s of sets) {
    const name = s.kind === "rate" ? "rates" : subjectName(s.subject);
    count.set(name, (count.get(name) ?? 0) + 1);
  }
  return [...count.entries()].sort((a, b) => b[1] - a[1]).map(([name]) => name);
}

/** Whether `set` passes the subject filter (`all`, `rates` or a market). */
export function inFilter(set: OddsSet, filter: string) {
  if (filter === "all") return true;
  if (filter === "rates") return set.kind === "rate";
  return set.kind !== "rate" && subjectName(set.subject) === filter;
}
