import { dateFormat, formatMoney, t } from "@pewterdesk/ui";
import { type ReactNode, useMemo } from "react";
import { LuArrowRight, LuLayoutGrid, LuLock, LuPencil, LuShieldCheck } from "react-icons/lu";
import { isMarketRule, minutesOf, type Plan, utcDay } from "../../lib/journal";
import { avgR, byPlaybook, groupOf } from "../../lib/journalStats";
import {
  DeletePlanButton,
  PlanBuilder,
  type RuleMode,
  type RuleRow,
  ruleRows,
} from "./PlanBuilder";
import type { PlanContext } from "./PlanPage";
import { PlanTemplates } from "./PlanTemplates";
import {
  Card,
  hueOf,
  Kpis,
  Money,
  marketHue,
  marketsLine,
  PageHead,
  Pill,
  PLAN_HUES,
  pct,
  ROUTINE_HUES,
  RText,
  SpreadText,
  Stat,
  timeframeHue,
  timeframesOf,
  useKept,
  WEEKDAY_HUES,
} from "./parts";

const WEEKDAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
const SHORT_DATE: Intl.DateTimeFormatOptions = { month: "short", day: "numeric", timeZone: "UTC" };

type Mode = RuleMode;

/**
 * The account's trading plan: the goal and how far along it is, the rules
 * (the trading rules Rust enforces, plus the plan's own, which the journal
 * marks), the routine, the session, its playbooks and its history of changes.
 * Edited whole; each save is a new version.
 */
export function PlanView({ ctx }: { ctx: PlanContext }) {
  const [editing, setEditing] = useKept<Plan | undefined>(
    `plan.planEdit:${ctx.accountKey}`,
    undefined,
  );
  const [screen, setScreen] = useKept<"builder" | "templates" | "preview">(
    `plan.planScreen:${ctx.accountKey}`,
    "builder",
  );
  const plan = ctx.plan;
  const close = () => {
    setEditing(undefined);
    setScreen("builder");
  };
  const open = (draft: Plan) => {
    setEditing(draft);
    setScreen("builder");
  };

  // Other plans and the templates, from the builder or from the plan itself.
  if (screen === "templates" && (editing || plan))
    return (
      <PlanTemplates
        ctx={ctx}
        current={editing ?? plan}
        onUse={open}
        onBack={() => setScreen("builder")}
      />
    );
  if (editing && screen === "preview")
    return <PlanSheet ctx={ctx} plan={editing} preview onEdit={() => setScreen("builder")} />;
  if (editing)
    return (
      <PlanBuilder
        ctx={ctx}
        draft={editing}
        onDraft={setEditing}
        onDone={close}
        onTemplates={() => setScreen("templates")}
        onPreview={() => setScreen("preview")}
      />
    );
  // No plan yet: start from a template (or a blank one).
  if (!plan) return <PlanTemplates ctx={ctx} onUse={open} />;
  return (
    <PlanSheet
      ctx={ctx}
      plan={plan}
      onEdit={() => open(plan)}
      onPlans={() => setScreen("templates")}
    />
  );
}

function PlanSheet({
  ctx,
  plan,
  onEdit,
  onPlans,
  preview,
}: {
  ctx: PlanContext;
  plan: Plan;
  onEdit: () => void;
  /** Other plans and the templates. */
  onPlans?: () => void;
  /** The draft, shown as it would read once published. */
  preview?: boolean;
}) {
  const notes = ctx.trades.map((x) => x.note);
  const total = groupOf(notes);
  const days = useMemo(() => {
    const byDay = new Map<string, number>();
    for (const n of notes)
      byDay.set(utcDay(n.trade.closedAt), (byDay.get(utcDay(n.trade.closedAt)) ?? 0) + n.trade.pnl);
    return byDay;
  }, [notes]);
  const worst = [...days.entries()].sort((a, b) => a[1] - b[1])[0];
  const stats = byPlaybook(notes);
  const progress = plan.target > 0 ? Math.max(0, Math.min(1, total.pnl / plan.target)) : 0;
  const rows = ruleRows(ctx, plan);
  const enforced = rows.filter((r) => r.from === "rules");
  const own = rows.filter((r) => r.from === "plan");
  const since = plan.changes[0]?.at;

  return (
    <div className="jr-view">
      <PageHead
        eyebrow={
          preview ? (
            t("plan.b.previewOf", { v: (ctx.plan?.version ?? 0) + 1 })
          ) : (
            <>
              {t("plan.tab.plan")} · {t("plan.version", { v: plan.version })}
              {since && ` · ${t("plan.since", { date: dateFormat(SHORT_DATE).format(since) })}`}
            </>
          )
        }
        title={plan.name || t("plan.plan.untitled")}
        actions={
          preview ? (
            <button type="button" className="jr-button jr-primary" onClick={onEdit}>
              <LuPencil size={13} aria-hidden /> {t("plan.b.backToEditing")}
            </button>
          ) : (
            <>
              <DeletePlanButton ctx={ctx} />
              {onPlans && (
                <button type="button" className="jr-button" onClick={onPlans}>
                  <LuLayoutGrid size={13} aria-hidden /> {t("plan.tpl.title")}
                </button>
              )}
              <button type="button" className="jr-button" onClick={onEdit}>
                <LuPencil size={13} aria-hidden /> {t("plan.plan.edit")}
              </button>
            </>
          )
        }
      />

      {plan.goal.trim() && (
        <SpreadText label={t("plan.plan.goal")} hue={PLAN_HUES.basics} text={plan.goal} />
      )}

      <Kpis>
        <Stat
          label={t("plan.plan.target")}
          value={<Money value={total.pnl} />}
          aside={
            plan.target > 0 && (
              <span className="jr-muted">{t("plan.of", { v: formatMoney(plan.target) })}</span>
            )
          }
          note={
            plan.target > 0 && (
              <span className="jr-progressline">
                <span className="jr-meter-track">
                  <span className="jr-meter-fill" style={{ width: `${progress * 100}%` }} />
                </span>
                {t("plan.plan.there", { pct: pct(progress) })}
              </span>
            )
          }
        />
        <Stat
          label={t("plan.total")}
          value={<RText r={total.withR ? total.totalR : undefined} />}
          note={t("plan.tradesN", { n: total.trades })}
        />
        <Stat
          label={t("plan.plan.worstDay")}
          value={worst ? <Money value={worst[1]} /> : "-"}
          note={worst ? dateFormat(SHORT_DATE).format(Date.parse(worst[0])) : undefined}
        />
        <Stat label={t("plan.plan.tradingDays")} value={days.size} />
      </Kpis>

      <div className="jr-split">
        <div className="jr-stack">
          <Card
            titleHue={PLAN_HUES.rules}
            title={t("plan.plan.rules")}
            sub={t("plan.plan.rulesSub")}
            aside={
              <button type="button" className="jr-link" onClick={ctx.onOpenRules}>
                {t("plan.plan.tradingRules")} <LuArrowRight size={12} aria-hidden />
              </button>
            }
            foot={t("plan.plan.rulesFoot")}
          >
            <RuleGroup
              icon={<LuShieldCheck size={14} aria-hidden />}
              title={t("plan.plan.enforcedGroup")}
              rows={enforced}
              base="enforced"
              empty={t("plan.plan.noRules")}
            />
            <RuleGroup title={t("plan.plan.journalGroup")} rows={own} base="warns" />
          </Card>

          <Card titleHue={PLAN_HUES.routine} title={t("plan.plan.routine")}>
            <div className="jr-two">
              <div>
                <span className="jr-label">{t("plan.plan.before")}</span>
                {plan.routine.before.length ? (
                  <ol className="jr-numbered" data-hue="" style={hueOf(ROUTINE_HUES.before)}>
                    {plan.routine.before.map((x) => (
                      <li key={x}>{x}</li>
                    ))}
                  </ol>
                ) : (
                  <p className="jr-muted">{t("plan.plan.noWords")}</p>
                )}
              </div>
              <div>
                <span className="jr-label">{t("plan.plan.after")}</span>
                {plan.routine.after.length ? (
                  <ol className="jr-numbered" data-hue="" style={hueOf(ROUTINE_HUES.after)}>
                    {plan.routine.after.map((x) => (
                      <li key={x}>{x}</li>
                    ))}
                  </ol>
                ) : (
                  <p className="jr-muted">{t("plan.plan.noWords")}</p>
                )}
              </div>
            </div>
          </Card>

          {(plan.entries.length > 0 || plan.exits.length > 0 || plan.psychology.length > 0) && (
            <Card titleHue={PLAN_HUES.rules} title={t("plan.b.execution")}>
              <div className="jr-two">
                {[
                  ["entries", plan.entries],
                  ["exits", plan.exits],
                  ["psychology", plan.psychology],
                ]
                  .filter(([, list]) => (list as string[]).length > 0)
                  .map(([k, list]) => (
                    <div key={k as string}>
                      <span className="jr-label">
                        {t(`plan.b.sec.${k}` as "plan.b.sec.entries")}
                      </span>
                      <ul className="jr-ticks">
                        {(list as string[]).map((x) => (
                          <li key={x}>{x}</li>
                        ))}
                      </ul>
                    </div>
                  ))}
              </div>
            </Card>
          )}

          {plan.sections
            .filter((x) => x.body.trim())
            .map((x) => (
              <Card
                key={x.id}
                titleHue={PLAN_HUES.ownWords}
                title={x.title || t("plan.b.untitledSection")}
              >
                <p className="jr-prose-text">{x.body}</p>
              </Card>
            ))}

          <Card titleHue={PLAN_HUES.ownWords} title={t("plan.plan.ownWords")}>
            {plan.creed && <blockquote className="jr-creed">{plan.creed}</blockquote>}
            {plan.ifThens.length > 0 && (
              <ul className="jr-ifthens">
                {plan.ifThens.map((x) => (
                  <li key={x.when}>
                    <span>{t("plan.plan.if", { when: x.when })}</span>
                    <span aria-hidden>→</span>
                    <span>{x.action}</span>
                  </li>
                ))}
              </ul>
            )}
            {!plan.creed && plan.ifThens.length === 0 && (
              <p className="jr-muted">{t("plan.plan.noWords")}</p>
            )}
          </Card>
        </div>

        <aside className="jr-rail">
          <StyleCard ctx={ctx} plan={plan} />
          <Card
            titleHue={PLAN_HUES.sessions}
            title={t("plan.plan.sessions")}
            sub={t("plan.plan.utc")}
          >
            <SessionGrid plan={plan} />
          </Card>
          <Card
            titleHue={PLAN_HUES.playbooks}
            title={t("plan.plan.playbooksIn")}
            sub={String(plan.playbookIds.length)}
            aside={
              <button type="button" className="jr-link" onClick={() => ctx.goTo("playbooks")}>
                {t("plan.manage")}
              </button>
            }
          >
            {plan.playbookIds.length === 0 && (
              <p className="jr-muted">{t("plan.plan.noPlaybooks")}</p>
            )}
            <ul className="jr-list">
              {plan.playbookIds.map((id) => {
                const p = ctx.playbooks.get(id);
                const g = stats.get(id)?.group;
                if (!p) return null;
                return (
                  <li key={id}>
                    <span>
                      <strong>{p.name}</strong>
                      <span className="jr-pb-markets">
                        {p.markets.length > 4 || p.markets.some(isMarketRule) ? (
                          <span className="jr-muted">
                            {marketsLine(p.markets, ctx.markets, ctx.symbolFor, 3)}
                          </span>
                        ) : (
                          p.markets.map((m) => (
                            <span key={m} className="jr-tag" style={hueOf(marketHue(m))}>
                              {ctx.symbolFor(m)}
                            </span>
                          ))
                        )}
                        {timeframesOf(p.timeframe).map((tf) => (
                          <span key={tf} className="jr-tag" style={hueOf(timeframeHue(tf))}>
                            {tf}
                          </span>
                        ))}
                      </span>
                    </span>
                    <RText r={g ? avgR(g) : undefined} />
                  </li>
                );
              })}
            </ul>
          </Card>
          <Card
            titleHue={PLAN_HUES.changes}
            title={t("plan.plan.changes")}
            foot={t("plan.plan.changesFoot")}
          >
            <ol className="jr-timeline">
              {[...plan.changes].reverse().map((c, i) => (
                <li key={c.version} data-current={i === 0 || undefined}>
                  <span className="jr-timeline-head">
                    <strong>v{c.version}</strong>
                    <span className="jr-muted">{dateFormat(SHORT_DATE).format(c.at)}</span>
                  </span>
                  {c.note && <p>{c.note}</p>}
                </li>
              ))}
            </ol>
          </Card>
        </aside>
      </div>
    </div>
  );
}

function RuleGroup({
  icon,
  title,
  rows,
  base,
  empty,
}: {
  icon?: ReactNode;
  title: string;
  rows: RuleRow[];
  base: Mode;
  empty?: string;
}) {
  return (
    <div className="jr-rulegroup">
      <span className="jr-rulegroup-head">
        {icon}
        {title}
      </span>
      {rows.length === 0 ? (
        empty && <p className="jr-hint">{empty}</p>
      ) : (
        <ul className="jr-rules">
          {rows.map((r) => (
            <li key={`${r.from}:${r.name}`}>
              <span className="jr-rule-name">
                {r.name}
                {r.mode !== base && (
                  <Pill
                    tone={r.mode === "warns" ? "warn" : undefined}
                    icon={r.mode === "enforced" ? <LuLock size={10} aria-hidden /> : undefined}
                  >
                    {t(`plan.mode.${r.mode}` as const)}
                  </Pill>
                )}
              </span>
              <span className="jr-rule-limit pd-num">{r.limit}</span>
              <span className="jr-rule-today">{r.today}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function SessionGrid({ plan }: { plan: Plan }) {
  const start = (minutesOf(plan.sessions.start) / 1440) * 100;
  const end = (minutesOf(plan.sessions.end) / 1440) * 100;
  const now = new Date();
  const today = (now.getUTCDay() + 6) % 7;
  const nowAt = ((now.getUTCHours() * 60 + now.getUTCMinutes()) / 1440) * 100;
  const spans: [number, number][] =
    end > start
      ? [[start, end]]
      : [
          [start, 100],
          [0, end],
        ];
  return (
    <div className="jr-sessions" data-hue="">
      {WEEKDAYS.map((d, i) => (
        <div
          key={d}
          className="jr-session-row"
          data-today={i === today || undefined}
          style={hueOf(WEEKDAY_HUES[i] ?? 265)}
        >
          <span>{t(`plan.day.${d}` as const)}</span>
          <span className="jr-session-track">
            {plan.sessions.days[i] &&
              spans.map(([a, b]) => (
                <span
                  key={a}
                  className="jr-session-bar"
                  style={{ left: `${a}%`, width: `${b - a}%` }}
                />
              ))}
            {i === today && <span className="jr-session-now" style={{ left: `${nowAt}%` }} />}
          </span>
        </div>
      ))}
      <div className="jr-session-hours" aria-hidden>
        {["00", "06", "12", "18", "24"].map((h) => (
          <span key={h}>{h}</span>
        ))}
      </div>
    </div>
  );
}

/** How the plan trades: its styles and horizon, and what each grade of setup may risk. */
function StyleCard({ ctx, plan }: { ctx: PlanContext; plan: Plan }) {
  const size = ctx.equity ?? plan.startBalance;
  const grades = [...plan.grades].sort((a, b) => b.minScore - a.minScore);
  return (
    <Card titleHue={PLAN_HUES.limits} title={t("plan.b.sec.style")}>
      <p className="jr-muted">
        {[
          plan.styles.map((s) => t(`plan.b.style.${s}` as const)).join(" · "),
          t(`plan.b.hold.${plan.holding}` as const),
          plan.timeframes,
          t(`plan.b.dir.${plan.direction}` as const),
        ]
          .filter(Boolean)
          .join(" · ")}
      </p>
      {grades.length > 0 && (
        <ul className="jr-list">
          {grades.map((g) => (
            <li key={g.id}>
              <span>
                <strong>{g.name}</strong>{" "}
                <span className="jr-muted">{t("plan.b.scoreN", { n: g.minScore })}</span>
              </span>
              <span className="pd-num">
                {g.riskPct}%
                {size > 0 && plan.sizing !== "amount"
                  ? ` · ${formatMoney((size * g.riskPct) / 100)}`
                  : ""}
                {g.targetR ? ` · ${g.targetR}R` : ""}
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="jr-hint">{t(`plan.b.sizing.${plan.sizing}` as const)}</p>
    </Card>
  );
}
