import { describe, expect, it } from "vitest";
import {
  DEFAULT_RULES,
  fromKept,
  nextUtcMidnight,
  PRESETS,
  ruleChanges,
  type TradingRules,
  toKept,
  withPreset,
} from "./tradingRules";

const base: TradingRules = DEFAULT_RULES;
const fields = (next: TradingRules) => ruleChanges(base, next);

describe("ruleChanges", () => {
  it("is empty when nothing changed", () => {
    expect(fields(base)).toEqual([]);
  });

  it("calls a bigger position limit looser, a smaller one not", () => {
    expect(fields({ ...base, position: { ...base.position, usd: 50_000 } })).toEqual([
      { field: "position", looser: true },
    ]);
    expect(fields({ ...base, position: { ...base.position, usd: 200 } })).toEqual([
      { field: "position", looser: false },
    ]);
  });

  it("keeps position size and leverage apart", () => {
    const next = { ...base, position: { usd: 200, leverage: 20 } };
    expect(fields(next)).toEqual([
      { field: "position", looser: false },
      { field: "leverage", looser: true },
    ]);
  });

  it("treats wider hours, a shorter cool-off and a weaker breach as looser", () => {
    expect(fields({ ...base, hours: { ...base.hours, days: "everyDay" } })[0]?.looser).toBe(true);
    expect(fields({ ...base, hours: { ...base.hours, from: "06:00" } })[0]?.looser).toBe(true);
    expect(fields({ ...base, hours: { ...base.hours, from: "08:00" } })[0]?.looser).toBe(false);
    expect(fields({ ...base, coolOff: { ...base.coolOff, minutes: 10 } })[0]?.looser).toBe(true);
    expect(fields({ ...base, breach: "warn" })[0]?.looser).toBe(true);
    expect(fields({ ...base, breach: "lock" })[0]?.looser).toBe(false);
  });

  it("starts over on a new account size", () => {
    const next = { ...base, challenge: { ...base.challenge, size: 2_000 } };
    expect(fields(next)).toEqual([{ field: "start", looser: true }]);
  });
});

describe("nextUtcMidnight", () => {
  it("is the start of the next UTC day", () => {
    const at = Date.UTC(2026, 10, 11, 17, 30);
    expect(nextUtcMidnight(at)).toBe(Date.UTC(2026, 10, 12));
  });
});

describe("PRESET_TERMS", () => {
  it("holds HyroTrader's terms: target, day, in all, trading days", () => {
    const terms = (preset: "classic" | "oneStep" | "instant" | "hyroCore") => {
      const c = withPreset(base, preset).challenge;
      // Every limit is fixed, from the day's opening equity, with no deadline.
      expect([c.maxKind, c.dailyFrom, c.maxDays]).toEqual(["static", "equity", 0]);
      return [c.targetPct, c.dailyPct, c.maxPct, c.minDays];
    };
    expect(terms("classic")).toEqual([10, 5, 10, 4]);
    expect(terms("oneStep")).toEqual([10, 4, 8, 3]);
    expect(terms("instant")).toEqual([0, 3, 5, 0]);
    expect(terms("hyroCore")).toEqual([10, 3, 5, 4]);
  });
});

describe("a preset as Rust keeps it", () => {
  it("comes back as it went, whichever it is", () => {
    for (const preset of PRESETS) {
      const rules = withPreset(base, preset);
      expect(fromKept(toKept(rules))).toEqual(rules);
    }
  });

  it("keeps Hyro Core under a preset every build knows, with its own terms", () => {
    const kept = toKept(withPreset(base, "hyroCore"));
    expect(kept).toMatchObject({ preset: "oneStep", firm: "hyroCore" });
    expect(kept.challenge).toMatchObject({
      targetPct: 10,
      dailyPct: 3,
      maxPct: 5,
      maxKind: "static",
      minDays: 4,
      maxDays: 0,
    });
  });
});
