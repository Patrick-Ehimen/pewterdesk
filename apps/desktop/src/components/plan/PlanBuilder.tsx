import { formatMoney, formatNumber, t } from "@pewterdesk/ui";
import { type ReactNode, useMemo, useState } from "react";
import {
  LuActivity,
  LuBookOpen,
  LuBrain,
  LuCalendarDays,
  LuChartColumn,
  LuCircleCheck,
  LuClock,
  LuCoins,
  LuEye,
  LuFileText,
  LuFlag,
  LuGitBranch,
  LuGlobe,
  LuHistory,
  LuLayers,
  LuLayoutGrid,
  LuNewspaper,
  LuPencil,
  LuPlus,
  LuRepeat,
  LuRotateCcw,
  LuScale,
  LuShield,
  LuSparkles,
  LuTarget,
  LuTrash2,
  LuTriangleAlert,
  LuX,
  LuZap,
} from "react-icons/lu";
import {
  defaultGrades,
  type Grade,
  HOLDINGS,
  newId,
  PLAN_STYLES,
  type Plan,
  type PlanStyle,
  SIZINGS,
  type Sizing,
} from "../../lib/journal";
import { avgR, byPlaybook, emptyGroup } from "../../lib/journalStats";
import {
  type Change,
  type Check,
  completion,
  type FirmLimits,
  PLAN_GROUPS,
  type PlanGroup,
  type PlanSectionId,
  planChanges,
  planChecks,
  planSections,
  planStates,
} from "../../lib/planBuilder";
import { PLAN_TEMPLATES } from "../../lib/planTemplates";
import {
  BuilderLayout,
  BuilderNav,
  ChoiceCard,
  DayStrip,
  goToSection,
  Labeled,
  type NavGroup,
  Section,
  TimeframeSelect,
  useSpy,
} from "./builderParts";
import { Dropdown } from "./Dropdown";
import { Panel, Ring, Track } from "./insightParts";
import { MarketPicker } from "./MarketPicker";
import type { PlanContext } from "./PlanPage";
import {
  ConfirmButton,
  LinesEditor,
  marketsLine,
  NumberInput,
  RText,
  StatusPill,
  TextArea,
} from "./parts";

const WEEKDAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;

const SECTION_ICONS: Record<PlanSectionId, ReactNode> = {
  style: <LuTarget size={14} aria-hidden />,
  goals: <LuFlag size={14} aria-hidden />,
  markets: <LuGlobe size={14} aria-hidden />,
  sessions: <LuCalendarDays size={14} aria-hidden />,
  sizing: <LuScale size={14} aria-hidden />,
  guardrails: <LuShield size={14} aria-hidden />,
  ifthen: <LuGitBranch size={14} aria-hidden />,
  playbooks: <LuBookOpen size={14} aria-hidden />,
  entries: <LuZap size={14} aria-hidden />,
  exits: <LuLayers size={14} aria-hidden />,
  routine: <LuRepeat size={14} aria-hidden />,
  psychology: <LuBrain size={14} aria-hidden />,
  review: <LuChartColumn size={14} aria-hidden />,
  words: <LuPencil size={14} aria-hidden />,
};

const STYLE_ICONS: Record<PlanStyle, ReactNode> = {
  scalper: <LuZap size={16} aria-hidden />,
  day: <LuClock size={16} aria-hidden />,
  swing: <LuActivity size={16} aria-hidden />,
  position: <LuLayers size={16} aria-hidden />,
  prop: <LuFlag size={16} aria-hidden />,
  news: <LuNewspaper size={16} aria-hidden />,
};

const SIZING_ICONS: Record<Sizing, ReactNode> = {
  fraction: <LuScale size={16} aria-hidden />,
  amount: <LuCoins size={16} aria-hidden />,
  volatility: <LuActivity size={16} aria-hidden />,
  kelly: <LuChartColumn size={16} aria-hidden />,
};

export type RuleMode = "enforced" | "warns" | "reminder";
export interface RuleRow {
  from: "rules" | "plan";
  name: string;
  limit: string;
  mode: RuleMode;
  today?: string;
}

/** The account's trading rules (Rust enforces them) and the plan's own (the journal marks them). */
export function ruleRows(ctx: PlanContext, plan: Plan): RuleRow[] {
  const rules = ctx.rules?.on ? ctx.rules.rules : undefined;
  const status = ctx.rulesStatus;
  const rows: RuleRow[] = [];
  if (rules) {
    const size = rules.challenge.size;
    rows.push(
      {
        from: "rules",
        name: t("plan.rule.dailyLoss"),
        limit: `${formatMoney((size * rules.challenge.dailyPct) / 100)} · ${rules.challenge.dailyPct}%`,
        mode: "enforced",
        today: status
          ? t("plan.rule.used", { v: formatMoney(Math.max(0, -status.dayPnl)) })
          : undefined,
      },
      {
        from: "rules",
        name: t("plan.rule.drawdown"),
        limit: `${rules.challenge.maxPct}%`,
        mode: "enforced",
      },
      {
        from: "rules",
        name: t("plan.riskPerTrade"),
        limit: `${rules.tradeLoss.pct}% · ${formatMoney((size * rules.tradeLoss.pct) / 100)}`,
        mode: rules.tradeLoss.mode === "stop" ? "enforced" : "warns",
      },
      {
        from: "rules",
        name: t("plan.rule.tradesPerDay"),
        limit: String(rules.tradesPerDay),
        mode: "enforced",
        today: status
          ? t("plan.rule.ofN", { n: status.tradesToday, of: rules.tradesPerDay })
          : undefined,
      },
      {
        from: "rules",
        name: t("plan.rule.hours"),
        limit: `${rules.hours.from}–${rules.hours.to} UTC`,
        mode: "enforced",
      },
    );
    if (rules.news.on)
      rows.push({
        from: "rules",
        name: t("plan.rule.news"),
        limit: `±${rules.news.minutes} min`,
        mode: "enforced",
      });
    if (rules.challenge.minDays > 0)
      rows.push({
        from: "rules",
        name: t("plan.rule.minDays"),
        limit: String(rules.challenge.minDays),
        mode: "reminder",
        today: status ? t("plan.rule.done", { n: status.tradingDays }) : undefined,
      });
  }
  rows.push(
    {
      from: "plan",
      name: t("plan.rule.session"),
      limit: `${plan.sessions.start}–${plan.sessions.end} UTC`,
      mode: "warns",
    },
    {
      from: "plan",
      name: t("plan.rule.playbooks"),
      limit: t("plan.rule.onlyN", { n: plan.playbookIds.length }),
      mode: "warns",
    },
  );
  if (plan.markets.length)
    rows.push({
      from: "plan",
      name: t("plan.rule.markets"),
      limit: marketsLine(plan.markets, ctx.markets, ctx.symbolFor),
      mode: "warns",
    });
  if (plan.maxTradesPerDay)
    rows.push({
      from: "plan",
      name: t("plan.rule.tradesPerDay"),
      limit: String(plan.maxTradesPerDay),
      mode: "warns",
    });
  if (plan.dailyStop)
    rows.push({
      from: "plan",
      name: t("plan.dailyStop"),
      limit: formatMoney(plan.dailyStop),
      mode: "warns",
    });
  if (plan.weeklyStop)
    rows.push({
      from: "plan",
      name: t("plan.b.weeklyStop"),
      limit: formatMoney(plan.weeklyStop),
      mode: "warns",
    });
  if (plan.maxLossesInRow)
    rows.push({
      from: "plan",
      name: t("plan.lossesInRow"),
      limit: String(plan.maxLossesInRow),
      mode: "warns",
    });
  return rows;
}

/** The firm's limits, where the account's trading rules are on. */
export function firmLimits(ctx: PlanContext): FirmLimits | undefined {
  const rules = ctx.rules?.on ? ctx.rules.rules : undefined;
  if (!rules) return undefined;
  return {
    dailyLoss: (rules.challenge.size * rules.challenge.dailyPct) / 100,
    riskPct: rules.tradeLoss.pct,
  };
}

/** What 1% of the account comes to: its equity now, or the balance the plan started from. */
const accountSize = (ctx: PlanContext, plan: Plan) => ctx.equity ?? plan.startBalance;

/** A grade's money at risk under the plan's sizing. */
function gradeMoney(plan: Plan, grade: Grade, size: number): number | undefined {
  if (plan.sizing === "amount")
    return plan.riskAmount > 0 && plan.riskPct > 0
      ? (plan.riskAmount * grade.riskPct) / plan.riskPct
      : undefined;
  return size > 0 ? (size * grade.riskPct) / 100 : undefined;
}

/**
 * The trading plan's builder (mockup 114): its sections down the left, each a
 * panel, the plan's figures along the top, and its health and versions on the
 * right. The draft is kept for the session; Publish saves it as the next
 * version.
 */
export function PlanBuilder({
  ctx,
  draft,
  onDraft,
  onDone,
  onTemplates,
  onPreview,
}: {
  ctx: PlanContext;
  draft: Plan;
  onDraft: (plan: Plan) => void;
  onDone: () => void;
  onTemplates: () => void;
  onPreview: () => void;
}) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const set = <K extends keyof Plan>(key: K, value: Plan[K]) => onDraft({ ...draft, [key]: value });
  const stored = ctx.plan;
  const version = (stored?.version ?? 0) + 1;
  const states = planSections(draft);
  const all = completion(planStates(draft));
  const firm = firmLimits(ctx);
  const checks = useMemo(
    () => planChecks(draft, ctx.playbooks, firm),
    [draft, ctx.playbooks, firm],
  );
  const changes = useMemo(() => planChanges(stored, draft), [stored, draft]);
  const blocked = checks.some((c) => c.tone === "block");
  const size = accountSize(ctx, draft);

  const groups: NavGroup[] = (Object.keys(PLAN_GROUPS) as PlanGroup[]).map((g) => ({
    label: t(`plan.b.group.${g}` as const),
    items: PLAN_GROUPS[g].map((id) => ({
      id,
      label: t(`plan.b.sec.${id}` as const),
      icon: SECTION_ICONS[id],
      done: states[id],
    })),
  }));
  if (draft.sections.length)
    groups.push({
      label: t("plan.b.group.custom"),
      items: draft.sections.map((s) => ({
        id: s.id,
        label: s.title || t("plan.b.untitledSection"),
        icon: <LuFileText size={14} aria-hidden />,
        done: s.body.trim() ? "done" : "empty",
      })),
    });
  const spy = useSpy(groups.flatMap((g) => g.items.map((i) => i.id)));

  const publish = async () => {
    setBusy(true);
    setError(undefined);
    const next: Plan = {
      ...draft,
      version,
      changes: [
        ...draft.changes,
        {
          version,
          at: Date.now(),
          note: note.trim() || (stored ? t("plan.plan.edited") : t("plan.plan.created")),
        },
      ],
    };
    try {
      await ctx.journal.savePlan(next);
      onDone();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const addSection = () => {
    const id = `s${newId().slice(0, 7)}`;
    set("sections", [...draft.sections, { id, title: "", body: "" }]);
    requestAnimationFrame(() => goToSection(id));
  };

  return (
    <div className="jr-view jb">
      <header className="jb-top">
        <div className="jb-top-title">
          <span className="jr-eyebrow">{t("plan.tab.plan")}</span>
          <h2 className="jr-title">{draft.name || t("plan.b.newPlan")}</h2>
        </div>
        <span className="jb-status">
          <span className="jb-status-dot" aria-hidden />
          {t("plan.b.draftKept")} · {t("plan.b.editingV", { v: version })}
        </span>
        <div className="jr-head-actions">
          <button type="button" className="jr-button" onClick={onDone}>
            {stored ? t("plan.discard") : t("plan.cancel")}
          </button>
          <button type="button" className="jr-button" onClick={onTemplates}>
            <LuLayoutGrid size={13} aria-hidden /> {t("plan.b.templates")}
          </button>
          <button type="button" className="jr-button" onClick={onPreview}>
            <LuEye size={13} aria-hidden /> {t("plan.b.preview")}
          </button>
          <button
            type="button"
            className="jr-button jr-primary"
            disabled={busy || blocked}
            onClick={() => void publish()}
          >
            {busy ? t("plan.saving") : t("plan.b.publishV", { v: version })}
          </button>
        </div>
      </header>
      {error && <p className="jr-error">{error}</p>}

      <BuilderLayout>
        <BuilderNav
          icon={<LuShield size={15} aria-hidden />}
          title={draft.name || t("plan.b.newPlan")}
          sub={[
            draft.styles.map((s) => t(`plan.b.style.${s}` as const)).join(" · "),
            t("plan.b.vDraft", { v: version }),
          ]
            .filter(Boolean)
            .join(" · ")}
          doneLabel={t("plan.b.planComplete")}
          done={all.done}
          total={all.total}
          share={all.share}
          groups={groups}
          active={spy}
          onAdd={addSection}
          addLabel={t("plan.b.addSection")}
        />

        <div className="jb-main">
          <TopFigures ctx={ctx} plan={draft} firm={firm} />

          <Section
            id="style"
            icon={SECTION_ICONS.style}
            title={t("plan.b.sec.style")}
            sub={t("plan.b.styleSub")}
          >
            <div className="jb-choices jb-choices-6">
              {PLAN_STYLES.map((s) => {
                const on = draft.styles.includes(s);
                return (
                  <ChoiceCard
                    key={s}
                    icon={STYLE_ICONS[s]}
                    title={t(`plan.b.style.${s}` as const)}
                    line={t(`plan.b.styleLine.${s}` as const)}
                    on={on}
                    onClick={() => {
                      const styles = on
                        ? draft.styles.filter((x) => x !== s)
                        : [...draft.styles, s];
                      // A style picked fills in its horizon; nothing is locked to it.
                      const tpl = on ? undefined : PLAN_TEMPLATES.find((x) => x.id === s);
                      onDraft({
                        ...draft,
                        styles,
                        ...(tpl ? { holding: tpl.holding, timeframes: tpl.timeframes } : {}),
                      });
                    }}
                  />
                );
              })}
            </div>
            <div className="jb-fields jb-fields-4">
              <Labeled label={t("plan.b.holding")}>
                <Dropdown
                  label={t("plan.b.holding")}
                  value={draft.holding}
                  options={HOLDINGS.map((h) => ({
                    value: h,
                    label: t(`plan.b.hold.${h}` as const),
                  }))}
                  onChange={(v) => set("holding", v)}
                />
              </Labeled>
              <Labeled label={t("plan.b.timeframes")}>
                <TimeframeSelect
                  label={t("plan.b.timeframes")}
                  value={draft.timeframes}
                  onChange={(v) => set("timeframes", v)}
                />
              </Labeled>
              <Labeled label={t("plan.b.directions")}>
                <Dropdown
                  label={t("plan.b.directions")}
                  value={draft.direction}
                  options={(["both", "long", "short"] as const).map((d) => ({
                    value: d,
                    label: t(`plan.b.dir.${d}` as const),
                  }))}
                  onChange={(v) => set("direction", v)}
                />
              </Labeled>
              <Labeled label={t("plan.b.reviewDay")}>
                <ReviewDay value={draft.reviewDay} onChange={(v) => set("reviewDay", v)} />
              </Labeled>
            </div>
          </Section>

          <Section
            id="goals"
            icon={SECTION_ICONS.goals}
            title={t("plan.b.sec.goals")}
            sub={t("plan.b.goalsSub")}
          >
            <div className="jb-fields jb-fields-2">
              <Labeled label={t("plan.name")} wide>
                <input
                  className="pd-input"
                  value={draft.name}
                  placeholder={t("plan.plan.namePh")}
                  onChange={(e) => set("name", e.target.value)}
                />
              </Labeled>
              <Labeled label={t("plan.plan.goal")} wide>
                <TextArea
                  value={draft.goal}
                  rows={2}
                  onChange={(v) => set("goal", v)}
                  placeholder={t("plan.plan.goalPh")}
                  label={t("plan.plan.goal")}
                />
              </Labeled>
              <Labeled label={t("plan.plan.target")}>
                <NumberInput
                  label={t("plan.plan.target")}
                  prefix="$"
                  min={0}
                  value={draft.target || undefined}
                  onChange={(v) => set("target", v ?? 0)}
                />
              </Labeled>
              <Labeled
                label={t("plan.plan.startBalance")}
                hint={t("plan.plan.equityNow", {
                  v: ctx.equity === undefined ? "-" : formatNumber(ctx.equity, 2),
                })}
              >
                <input
                  className="pd-input pd-num jr-readonly"
                  readOnly
                  tabIndex={-1}
                  aria-label={t("plan.plan.startBalance")}
                  value={draft.startBalance ? `$${formatNumber(draft.startBalance, 2)}` : "-"}
                />
              </Labeled>
            </div>
          </Section>

          <Section
            id="markets"
            icon={SECTION_ICONS.markets}
            title={t("plan.b.sec.markets")}
            sub={t("plan.plan.marketsHint")}
          >
            <MarketPicker ctx={ctx} picked={draft.markets} onChange={(m) => set("markets", m)} />
          </Section>

          <Section
            id="sessions"
            icon={SECTION_ICONS.sessions}
            title={t("plan.b.sec.sessions")}
            sub={t("plan.plan.sessionsHint")}
          >
            <div className="jb-days">
              {WEEKDAYS.map((d, i) => (
                <button
                  key={d}
                  type="button"
                  className="jb-tf"
                  aria-pressed={draft.sessions.days[i]}
                  onClick={() =>
                    set("sessions", {
                      ...draft.sessions,
                      days: draft.sessions.days.map((on, j) => (j === i ? !on : on)),
                    })
                  }
                >
                  {t(`plan.day.${d}` as const)}
                </button>
              ))}
            </div>
            <div className="jb-fields jb-fields-3">
              <Labeled label={t("plan.plan.from")}>
                <input
                  className="pd-input"
                  type="time"
                  value={draft.sessions.start}
                  onChange={(e) => set("sessions", { ...draft.sessions, start: e.target.value })}
                />
              </Labeled>
              <Labeled label={t("plan.plan.to")}>
                <input
                  className="pd-input"
                  type="time"
                  value={draft.sessions.end}
                  onChange={(e) => set("sessions", { ...draft.sessions, end: e.target.value })}
                />
              </Labeled>
              <Labeled label={t("plan.plan.utc")}>
                <span className="jb-strip-wrap">
                  <DayStrip start={draft.sessions.start} end={draft.sessions.end} />
                  <span className="jb-strip-hours" aria-hidden>
                    {["00", "06", "12", "18", "24"].map((h) => (
                      <span key={h}>{h}</span>
                    ))}
                  </span>
                </span>
              </Labeled>
            </div>
          </Section>

          <SizingSection ctx={ctx} draft={draft} onDraft={onDraft} size={size} />

          <Guardrails ctx={ctx} draft={draft} onDraft={onDraft} size={size} />

          <Section
            id="ifthen"
            icon={SECTION_ICONS.ifthen}
            title={t("plan.b.sec.ifthen")}
            sub={t("plan.b.ifthenSub")}
            actions={
              <button
                type="button"
                className="jr-button jr-quiet"
                onClick={() => set("ifThens", [...draft.ifThens, { when: "", action: "" }])}
              >
                <LuPlus size={13} aria-hidden /> {t("plan.b.rule")}
              </button>
            }
          >
            {draft.ifThens.length === 0 && <p className="jb-hint">{t("plan.b.noIfThen")}</p>}
            <div className="jb-ifthens">
              {draft.ifThens.map((x, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: rules have no identity but their place
                <div key={i} className="jb-ifthen">
                  <span className="jb-ifthen-tag">{t("plan.b.if")}</span>
                  <input
                    className="pd-input"
                    value={x.when}
                    placeholder={t("plan.plan.whenPh")}
                    aria-label={t("plan.plan.whenPh")}
                    onChange={(e) =>
                      set(
                        "ifThens",
                        draft.ifThens.map((y, j) => (j === i ? { ...y, when: e.target.value } : y)),
                      )
                    }
                  />
                  <span className="jb-ifthen-tag">{t("plan.b.then")}</span>
                  <input
                    className="pd-input"
                    value={x.action}
                    placeholder={t("plan.plan.thenPh")}
                    aria-label={t("plan.plan.thenPh")}
                    onChange={(e) =>
                      set(
                        "ifThens",
                        draft.ifThens.map((y, j) =>
                          j === i ? { ...y, action: e.target.value } : y,
                        ),
                      )
                    }
                  />
                  <button
                    type="button"
                    className="jr-icon"
                    aria-label={t("plan.remove", { name: x.when || String(i + 1) })}
                    onClick={() =>
                      set(
                        "ifThens",
                        draft.ifThens.filter((_, j) => j !== i),
                      )
                    }
                  >
                    <LuX size={13} aria-hidden />
                  </button>
                </div>
              ))}
            </div>
          </Section>

          <PlaybookPicker ctx={ctx} draft={draft} onDraft={onDraft} />

          <Section
            id="entries"
            icon={SECTION_ICONS.entries}
            title={t("plan.b.sec.entries")}
            sub={t("plan.b.entriesSub")}
          >
            <LinesEditor
              lines={draft.entries}
              label={t("plan.b.sec.entries")}
              placeholder={t("plan.b.addEntry")}
              onChange={(v) => set("entries", v)}
            />
          </Section>

          <Section
            id="exits"
            icon={SECTION_ICONS.exits}
            title={t("plan.b.sec.exits")}
            sub={t("plan.b.exitsSub")}
          >
            <LinesEditor
              lines={draft.exits}
              label={t("plan.b.sec.exits")}
              placeholder={t("plan.b.addExit")}
              onChange={(v) => set("exits", v)}
            />
          </Section>

          <Section
            id="routine"
            icon={SECTION_ICONS.routine}
            title={t("plan.b.sec.routine")}
            sub={t("plan.b.routineSub")}
          >
            <div className="jb-fields jb-fields-2">
              <Labeled label={t("plan.plan.before")}>
                <LinesEditor
                  lines={draft.routine.before}
                  label={t("plan.plan.before")}
                  onChange={(before) => set("routine", { ...draft.routine, before })}
                />
              </Labeled>
              <Labeled label={t("plan.plan.after")}>
                <LinesEditor
                  lines={draft.routine.after}
                  label={t("plan.plan.after")}
                  onChange={(after) => set("routine", { ...draft.routine, after })}
                />
              </Labeled>
            </div>
          </Section>

          <Section
            id="psychology"
            icon={SECTION_ICONS.psychology}
            title={t("plan.b.sec.psychology")}
            sub={t("plan.b.psychologySub")}
          >
            <LinesEditor
              lines={draft.psychology}
              label={t("plan.b.sec.psychology")}
              placeholder={t("plan.b.addState")}
              onChange={(v) => set("psychology", v)}
            />
          </Section>

          <Section
            id="review"
            icon={SECTION_ICONS.review}
            title={t("plan.b.sec.review")}
            sub={t("plan.b.reviewSub")}
          >
            <div className="jb-fields jb-fields-review">
              <Labeled label={t("plan.b.reviewDay")}>
                <ReviewDay value={draft.reviewDay} onChange={(v) => set("reviewDay", v)} />
              </Labeled>
              <Labeled label={t("plan.b.kpis")} wide>
                <LinesEditor
                  lines={draft.kpis}
                  label={t("plan.b.kpis")}
                  placeholder={t("plan.b.addKpi")}
                  onChange={(v) => set("kpis", v)}
                />
              </Labeled>
            </div>
          </Section>

          <Section
            id="words"
            icon={SECTION_ICONS.words}
            title={t("plan.b.sec.words")}
            sub={t("plan.b.wordsSub")}
          >
            <TextArea
              value={draft.creed}
              rows={3}
              onChange={(v) => set("creed", v)}
              placeholder={t("plan.plan.creedPh")}
              label={t("plan.plan.ownWords")}
            />
          </Section>

          {draft.sections.map((s) => (
            <Section
              key={s.id}
              id={s.id}
              icon={<LuFileText size={14} aria-hidden />}
              title={s.title || t("plan.b.untitledSection")}
              actions={
                <button
                  type="button"
                  className="jr-icon"
                  aria-label={t("plan.remove", { name: s.title || t("plan.b.untitledSection") })}
                  onClick={() =>
                    set(
                      "sections",
                      draft.sections.filter((x) => x.id !== s.id),
                    )
                  }
                >
                  <LuTrash2 size={13} aria-hidden />
                </button>
              }
            >
              <div className="jb-fields">
                <Labeled label={t("plan.b.sectionTitle")} wide>
                  <input
                    className="pd-input"
                    value={s.title}
                    placeholder={t("plan.b.sectionTitlePh")}
                    onChange={(e) =>
                      set(
                        "sections",
                        draft.sections.map((x) =>
                          x.id === s.id ? { ...x, title: e.target.value } : x,
                        ),
                      )
                    }
                  />
                </Labeled>
                <TextArea
                  value={s.body}
                  rows={4}
                  label={s.title || t("plan.b.untitledSection")}
                  onChange={(body) =>
                    set(
                      "sections",
                      draft.sections.map((x) => (x.id === s.id ? { ...x, body } : x)),
                    )
                  }
                />
              </div>
            </Section>
          ))}
        </div>

        <aside className="jb-rail">
          <Health checks={checks} share={all.share} ctx={ctx} />
          <Versions
            stored={stored}
            version={version}
            changes={changes}
            note={note}
            onNote={setNote}
          />
        </aside>
      </BuilderLayout>
    </div>
  );
}

function ReviewDay({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  return (
    <Dropdown
      label={t("plan.b.reviewDay")}
      value={value}
      options={[
        { value: -1, label: t("plan.b.noReview") },
        ...WEEKDAYS.map((d, i) => ({
          value: i,
          label: t("plan.b.every", { day: t(`plan.day.${d}` as const) }),
        })),
      ]}
      onChange={onChange}
    />
  );
}

/** The plan's figures along the top: risk, the daily stop, trades and the session. */
function TopFigures({ ctx, plan, firm }: { ctx: PlanContext; plan: Plan; firm?: FirmLimits }) {
  const size = accountSize(ctx, plan);
  const a = plan.grades.find((g) => g.name === "A") ?? plan.grades[0];
  const money = a ? gradeMoney(plan, a, size) : undefined;
  const stopPct = plan.startBalance > 0 ? (plan.dailyStop / plan.startBalance) * 100 : undefined;
  const firmPct =
    firm && plan.startBalance > 0 ? (firm.dailyLoss / plan.startBalance) * 100 : undefined;
  return (
    <div className="jb-figures">
      <div className="jb-fig">
        <span className="jb-label">{t("plan.riskPerTrade")}</span>
        <strong className="pd-num">
          {formatNumber(plan.riskPct, 2)}
          <small>%</small>
        </strong>
        <span className="jb-muted">
          {money === undefined ? "-" : t("plan.b.aGrade", { v: formatMoney(money) })}
        </span>
      </div>
      <div className="jb-fig">
        <span className="jb-label">{t("plan.dailyStop")}</span>
        <strong className="pd-num">
          {plan.dailyStop ? (
            stopPct === undefined ? (
              formatMoney(plan.dailyStop)
            ) : (
              <>
                {formatNumber(stopPct, 2)}
                <small>%</small>
              </>
            )
          ) : (
            "-"
          )}
        </strong>
        {firmPct !== undefined && stopPct !== undefined ? (
          <>
            <Track share={stopPct / Math.max(firmPct, 1e-9)} accent />
            <span className="jb-muted">
              {t("plan.b.firmAllows", { v: formatNumber(firmPct, 2) })}
            </span>
          </>
        ) : (
          <span className="jb-muted">
            {plan.dailyStop ? formatMoney(plan.dailyStop) : t("plan.b.noStop")}
          </span>
        )}
      </div>
      <div className="jb-fig">
        <span className="jb-label">{t("plan.rule.tradesPerDay")}</span>
        <strong className="pd-num">
          {plan.maxTradesPerDay || "-"}
          {plan.maxTradesPerDay > 0 && <small> {t("plan.b.max")}</small>}
        </strong>
        <span className="jb-muted">
          {plan.maxLossesInRow
            ? t("plan.b.lossesLock", { n: plan.maxLossesInRow })
            : t("plan.b.noLimit")}
        </span>
      </div>
      <div className="jb-fig">
        <span className="jb-label">{t("plan.b.sessionsUtc")}</span>
        <span className="jb-strip-wrap">
          <DayStrip start={plan.sessions.start} end={plan.sessions.end} />
          <span className="jb-strip-hours" aria-hidden>
            {["00", "06", "12", "18", "24"].map((h) => (
              <span key={h}>{h}</span>
            ))}
          </span>
        </span>
        <span className="jb-muted pd-num">
          {plan.sessions.start}–{plan.sessions.end} ·{" "}
          {t("plan.b.daysN", { n: plan.sessions.days.filter(Boolean).length })}
        </span>
      </div>
    </div>
  );
}

/** A limit on the meter: where it sits, as a share of the account, and whose it is. */
interface Mark {
  key: string;
  pct: number;
  label: string;
  firm?: boolean;
}

/**
 * Where the day and the week stop (mockup 114): the loss limits on one scale,
 * the trader's own above it and the trading rules' below, today's loss along
 * it; then each limit as a card, the plan's to edit, the rules' to read.
 */
function Guardrails({
  ctx,
  draft,
  onDraft,
  size,
}: {
  ctx: PlanContext;
  draft: Plan;
  onDraft: (plan: Plan) => void;
  size: number;
}) {
  const set = <K extends keyof Plan>(key: K, value: Plan[K]) => onDraft({ ...draft, [key]: value });
  const rules = ctx.rules?.on ? ctx.rules.rules : undefined;
  const balance = draft.startBalance > 0 ? draft.startBalance : size;
  const pctOf = (money: number) => (balance > 0 ? (money / balance) * 100 : 0);

  const marks: Mark[] = [];
  if (draft.dailyStop > 0)
    marks.push({ key: "day", pct: pctOf(draft.dailyStop), label: t("plan.b.meter.day") });
  if (draft.weeklyStop > 0)
    marks.push({ key: "week", pct: pctOf(draft.weeklyStop), label: t("plan.b.meter.week") });
  if (rules) {
    marks.push({
      key: "firmDay",
      pct: rules.challenge.dailyPct,
      label: t("plan.b.meter.firmDay"),
      firm: true,
    });
    if (rules.challenge.maxPct > 0)
      marks.push({
        key: "firmMax",
        pct: rules.challenge.maxPct,
        label: t("plan.b.meter.firmMax"),
        firm: true,
      });
  }
  const dayPnl = ctx.rulesStatus?.dayPnl;
  const lost = dayPnl !== undefined && dayPnl < 0 ? pctOf(-dayPnl) : 0;
  const scale = Math.max(1, Math.ceil(Math.max(lost, ...marks.map((m) => m.pct)) * 1.15));
  const at = (pct: number) => `${Math.min(100, (pct / scale) * 100)}%`;
  // Labels too close to the one before them on their side go up (or down) a row,
  // and those at either end keep inside the meter.
  const placed = [...marks]
    .sort((a, b) => a.pct - b.pct)
    .reduce<(Mark & { row: number; edge?: "start" | "end" })[]>((out, m) => {
      const prev = [...out].reverse().find((x) => !!x.firm === !!m.firm);
      const row = prev && prev.row === 0 && (m.pct - prev.pct) / scale < 0.16 ? 1 : 0;
      const share = m.pct / scale;
      const edge = share < 0.08 ? "start" : share > 0.88 ? "end" : undefined;
      out.push({ ...m, row, edge });
      return out;
    }, []);
  const stacked = placed.some((m) => m.row && !m.firm);
  const ownStop = marks.find((m) => m.key === "day");
  const firmDay = marks.find((m) => m.key === "firmDay");

  const mine: {
    key: string;
    name: string;
    act: string;
    value: number;
    onChange: (v: number) => void;
    prefix?: string;
    hint?: string;
  }[] = [
    {
      key: "day",
      name: t("plan.dailyStop"),
      act: t("plan.b.act.day"),
      value: draft.dailyStop,
      onChange: (v) => set("dailyStop", v),
      prefix: "$",
      hint:
        draft.dailyStop > 0 && balance > 0
          ? t("plan.b.ofBalance", { v: formatNumber(pctOf(draft.dailyStop), 2) })
          : undefined,
    },
    {
      key: "week",
      name: t("plan.b.weeklyStop"),
      act: t("plan.b.act.week"),
      value: draft.weeklyStop,
      onChange: (v) => set("weeklyStop", v),
      prefix: "$",
      hint:
        draft.weeklyStop > 0 && balance > 0
          ? t("plan.b.ofBalance", { v: formatNumber(pctOf(draft.weeklyStop), 2) })
          : undefined,
    },
    {
      key: "trades",
      name: t("plan.rule.tradesPerDay"),
      act: t("plan.b.act.trades"),
      value: draft.maxTradesPerDay,
      onChange: (v) => set("maxTradesPerDay", Math.round(v)),
    },
    {
      key: "losses",
      name: t("plan.lossesInRow"),
      act: t("plan.b.act.losses"),
      value: draft.maxLossesInRow,
      onChange: (v) => set("maxLossesInRow", Math.round(v)),
    },
  ];
  const firmRows = ruleRows(ctx, draft).filter((r) => r.from === "rules");

  return (
    <Section
      id="guardrails"
      icon={SECTION_ICONS.guardrails}
      title={t("plan.b.sec.guardrails")}
      sub={t("plan.b.guardrailsSub")}
    >
      {marks.length > 0 || lost > 0 ? (
        <div className="jb-meter" data-stack={stacked || undefined}>
          <div className="jb-meter-track">
            {ownStop && (
              <span
                className="jb-meter-lock"
                style={{
                  left: at(ownStop.pct),
                  right:
                    firmDay && firmDay.pct > ownStop.pct ? `calc(100% - ${at(firmDay.pct)})` : 0,
                }}
              />
            )}
            {firmDay && (
              <span className="jb-meter-firm" style={{ left: at(firmDay.pct), right: 0 }} />
            )}
            {lost > 0 && <span className="jb-meter-now" style={{ width: at(lost) }} />}
          </div>
          {placed.map((m) => (
            <span
              key={m.key}
              className="jb-meter-mark"
              data-firm={m.firm || undefined}
              data-row={m.row || undefined}
              data-edge={m.edge}
              style={{ left: at(m.pct) }}
            >
              <span className="jb-meter-label">
                <b className="pd-num">{formatNumber(m.pct, 2)}%</b>
                {m.label}
              </span>
            </span>
          ))}
          <div className="jb-meter-axis">
            {lost > 0 ? (
              <span className="jb-meter-today pd-num">
                −{formatNumber(lost, 2)}% {t("plan.b.meter.today")}
              </span>
            ) : (
              <span className="pd-num">0%</span>
            )}
            <span className="pd-num">{t("plan.b.meter.axis", { v: scale })}</span>
          </div>
        </div>
      ) : (
        <p className="jb-hint">{t("plan.b.meter.empty")}</p>
      )}

      <div className="jb-limits">
        {mine.map((l) => (
          <div key={l.key} className="jb-limit">
            <span className="jb-limit-top">
              <span className="jb-limit-src">{t("plan.b.limit.mine")}</span>
              <span className="jb-limit-lv" data-mode="marks">
                {t("plan.b.limit.marks")}
              </span>
            </span>
            <span className="jb-limit-name">{l.name}</span>
            <span className="jb-limit-value">
              <NumberInput
                label={l.name}
                prefix={l.prefix}
                min={0}
                step={l.prefix ? "any" : 1}
                value={l.value || undefined}
                onChange={(v) => l.onChange(v ?? 0)}
              />
            </span>
            <span className="jb-limit-act">{l.hint ?? l.act}</span>
          </div>
        ))}
        {firmRows.map((r) => (
          <div key={r.name} className="jb-limit" data-firm>
            <span className="jb-limit-top">
              <span className="jb-limit-src">{t("plan.b.limit.rules")}</span>
              <span className="jb-limit-lv" data-mode={r.mode}>
                {t(`plan.mode.${r.mode}` as const)}
              </span>
            </span>
            <span className="jb-limit-name">{r.name}</span>
            <b className="jb-limit-fixed pd-num">{r.limit}</b>
            <span className="jb-limit-act">{r.today ?? t("plan.b.limit.fromRules")}</span>
          </div>
        ))}
        <button type="button" className="jb-limit jb-limit-link" onClick={ctx.onOpenRules}>
          <span className="jb-limit-name">{t("plan.plan.tradingRules")}</span>
          <span className="jb-limit-act">
            {rules ? t("plan.b.limit.editRules") : t("plan.plan.noRules")}
          </span>
        </button>
      </div>
    </Section>
  );
}

/** How much a trade risks: the method, the base, and each grade's share and target. */
function SizingSection({
  ctx,
  draft,
  onDraft,
  size,
}: {
  ctx: PlanContext;
  draft: Plan;
  onDraft: (plan: Plan) => void;
  size: number;
}) {
  const set = <K extends keyof Plan>(key: K, value: Plan[K]) => onDraft({ ...draft, [key]: value });
  const setGrade = (id: string, patch: Partial<Grade>) =>
    set(
      "grades",
      draft.grades.map((g) => (g.id === id ? { ...g, ...patch } : g)),
    );
  const topRisk = Math.max(0.01, ...draft.grades.map((g) => g.riskPct));
  const sorted = [...draft.grades].sort((a, b) => b.minScore - a.minScore);
  return (
    <Section
      id="sizing"
      icon={SECTION_ICONS.sizing}
      title={t("plan.b.sec.sizing")}
      sub={size > 0 ? t("plan.b.sizingSub", { v: formatMoney(size) }) : t("plan.b.sizingSubNone")}
      actions={
        <button
          type="button"
          className="jr-button jr-quiet"
          title={t("plan.b.resetGradesHint")}
          onClick={() => set("grades", defaultGrades(draft.riskPct))}
        >
          <LuRotateCcw size={13} aria-hidden /> {t("plan.b.resetGrades")}
        </button>
      }
    >
      <div className="jb-choices jb-choices-4">
        {SIZINGS.map((s) => (
          <ChoiceCard
            key={s}
            icon={SIZING_ICONS[s]}
            title={t(`plan.b.sizing.${s}` as const)}
            line={t(`plan.b.sizingLine.${s}` as const)}
            on={draft.sizing === s}
            onClick={() => set("sizing", s)}
          />
        ))}
      </div>
      <div className="jb-baserow">
        <span className="jb-label">{t("plan.b.baseRisk")}</span>
        <NumberInput
          label={t("plan.b.baseRisk")}
          unit="%"
          min={0}
          max={100}
          value={draft.riskPct}
          onChange={(v) => set("riskPct", v ?? 0)}
        />
        {draft.sizing === "amount" && (
          <>
            <span className="jb-label">{t("plan.b.riskAmount")}</span>
            <NumberInput
              label={t("plan.b.riskAmount")}
              prefix="$"
              min={0}
              value={draft.riskAmount || undefined}
              onChange={(v) => set("riskAmount", v ?? 0)}
            />
          </>
        )}
        <span className="jb-hint">
          {draft.sizing === "volatility" || draft.sizing === "kelly"
            ? t(`plan.b.sizingNote.${draft.sizing}` as const)
            : t("plan.b.baseRiskHint")}
        </span>
      </div>
      <div className="jb-grades">
        {sorted.map((g, i) => {
          const money = gradeMoney(draft, g, size);
          const top = i === 0;
          // A grade runs up to the score where the one above it starts.
          const upTo = top ? 100 : Math.max(g.minScore, (sorted[i - 1]?.minScore ?? 101) - 1);
          return (
            <div key={g.id} className="jb-grade" data-top={top || undefined}>
              <input
                className="jb-grade-name"
                value={g.name}
                maxLength={4}
                aria-label={t("plan.b.gradeName")}
                onChange={(e) => setGrade(g.id, { name: e.target.value })}
              />
              <span className="jb-grade-when">
                <input
                  className="jb-inline"
                  value={g.when}
                  placeholder={t("plan.b.gradeWhenPh")}
                  aria-label={t("plan.b.gradeWhen", { g: g.name })}
                  onChange={(e) => setGrade(g.id, { when: e.target.value })}
                />
                <span className="jb-grade-score">
                  {t("plan.b.scoreWord")}
                  <NumberInput
                    label={t("plan.b.scoreFrom")}
                    min={0}
                    max={100}
                    step={1}
                    value={g.minScore}
                    onChange={(v) => setGrade(g.id, { minScore: v ?? 0 })}
                  />
                  <span className="pd-num">–{upTo}</span>
                </span>
              </span>
              <span className="jb-grade-bar">
                <Track share={g.riskPct / topRisk} accent={top} />
              </span>
              <span className="jb-grade-risk">
                <NumberInput
                  label={t("plan.b.gradeRisk", { g: g.name })}
                  unit="%"
                  min={0}
                  max={100}
                  value={g.riskPct}
                  onChange={(v) => setGrade(g.id, { riskPct: v ?? 0 })}
                />
                <span className="jb-muted pd-num">
                  {money === undefined ? "-" : formatMoney(money)}
                </span>
              </span>
              <span className="jb-grade-target">
                <NumberInput
                  label={t("plan.b.gradeTarget", { g: g.name })}
                  unit="R"
                  min={0}
                  max={100}
                  value={g.targetR || undefined}
                  onChange={(v) => setGrade(g.id, { targetR: v ?? 0 })}
                />
              </span>
              <button
                type="button"
                className="jr-icon jb-grade-x"
                aria-label={t("plan.remove", { name: g.name })}
                onClick={() =>
                  set(
                    "grades",
                    draft.grades.filter((x) => x.id !== g.id),
                  )
                }
              >
                <LuX size={13} aria-hidden />
              </button>
            </div>
          );
        })}
        {draft.grades.length < 8 && (
          <button
            type="button"
            className="jr-add"
            onClick={() =>
              set("grades", [
                ...draft.grades,
                {
                  id: `g${newId().slice(0, 7)}`,
                  name: "C",
                  when: "",
                  minScore: 30,
                  riskPct: Math.round(draft.riskPct * 25) / 100,
                  targetR: 1,
                },
              ])
            }
          >
            <LuPlus size={12} aria-hidden /> {t("plan.b.addGrade")}
          </button>
        )}
        <p className="jb-hint">{t("plan.b.belowGrades")}</p>
      </div>
      {ctx.plan && ctx.plan.riskPct !== draft.riskPct && (
        <p className="jb-hint">{t("plan.b.baseChanged", { v: ctx.plan.riskPct })}</p>
      )}
    </Section>
  );
}

function PlaybookPicker({
  ctx,
  draft,
  onDraft,
}: {
  ctx: PlanContext;
  draft: Plan;
  onDraft: (plan: Plan) => void;
}) {
  const stats = useMemo(() => byPlaybook(ctx.trades.map((x) => x.note)), [ctx.trades]);
  const list = [...ctx.playbooks.entries()].filter(
    ([id, p]) => p.status !== "retired" || draft.playbookIds.includes(id),
  );
  const toggle = (id: string) =>
    onDraft({
      ...draft,
      playbookIds: draft.playbookIds.includes(id)
        ? draft.playbookIds.filter((x) => x !== id)
        : [...draft.playbookIds, id],
    });
  return (
    <Section
      id="playbooks"
      icon={SECTION_ICONS.playbooks}
      title={t("plan.b.sec.playbooks")}
      sub={t("plan.b.playbooksSub")}
      actions={
        <button type="button" className="jr-link" onClick={() => ctx.goTo("playbooks")}>
          {t("plan.x.openPlaybooks")}
        </button>
      }
    >
      {list.length === 0 && <p className="jb-hint">{t("plan.plan.noPlaybooksYet")}</p>}
      <div className="jb-pbpick">
        {list.map(([id, p]) => {
          const on = draft.playbookIds.includes(id);
          return (
            <button
              key={id}
              type="button"
              className="jb-pbpick-item"
              aria-pressed={on}
              onClick={() => toggle(id)}
            >
              <span className="jb-check" aria-hidden>
                {on && <LuCircleCheck size={14} />}
              </span>
              <span className="jb-pbpick-name">
                <strong>{p.name || t("plan.playbook.untitled")}</strong>
                <span className="jb-muted">
                  {[t(`plan.dir.${p.direction}` as const), p.timeframe].join(" · ")}
                </span>
              </span>
              {!p.invalidIf.trim() && (
                <span className="jb-warnchip" title={t("plan.b.check.noInvalidationOne")}>
                  <LuTriangleAlert size={11} aria-hidden />
                </span>
              )}
              <StatusPill status={p.status} />
              <RText r={avgR(stats.get(id)?.group ?? emptyGroup())} />
            </button>
          );
        })}
      </div>
    </Section>
  );
}

function Health({
  checks,
  share,
  ctx,
}: {
  checks: readonly Check[];
  share: number;
  ctx: PlanContext;
}) {
  const warns = checks.filter((c) => c.tone === "warn").length;
  const blocks = checks.filter((c) => c.tone === "block").length;
  const oks = checks.filter((c) => c.tone === "ok").length;
  return (
    <Panel
      className="jx-accent"
      icon={<LuSparkles size={15} aria-hidden />}
      title={t("plan.b.health")}
      sub={t("plan.b.healthSub")}
    >
      <div className="jb-health">
        <Ring value={share * 100} size={104}>
          <strong className="pd-num">
            {Math.round(share * 100)}
            <small>%</small>
          </strong>
        </Ring>
        <ul className="jb-health-legend">
          <li data-tone="ok">{t("plan.b.nPassed", { n: oks })}</li>
          <li data-tone="warn">{t("plan.b.nWarnings", { n: warns })}</li>
          <li data-tone="block">
            {blocks ? t("plan.b.nBlocking", { n: blocks }) : t("plan.b.nothingBlocking")}
          </li>
        </ul>
      </div>
      <ul className="jb-checks">
        {checks.map((c) => (
          <li key={c.code} data-tone={c.tone}>
            <span className="jb-check-dot" aria-hidden>
              {c.tone === "ok" && <LuCircleCheck size={13} />}
              {c.tone !== "ok" && <LuTriangleAlert size={13} />}
            </span>
            <span>{t(`plan.b.check.${c.code}` as const, { n: c.n ?? 0 })}</span>
            {c.section && (
              <button
                type="button"
                className="jr-link"
                onClick={() =>
                  c.section === "playbooksTab"
                    ? ctx.goTo("playbooks")
                    : goToSection(c.section as string)
                }
              >
                {t("plan.b.checkGo")}
              </button>
            )}
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function changeText(c: Change): ReactNode {
  const field = c.field.startsWith("grade:")
    ? t("plan.b.gradeN", { g: c.field.slice(6) })
    : t(`plan.b.field.${c.field}` as "plan.b.field.riskPct");
  if (c.kind === "change")
    return c.field === "creed" ? (
      field
    ) : (
      <>
        {field} <s>{c.from}</s> {c.to}
      </>
    );
  return (
    <>
      {field}: {c.text}
    </>
  );
}

function Versions({
  stored,
  version,
  changes,
  note,
  onNote,
}: {
  stored?: Plan;
  version: number;
  changes: readonly Change[];
  note: string;
  onNote: (v: string) => void;
}) {
  const past = [...(stored?.changes ?? [])].reverse().slice(0, 5);
  return (
    <Panel
      icon={<LuHistory size={15} aria-hidden />}
      title={t("plan.b.versions")}
      sub={t("plan.b.versionsSub")}
    >
      <ol className="jb-versions">
        <li data-current>
          <span className="jb-version-head">
            <strong>v{version}</strong>
            <span className="jr-pill">{t("plan.b.draft")}</span>
          </span>
          {stored ? (
            changes.length ? (
              <ul className="jb-diff">
                {changes.slice(0, 10).map((c, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: a diff's lines are its order
                  <li key={i} data-kind={c.kind}>
                    <span aria-hidden>
                      {c.kind === "add" ? "+" : c.kind === "remove" ? "−" : "~"}
                    </span>
                    <span>{changeText(c)}</span>
                  </li>
                ))}
                {changes.length > 10 && (
                  <li className="jb-muted">
                    {t("plan.b.moreChanges", { n: changes.length - 10 })}
                  </li>
                )}
              </ul>
            ) : (
              <p className="jb-hint">{t("plan.b.noChanges")}</p>
            )
          ) : (
            <p className="jb-hint">{t("plan.b.firstVersion")}</p>
          )}
          {stored && (
            <input
              className="pd-input"
              value={note}
              aria-label={t("plan.plan.whatChanged")}
              placeholder={t("plan.plan.whatChangedPh")}
              onChange={(e) => onNote(e.target.value)}
            />
          )}
        </li>
        {past.map((c) => (
          <li key={c.version}>
            <span className="jb-version-head">
              <strong>v{c.version}</strong>
              <span className="jb-muted">{new Date(c.at).toISOString().slice(0, 10)}</span>
            </span>
            {c.note && <p>{c.note}</p>}
          </li>
        ))}
      </ol>
    </Panel>
  );
}

/** The delete button for a published plan, kept with the builder's header pieces. */
export function DeletePlanButton({ ctx }: { ctx: PlanContext }) {
  return (
    <ConfirmButton
      className="jr-button jr-danger"
      title={t("plan.confirm.planTitle")}
      body={t("plan.confirm.planBody")}
      action={t("plan.plan.delete")}
      danger
      onConfirm={() => void ctx.journal.removePlan().catch(() => {})}
    >
      <LuTrash2 size={13} aria-hidden /> {t("plan.plan.delete")}
    </ConfirmButton>
  );
}
