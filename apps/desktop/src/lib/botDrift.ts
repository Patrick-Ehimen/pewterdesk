import type { Asked } from "@pewterdesk/core";

/**
 * A bot against its backtest: what it asked for, candle by candle, set
 * beside what the same strategy asked for in a backtest over the same
 * candles. Paper trading uses the backtest's own fill model, so a bot that
 * ran every candle asks the same; where they differ, it was paused, down,
 * or (live) its fills went otherwise. Plain arithmetic; nothing here reads
 * or sends anything.
 */

/** What an ask is, for matching: its candle, kind and side. */
export function askKey(a: Asked): string {
  const i = a.intent as { kind: string; side?: string };
  return `${a.time}:${i.kind}:${i.side ?? ""}`;
}

export interface DriftRow {
  ask: Asked;
  /** In both, the bot's only, or the backtest's only. */
  where: "both" | "bot" | "backtest";
}

export interface Drift {
  matched: number;
  /** The backtest asked, the bot didn't. */
  missed: number;
  /** The bot asked, the backtest didn't. */
  extra: number;
  /** Matched over all asks either made: 1 is the same. Undefined with none. */
  agreement?: number;
  /** Every ask, newest first. */
  rows: DriftRow[];
}

/** The bot's asks against the backtest's, over the candles from `from` to `to` (open times). */
export function drift(
  bot: readonly Asked[],
  backtest: readonly Asked[],
  from: number,
  to: number,
): Drift {
  const inside = (a: Asked) => a.time >= from && a.time <= to;
  const mine = bot.filter(inside);
  const theirs = backtest.filter(inside);
  const count = (list: readonly Asked[]) => {
    const m = new Map<string, number>();
    for (const a of list) m.set(askKey(a), (m.get(askKey(a)) ?? 0) + 1);
    return m;
  };
  const left = count(theirs);
  const rows: DriftRow[] = [];
  let matched = 0;
  for (const a of mine) {
    const k = askKey(a);
    const n = left.get(k) ?? 0;
    if (n > 0) {
      left.set(k, n - 1);
      matched++;
      rows.push({ ask: a, where: "both" });
    } else {
      rows.push({ ask: a, where: "bot" });
    }
  }
  const used = new Map<string, number>();
  for (const a of theirs) {
    const k = askKey(a);
    const remaining = left.get(k) ?? 0;
    const seen = used.get(k) ?? 0;
    // The first ones of a key were matched; the rest are the backtest's alone.
    const matchedOfKey = (count(theirs).get(k) ?? 0) - remaining;
    if (seen >= matchedOfKey) rows.push({ ask: a, where: "backtest" });
    used.set(k, seen + 1);
  }
  const missed = rows.filter((r) => r.where === "backtest").length;
  const extra = rows.filter((r) => r.where === "bot").length;
  const all = matched + missed + extra;
  rows.sort((a, b) => b.ask.time - a.ask.time);
  return { matched, missed, extra, agreement: all ? matched / all : undefined, rows };
}
