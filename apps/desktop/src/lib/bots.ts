import type { VenueId } from "@pewterdesk/core";

// The Bots page's preview (after the Bots mockups in `design/`): what a bot
// is, and how it moves from a backtest to paper trading to live. It starts
// empty; bots come from the user's own backtests. Nothing here runs: the engine that will is planned
// in Rust (`docs/bots/`), and every order a bot asks for will go through the
// same trading gate as the ticket's. Kept in this browser's storage.

export type BotKind = "grid" | "dca" | "trend" | "custom" | "graph";
/**
 * Where a bot is in its life: a backtest first, then paper trading (orders
 * simulated against live prices) for `PAPER_DAYS`, and only then live.
 */
export type BotMode = "backtest" | "paper" | "live";
export type BotState = "running" | "paused" | "stopped" | "limit";

/** Paper trading lasts this long before a bot can go live. */
export const PAPER_DAYS = 7;

export interface BotPosition {
  side: "long" | "short";
  size: number;
  base: string;
  entry: number;
}

/** What a bot last did, said in the page's language from a message and its values. */
export interface BotEvent {
  /** Unix ms. */
  time: number;
  /** `halted`: stopped by the engine, with its reason (`values.reason`). */
  kind: "bought" | "paused" | "stoppedByLimit" | "backtestDone" | "started" | "stopped" | "halted";
  values?: Record<string, string>;
}

/** The limit nearest to stopping the bot, and how close it is. */
export interface BotLimit {
  kind: "position" | "lossToday";
  used: number;
  max: number;
  unit: string;
}

export interface Bot {
  id: string;
  kind: BotKind;
  /** The name it was given, if any; otherwise it goes by its kind. */
  name?: string;
  venue: VenueId;
  market: string;
  mode: BotMode;
  state: BotState;
  /** Undefined for a backtest. */
  pnlToday?: number;
  /** P&L since it started, or the backtest's result for a backtest. */
  sinceStart: number;
  /** Days it has run (or the backtest's span). */
  days: number;
  /** For a paper bot: which of its `PAPER_DAYS` it's on. */
  paperDay?: number;
  position?: BotPosition;
  event?: BotEvent;
  limit?: BotLimit;
  /** The backtest run behind it. */
  run?: number;
}

/** Which of the card's buttons apply in a state. */
export function botActions(bot: Bot) {
  const live = bot.state === "running";
  return {
    start: bot.mode !== "backtest" && (bot.state === "paused" || bot.state === "stopped"),
    pause: live,
    stop: live || bot.state === "paused",
    flatten: bot.position !== undefined && (live || bot.state === "paused"),
    startPaper: bot.mode === "backtest",
    /** Live only after a full run of paper trading. */
    goLive: bot.mode === "paper" && (bot.paperDay ?? 0) >= PAPER_DAYS,
  };
}
