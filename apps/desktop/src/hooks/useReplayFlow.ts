import type { Market, VenueId } from "@pewterdesk/core";
import type { BigSpan, FlowMinute, ReplayProgress, ReplayTrades } from "@pewterdesk/ui";
import { useCallback, useEffect, useMemo, useReducer, useState } from "react";
import { hasBackend, isWeb } from "../api/shell";
import { archiveClient, venueClient } from "../api/venueClient";
import {
  type BigSource,
  bigSources,
  FREE_BYTES,
  fromSource,
  needsBinance,
} from "../lib/bigHistory";
import { binanceMarkets } from "../lib/binanceMarkets";
import { showsDemoData } from "../lib/demoData";
import { BACKFILL_PAGES, fetchMinutes } from "../lib/flowRecord";
import { dayMinutes, minutesFrom, replayDate, replaySlot, SLOT_MS } from "../lib/replayFlow";
import { VENUES } from "../lib/venues";
import { pageTurn } from "./useFlowRecorder";

// The trades behind a bar replay's footprint, delta and order flow tools:
// the replayed day's, out of the venue's own daily file (`trade_archive.rs`),
// or, on a day with no file yet, the half hours around the moment on screen.
// A venue with neither is read from Binance's market for the same coin, and
// says so. A file up to `FREE_BYTES` loads by itself; a larger one waits for
// the trader. Public market data only, and kept in memory only.

interface Loaded {
  state: ReplayTrades["state"];
  bytes?: number;
  minutes: FlowMinute[];
  spans: BigSpan[];
}

/** Days and half hours held, over every chart: a day of Bitcoin is large. */
const KEPT = 6;
const held = new Map<string, Loaded>();
const listeners = new Set<() => void>();

function put(key: string, loaded: Loaded) {
  held.delete(key);
  held.set(key, loaded);
  for (const old of [...held.keys()].slice(0, Math.max(0, held.size - KEPT))) held.delete(old);
  for (const l of listeners) l();
}

const EMPTY = { minutes: [], spans: [] };

/** Reads a day's file; false if there isn't one. */
async function loadDay(key: string, source: BigSource, date: string, allowed: number) {
  const label = VENUES.binance.label;
  put(key, { state: "loading", ...EMPTY });
  const { published, bytes } = await archiveClient.day(source.venue, source.market, date, 0);
  if (!published) return false;
  if (bytes > allowed) {
    put(key, { state: "waiting", bytes, ...EMPTY });
    return true;
  }
  put(key, { state: "loading", bytes, ...EMPTY });
  const day = await archiveClient.day(source.venue, source.market, date, bytes, true);
  const orders = day.orders.map(({ time, buy, price, size }) => ({
    time,
    side: buy ? ("buy" as const) : ("sell" as const),
    price,
    size,
  }));
  put(key, {
    state: "ready",
    bytes,
    minutes: minutesFrom(dayMinutes(date, day), source, label),
    spans: [{ orders: fromSource(orders, source, label), minutes: 1440 }],
  });
  return true;
}

/** Reads one half hour's trades a page at a time. */
async function loadSlot(key: string, source: BigSource, slot: number) {
  put(key, { state: "loading", ...EMPTY });
  const got = await fetchMinutes(
    async (from, to) => {
      await pageTurn();
      return venueClient.tradesBetween(source.venue, source.market, from, to);
    },
    slot,
    Math.min(slot + SLOT_MS, Math.floor(Date.now() / 60_000) * 60_000),
    { pages: BACKFILL_PAGES },
  );
  put(
    key,
    got
      ? { state: "ready", minutes: minutesFrom(got, source, VENUES.binance.label), spans: [] }
      : { state: "none", ...EMPTY },
  );
}

/** Days known to have no file yet, and until when that's believed. */
const unpublished = new Map<string, number>();
const LOOK_AGAIN_MS = 10 * 60_000;

export interface ReplayFlow {
  /** For the chart's `onReplay`. */
  onReplay: (progress: ReplayProgress | undefined) => void;
  /** The replayed day's trades; none outside a replay. */
  minutes?: readonly FlowMinute[];
  /** Its largest orders, for big trades. */
  spans?: readonly BigSpan[];
  status?: ReplayTrades;
}

/** The trades of the day a replay is on, while `on` (something draws them). */
export function useReplayFlow(venue: VenueId, market: Market | undefined, on: boolean): ReplayFlow {
  /** The half hour on screen: the hook only moves with it, not with each candle. */
  const [slot, setSlot] = useState<number>();
  const onReplay = useCallback(
    (p: ReplayProgress | undefined) => setSlot(p && replaySlot(p.time * 1000)),
    [],
  );
  const [changes, changed] = useReducer((n: number) => n + 1, 0);
  const [sources, setSources] = useState<ReturnType<typeof bigSources>>();
  const demo = showsDemoData(venue) || showsDemoData("binance");
  const possible = hasBackend() && !isWeb() && !demo;
  const id = market?.id;
  const base = market?.base;
  const active = on && slot !== undefined && id !== undefined;

  useEffect(() => {
    setSources(undefined);
    if (!active || !possible || !id || !base) return;
    let gone = false;
    const find = needsBinance(venue) ? binanceMarkets().catch(() => []) : Promise.resolve([]);
    void find.then((list) => {
      if (!gone) setSources(bigSources(venue, { id, base }, list));
    });
    return () => {
      gone = true;
    };
  }, [active, possible, venue, id, base]);

  useEffect(() => {
    if (!active) return;
    listeners.add(changed);
    return () => {
      listeners.delete(changed);
    };
  }, [active]);

  const date = slot === undefined ? undefined : replayDate(slot + SLOT_MS);
  const dayKey =
    sources?.files && date ? `${sources.files.venue}:${sources.files.market}:${date}` : undefined;
  const slotKeys = useMemo(
    () =>
      sources?.pages && slot !== undefined
        ? [slot, slot - SLOT_MS].map((s) => ({
            slot: s,
            key: `${sources.pages?.venue}:${sources.pages?.market}@${s}`,
          }))
        : [],
    [sources, slot],
  );

  /** Loads what's on screen; `allowed` is the largest file taken without asking. */
  const load = useCallback(
    async (allowed: number) => {
      if (!sources || !date) return;
      const { files, pages } = sources;
      if (files && dayKey && (unpublished.get(dayKey) ?? 0) < Date.now()) {
        try {
          if (await loadDay(dayKey, files, date, allowed)) return;
          unpublished.set(dayKey, Date.now() + LOOK_AGAIN_MS);
          held.delete(dayKey);
        } catch {
          put(dayKey, { state: "failed", ...EMPTY });
          return;
        }
      }
      if (!pages) return;
      for (const { slot: s, key } of slotKeys) {
        if (held.has(key)) continue;
        try {
          await loadSlot(key, pages, s);
        } catch {
          put(key, { state: "failed", ...EMPTY });
        }
      }
    },
    [sources, date, dayKey, slotKeys],
  );

  useEffect(() => {
    if (!active || !sources) return;
    if (dayKey && held.has(dayKey)) return;
    // A moment on: a replay played fast goes by days nobody looks at.
    const wait = setTimeout(() => void load(FREE_BYTES), 400);
    return () => clearTimeout(wait);
  }, [active, sources, dayKey, load]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `changes` counts what's been loaded since
  return useMemo(() => {
    if (!active) return { onReplay };
    if (!possible) return { onReplay, status: { state: "none" } };
    if (!sources) return { onReplay, status: { state: "loading" } };
    if (!sources.files && !sources.pages) return { onReplay, status: { state: "none" } };
    const day = dayKey ? held.get(dayKey) : undefined;
    const found = day
      ? [day]
      : slotKeys.flatMap(({ key }) => {
          const s = held.get(key);
          return s ? [s] : [];
        });
    const first = found[0];
    const from = day ? sources.files : sources.pages;
    return {
      onReplay,
      minutes: found.flatMap((f) => f.minutes).sort((a, b) => a.start - b.start),
      spans: found.flatMap((f) => f.spans),
      status: {
        state: first?.state ?? "loading",
        bytes: first?.bytes,
        venue: from?.elsewhere ? VENUES.binance.label : undefined,
        onLoad: () => {
          if (!day) for (const { key } of slotKeys) held.delete(key);
          void load(day?.state === "waiting" ? Number.MAX_SAFE_INTEGER : FREE_BYTES);
        },
      },
    };
  }, [active, possible, sources, dayKey, slotKeys, load, onReplay, changes]);
}
