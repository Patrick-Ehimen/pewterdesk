import { t } from "@pewterdesk/ui";
import { describe, expect, it } from "vitest";
import {
  confluenceScore,
  defaultGrades,
  gradeFor,
  newNote,
  newPlan,
  newPlaybook,
  normalizePlan,
  normalizePlaybook,
  type Plan,
  type TradeFigures,
  type TradeNote,
} from "./journal";
import {
  byMarket,
  completion,
  planChanges,
  planChecks,
  planSections,
  playbookRecord,
  playbookSections,
  rBuckets,
} from "./planBuilder";
import {
  CONDITION_RELATIONS,
  CONDITION_SUBJECTS,
  mergeTemplate,
  PLAN_TEMPLATES,
  PLAYBOOK_TEMPLATES,
  planFromTemplate,
  playbookFromTemplate,
} from "./planTemplates";

const figures = (over: Partial<TradeFigures> = {}): TradeFigures => ({
  venue: "hyperliquid",
  market: "BTC",
  side: "long",
  size: 0.78,
  entryPrice: 81_540,
  exitPrice: 82_240,
  pnl: 524.53,
  entryValue: 63_601.2,
  openedAt: Date.UTC(2026, 10, 4, 13),
  closedAt: Date.UTC(2026, 10, 4, 19),
  ...over,
});

/** A trade of `r` R: 270 a coin of risk on 0.78 coins is 210.6. */
const tradeOf = (r: number, i: number, market = "BTC"): TradeNote => ({
  ...newNote(figures({ pnl: r * 210.6, closedAt: Date.UTC(2026, 10, 4) + i * 3_600_000, market })),
  playbookId: "pb1",
  plannedStop: 81_270,
});

describe("grades", () => {
  it("scales from a base risk and picks the highest grade a score reaches", () => {
    const grades = defaultGrades(0.5);
    expect(grades.map((g) => g.riskPct)).toEqual([1, 0.5, 0.25]);
    expect(gradeFor(90, grades)?.name).toBe("A+");
    expect(gradeFor(70, grades)?.name).toBe("A");
    expect(gradeFor(45, grades)?.name).toBe("B");
    expect(gradeFor(44, grades)).toBeUndefined();
  });

  it("scores the ticked confluences out of their total weight", () => {
    const list = [
      { id: "a", text: "trend", weight: 30 },
      { id: "b", text: "level", weight: 20 },
      { id: "c", text: "volume", weight: 50 },
    ];
    expect(confluenceScore(list, new Set(["a", "c"]))).toBe(80);
    expect(confluenceScore(list, new Set())).toBe(0);
    // Weights that don't add to 100 still score as a share.
    expect(confluenceScore([{ id: "a", text: "", weight: 10 }], new Set(["a"]))).toBe(100);
    expect(confluenceScore([], new Set(["a"]))).toBe(0);
  });
});

describe("reading back", () => {
  it("gives a plan written before grades its own risk, scaled", () => {
    const old = normalizePlan({ name: "Old", riskPct: 1 });
    expect(old.grades.map((g) => g.riskPct)).toEqual([2, 1, 0.5]);
    expect(old.styles).toEqual([]);
    expect(old.reviewDay).toBe(6);
  });

  it("keeps a plan's grades and drops styles it doesn't know", () => {
    const p = normalizePlan({
      styles: ["day", "nonsense"],
      grades: [{ id: "x", name: "A", minScore: 60, riskPct: 0.4, targetR: 2 }],
    });
    expect(p.styles).toEqual(["day"]);
    expect(p.grades).toEqual([
      { id: "x", name: "A", when: "", minScore: 60, riskPct: 0.4, targetR: 2 },
    ]);
  });

  it("reads a playbook's new parts, and an old one without them", () => {
    expect(normalizePlaybook({ status: "testing" }).status).toBe("testing");
    const old = normalizePlaybook({ name: "Old", status: "active" });
    expect(old.conditions).toEqual([]);
    expect(old.regime).toBe("any");
    expect(old.style).toBe("");
    const p = normalizePlaybook({
      style: "breakout",
      conditions: [{ subject: "Price", relation: "closes above", value: "x", anyOf: true }],
      confluences: [{ text: "trend", weight: 250 }],
    });
    expect(p.style).toBe("breakout");
    expect(p.conditions[0]?.anyOf).toBe(true);
    expect(p.conditions[0]?.id).toBe("k0");
    // A weight out of range is dropped to none.
    expect(p.confluences[0]?.weight).toBe(0);
  });
});

describe("plan sections", () => {
  it("marks what's written, half written and empty", () => {
    const plan: Plan = { ...newPlan(), name: "Day", goal: "Pass the challenge" };
    const s = planSections(plan);
    expect(s.goals).toBe("part");
    expect(s.style).toBe("empty");
    expect(s.sessions).toBe("done");
    expect(s.guardrails).toBe("part");
    expect(planSections({ ...plan, target: 5000 }).goals).toBe("done");
  });

  it("counts a half-written section as half", () => {
    expect(completion(["done", "part", "empty", "empty"])).toEqual({
      done: 1,
      total: 4,
      share: 0.375,
    });
  });
});

describe("health checks", () => {
  const plan: Plan = { ...newPlan(), name: "Day", dailyStop: 600, playbookIds: ["pb1"] };
  const books = new Map([["pb1", { ...newPlaybook(), name: "Reclaim", invalidIf: "" }]]);

  it("finds playbooks with no invalidation, missing rules and a stop past the firm's", () => {
    const codes = planChecks(plan, books, { dailyLoss: 500, riskPct: 0.5 }).map((c) => c.code);
    expect(codes).toContain("noInvalidation");
    expect(codes).toContain("noIfThen");
    expect(codes).toContain("stopOverFirm");
    // The A+ grade's 1% is past the firm's 0.5% a trade.
    expect(codes).toContain("riskOverFirm");
    expect(codes).not.toContain("noName");
  });

  it("blocks publishing without a name, and passes what's in order", () => {
    const fine = planChecks(
      { ...plan, name: "", ifThens: [{ when: "two losses", action: "stop" }] },
      new Map([["pb1", { ...newPlaybook(), invalidIf: "close below" }]]),
      { dailyLoss: 1000, riskPct: 2 },
    );
    expect(fine.find((c) => c.tone === "block")?.code).toBe("noName");
    expect(fine.filter((c) => c.tone === "warn")).toEqual([]);
    expect(fine.map((c) => c.code)).toEqual(
      expect.arrayContaining(["gradesRisk", "insideFirm", "invalidation"]),
    );
  });
});

describe("what changed", () => {
  it("lists changed figures, grades and lines against the plan in force", () => {
    const before: Plan = { ...newPlan(), routine: { before: ["Mark levels"], after: [] } };
    const grades = before.grades.map((g) => (g.id === "b" ? { ...g, riskPct: 0.2 } : g));
    const after: Plan = {
      ...before,
      dailyStop: 500,
      grades,
      routine: { before: ["Read the calendar"], after: [] },
    };
    const changes = planChanges(before, after);
    expect(changes).toEqual(
      expect.arrayContaining([
        { kind: "change", field: "dailyStop", from: "0", to: "500" },
        { kind: "change", field: "grade:B", from: "0.25%", to: "0.2%" },
        { kind: "add", field: "before", text: "Read the calendar" },
        { kind: "remove", field: "before", text: "Mark levels" },
      ]),
    );
    expect(planChanges(undefined, after)).toEqual([]);
    expect(planChanges(before, before)).toEqual([]);
  });
});

describe("playbook sections", () => {
  it("wants weights that add to 100 and both stop and invalidation", () => {
    const p = {
      ...newPlaybook(),
      stop: "Below the low",
      confluences: [
        { id: "a", text: "trend", weight: 40 },
        { id: "b", text: "level", weight: 40 },
      ],
    };
    const s = playbookSections(p);
    expect(s.confluence).toBe("part");
    expect(s.stop).toBe("part");
    expect(s.risk).toBe("done");
    expect(playbookSections({ ...p, invalidIf: "close back below" }).stop).toBe("done");
  });
});

describe("a playbook's record", () => {
  it("flags fading when the last 20 sit below the whole record", () => {
    const good = Array.from({ length: 10 }, (_, i) => tradeOf(2, i));
    const poor = Array.from({ length: 20 }, (_, i) => tradeOf(-0.5, 10 + i));
    const rec = playbookRecord([...poor, ...good].reverse());
    expect(rec.group.trades).toBe(30);
    expect(rec.recent).toBeCloseTo(-0.5, 5);
    expect(rec.fading).toBe(true);
    expect(rec.lastAt).toBe(Date.UTC(2026, 10, 4) + 29 * 3_600_000);
  });

  it("doesn't call a short record fading", () => {
    const rec = playbookRecord(Array.from({ length: 22 }, (_, i) => tradeOf(i < 2 ? 3 : 0, i)));
    expect(rec.fading).toBe(false);
  });

  it("buckets R half an R wide, the ends catching the rest", () => {
    const b = rBuckets([-3, -1, 0.2, 0.7, 9]);
    expect(b[0]).toEqual({ from: -1.5, n: 1 });
    expect(b.find((x) => x.from === -1)?.n).toBe(1);
    expect(b.find((x) => x.from === 0)?.n).toBe(1);
    expect(b.find((x) => x.from === 0.5)?.n).toBe(1);
    expect(b.at(-1)?.n).toBe(1);
  });

  it("ranks markets by trades", () => {
    const list = byMarket([tradeOf(1, 0, "ETH"), tradeOf(1, 1, "BTC"), tradeOf(-1, 2, "BTC")]);
    expect(list.map((m) => m.market)).toEqual(["BTC", "ETH"]);
  });
});

describe("templates", () => {
  it("builds a plan from each template, its stop from the balance, with words for every line", () => {
    for (const tpl of PLAN_TEMPLATES) {
      const plan = planFromTemplate(tpl, 10_000);
      expect(plan.template).toBe(tpl.id);
      expect(plan.dailyStop).toBeCloseTo((10_000 * tpl.dailyStopPct) / 100, 2);
      for (const text of [
        plan.name,
        plan.creed,
        ...plan.routine.before,
        ...plan.routine.after,
        ...plan.ifThens.flatMap((x) => [x.when, x.action]),
      ])
        expect(text, tpl.id).toMatch(/\S/);
    }
  });

  it("keeps the trader's own words when a template is laid over their plan", () => {
    const mine: Plan = {
      ...newPlan(),
      name: "Mine",
      creed: "My words",
      routine: { before: ["My first step"], after: [] },
      version: 4,
    };
    const tpl = PLAN_TEMPLATES.find((x) => x.id === "scalper");
    if (!tpl) throw new Error("no scalper template");
    const merged = mergeTemplate(mine, tpl);
    expect(merged.name).toBe("Mine");
    expect(merged.creed).toBe("My words");
    expect(merged.routine.before).toEqual(["My first step"]);
    expect(merged.routine.after.length).toBe(1);
    expect(merged.riskPct).toBe(tpl.riskPct);
    expect(merged.version).toBe(4);
  });

  it("builds each playbook template with its words, weights adding to 100", () => {
    for (const tpl of PLAYBOOK_TEMPLATES) {
      const p = playbookFromTemplate(tpl, 0.5);
      expect(
        p.confluences.reduce((s, c) => s + c.weight, 0),
        tpl.id,
      ).toBe(100);
      for (const text of [p.name, p.thesis, p.invalidIf, p.stop, p.target, ...p.mistakes])
        expect(text, tpl.id).toMatch(/\S/);
      for (const c of p.conditions) expect(c.subject && c.relation && c.value, tpl.id).toBeTruthy();
    }
  });

  it("has words for every condition, check and change it can name", () => {
    const keys = [
      ...[...CONDITION_SUBJECTS, ...CONDITION_RELATIONS].map((k) => `plan.cond.${k}`),
      ...[
        "gradesRisk",
        "gradeNoRisk",
        "insideFirm",
        "stopOverFirm",
        "riskOverFirm",
        "invalidation",
        "noInvalidation",
        "noDailyStop",
        "noIfThen",
        "noPlaybooks",
        "noName",
      ].map((k) => `plan.b.check.${k}`),
      ...[
        "riskPct",
        "dailyStop",
        "weeklyStop",
        "maxTradesPerDay",
        "maxLossesInRow",
        "target",
        "session",
        "sizing",
        "grade",
        "ifThens",
        "before",
        "after",
        "entries",
        "exits",
        "psychology",
        "kpis",
        "creed",
      ].map((k) => `plan.b.field.${k}`),
    ];
    for (const key of keys) expect(t(key as "plan.cancel"), key).toEqual(expect.any(String));
  });
});
