import { t } from "@pewterdesk/ui";
import {
  type Condition,
  type Confluence,
  type Direction,
  defaultGrades,
  type Holding,
  newId,
  newPlan,
  newPlaybook,
  type Plan,
  type PlanStyle,
  type Playbook,
  type PlaybookStyle,
  type Regime,
} from "./journal";

/**
 * Starting points for a plan (mockup 115) and for a playbook: the numbers and
 * choices of a style of trading, and a few lines in its words. Applied, a
 * template is the trader's own to change; nothing keeps it in step.
 *
 * The words are in the catalogue (`plan.tpl.*`), read when a template is
 * applied, never at module scope.
 */

export type TemplateGroup = "intraday" | "longer" | "accounts";

export interface PlanTemplate {
  id: string;
  group: TemplateGroup;
  styles: PlanStyle[];
  holding: Holding;
  timeframes: string;
  direction: Direction;
  riskPct: number;
  /** 0 for no limit. */
  maxTradesPerDay: number;
  /** Of the starting balance, in percent; 0 for none. */
  dailyStopPct: number;
  maxLossesInRow: number;
  /** UTC. */
  start: string;
  end: string;
  weekend: boolean;
}

const WEEK = [true, true, true, true, true, false, false];

export const PLAN_TEMPLATES: readonly PlanTemplate[] = [
  {
    id: "day",
    group: "intraday",
    styles: ["day"],
    holding: "hours",
    timeframes: "15m, 1h",
    direction: "both",
    riskPct: 0.5,
    maxTradesPerDay: 4,
    dailyStopPct: 1.5,
    maxLossesInRow: 2,
    start: "12:00",
    end: "16:00",
    weekend: false,
  },
  {
    id: "prop",
    group: "accounts",
    styles: ["prop", "day"],
    holding: "hours",
    timeframes: "5m, 1h",
    direction: "both",
    riskPct: 0.5,
    maxTradesPerDay: 3,
    dailyStopPct: 2,
    maxLossesInRow: 2,
    start: "12:00",
    end: "17:00",
    weekend: false,
  },
  {
    id: "funded",
    group: "accounts",
    styles: ["prop"],
    holding: "hours",
    timeframes: "15m, 4h",
    direction: "both",
    riskPct: 0.25,
    maxTradesPerDay: 3,
    dailyStopPct: 1,
    maxLossesInRow: 2,
    start: "12:00",
    end: "16:00",
    weekend: false,
  },
  {
    id: "scalper",
    group: "intraday",
    styles: ["scalper"],
    holding: "minutes",
    timeframes: "1m, 5m",
    direction: "both",
    riskPct: 0.1,
    maxTradesPerDay: 20,
    dailyStopPct: 1,
    maxLossesInRow: 3,
    start: "13:00",
    end: "16:00",
    weekend: false,
  },
  {
    id: "swing",
    group: "longer",
    styles: ["swing"],
    holding: "days",
    timeframes: "4h, 1d",
    direction: "both",
    riskPct: 1,
    maxTradesPerDay: 1,
    dailyStopPct: 3,
    maxLossesInRow: 3,
    start: "00:00",
    end: "23:59",
    weekend: true,
  },
  {
    id: "position",
    group: "longer",
    styles: ["position"],
    holding: "weeks",
    timeframes: "1d",
    direction: "both",
    riskPct: 1,
    maxTradesPerDay: 1,
    dailyStopPct: 0,
    maxLossesInRow: 3,
    start: "00:00",
    end: "23:59",
    weekend: true,
  },
  {
    id: "news",
    group: "intraday",
    styles: ["news"],
    holding: "minutes",
    timeframes: "1m, 15m",
    direction: "both",
    riskPct: 0.25,
    maxTradesPerDay: 2,
    dailyStopPct: 1,
    maxLossesInRow: 2,
    start: "12:00",
    end: "15:00",
    weekend: false,
  },
  {
    id: "meanrev",
    group: "intraday",
    styles: ["day"],
    holding: "hours",
    timeframes: "15m, 1h",
    direction: "both",
    riskPct: 0.5,
    maxTradesPerDay: 6,
    dailyStopPct: 1.5,
    maxLossesInRow: 2,
    start: "07:00",
    end: "16:00",
    weekend: false,
  },
  {
    id: "small",
    group: "accounts",
    styles: ["day", "swing"],
    holding: "hours",
    timeframes: "15m, 4h",
    direction: "both",
    riskPct: 1,
    maxTradesPerDay: 3,
    dailyStopPct: 3,
    maxLossesInRow: 2,
    start: "12:00",
    end: "18:00",
    weekend: false,
  },
  {
    id: "journal",
    group: "longer",
    styles: [],
    holding: "hours",
    timeframes: "1h",
    direction: "both",
    riskPct: 0.5,
    maxTradesPerDay: 0,
    dailyStopPct: 0,
    maxLossesInRow: 0,
    start: "00:00",
    end: "23:59",
    weekend: true,
  },
  {
    id: "copy",
    group: "longer",
    styles: ["swing"],
    holding: "days",
    timeframes: "1h, 4h",
    direction: "both",
    riskPct: 0.25,
    maxTradesPerDay: 0,
    dailyStopPct: 1,
    maxLossesInRow: 3,
    start: "00:00",
    end: "23:59",
    weekend: true,
  },
];

// The catalogue's keys are typed; a template's are built from its id.
const tpl = (id: string, part: string) => t(`plan.tpl.${id}.${part}` as "plan.tpl.day.name");

export const templateName = (id: string) => tpl(id, "name");
export const templateDesc = (id: string) => tpl(id, "desc");

/** A new plan from a template, on the account's balance. */
export function planFromTemplate(template: PlanTemplate, startBalance: number): Plan {
  const base = newPlan();
  const stop = (startBalance * template.dailyStopPct) / 100;
  return {
    ...base,
    name: templateName(template.id),
    startBalance,
    template: template.id,
    styles: template.styles,
    holding: template.holding,
    timeframes: template.timeframes,
    direction: template.direction,
    riskPct: template.riskPct,
    grades: defaultGrades(template.riskPct),
    maxTradesPerDay: template.maxTradesPerDay,
    dailyStop: Math.round(stop * 100) / 100,
    maxLossesInRow: template.maxLossesInRow,
    sessions: {
      days: template.weekend ? WEEK.map(() => true) : [...WEEK],
      start: template.start,
      end: template.end,
    },
    routine: {
      before: [tpl(template.id, "b1"), tpl(template.id, "b2")],
      after: [tpl(template.id, "a1")],
    },
    ifThens: [{ when: tpl(template.id, "when"), action: tpl(template.id, "then") }],
    creed: tpl(template.id, "creed"),
  };
}

/** The template's sections laid into a plan the trader already has: their words stay. */
export function mergeTemplate(plan: Plan, template: PlanTemplate): Plan {
  const from = planFromTemplate(template, plan.startBalance);
  const keep = <T>(mine: T[], theirs: T[]) => (mine.length ? mine : theirs);
  return {
    ...from,
    name: plan.name || from.name,
    goal: plan.goal,
    target: plan.target,
    markets: plan.markets,
    playbookIds: plan.playbookIds,
    routine: {
      before: keep(plan.routine.before, from.routine.before),
      after: keep(plan.routine.after, from.routine.after),
    },
    ifThens: keep(plan.ifThens, from.ifThens),
    creed: plan.creed || from.creed,
    entries: plan.entries,
    exits: plan.exits,
    psychology: plan.psychology,
    kpis: plan.kpis,
    sections: plan.sections,
    version: plan.version,
    changes: plan.changes,
  };
}

export interface PlaybookTemplate {
  id: string;
  style: PlaybookStyle;
  regime: Regime;
  direction: Direction;
  timeframe: string;
  /** Each condition's subject and relation, from the shared words (`plan.cond.*`). */
  conditions: { subject: string; relation: string; timeframe: string }[];
  weights: number[];
}

export const PLAYBOOK_TEMPLATES: readonly PlaybookTemplate[] = [
  {
    id: "reclaim",
    style: "pullback",
    regime: "trending",
    direction: "long",
    timeframe: "15m, 1h",
    conditions: [
      { subject: "price", relation: "closesAbove", timeframe: "1h" },
      { subject: "volume", relation: "isOver", timeframe: "" },
      { subject: "ema50", relation: "isAbove", timeframe: "4h" },
    ],
    weights: [40, 30, 30],
  },
  {
    id: "rangeBreak",
    style: "breakout",
    regime: "volatile",
    direction: "both",
    timeframe: "15m, 4h",
    conditions: [
      { subject: "price", relation: "closesAbove", timeframe: "4h" },
      { subject: "price", relation: "retests", timeframe: "15m" },
      { subject: "volume", relation: "isOver", timeframe: "" },
    ],
    weights: [35, 35, 30],
  },
  {
    id: "sweep",
    style: "liquidity",
    regime: "any",
    direction: "both",
    timeframe: "5m, 1h",
    conditions: [
      { subject: "price", relation: "sweeps", timeframe: "1h" },
      { subject: "price", relation: "closesAbove", timeframe: "5m" },
      { subject: "openInterest", relation: "drops", timeframe: "" },
    ],
    weights: [40, 30, 30],
  },
  {
    id: "fundingFade",
    style: "funding",
    regime: "volatile",
    direction: "short",
    timeframe: "1h, 4h",
    conditions: [
      { subject: "funding", relation: "isOver", timeframe: "" },
      { subject: "openInterest", relation: "rises", timeframe: "1h" },
      { subject: "price", relation: "closesBelow", timeframe: "1h" },
    ],
    weights: [40, 30, 30],
  },
];

const pbt = (id: string, part: string) => t(`plan.ptpl.${id}.${part}` as "plan.ptpl.reclaim.name");
export const playbookTemplateName = (id: string) => pbt(id, "name");
export const playbookTemplateDesc = (id: string) => pbt(id, "thesis");
export const conditionWord = (key: string) => t(`plan.cond.${key}` as "plan.cond.price");

/** A new playbook from a template, as a draft. */
export function playbookFromTemplate(template: PlaybookTemplate, riskPct: number): Playbook {
  const conditions: Condition[] = template.conditions.map((c, i) => ({
    id: newId().slice(0, 8),
    subject: conditionWord(c.subject),
    relation: conditionWord(c.relation),
    value: pbt(template.id, `v${i + 1}`),
    timeframe: c.timeframe,
    anyOf: false,
  }));
  const confluences: Confluence[] = template.weights.map((weight, i) => ({
    id: newId().slice(0, 8),
    text: pbt(template.id, `f${i + 1}`),
    weight,
  }));
  return {
    ...newPlaybook(),
    name: pbt(template.id, "name"),
    status: "draft",
    style: template.style,
    regime: template.regime,
    direction: template.direction,
    timeframe: template.timeframe,
    thesis: pbt(template.id, "thesis"),
    conditions,
    confluences,
    invalidIf: pbt(template.id, "invalid"),
    stop: pbt(template.id, "stop"),
    target: pbt(template.id, "target"),
    mistakes: [pbt(template.id, "mistake")],
    riskPct,
  };
}

/** Words offered as a condition's subject and relation. */
export const CONDITION_SUBJECTS = [
  "price",
  "volume",
  "ema50",
  "ema200",
  "funding",
  "openInterest",
  "rsi",
];
export const CONDITION_RELATIONS = [
  "closesAbove",
  "closesBelow",
  "isAbove",
  "isBelow",
  "isOver",
  "sweeps",
  "retests",
  "rises",
  "drops",
];
