import { describe, expect, it } from "vitest";
import { dayStretch, equityPoints, openStretches, pauseNow, roomLeft } from "./rulesRoom";
import { DEFAULT_RULES, type RulesStatus, type TradingRules, withPreset } from "./tradingRules";

// 10,000 to start: 5% a day, 10% in all, following the peak.
const classic = withPreset(DEFAULT_RULES, "classic");
const rules: TradingRules = {
  ...classic,
  challenge: { ...classic.challenge, targetPct: 8, dailyPct: 5, maxPct: 10, maxKind: "intraday" },
};
const NOW = new Date("2026-10-07T12:04:00Z");
const at = (day: number, hour = 23) => Date.UTC(2026, 9, day, hour);
const status = (change: Partial<RulesStatus> = {}): RulesStatus => ({
  equity: 10_412.3,
  startedAt: at(1, 8),
  dayStart: 10_620.4,
  peak: 10_780,
  dayPnl: -208.1,
  tradesToday: 5,
  lossStreak: 1,
  coolOffServed: false,
  needsStop: false,
  tradingDays: 5,
  day: 7,
  curve: [{ at: NOW.getTime(), equity: 10_412.3 }],
  trades: [],
  dailyUsed: 0.4162,
  dailyWarned: false,
  hoursOpen: true,
  news: null,
  ...change,
});

describe("roomLeft", () => {
  it("measures to the day's floor when that is nearer", () => {
    const room = roomLeft(rules, status());
    expect(room.nearer).toBe("day");
    expect(room.dayFloor).toBeCloseTo(10_120.4);
    expect(room.accountFloor).toBeCloseTo(9_780);
    expect(room.left).toBeCloseTo(291.9);
    expect(room.trades).toBe(2);
  });

  it("measures to the account's floor when that is nearer", () => {
    const room = roomLeft(rules, status({ equity: 9_850, dayStart: 9_900 }));
    expect(room.nearer).toBe("account");
    expect(room.left).toBeCloseTo(70);
    expect(room.trades).toBe(0);
  });

  it("counts no more trades than the day has left, and goes below zero once past", () => {
    expect(roomLeft(rules, status({ equity: 10_620, tradesToday: 7 })).trades).toBe(1);
    const past = roomLeft(rules, status({ equity: 10_108 }));
    expect(past.left).toBeCloseTo(-12.4);
    expect(past.trades).toBe(0);
  });
});

describe("pauseNow", () => {
  it("is nothing while new positions are open", () => {
    expect(pauseNow(rules, status(), NOW)).toBeUndefined();
  });

  it("puts a lock first, then a cool-off, news, the day's trades and the hours", () => {
    const until = NOW.getTime() + 60_000;
    const news = { title: "CPI", currency: "USD", at: NOW.getTime(), active: true };
    expect(
      pauseNow(rules, status({ lock: { reason: "maxDrawdown" }, coolOffUntil: until }), NOW),
    ).toEqual({ why: "lock", until: undefined });
    expect(pauseNow(rules, status({ coolOffUntil: until, news }), NOW)?.why).toBe("coolOff");
    expect(pauseNow(rules, status({ news }), NOW)).toEqual({
      why: "news",
      until: NOW.getTime() + rules.news.minutes * 60_000,
      title: "USD CPI",
    });
    expect(pauseNow(rules, status({ tradesToday: 8 }), NOW)?.why).toBe("trades");
    expect(pauseNow(rules, status(), new Date("2026-10-07T21:30:20Z"))).toEqual({
      why: "hours",
      until: Date.UTC(2026, 9, 8, 7),
    });
  });
});

describe("equityPoints", () => {
  const curve = [
    { at: at(1), equity: 10_200 },
    { at: at(2), equity: 10_050 },
    { at: at(3), equity: 11_400 },
    { at: NOW.getTime(), equity: 10_412.3 },
  ];

  it("raises a trailing floor with the peak, never lowers it, and stops at the account size", () => {
    const floors = equityPoints(rules, status({ curve, peak: 11_000 })).map((p) => p.floor);
    expect(floors).toEqual([9_200, 9_200, 10_000, 10_000]);
  });

  it("keeps a static floor flat", () => {
    const fixed = { ...rules, challenge: { ...rules.challenge, maxKind: "static" as const } };
    const floors = equityPoints(fixed, status({ curve, peak: 10_000 })).map((p) => p.floor);
    expect(floors).toEqual([9_000, 9_000, 9_000, 9_000]);
  });

  it("draws the first day from where it started", () => {
    const points = equityPoints(rules, status());
    expect(points.map((p) => [p.at, p.equity])).toEqual([
      [Date.UTC(2026, 9, 7), 10_620.4],
      [NOW.getTime(), 10_412.3],
    ]);
  });
});

describe("the UTC day", () => {
  it("finds the open stretch, two of them for a window over midnight, none at a weekend", () => {
    expect(openStretches(rules.hours, NOW)).toEqual([{ from: 7 / 24, to: 20 / 24 }]);
    expect(openStretches({ days: "everyDay", from: "18:00", to: "06:00" }, NOW)).toEqual([
      { from: 0, to: 0.25 },
      { from: 0.75, to: 1 },
    ]);
    expect(openStretches(rules.hours, new Date("2026-10-10T12:00:00Z"))).toEqual([]);
  });

  it("cuts a stretch to the day, and drops one on another", () => {
    const now = NOW.getTime();
    expect(dayStretch(at(6), at(7, 6), now)).toEqual({ from: 0, to: 0.25 });
    expect(dayStretch(at(8, 1), at(8, 2), now)).toBeUndefined();
  });
});
