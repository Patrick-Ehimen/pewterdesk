import { describe, expect, it } from "vitest";
import {
  candleCount,
  candleSpan,
  dayInput,
  lastCandlesRange,
  localMoment,
  replayStartFor,
} from "../src/lib/goToDate";
import { replayBarFrom } from "../src/lib/replayBar";

describe("go to date", () => {
  it("reads a day on this machine's clock, at midnight without a time", () => {
    const at = localMoment("2025-01-21");
    expect(at).toBe(new Date(2025, 0, 21).getTime() / 1000);
    expect(localMoment("2025-01-21", "")).toBe(at);
  });

  it("reads a time on that day", () => {
    expect(localMoment("2025-01-21", "09:30")).toBe(new Date(2025, 0, 21, 9, 30).getTime() / 1000);
    expect(localMoment("2025-01-21", "9:05")).toBe(new Date(2025, 0, 21, 9, 5).getTime() / 1000);
  });

  it("refuses what isn't a date or a time", () => {
    expect(localMoment("")).toBeUndefined();
    expect(localMoment("21/01/2025")).toBeUndefined();
    expect(localMoment("2025-02-31")).toBeUndefined();
    expect(localMoment("2025-13-01")).toBeUndefined();
    expect(localMoment("2025-01-21", "24:00")).toBeUndefined();
    expect(localMoment("2025-01-21", "noon")).toBeUndefined();
  });

  it("writes a day back as the date input does", () => {
    expect(dayInput(new Date(2025, 0, 5, 23, 59).getTime())).toBe("2025-01-05");
    const back = localMoment(dayInput(new Date(2024, 1, 29, 12).getTime()));
    expect(back).toBe(new Date(2024, 1, 29).getTime() / 1000);
  });

  it("starts a replay just before the date, so its candles are still to come", () => {
    expect(replayStartFor(1_000)).toBe(999);
  });
});

describe("replay bar place", () => {
  it("keeps a place within the chart", () => {
    expect(replayBarFrom({ x: 0.2, y: 0.9 })).toEqual({ x: 0.2, y: 0.9 });
    expect(replayBarFrom({ x: -1, y: 3 })).toEqual({ x: 0, y: 1 });
  });

  it("reads nothing kept, or something unreadable, as the default", () => {
    expect(replayBarFrom(null)).toBeUndefined();
    expect(replayBarFrom({ x: 0.5 })).toBeUndefined();
    expect(replayBarFrom({ x: "a", y: 0.5 })).toBeUndefined();
  });
});

describe("the last N candles", () => {
  it("takes a whole count within bounds", () => {
    expect(candleCount("100")).toBe(100);
    expect(candleCount(" 250 ")).toBe(250);
    expect(candleCount("4")).toBeUndefined();
    expect(candleCount("5001")).toBeUndefined();
    expect(candleCount("12.5")).toBeUndefined();
    expect(candleCount("")).toBeUndefined();
  });

  it("shows the newest N with the margin on the right", () => {
    expect(lastCandlesRange(1000, 100, 4)).toEqual({ from: 899.5, to: 1003 });
    // Fewer loaded than asked: from the first.
    expect(lastCandlesRange(50, 100, 4)).toEqual({ from: -0.5, to: 53 });
  });

  it("says how long they cover", () => {
    expect(candleSpan(100, 4 * 3_600_000)).toEqual({ days: 17 });
    expect(candleSpan(60, 60_000)).toEqual({ hours: 1 });
    expect(candleSpan(10, 3_600_000)).toEqual({ hours: 10 });
  });
});
