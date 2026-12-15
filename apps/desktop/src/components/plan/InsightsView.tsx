import { formatSignedMoney, t } from "@pewterdesk/ui";
import type { ReactNode } from "react";
import {
  LuBrain,
  LuClock,
  LuEye,
  LuGrid2X2,
  LuMoon,
  LuNotebookPen,
  LuShieldCheck,
  LuSmile,
  LuSparkles,
  LuTrendingDown,
} from "react-icons/lu";
import { type JournalDay, skippedItems } from "../../lib/journal";
import {
  avgR,
  byEntryHour,
  byMood,
  bySleep,
  type DaySummary,
  edgeDecay,
  type Group,
  groupOf,
  habitCosts,
  processOutcome,
  winRate,
} from "../../lib/journalStats";
import {
  DisciplineBars,
  Diverge,
  HourChart,
  Panel,
  Ring,
  sessionHours,
  Track,
} from "./insightParts";
import type { PlanContext } from "./PlanPage";
import { Blank, breakLabel, Card, formatR, Money, moodLabel, pct, RText } from "./parts";

/**
 * The journal's Insights (mockup 118): discipline by day, the headline
 * figures, what the habits cost, process against outcome, and mood, entry
 * hour, sleep and edge decay. Arithmetic over the trade notes only.
 */
export function Insights({
  ctx,
  summaries,
  days,
}: {
  ctx: PlanContext;
  summaries: DaySummary[];
  days: ReadonlyMap<string, JournalDay>;
}) {
  const notes = ctx.trades.map((x) => x.note);
  if (notes.length === 0)
    return (
      <Card>
        <Blank icon={<LuNotebookPen size={22} aria-hidden />} title={t("plan.j.noTrades")} />
      </Card>
    );

  const all = groupOf(notes);
  const book = groupOf(
    notes.filter((n) => n.playbookId && n.breaks.length === 0 && skippedItems(n) === 0),
  );
  const broke = groupOf(notes.filter((n) => n.breaks.length > 0));
  const written = ctx.trades.filter((x) => x.written).length;
  const traded = summaries.filter((s) => s.notes.length > 0);
  const recent = [...traded].reverse().slice(-14);
  const discipline = recent.length
    ? Math.round(recent.reduce((s, d) => s + d.score, 0) / recent.length)
    : 0;
  const habits = habitCosts(notes);
  const maxHabit = Math.max(0.1, ...habits.map((h) => Math.abs(h.group.totalR)));
  const cells = processOutcome(notes);
  const moods = byMood(notes, days);
  const maxMood = Math.max(0.1, ...moods.map((m) => Math.abs(avgR(m.group) ?? 0)));
  const hours = byEntryHour(notes).map((h) => ({
    hour: h.hour,
    r: avgR(h.group),
    trades: h.group.trades,
  }));
  const session = sessionHours(ctx.plan?.sessions.start, ctx.plan?.sessions.end);
  const sleep = bySleep(notes, days);
  const decay = edgeDecay(notes);

  return (
    <div className="jx-grid jx-grid-4">
      <Panel
        span={2}
        icon={<LuShieldCheck size={16} aria-hidden />}
        title={t("plan.x.discipline")}
        sub={t("plan.x.disciplineSub")}
        actions={
          <span className="jx-legend">
            <span data-key="high">{t("plan.x.bandHigh")}</span>
            <span data-key="mid">{t("plan.x.bandMid")}</span>
            <span data-key="low">{t("plan.x.bandLow")}</span>
            <span data-key="up">{t("plan.x.green")}</span>
            <span data-key="down">{t("plan.x.red")}</span>
          </span>
        }
      >
        <div className="jx-discipline">
          <Ring value={discipline}>
            <strong className="pd-num">{discipline}</strong>
            <span>{t("plan.x.avgDays", { n: recent.length })}</span>
          </Ring>
          <DisciplineBars days={recent} />
        </div>
      </Panel>

      <section className="jx-panel jx-figures" data-span={2}>
        <div className="jx-quad">
          <Figure label={t("plan.j.complete")} value={pct(written / notes.length)}>
            <Track share={written / notes.length} />
            <span>{t("plan.j.gradedN", { n: written, of: notes.length })}</span>
          </Figure>
          <Figure label={t("plan.j.expectancy")} value={<RText r={avgR(all)} />}>
            <span>
              {t("plan.tradesN", { n: all.trades })} · {t("plan.winPct", { v: pct(winRate(all)) })}
            </span>
          </Figure>
          <Figure label={t("plan.net")} value={<Money value={all.pnl} />}>
            <span>{t("plan.tradesN", { n: all.trades })}</span>
          </Figure>
          <Figure label={t("plan.j.byTheBook")} value={<Money value={book.pnl} />}>
            <span>{t("plan.j.ofTrades", { n: book.trades, of: all.trades })}</span>
          </Figure>
        </div>
        {broke.trades === 0 ? (
          <p className="jx-callout">
            <LuSparkles size={14} aria-hidden /> {t("plan.x.noBreaks")}
          </p>
        ) : broke.pnl < 0 ? (
          <p className="jx-callout">
            <LuSparkles size={14} aria-hidden />
            {t("plan.x.breaksCost", {
              pnl: formatSignedMoney(broke.pnl, ""),
              r: formatR(broke.withR ? broke.totalR : undefined, 1),
              n: broke.trades,
            })}
          </p>
        ) : null}
      </section>

      <Panel
        span={2}
        icon={<LuBrain size={16} aria-hidden />}
        title={t("plan.j.habits")}
        sub={t("plan.x.habitsSub")}
      >
        {habits.length === 0 ? (
          <p className="jx-empty">{t("plan.j.noHabits")}</p>
        ) : (
          <ul className="jx-rows">
            {habits.map((h) => (
              <li
                key={h.habit.kind === "skipped" ? "skipped" : `${h.habit.kind}:${h.habit.key}`}
                className="jx-habit"
              >
                <span className="jx-name">
                  {h.habit.kind === "skipped"
                    ? t("plan.checklistSkipped")
                    : h.habit.kind === "break"
                      ? breakLabel(h.habit.key)
                      : h.habit.key}
                  <small>
                    {h.habit.kind === "break"
                      ? t("plan.x.ruleBreakN", { n: h.group.trades })
                      : h.habit.kind === "skipped"
                        ? t("plan.x.checklistN", { n: h.group.trades })
                        : t("plan.x.tagN", { n: h.group.trades })}
                  </small>
                </span>
                <Diverge value={h.group.totalR} max={maxHabit} />
                <RText r={h.group.withR ? h.group.totalR : undefined} digits={1} />
                <Money value={h.group.pnl} />
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel
        span={2}
        icon={<LuGrid2X2 size={16} aria-hidden />}
        title={t("plan.j.process")}
        sub={t("plan.j.processSub")}
        foot={
          <>
            <LuEye size={13} aria-hidden /> {t("plan.j.luckyFirst")}
          </>
        }
      >
        <div className="jx-matrix">
          <span />
          <span className="jx-axis">{t("plan.j.won")}</span>
          <span className="jx-axis">{t("plan.j.lost")}</span>
          <span className="jx-axis jx-axis-row">{t("plan.j.byTheBook")}</span>
          <Quadrant tone="earned" label={t("plan.j.earned")} group={cells.earned} />
          <Quadrant tone="good" label={t("plan.j.goodLoss")} group={cells.goodLoss} />
          <span className="jx-axis jx-axis-row">{t("plan.j.broke")}</span>
          <Quadrant
            tone="lucky"
            label={t("plan.j.lucky")}
            group={cells.lucky}
            flag={cells.lucky.trades > 0 ? t("plan.x.reviewFirst") : undefined}
          />
          <Quadrant tone="paid" label={t("plan.j.paid")} group={cells.paid} />
        </div>
      </Panel>

      <Panel
        icon={<LuSmile size={16} aria-hidden />}
        title={t("plan.j.moodTitle")}
        sub={t("plan.x.moodSub")}
      >
        {moods.length === 0 ? (
          <p className="jx-empty">{t("plan.j.noMoods")}</p>
        ) : (
          <ul className="jx-bars">
            {moods.map((m) => (
              <li key={m.mood}>
                <span>
                  {moodLabel(m.mood)} <small>{t("plan.j.daysN", { n: m.days })}</small>
                </span>
                <Diverge value={avgR(m.group) ?? 0} max={maxMood} />
                <RText r={avgR(m.group)} />
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel
        icon={<LuClock size={16} aria-hidden />}
        title={t("plan.j.entryHour")}
        sub={t("plan.x.hourSub")}
      >
        <HourChart hours={hours} session={session} />
      </Panel>

      <Panel
        icon={<LuMoon size={16} aria-hidden />}
        title={t("plan.sleep")}
        sub={t("plan.x.sleepSub")}
        foot={
          sleep.short.days.size + sleep.rested.days.size < 10 ? (
            <>
              <LuEye size={13} aria-hidden /> {t("plan.j.fewDays")}
            </>
          ) : undefined
        }
      >
        <div className="jx-pair">
          <SleepTile
            label={t("plan.x.sleepShort")}
            days={sleep.short.days.size}
            group={sleep.short.group}
          />
          <SleepTile
            label={t("plan.x.sleepRested")}
            days={sleep.rested.days.size}
            group={sleep.rested.group}
          />
        </div>
      </Panel>

      <Panel
        icon={<LuTrendingDown size={16} aria-hidden />}
        title={t("plan.j.decay")}
        sub={t("plan.x.decaySub")}
        foot={t("plan.j.decayFoot")}
      >
        <div className="jx-decay">
          <div className="jx-decay-row jx-decay-head">
            <span>{t("plan.pb.playbook")}</span>
            <span>{t("plan.j.all")}</span>
            <span>{t("plan.j.last8")}</span>
            <span>{t("plan.j.change")}</span>
          </div>
          {decay.map((d) => (
            <div
              key={d.id}
              className="jx-decay-row"
              data-warn={d.change !== undefined && d.change <= -0.3 ? "" : undefined}
            >
              <span className="jx-name">
                {ctx.playbooks.get(d.id)?.name ?? t("plan.pb.deleted")}
                <small>{t("plan.x.tradesShort", { n: d.all.trades })}</small>
              </span>
              <RText r={avgR(d.all)} />
              <RText r={avgR(d.recent)} />
              <span className="pd-num jx-change">
                {d.change === undefined
                  ? "-"
                  : `${d.change >= 0 ? "+" : "−"}${Math.abs(d.change).toFixed(2)}`}
              </span>
            </div>
          ))}
        </div>
      </Panel>
    </div>
  );
}

function Figure({
  label,
  value,
  children,
}: {
  label: string;
  value: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="jx-figure">
      <span className="jx-label">{label}</span>
      <strong className="pd-num">{value}</strong>
      {children}
    </div>
  );
}

function Quadrant({
  tone,
  label,
  group,
  flag,
}: {
  tone: "earned" | "good" | "lucky" | "paid";
  label: string;
  group: Group;
  flag?: string;
}) {
  return (
    <div className="jx-quadrant" data-tone={tone}>
      <span className="jx-quadrant-label">{label}</span>
      {flag && <span className="jx-flag">{flag}</span>}
      <strong className="pd-num">{group.trades}</strong>
      <RText r={group.trades && group.withR ? group.totalR : undefined} digits={1} />
    </div>
  );
}

function SleepTile({ label, days, group }: { label: string; days: number; group: Group }) {
  const r = avgR(group);
  return (
    <div className="jx-quadrant" data-tone={r === undefined ? "good" : r >= 0 ? "earned" : "paid"}>
      <span className="jx-quadrant-label">{label}</span>
      <strong className="pd-num">
        <RText r={r} />
      </strong>
      <span className="jx-sub">{t("plan.x.daysTrades", { d: days, n: group.trades })}</span>
    </div>
  );
}
