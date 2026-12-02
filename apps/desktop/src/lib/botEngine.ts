import type { BotSpec, BotView } from "@pewterdesk/core";
import { type MessageKey, t } from "@pewterdesk/ui";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useEffect, useState } from "react";
import { asVenueError, describeVenueError } from "../api/venueClient";
import { type Bot, PAPER_DAYS } from "./bots";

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

const DAY = 86_400_000;

/** The engine's codes for why a bot stopped; anything else is its own words. */
const REASONS = ["dailyLoss", "maxPosition", "ordersPerMinute", "stopOut", "appClosed"];

/** Why a bot stopped, in words. */
export const botReason = (reason: string | undefined) =>
  !reason ? "" : REASONS.includes(reason) ? t(`bots.reason.${reason}` as MessageKey) : reason;

/** The engine's bot as the page's card shows it. */
export function cardOf(view: BotView, base: string, runs: Record<string, number>): Bot {
  const kind: Bot["kind"] =
    view.spec.strategy.template === "ema" ? "trend" : view.spec.strategy.template;
  const since = view.mode === "live" ? view.liveSince : view.paperSince;
  const days = since ? Math.max(0, Math.floor((Date.now() - since) / DAY)) : 0;
  const state: Bot["state"] =
    view.status === "running"
      ? "running"
      : view.status === "paused"
        ? "paused"
        : view.status === "limit"
          ? "limit"
          : "stopped";
  const eventKind =
    view.status === "paused" ? "paused" : view.status === "running" ? "started" : "stopped";
  return {
    id: view.id,
    kind,
    ...(view.spec.name && { name: view.spec.name }),
    venue: view.spec.venue,
    market: view.spec.market,
    mode: view.mode,
    state,
    pnlToday: view.pnlToday,
    sinceStart: view.pnlTotal,
    days,
    ...(view.mode === "paper" && view.paperSince && { paperDay: Math.min(PAPER_DAYS, days + 1) }),
    ...(view.position !== 0 && {
      position: {
        side: view.position > 0 ? "long" : "short",
        size: Math.abs(view.position),
        base,
        entry: view.entry,
      },
    }),
    event: view.reason
      ? {
          time: since ?? view.createdAt,
          kind: "halted",
          values: { reason: botReason(view.reason) },
        }
      : { time: since ?? view.createdAt, kind: eventKind },
    ...(runs[view.id] !== undefined && { run: runs[view.id] }),
  } as Bot;
}

export const botEngine = {
  list: () => call<BotView[]>("bots"),
  create: (spec: BotSpec) => call<BotView>("bot_create", { spec }),
  start: (id: string) => call<BotView>("bot_start", { id }),
  goLive: (id: string) => call<BotView>("bot_go_live", { id }),
  pause: (id: string) => call<void>("bot_pause", { id }),
  resume: (id: string) => call<void>("bot_resume", { id }),
  stop: (id: string, flatten: boolean) => call<void>("bot_stop", { id, flatten }),
  remove: (id: string) => call<void>("bot_delete", { id }),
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
