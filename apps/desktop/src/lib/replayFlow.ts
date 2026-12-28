import type { BigSpan, FlowMinute } from "@pewterdesk/ui";
import { MINUTE_MS } from "@pewterdesk/ui";
import type { TradeDay } from "../api/venueClient";
import { type BigSource, DAY_MS, fromSource } from "./bigHistory";

// A bar replay's order flow: which day's trades it needs, and those trades
// in the chart's market's own units. No requests: those are
// `hooks/useReplayFlow.ts`.

/** Trades asked for at a time on a day with no file: the half hour on screen, and the one before. */
export const SLOT_MS = 30 * MINUTE_MS;

/** The UTC day the moment `time` (ms) ends, as `YYYY-MM-DD`: midnight ends the day before. */
export const replayDate = (time: number) => new Date(time - 1).toISOString().slice(0, 10);

/** The start of the half hour `time` (ms) is in. */
export const replaySlot = (time: number) => Math.floor((time - 1) / SLOT_MS) * SLOT_MS;

/** Another venue's minutes in the chart's market's units and prices. */
export function minutesFrom(
  minutes: readonly FlowMinute[],
  source: BigSource,
  label: string,
): FlowMinute[] {
  if (!source.elsewhere) return [...minutes];
  return minutes.map((m) => ({
    ...m,
    prices: m.prices.map((p) => p / source.units),
    buys: m.buys.map((v) => v * source.units),
    sells: m.sells.map((v) => v * source.units),
    big: m.big && [...fromSource(m.big, source, label)],
  }));
}

/** A day's file as minutes, every one of the day: one that isn't in it had no trades. */
export function dayMinutes(date: string, day: Pick<TradeDay, "minutes">): FlowMinute[] {
  const start = Date.parse(date);
  const by = new Map(day.minutes.map((m) => [m.start, m]));
  const out: FlowMinute[] = [];
  for (let at = start; at < start + DAY_MS; at += MINUTE_MS) {
    const m = by.get(at);
    out.push(
      m ? { ...m, complete: true } : { start: at, prices: [], buys: [], sells: [], complete: true },
    );
  }
  return out;
}

/** What's recorded with a replay's minutes in place of its own where both have one, oldest first. */
export function withReplay(
  recorded: readonly FlowMinute[],
  replayed: readonly FlowMinute[] | undefined,
): readonly FlowMinute[] {
  if (!replayed || replayed.length === 0) return recorded;
  const have = new Set(replayed.map((m) => m.start));
  return [...replayed, ...recorded.filter((m) => !have.has(m.start))].sort(
    (a, b) => a.start - b.start,
  );
}

const dayOf = (span: BigSpan) =>
  span.orders[0] && new Date(span.orders[0].time).toISOString().slice(0, 10);

/** The past days' big trades with a replay's own days added, none twice. */
export function spansWith(
  past: readonly BigSpan[] | undefined,
  replayed: readonly BigSpan[] | undefined,
): readonly BigSpan[] | undefined {
  if (!replayed || replayed.length === 0) return past;
  const have = new Set(replayed.map(dayOf));
  return [...replayed, ...(past ?? []).filter((s) => !have.has(dayOf(s)))];
}
