import { describe, expect, it } from "vitest";
import { dayInput, localMoment, replayStartFor } from "../src/lib/goToDate";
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
