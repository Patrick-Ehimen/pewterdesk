import type { BotView } from "@pewterdesk/core";
import { describe, expect, it } from "vitest";
import { PAPER_DAYS, paperRun, paperTime } from "../src/lib/bots";

const DAY = 86_400_000;

type Run = Pick<BotView, "mode" | "status" | "paperMs" | "runningSince" | "paperSince">;
const bot = (over: Partial<Run>): Run => ({
  mode: "paper",
  status: "stopped",
  paperMs: 0,
  paperSince: 0,
  ...over,
});

describe("paperRun", () => {
  it("counts only the time it ran, not the calendar", () => {
    // Began 48 days ago, ran 2 of them, paused since.
    const paused = bot({ status: "paused", paperMs: 2 * DAY });
    expect(paperTime(paused, 48 * DAY)).toBe(2 * DAY);
    expect(paperRun(paused, 48 * DAY)).toMatchObject({ day: 3, ready: false, left: 5 });
  });

  it("adds the stretch it's running now", () => {
    const running = bot({ status: "running", paperMs: 3 * DAY, runningSince: 10 * DAY });
    expect(paperTime(running, 12 * DAY)).toBe(5 * DAY);
    expect(paperRun(running, 13.5 * DAY).ready).toBe(false);
    expect(paperRun(running, 14 * DAY).ready).toBe(true);
  });

  it("goes live only after a full run, as the engine does", () => {
    const almost = bot({ paperMs: 6.5 * DAY });
    expect(paperRun(almost, 0)).toMatchObject({ day: PAPER_DAYS, ready: false, left: 1 });
    expect(paperRun(bot({ paperMs: PAPER_DAYS * DAY }), 0).ready).toBe(true);
  });

  it("hasn't begun before its first start", () => {
    expect(paperRun(bot({ paperSince: undefined }), DAY)).toEqual({
      day: 0,
      ready: false,
      left: PAPER_DAYS,
      share: 0,
    });
  });
});
