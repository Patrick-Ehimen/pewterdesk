import type { BotView } from "@pewterdesk/core";

// Bots, as the Bots tab of Backtest & Bots shows them (`components/backtest/BotsView.tsx`):
// the engine's own (`crates/engine/src/bot/`), each made from a backtested
// strategy. A bot paper trades first, for `PAPER_DAYS`, and only then may go
// live, where every order goes through the same trading gate as the ticket's.

/** Paper trading lasts this long before a bot can go live: the engine's `PAPER_DAYS`. */
export const PAPER_DAYS = 7;

const DAY = 86_400_000;

/**
 * How long a bot has run on paper by `now`, ms: what the engine has counted
 * (`paperMs`), and the stretch it's running now. Paused or stopped time
 * doesn't count. As the engine's `BotView::paper_time`.
 */
export function paperTime(
  view: Pick<BotView, "mode" | "status" | "paperMs" | "runningSince">,
  now: number,
): number {
  const open =
    view.mode === "paper" && view.status === "running" && view.runningSince !== undefined
      ? Math.max(0, now - view.runningSince)
      : 0;
  return view.paperMs + open;
}

/**
 * How far into its paper run a bot is: the day of running it's on (1 to
 * `PAPER_DAYS`), whether it may go live - as the engine's `ready_for_live`,
 * a full `PAPER_DAYS` of running - and the whole days of running left.
 */
export function paperRun(
  view: Pick<BotView, "mode" | "status" | "paperMs" | "runningSince" | "paperSince">,
  now: number,
) {
  if (view.paperSince === undefined) return { day: 0, ready: false, left: PAPER_DAYS, share: 0 };
  const done = paperTime(view, now) / DAY;
  return {
    day: Math.min(PAPER_DAYS, Math.floor(done) + 1),
    ready: done >= PAPER_DAYS,
    left: Math.max(0, Math.ceil(PAPER_DAYS - done)),
    share: Math.min(1, done / PAPER_DAYS),
  };
}
