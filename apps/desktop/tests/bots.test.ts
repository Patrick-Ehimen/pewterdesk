import { describe, expect, it } from "vitest";
import { type Bot, botActions, PAPER_DAYS } from "../src/lib/bots";

const bot = (over: Partial<Bot>): Bot => ({
  id: "b",
  kind: "trend",
  venue: "hyperliquid",
  market: "HYPE",
  mode: "paper",
  state: "running",
  sinceStart: 0,
  days: 1,
  ...over,
});

describe("botActions", () => {
  it("goes live only after a full run of paper trading", () => {
    expect(botActions(bot({ paperDay: PAPER_DAYS - 1 })).goLive).toBe(false);
    expect(botActions(bot({ paperDay: PAPER_DAYS })).goLive).toBe(true);
    expect(botActions(bot({ mode: "backtest", paperDay: PAPER_DAYS })).goLive).toBe(false);
  });

  it("starts paper trading from a backtest only", () => {
    expect(botActions(bot({ mode: "backtest", state: "stopped" })).startPaper).toBe(true);
    expect(botActions(bot({ mode: "backtest", state: "stopped" })).start).toBe(false);
    expect(botActions(bot({ mode: "live" })).startPaper).toBe(false);
  });

  it("flattens only a bot that holds a position", () => {
    expect(botActions(bot({})).flatten).toBe(false);
    const position = { side: "long" as const, size: 1, base: "HYPE", entry: 30 };
    expect(botActions(bot({ position })).flatten).toBe(true);
    expect(botActions(bot({ position, state: "stopped" })).flatten).toBe(false);
  });
});
