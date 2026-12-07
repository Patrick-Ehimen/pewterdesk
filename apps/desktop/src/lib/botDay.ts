import type { BotView } from "@pewterdesk/core";
import { t } from "@pewterdesk/ui";

/**
 * The bots' day in a line, said once a day: each bot's figures kept on this
 * machine as the day goes (`pd.bots.day`), and the first time the app sees
 * the next UTC day it says how the last one went - live and paper apart,
 * and the trades made. Plain bookkeeping; it places nothing.
 */

const KEY = "pd.bots.day";
const DAY = 86_400_000;
export const utcDay = (ms: number) => Math.floor(ms / DAY);

export interface DayView {
  id: string;
  mode: "paper" | "live";
  pnlToday: number;
  trades: number;
}

interface Kept {
  day: number;
  views: (DayView & { tradesAtStart: number })[];
  said?: boolean;
}

export const viewOf = (v: BotView): DayView => ({
  id: v.id,
  mode: v.mode,
  pnlToday: v.pnlToday,
  trades: v.trades,
});

function read(): Kept | undefined {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "null") as Kept | null;
    return raw && typeof raw.day === "number" && Array.isArray(raw.views) ? raw : undefined;
  } catch {
    return undefined;
  }
}

function write(kept: Kept) {
  try {
    localStorage.setItem(KEY, JSON.stringify(kept));
  } catch {
    // Storage off: no summary this time.
  }
}

/**
 * Keeps today's figures for these bots, the others as they were. A new day
 * starts a new record: the last one stays to be said (`sayYesterday`) first.
 */
export function recordDay(views: readonly DayView[], now: number) {
  const today = utcDay(now);
  const kept = read();
  if (kept && kept.day < today && !kept.said && kept.views.length) return;
  const same = kept?.day === today ? kept : undefined;
  const byId = new Map((same?.views ?? []).map((v) => [v.id, v]));
  for (const v of views) {
    const was = byId.get(v.id);
    byId.set(v.id, { ...v, tradesAtStart: was?.tradesAtStart ?? v.trades });
  }
  write({ day: today, views: [...byId.values()], said: same?.said });
}

const money = (v: number) =>
  `${v >= 0 ? "+" : "−"}$${Math.abs(v).toLocaleString("en-US", { maximumFractionDigits: 2 })}`;

/** If the kept day is over and hasn't been said: what to say, marked said. */
export function sayYesterday(
  now: number,
): { title: string; body: string; tone: "neutral" | "warn" } | undefined {
  const kept = read();
  if (!kept || kept.said || kept.day >= utcDay(now)) return undefined;
  write({ day: utcDay(now), views: [], said: false });
  if (kept.views.length === 0) return undefined;
  const of = (mode: DayView["mode"]) => kept.views.filter((v) => v.mode === mode);
  const pnl = (vs: readonly DayView[]) => vs.reduce((a, v) => a + v.pnlToday, 0);
  const trades = kept.views.reduce((a, v) => a + Math.max(0, v.trades - v.tradesAtStart), 0);
  const live = of("live");
  const paper = of("paper");
  const body = [
    live.length ? t("bots.day.live", { pnl: money(pnl(live)), n: live.length }) : "",
    paper.length ? t("bots.day.paper", { pnl: money(pnl(paper)), n: paper.length }) : "",
    t("bots.day.trades", { n: trades }),
  ]
    .filter(Boolean)
    .join(" · ");
  return { title: t("bots.day.title"), body, tone: pnl(live) < 0 ? "warn" : "neutral" };
}
