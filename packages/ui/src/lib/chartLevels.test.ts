import type { Bar } from "openalgo-charts";
import { describe, expect, it } from "vitest";
import {
  closesAt,
  keyLevels,
  longerCandles,
  NAKED,
  nakedLevels,
  nearestLevels,
  openGaps,
  openingRanges,
  placeOf,
  sessionBoxes,
  sessionsByFine,
  swings,
} from "./chartLevels";

const at = (iso: string) => Date.parse(`${iso}Z`) / 1000;
const bar = (time: number, low: number, high: number, close = high, volume = 1): Bar => ({
  time,
  open: low,
  high,
  low,
  close,
  volume,
});
const DAY = 86_400;

describe("key levels", () => {
  // 2026-12-23 is a Wednesday.
  const days = Array.from({ length: 60 }, (_, i) => {
    const time = at("2026-11-01T00:00") + i * DAY;
    return bar(time, 100 - i, 200 + i);
  });
  const now = at("2026-12-23T10:00");

  it("are the last whole day's, week's and month's", () => {
    const levels = Object.fromEntries(keyLevels(days, now).map((l) => [l.id, l]));
    // The 22nd is day 51 of the list; the week before ends on the 20th, day 49.
    expect(levels.dayHigh).toEqual({ id: "dayHigh", price: 251, from: at("2026-12-23T00:00") });
    expect(levels.dayLow?.price).toBe(49);
    expect(levels.weekHigh).toEqual({ id: "weekHigh", price: 249, from: at("2026-12-21T00:00") });
    expect(levels.monthHigh).toEqual({
      id: "monthHigh",
      price: 229,
      from: at("2026-12-01T00:00"),
    });
  });

  it("leave out a period the market wasn't listed for all of", () => {
    const ids = keyLevels(days.slice(45), now).map((l) => l.id);
    expect(ids).toEqual(["dayHigh", "dayLow"]);
  });
});

describe("sessions and the first hour", () => {
  const start = at("2026-12-23T00:00");
  const hours = Array.from({ length: 30 }, (_, i) => bar(start + i * 3600, 100 - i, 100 + i));

  it("box each session's own candles, by day", () => {
    const boxes = sessionBoxes(hours, 3600);
    const first = boxes.filter((b) => b.start < start + DAY);
    expect(first.find((b) => b.id === "asia")).toMatchObject({ high: 107, low: 93 });
    expect(first.find((b) => b.id === "us")).toMatchObject({ high: 119, low: 81 });
    expect(boxes.filter((b) => b.start >= start + DAY).map((b) => b.id)).toEqual(["asia"]);
    expect(sessionBoxes(hours, 4 * 3600)).toEqual([]);
  });

  it("take the first hour once it's over", () => {
    const five = Array.from({ length: 11 }, (_, i) => bar(start + i * 300, 100 - i, 100 + i));
    expect(openingRanges(five, 300)).toEqual([]);
    const over = [...five, bar(start + 3300, 90, 120), bar(start + 3600, 1, 999)];
    expect(openingRanges(over, 300)).toEqual([{ start, end: start + DAY, high: 120, low: 90 }]);
  });

  it("have their place part way through a long candle", () => {
    const times = [0, 4, 8].map((h) => start + h * 3600);
    const place = (h: number) => placeOf(times, 4 * 3600, start + h * 3600);
    // Europe's 07:00 and the US's 13:30 on 4h candles; past the newest, its end.
    expect([0, 7, 8, 9, 13.5, -1].map(place)).toEqual([0, 1.75, 2, 2.25, 3, 0]);
    expect([3600, 7200, 14_400, 28_800].map(sessionsByFine)).toEqual([false, true, false, false]);
  });

  it("go back over every day loaded", () => {
    const hours = Array.from({ length: 60 * 24 }, (_, i) => bar(start + i * 3600, 90, 100 + i));
    const boxes = sessionBoxes(hours, 3600);
    expect(boxes).toHaveLength(60 * 3);
    expect(boxes[0]).toMatchObject({ id: "asia", start, high: 107 });
    const days = openingRanges(hours, 3600);
    expect(days.map((d) => d.start)).toEqual(Array.from({ length: 60 }, (_, i) => start + i * DAY));
    expect(days.at(-1)?.high).toBe(100 + 59 * 24);
  });
});

describe("naked levels", () => {
  const hour = (day: number, h: number, low: number, high: number, volume = 1) =>
    bar(at("2026-12-20T00:00") + day * DAY + h * 3600, low, high, high, volume);
  const whole = (day: number, low: number, high: number) =>
    Array.from({ length: 24 }, (_, h) => hour(day, h, low, high, h === 5 ? 50 : 1));

  it("hold until a later candle trades there", () => {
    const bars = [...whole(0, 100, 110), ...whole(1, 200, 210), hour(2, 0, 150, 160)];
    const now = (bars.at(-1) as Bar).time;
    expect(new Set(nakedLevels(bars, 3600, now).map((l) => l.from)).size).toBe(2);
    const back = [...bars, hour(2, 1, 99, 111)];
    const left = nakedLevels(back, 3600, (back.at(-1) as Bar).time);
    expect(left.every((l) => l.price >= 200)).toBe(true);
    // As it stood before price came back, for a replay.
    expect(nakedLevels(back, 3600, now)).toHaveLength(6);
  });

  it("go back only as far as asked, by the hour over a few hours", () => {
    const start = at("2026-12-20T00:00");
    // Each hour a step above the one before, so no level is traded at again.
    const minutes = Array.from({ length: 10 * 60 }, (_, i) => {
      const low = Math.floor(i / 60) * 100;
      return bar(start + i * 60, low, low + 10, low + 10, 1);
    });
    const now = start + 9 * 3600 + 1800;
    const found = nakedLevels(minutes, 60, now, NAKED["4h"]);
    expect([...new Set(found.map((l) => (l.start - start) / 3600))]).toEqual([5, 6, 7, 8]);
    expect(found.every((l) => l.from - l.start === 3600)).toBe(true);
    const days = [
      ...whole(0, 100, 110),
      ...whole(1, 200, 210),
      ...whole(2, 300, 310),
      hour(3, 0, 400, 410),
    ];
    const last = (days.at(-1) as Bar).time;
    expect(nakedLevels(days, 3600, last)).toHaveLength(9);
    expect(nakedLevels(days, 3600, last, { blocks: 2 })).toHaveLength(6);
  });

  it("show the nearest on both sides", () => {
    const levels = [1, 2, 3, 8, 9].map((price) => ({ price }));
    expect(nearestLevels(levels, 5, 4).map((l) => l.price)).toEqual([8, 9, 3, 2]);
  });
});

describe("structure", () => {
  it("marks gaps still open, less what price has been back into", () => {
    const flat = Array.from({ length: 10 }, (_, i) => bar(i, 100, 101));
    const bars = [
      ...flat,
      bar(10, 101, 106),
      bar(11, 105, 107),
      bar(12, 104, 107),
      bar(13, 106, 107),
    ];
    // 101 to 105 was left; price has since been down to 104.
    expect(openGaps(bars, 5)).toEqual([{ side: "bull", top: 104, bottom: 101, index: 10 }]);
    expect(openGaps([...bars, bar(14, 100, 107)], 5)).toEqual([]);
  });

  it("splits the chart into swings at its turns", () => {
    const path = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 2, 3, 4, 5, 6];
    const bars = path.map((p, i) => bar(i, p + 100, p + 101));
    expect(swings(bars, 4)).toEqual([
      { from: 0, to: 10, up: true },
      { from: 10, to: 19, up: false },
      { from: 19, to: 24, up: true },
    ]);
  });

  it("puts candles together into longer ones", () => {
    const bars = [0, 300, 600, 900].map((t, i) => bar(t, 10 - i, 20 + i, 15 + i));
    expect(longerCandles(bars, 900)).toEqual([
      { from: 0, to: 2, open: 10, high: 22, low: 8, close: 17 },
      { from: 3, to: 3, open: 7, high: 23, low: 7, close: 18 },
    ]);
  });

  it("lines another market's closes up with the chart's candles", () => {
    const other = [
      { time: 10, close: 1 },
      { time: 30, close: 3 },
    ];
    expect(closesAt(other, [0, 10, 20, 30, 40])).toEqual([undefined, 1, 1, 3, 3]);
  });
});
