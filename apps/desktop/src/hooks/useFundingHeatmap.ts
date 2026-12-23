import type { VenueId } from "@pewterdesk/core";
import type { HeatmapRow, ScreenerRow } from "@pewterdesk/ui";
import { useEffect, useMemo, useRef, useState } from "react";
import { venueClient } from "../api/venueClient";

const HOURS = 12;
const HOUR_MS = 3_600_000;
/** Markets in the heatmap. */
const ROWS = 9;
/** Only markets this high in 24h volume qualify, so thin markets don't crowd it. */
const LIQUID = 60;
/** Funding history changes hourly; refresh well within that. */
const REFRESH_MS = 10 * 60_000;

/**
 * The last 12 hours of funding for the markets with the most extreme funding
 * right now (among the liquid ones), as hourly heatmap rows.
 */
export function useFundingHeatmap(
  venue: VenueId,
  rows: readonly ScreenerRow[],
  enabled: boolean,
): { rows: HeatmapRow[]; start?: number; loading: boolean } {
  // Which markets: recomputed only when the ranking itself changes.
  const picks = useMemo(() => {
    const liquid = [...rows].sort((a, b) => b.volume - a.volume).slice(0, LIQUID);
    return liquid
      .sort((a, b) => Math.abs(b.fundingApr) - Math.abs(a.fundingApr))
      .slice(0, ROWS)
      .map((r) => ({
        id: r.market.id,
        label: r.market.base,
        hours: Math.max(1, Math.round((r.fundingIntervalSecs ?? 3600) / 3600)),
        current: r.funding,
      }));
  }, [rows]);
  // The live rate only moves the newest cells; it needn't refetch history.
  const key = picks.map((p) => p.id).join(",");
  const currentRef = useRef(picks);
  currentRef.current = picks;

  const [heat, setHeat] = useState<{ rows: HeatmapRow[]; start?: number }>({ rows: [] });
  const [loading, setLoading] = useState(false);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` stands for `picks`
  useEffect(() => {
    if (!enabled || picks.length === 0) return;
    let current = true;
    const load = async () => {
      setLoading(true);
      const now = Date.now();
      const thisHour = Math.floor(now / HOUR_MS) * HOUR_MS;
      const start = thisHour - (HOURS - 1) * HOUR_MS;
      const results = await Promise.all(
        picks.map(async (p) => {
          try {
            const rates = await venueClient.fundingHistory(venue, p.id, start - p.hours * HOUR_MS);
            const live = currentRef.current.find((c) => c.id === p.id)?.current ?? p.current;
            return { label: p.label, rates: hourlyCells(rates, p.hours, start, now, live) };
          } catch {
            return { label: p.label, rates: Array.from({ length: HOURS }, () => undefined) };
          }
        }),
      );
      if (current) {
        setHeat({ rows: results, start });
        setLoading(false);
      }
    };
    void load();
    const id = setInterval(load, REFRESH_MS);
    return () => {
      current = false;
      clearInterval(id);
    };
  }, [venue, key, enabled]);

  return { ...heat, loading };
}

/**
 * One cell per hour, oldest first, each the hourly share of the funding that
 * covered it: a payment (landing just after the hour) is spread over the
 * interval it settles, so venues paying every 8 hours fill every hour as
 * Hyperliquid's do. Hours after the last payment are the interval still
 * running, at the venue's current rate.
 */
export function hourlyCells(
  payments: readonly { time: number; rate: string }[],
  intervalHours: number,
  start: number,
  now: number,
  currentRate?: number,
): (number | undefined)[] {
  const cells: (number | undefined)[] = Array.from({ length: HOURS }, () => undefined);
  const fill = (from: number, to: number, perHour: number) => {
    for (let t = from; t < to; t += HOUR_MS) {
      const i = Math.floor((t - start) / HOUR_MS);
      if (i >= 0 && i < HOURS) cells[i] = perHour;
    }
  };
  let lastEnd: number | undefined;
  for (const p of [...payments].sort((a, b) => a.time - b.time)) {
    const end = Math.round(p.time / HOUR_MS) * HOUR_MS;
    fill(end - intervalHours * HOUR_MS, end, Number(p.rate) / intervalHours);
    lastEnd = end;
  }
  if (lastEnd !== undefined && currentRate !== undefined && Number.isFinite(currentRate)) {
    fill(lastEnd, now, currentRate / intervalHours);
  }
  return cells;
}
