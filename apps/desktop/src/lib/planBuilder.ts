import { type Grade, gradeOf, type Plan, type Playbook, rOf, type TradeNote } from "./journal";
import { add, chronological, emptyGroup, type Group } from "./journalStats";

/**
 * The plan and playbook builders' arithmetic (mockups 114-117): how far each
 * section is written, what the plan's health check finds, what changed since
 * the version in force, and each playbook's record for the library. Plain
 * logic: the views label what comes back.
 */

export type Done = "done" | "part" | "empty";

export interface SectionState {
  id: string;
  done: Done;
}

const lines = (list: readonly string[]) => list.filter((x) => x.trim()).length;
const both = (a: boolean, b: boolean): Done => (a && b ? "done" : a || b ? "part" : "empty");
const any = (n: number, full = 1): Done => (n >= full ? "done" : n > 0 ? "part" : "empty");

export const PLAN_GROUPS = {
  foundation: ["style", "goals", "markets", "sessions"],
  risk: ["sizing", "guardrails", "ifthen"],
  execution: ["playbooks", "entries", "exits"],
  process: ["routine", "psychology", "review", "words"],
} as const;
export type PlanGroup = keyof typeof PLAN_GROUPS;
export type PlanSectionId = (typeof PLAN_GROUPS)[PlanGroup][number];

/** How far each of the plan's own sections is written. */
export function planSections(plan: Plan): Record<PlanSectionId, Done> {
  return {
    style: plan.styles.length ? "done" : "empty",
    goals: both(plan.name.trim() !== "" && plan.goal.trim() !== "", plan.target > 0),
    markets: plan.markets.length ? "done" : "empty",
    sessions: plan.sessions.days.some(Boolean) ? "done" : "empty",
    sizing:
      plan.riskPct > 0 && plan.grades.length > 0 && plan.grades.every((g) => g.riskPct > 0)
        ? "done"
        : plan.riskPct > 0
          ? "part"
          : "empty",
    guardrails: any(
      [plan.dailyStop, plan.maxTradesPerDay, plan.maxLossesInRow].filter((x) => x > 0).length,
      3,
    ),
    ifthen: any(plan.ifThens.filter((x) => x.when.trim() && x.action.trim()).length, 2),
    playbooks: plan.playbookIds.length ? "done" : "empty",
    entries: lines(plan.entries) ? "done" : "empty",
    exits: lines(plan.exits) ? "done" : "empty",
    routine: both(lines(plan.routine.before) > 0, lines(plan.routine.after) > 0),
    psychology: lines(plan.psychology) ? "done" : "empty",
    review: both(plan.reviewDay >= 0, lines(plan.kpis) > 0),
    words: plan.creed.trim() ? "done" : "empty",
  };
}

/** Sections done, out of all (the trader's own included); a half-written one counts half. */
export function completion(states: readonly Done[]): {
  done: number;
  total: number;
  share: number;
} {
  const done = states.filter((s) => s === "done").length;
  const half = states.filter((s) => s === "part").length;
  return {
    done,
    total: states.length,
    share: states.length ? (done + half / 2) / states.length : 0,
  };
}

export function planStates(plan: Plan): Done[] {
  return [
    ...Object.values(planSections(plan)),
    ...plan.sections.map((s): Done => (s.body.trim() ? "done" : "empty")),
  ];
}

/** What the health check found: a pass, a warning, or what stops publishing. */
export interface Check {
  code:
    | "gradesRisk"
    | "gradeNoRisk"
    | "insideFirm"
    | "stopOverFirm"
    | "riskOverFirm"
    | "invalidation"
    | "noInvalidation"
    | "noDailyStop"
    | "noIfThen"
    | "noPlaybooks"
    | "noName";
  tone: "ok" | "warn" | "block";
  n?: number;
  /** The section it's about, to go to. */
  section?: PlanSectionId | "playbooksTab";
}

/** The firm's limits as the account's trading rules set them, in quote and percent. */
export interface FirmLimits {
  dailyLoss: number;
  riskPct: number;
}

export function planChecks(
  plan: Plan,
  playbooks: ReadonlyMap<string, Playbook>,
  firm: FirmLimits | undefined,
): Check[] {
  const out: Check[] = [];
  if (!plan.name.trim()) out.push({ code: "noName", tone: "block", section: "goals" });
  const noRisk = plan.grades.filter((g) => g.riskPct <= 0).length;
  out.push(
    noRisk
      ? { code: "gradeNoRisk", tone: "warn", n: noRisk, section: "sizing" }
      : { code: "gradesRisk", tone: "ok" },
  );
  if (firm) {
    const over: Check[] = [];
    if (firm.dailyLoss > 0 && plan.dailyStop > firm.dailyLoss)
      over.push({ code: "stopOverFirm", tone: "warn", section: "guardrails" });
    const top = Math.max(plan.riskPct, ...plan.grades.map((g) => g.riskPct));
    if (firm.riskPct > 0 && top > firm.riskPct)
      over.push({ code: "riskOverFirm", tone: "warn", section: "sizing" });
    out.push(...(over.length ? over : [{ code: "insideFirm", tone: "ok" } as Check]));
  }
  if (!plan.dailyStop) out.push({ code: "noDailyStop", tone: "warn", section: "guardrails" });
  const inPlan = plan.playbookIds.map((id) => playbooks.get(id)).filter((p) => p !== undefined);
  if (inPlan.length === 0) out.push({ code: "noPlaybooks", tone: "warn", section: "playbooks" });
  else {
    const missing = inPlan.filter((p) => !p.invalidIf.trim()).length;
    out.push(
      missing
        ? { code: "noInvalidation", tone: "warn", n: missing, section: "playbooksTab" }
        : { code: "invalidation", tone: "ok" },
    );
  }
  if (!plan.ifThens.some((x) => x.when.trim() && x.action.trim()))
    out.push({ code: "noIfThen", tone: "warn", section: "ifthen" });
  return out;
}

/** One difference between the version in force and the draft. */
export type Change =
  | { kind: "add" | "remove"; field: string; text: string }
  | { kind: "change"; field: string; from: string; to: string };

const NUMBERS = [
  "riskPct",
  "dailyStop",
  "weeklyStop",
  "maxTradesPerDay",
  "maxLossesInRow",
  "target",
] as const;
const LISTS = ["entries", "exits", "psychology", "kpis"] as const;

function listChanges(field: string, from: readonly string[], to: readonly string[]): Change[] {
  const a = from.map((x) => x.trim()).filter(Boolean);
  const b = to.map((x) => x.trim()).filter(Boolean);
  return [
    ...b.filter((x) => !a.includes(x)).map((text): Change => ({ kind: "add", field, text })),
    ...a.filter((x) => !b.includes(x)).map((text): Change => ({ kind: "remove", field, text })),
  ];
}

/** What the draft changes against the plan in force, line by line. */
export function planChanges(from: Plan | undefined, to: Plan): Change[] {
  if (!from) return [];
  const out: Change[] = [];
  for (const k of NUMBERS)
    if (from[k] !== to[k])
      out.push({ kind: "change", field: k, from: `${from[k]}`, to: `${to[k]}` });
  const session = (p: Plan) => `${p.sessions.start}–${p.sessions.end}`;
  if (session(from) !== session(to))
    out.push({ kind: "change", field: "session", from: session(from), to: session(to) });
  if (from.sizing !== to.sizing)
    out.push({ kind: "change", field: "sizing", from: from.sizing, to: to.sizing });
  const grade = (list: readonly Grade[], id: string) => list.find((g) => g.id === id);
  for (const g of to.grades) {
    const was = grade(from.grades, g.id);
    if (!was) out.push({ kind: "add", field: "grade", text: g.name });
    else if (was.riskPct !== g.riskPct)
      out.push({
        kind: "change",
        field: `grade:${g.name}`,
        from: `${was.riskPct}%`,
        to: `${g.riskPct}%`,
      });
  }
  for (const g of from.grades)
    if (!grade(to.grades, g.id)) out.push({ kind: "remove", field: "grade", text: g.name });
  const ifThen = (x: { when: string; action: string }) =>
    x.when.trim() && x.action.trim() ? `${x.when.trim()} → ${x.action.trim()}` : "";
  out.push(...listChanges("ifThens", from.ifThens.map(ifThen), to.ifThens.map(ifThen)));
  out.push(...listChanges("before", from.routine.before, to.routine.before));
  out.push(...listChanges("after", from.routine.after, to.routine.after));
  for (const k of LISTS) out.push(...listChanges(k, from[k], to[k]));
  if (from.creed.trim() !== to.creed.trim())
    out.push({ kind: "change", field: "creed", from: "", to: "" });
  return out;
}

export const PLAYBOOK_SECTIONS = [
  "thesis",
  "context",
  "timeframes",
  "trigger",
  "confluence",
  "entry",
  "stop",
  "targets",
  "risk",
  "checklist",
  "mistakes",
  "review",
] as const;
export type PlaybookSectionId = (typeof PLAYBOOK_SECTIONS)[number];

/** How far each of a playbook's sections is written. */
export function playbookSections(p: Playbook): Record<PlaybookSectionId, Done> {
  const weights = p.confluences.reduce((s, c) => s + c.weight, 0);
  const conds = p.conditions.filter((c) => c.subject.trim() || c.value.trim()).length;
  return {
    thesis: p.thesis.trim() ? "done" : "empty",
    context: both(lines(p.context) > 0, p.regime !== "any"),
    timeframes: both(p.timeframe.trim() !== "", p.markets.length > 0),
    trigger: conds || p.trigger.trim() ? "done" : "empty",
    confluence: p.confluences.length === 0 ? "empty" : weights === 100 ? "done" : "part",
    entry: p.entry.trim() ? "done" : "empty",
    stop: both(p.stop.trim() !== "", p.invalidIf.trim() !== ""),
    targets: both(p.target.trim() !== "", lines(p.management) > 0),
    risk: p.riskPct > 0 && p.minRR > 0 ? "done" : p.riskPct > 0 ? "part" : "empty",
    checklist: p.checklist.some((c) => c.text.trim()) ? "done" : "empty",
    mistakes: lines(p.mistakes) ? "done" : "empty",
    review: both(p.reviewAfter > 0, p.retireIf.trim() !== ""),
  };
}

/** A playbook's record, as the library shows it. */
export interface PlaybookRecord {
  group: Group;
  /** Average R over the last 20 trades with R, where there are 20. */
  recent?: number;
  /** The last 20 sit below the whole record's average. */
  fading: boolean;
  /** Process grades (A-F) by count. */
  grades: Record<"A" | "B" | "C" | "D" | "F", number>;
  /** When it was last traded. */
  lastAt?: number;
  /** Each trade's R, in time order. */
  rs: number[];
}

export const RECENT = 20;

export function playbookRecord(notes: readonly TradeNote[]): PlaybookRecord {
  const group = emptyGroup();
  const grades = { A: 0, B: 0, C: 0, D: 0, F: 0 };
  const rs: number[] = [];
  let lastAt: number | undefined;
  for (const n of chronological(notes)) {
    add(group, n);
    grades[gradeOf(n)] += 1;
    const r = rOf(n);
    if (r !== undefined) rs.push(r);
    lastAt = n.trade.closedAt;
  }
  const tail = rs.slice(-RECENT);
  const recent = rs.length >= RECENT ? tail.reduce((s, r) => s + r, 0) / tail.length : undefined;
  const all = rs.length ? rs.reduce((s, r) => s + r, 0) / rs.length : 0;
  return {
    group,
    recent,
    // Only past a few more than the window, so the two aren't the same trades.
    fading: recent !== undefined && rs.length >= RECENT + 5 && recent < all,
    grades,
    lastAt,
    rs,
  };
}

/** R results in buckets half an R wide, from -1R (and below) to +3R (and above). */
export function rBuckets(rs: readonly number[]): { from: number; n: number }[] {
  const out: { from: number; n: number }[] = [];
  for (let from = -1.5; from < 3.5; from += 0.5) out.push({ from, n: 0 });
  for (const r of rs) {
    const i = Math.max(0, Math.min(out.length - 1, Math.floor((r + 1.5) / 0.5)));
    const b = out[i];
    if (b) b.n += 1;
  }
  return out;
}

/** Average R by market, the busiest first. */
export function byMarket(
  notes: readonly TradeNote[],
  limit = 5,
): { market: string; group: Group }[] {
  const m = new Map<string, Group>();
  for (const n of notes) {
    const g = m.get(n.trade.market) ?? emptyGroup();
    add(g, n);
    m.set(n.trade.market, g);
  }
  return [...m.entries()]
    .map(([market, group]) => ({ market, group }))
    .sort((a, b) => b.group.trades - a.group.trades)
    .slice(0, limit);
}
