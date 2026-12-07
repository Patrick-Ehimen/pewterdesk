import type { AllBotsLimits, Asked, BotSpec, BotView, RunResult } from "@pewterdesk/core";
import { type MessageKey, t } from "@pewterdesk/ui";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useEffect, useState } from "react";
import { asVenueError, describeVenueError } from "../api/venueClient";

// The Bots page on the engine (`crates/strategy`, the bot host in
// `crates/engine/src/bot/`): a backtest on the venue's own candles, run in
// Rust, and bots that paper trade and go live there - every live order
// through the trading gate. Without the app's Rust side (`make dev-ui`), runs
// are the page's own simulations on sample candles, as before.

/** Whether the engine is here to run backtests and bots. */
export const engineHere = () => isTauri();

async function call<T>(command: string, args: Record<string, unknown> = {}): Promise<T> {
  try {
    return await invoke<T>(command, args);
  } catch (e) {
    throw new Error(describeVenueError(asVenueError(e)));
  }
}

// ---- Bots ----

/** The engine's codes for why a bot stopped; anything else is its own words. */
const REASONS = [
  "dailyLoss",
  "maxPosition",
  "ordersPerMinute",
  "stopOut",
  "appClosed",
  "drift",
  "allBotsLoss",
  "allBotsExposure",
];

/** Why a bot stopped, in words. */
export const botReason = (reason: string | undefined) =>
  !reason ? "" : REASONS.includes(reason) ? t(`bots.reason.${reason}` as MessageKey) : reason;

export const botEngine = {
  list: () => call<BotView[]>("bots"),
  create: (spec: BotSpec) => call<BotView>("bot_create", { spec }),
  start: (id: string) => call<BotView>("bot_start", { id }),
  goLive: (id: string) => call<BotView>("bot_go_live", { id }),
  pause: (id: string) => call<void>("bot_pause", { id }),
  resume: (id: string) => call<void>("bot_resume", { id }),
  stop: (id: string, flatten: boolean) => call<void>("bot_stop", { id, flatten }),
  remove: (id: string) => call<void>("bot_delete", { id }),
  /** What a bot has asked for, oldest first, as its log has it. */
  asked: (id: string) => call<Asked[]>("bot_asked", { id }),
  /** A backtest of a bot's strategy on its market's candles from `since`. */
  backtest: (spec: BotSpec, since: number, holdOutDays = 0) =>
    call<RunResult>("bot_backtest", { spec, since, holdOutDays }),
  /** The limits across every bot. */
  limits: () => call<AllBotsLimits>("bot_limits"),
  setLimits: (limits: AllBotsLimits) => call<AllBotsLimits>("set_bot_limits", { limits }),
};

/** The engine's bots, kept up to date by its `bot` events. */
export function useEngineBots(): { bots: BotView[]; error?: string; refresh: () => void } {
  const [bots, setBots] = useState<BotView[]>([]);
  const [error, setError] = useState<string>();
  const [tick, setTick] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `tick` asks again
  useEffect(() => {
    if (!engineHere()) return;
    let live = true;
    botEngine.list().then(
      (list) => live && setBots(list),
      (e: Error) => live && setError(e.message),
    );
    const off = listen<BotView>("bot", (event) => {
      if (!live) return;
      setBots((now) => {
        const next = now.filter((b) => b.id !== event.payload.id);
        return [...next, event.payload].sort((a, b) => a.createdAt - b.createdAt);
      });
    });
    return () => {
      live = false;
      void off.then((stop) => stop());
    };
  }, [tick]);
  return { bots, error, refresh: () => setTick((n) => n + 1) };
}
