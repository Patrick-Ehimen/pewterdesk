import type { Trade } from "@pewterdesk/core";
import type { BookSample } from "@pewterdesk/ui";
import { describe, expect, it } from "vitest";
import {
  BACKFILL_WINDOW_MS,
  BOOK_KEEP_MS,
  fetchMinutes,
  missingWindows,
  RECORD_KEEP_MS,
  TRADE_PAGE,
  thinSamples,
} from "./flowRecord";

const MIN = 60_000;
const sample = (time: number): BookSample => ({
  time,
  prices: new Float32Array(),
  sizes: new Float32Array(),
  bid: 1,
  ask: 2,
});
const trade = (id: number, time: number, side: "buy" | "sell" = "buy"): Trade => ({
  market: "BTCUSDT",
  id: String(id),
  side,
  price: "100",
  size: "1",
  time,
});

describe("thinSamples", () => {
  it("keeps the last hour whole, one per 10 seconds to six hours, one a minute before", () => {
    const now = 30 * 24 * 60 * MIN;
    const samples = [];
    for (let t = now - 7 * 60 * MIN; t <= now; t += 1000) samples.push(sample(t));
    const kept = thinSamples(samples, now);
    expect(kept.filter((s) => s.time >= now - 60 * MIN)).toHaveLength(3601);
    expect(
      kept.filter((s) => s.time < now - 60 * MIN && s.time >= now - RECORD_KEEP_MS),
    ).toHaveLength(5 * 360);
    expect(kept.filter((s) => s.time < now - RECORD_KEEP_MS)).toHaveLength(60);
    // Thinned again later, it stays as it is.
    expect(thinSamples(kept, now)).toHaveLength(kept.length);
    const week = [now - BOOK_KEEP_MS - 1, now - BOOK_KEEP_MS].map(sample);
    expect(thinSamples(week, now)).toHaveLength(1);
  });
});

describe("missingWindows", () => {
  it("lists the minutes not recorded whole, newest first, in short windows", () => {
    const now = 100 * MIN + 30_000;
    // Recorded: minutes 95 to 98. Missing: 99 (just over) and 80 to 94.
    const complete = new Set([95, 96, 97, 98].map((m) => m * MIN));
    const windows = missingWindows(complete, 80 * MIN, now);
    expect(windows[0]).toEqual([99 * MIN, 100 * MIN]);
    expect(windows.slice(1)).toEqual([
      [90 * MIN, 95 * MIN],
      [85 * MIN, 90 * MIN],
      [80 * MIN, 85 * MIN],
    ]);
    for (const [a, b] of windows) expect(b - a).toBeLessThanOrEqual(BACKFILL_WINDOW_MS);
  });
});

describe("fetchMinutes", () => {
  it("pages through a busy window, drops repeats and makes whole minutes", async () => {
    // 1,500 trades in the first minute, one in the second.
    const all = Array.from({ length: 1500 }, (_, i) => trade(i, Math.floor(i * 30)));
    all.push(trade(9999, MIN + 5, "sell"));
    const asked: number[] = [];
    const page = async (start: number, end: number) => {
      asked.push(start);
      return all.filter((t) => t.time >= start && t.time <= end).slice(0, TRADE_PAGE);
    };
    const budget = { pages: 10 };
    const minutes = await fetchMinutes(page, 0, 2 * MIN, budget);
    expect(asked.length).toBe(2);
    expect(minutes?.map((m) => m.start)).toEqual([0, MIN]);
    expect(minutes?.[0]?.buys).toEqual([1500]);
    expect(minutes?.[1]?.sells).toEqual([1]);
    expect(minutes?.every((m) => m.complete)).toBe(true);
  });

  it("gives nothing when the pages run out before the window is read", async () => {
    const full = Array.from({ length: TRADE_PAGE }, (_, i) => trade(i, i));
    const page = async () => full;
    expect(await fetchMinutes(page, 0, MIN, { pages: 1 })).toBeUndefined();
  });
});
