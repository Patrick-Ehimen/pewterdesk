import { dateFormat, formatMoney, t } from "@pewterdesk/ui";
import { type ReactNode, useMemo } from "react";
import {
  LuBan,
  LuBookOpen,
  LuCalendar,
  LuCheck,
  LuEye,
  LuLayers,
  LuLightbulb,
  LuPencil,
  LuTrendingUp,
} from "react-icons/lu";
import { isBlankDay, rOf, skippedItems, utcDay } from "../../lib/journal";
import {
  avgR,
  byPlaybook,
  curveWithBook,
  type DaySummary,
  daySummaries,
  daysBetween,
  type Finding,
  findings,
  followedVsSkipped,
  type Group,
  groupOf,
  notesByDay,
  winRate,
} from "../../lib/journalStats";
import { BookCurve, Diverge, Panel, Track } from "./insightParts";
import type { PlanContext } from "./PlanPage";
import { breakLabel, formatR, Money, pct, RText, Segment, useKept } from "./parts";

const RANGES = ["week", "plan", "d90"] as const;
type Range = (typeof RANGES)[number];
const DAY_MS = 86_400_000;
const SHORT_DATE: Intl.DateTimeFormatOptions = { month: "short", day: "numeric", timeZone: "UTC" };
const WEEKDAY: Intl.DateTimeFormatOptions = { weekday: "short", timeZone: "UTC" };
const BREAK_TIME: Intl.DateTimeFormatOptions = {
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "UTC",
};

/**
 * The review (mockup 119): a week, the plan's life, or 90 days. The range's
 * result against the target and its days one by one, the headline figures,
 * cumulative R beside what following the rules would have come to, what's
 * worth a look, each playbook, and every rule break.
 */
export function ReviewView({ ctx }: { ctx: PlanContext }) {
  const [range, setRange] = useKept<Range>("plan.reviewRange", "week");
  const now = Date.now();
  const today = utcDay(now);
  const planStart = ctx.plan?.changes[0]?.at;
  const from = useMemo(() => {
    if (range === "week")
      return Date.parse(
        `${utcDay(now - ((new Date(now).getUTCDay() + 6) % 7) * DAY_MS)}T00:00:00Z`,
      );
    if (range === "plan" && planStart) return planStart;
    return now - 90 * DAY_MS;
  }, [range, now, planStart]);
  const trades = ctx.trades.filter((x) => x.note.trade.closedAt >= from);
  const notes = trades.map((x) => x.note);
  const all = groupOf(notes);
  const withList = notes.filter((n) => n.checklist.length > 0);
  const followedCount = withList.filter((n) => skippedItems(n) === 0).length;
  const breakTrades = trades.filter((x) => x.note.breaks.length > 0);
  const broke = groupOf(breakTrades.map((x) => x.note));
  const dayPnl = [...notesByDay(notes).entries()].map(([day, list]) => ({
    day,
    pnl: list.reduce((s, n) => s + n.trade.pnl, 0),
  }));
  const worst = dayPnl.sort((a, b) => a.pnl - b.pnl)[0];
  const curve = curveWithBook(notes);
  const playbooks = byPlaybook(notes);
  const split = followedVsSkipped(notes);
  const found = findings(notes);
  const plan = ctx.plan;
  const name = (id: string) =>
    id ? (ctx.playbooks.get(id)?.name ?? t("plan.pb.deleted")) : t("plan.pb.noneLabel");
  const journalDays = useMemo(
    () =>
      new Map(
        [...ctx.journal.data.days]
          .map(([d, s]) => [d, s.data] as const)
          .filter(([, d]) => !isBlankDay(d)),
      ),
    [ctx.journal.data.days],
  );
  const summaries = new Map(daySummaries(notes, journalDays).map((s) => [s.day, s]));
  const tiles =
    range === "week" ? daysBetween(from, from + 6 * DAY_MS) : daysBetween(now - 6 * DAY_MS, now);
  const short = dateFormat(SHORT_DATE);
  const rangeText = `${short.format(from)} – ${short.format(now)}`;
  const wins = all.wins;
  const lastBook = curve[curve.length - 1]?.book;

  return (
    <div className="jx-review">
      <div className="jx-toolbar">
        <Segment
          label={t("plan.r.range")}
          value={range}
          options={RANGES.filter((r) => r !== "plan" || planStart).map((r) => ({
            value: r,
            label: t(`plan.r.${r}` as const),
          }))}
          onChange={setRange}
        />
        <span className="jr-grow" />
        <button type="button" className="jr-button" onClick={() => ctx.openDay(today)}>
          <LuPencil size={14} aria-hidden /> {t("plan.r.addNote")}
        </button>
        <button type="button" className="jr-button jr-primary" onClick={() => ctx.goTo("plan")}>
          {t("plan.r.changePlan")}
        </button>
      </div>

      <div className="jx-grid jx-grid-3">
        <section className="jx-panel jx-hero" data-span={3}>
          <div className="jx-hero-top">
            <div className="jx-hero-main">
              <div className="jx-eyebrow">
                <span>{t(`plan.r.${range}` as const)}</span>
                {plan && <span className="jx-chip">{t("plan.version", { v: plan.version })}</span>}
              </div>
              <h2 className="pd-num">{rangeText}</h2>
              <div className="jx-net">
                <strong>
                  <Money value={all.pnl} />
                </strong>
                <span>{t("plan.x.netLine", { n: all.trades })}</span>
              </div>
              {plan && plan.target > 0 && (
                <div className="jx-target">
                  <div>
                    <span>{t("plan.x.target", { target: formatMoney(plan.target) })}</span>
                    <strong className="pd-num">{pct(Math.max(0, all.pnl) / plan.target)}</strong>
                  </div>
                  <Track share={all.pnl / plan.target} accent />
                </div>
              )}
            </div>
            <div className="jx-week">
              {tiles.map((day) => (
                <DayTile key={day} day={day} today={today} summary={summaries.get(day)} />
              ))}
            </div>
          </div>
          <div className="jx-strip">
            <Fig
              label={t("plan.total")}
              value={<RText r={all.withR ? all.totalR : undefined} digits={1} />}
            >
              {t("plan.r.perTrade", { r: formatR(avgR(all)) })}
            </Fig>
            <Fig label={t("plan.win")} value={pct(winRate(all))}>
              {t("plan.x.winLoss", { w: wins, l: all.trades - wins })}
            </Fig>
            <Fig
              label={t("plan.r.checklistFollowed")}
              value={withList.length ? pct(followedCount / withList.length) : "-"}
            >
              {withList.length > 0 && (
                <>
                  <Track share={followedCount / withList.length} />
                  {t("plan.rule.ofN", { n: followedCount, of: withList.length })}
                </>
              )}
            </Fig>
            <Fig
              label={t("plan.ruleBreaks")}
              value={
                <span data-tone={breakTrades.length ? "warn" : undefined}>
                  {breakTrades.length}
                </span>
              }
            >
              {broke.withR > 0 && t("plan.x.breaksR", { r: formatR(broke.totalR, 1) })}
            </Fig>
            <Fig label={t("plan.plan.worstDay")} value={worst ? <Money value={worst.pnl} /> : "-"}>
              {worst && short.format(Date.parse(worst.day))}
            </Fig>
          </div>
        </section>

        <Panel
          span={2}
          icon={<LuTrendingUp size={16} aria-hidden />}
          title={t("plan.cumulativeR")}
          sub={
            lastBook !== undefined && breakTrades.length > 0
              ? t("plan.x.withoutBreaks", { r: formatR(lastBook, 1) })
              : t("plan.r.onePoint")
          }
          actions={
            <span className="jx-legend">
              <span data-key="up">{t("plan.x.allTrades")}</span>
              <span data-key="book">{t("plan.x.byTheBook")}</span>
              <span data-key="break">{t("plan.kind.break")}</span>
            </span>
          }
        >
          <div className="jx-curve-wrap">
            <BookCurve points={curve} />
          </div>
          <div className="jx-vs">
            <VsRow
              label={t("plan.pb.followedN", { n: split.followed.trades })}
              group={split.followed}
            />
            <VsRow
              label={t("plan.pb.skippedN", { n: split.skipped.trades })}
              group={split.skipped}
            />
            <VsRow label={t("plan.r.noPlaybookN", { n: split.none.trades })} group={split.none} />
          </div>
        </Panel>

        <Panel
          icon={<LuLightbulb size={16} aria-hidden />}
          className="jx-accent"
          title={t("plan.r.worthALook")}
          sub={found.length ? t("plan.x.lookN", { n: found.length }) : undefined}
        >
          {found.length === 0 ? (
            <p className="jx-empty">{t("plan.r.nothing")}</p>
          ) : (
            <ul className="jx-findings">
              {found.map((f) => (
                <FindingCard key={f.kind + ("day" in f ? f.day : "")} f={f} ctx={ctx} name={name} />
              ))}
            </ul>
          )}
        </Panel>

        <Panel
          span={2}
          icon={<LuLayers size={16} aria-hidden />}
          title={t("plan.r.byPlaybook")}
          sub={t("plan.x.fewTrades")}
        >
          <table className="pd-table jx-table">
            <thead>
              <tr>
                <th>{t("plan.pb.playbook")}</th>
                <th className="pd-num">{t("plan.trades")}</th>
                <th className="pd-num">{t("plan.win")}</th>
                <th className="pd-num">{t("plan.avgR")}</th>
                <th className="pd-num">{t("plan.total")}</th>
                <th className="pd-num">{t("plan.checklist")}</th>
              </tr>
            </thead>
            <tbody>
              {[...playbooks.entries()].map(([id, s]) => (
                <tr key={id || "none"}>
                  <td>
                    <span className="jx-pb">
                      <span className="jx-icon jx-icon-sm">
                        <LuBookOpen size={13} aria-hidden />
                      </span>
                      <span className={id ? undefined : "jr-muted"}>{name(id)}</span>
                    </span>
                  </td>
                  <td className="pd-num">{s.group.trades}</td>
                  <td className="pd-num">
                    <span className="jx-win">
                      <Track share={winRate(s.group)} />
                      {pct(winRate(s.group))}
                    </span>
                  </td>
                  <td className="pd-num">
                    <RText r={avgR(s.group)} />
                  </td>
                  <td className="pd-num">
                    <RText r={s.group.withR ? s.group.totalR : undefined} digits={1} />
                  </td>
                  <td
                    className="pd-num"
                    data-tone={id && s.followed / s.group.trades < 0.75 ? "warn" : undefined}
                  >
                    {id ? pct(s.followed / s.group.trades) : "-"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>

        <Panel
          icon={<LuBan size={16} aria-hidden />}
          title={t("plan.ruleBreaks")}
          sub={t("plan.x.breaksSub", { n: breakTrades.length })}
        >
          {breakTrades.length === 0 ? (
            <p className="jx-empty">
              <LuCheck size={14} aria-hidden /> {t("plan.r.noBreaks")}
            </p>
          ) : (
            <ul className="jx-breaks">
              {breakTrades.map((x) => {
                const at = x.note.trade.openedAt ?? x.note.trade.closedAt;
                return (
                  <li key={x.key}>
                    <button type="button" onClick={() => ctx.openTrade(x.key)}>
                      <span className="jx-date">
                        {dateFormat(WEEKDAY).format(at)}
                        <strong className="pd-num">{new Date(at).getUTCDate()}</strong>
                      </span>
                      <span className="jx-name">
                        {x.note.breaks.map(breakLabel).join(", ")}
                        <small>
                          {ctx.symbolFor(x.note.trade.market)} · {x.note.trade.side} ·{" "}
                          {dateFormat(BREAK_TIME).format(at)} UTC
                        </small>
                      </span>
                      <span className="jx-cost">
                        <RText r={rOf(x.note)} digits={1} />
                        <Money value={x.note.trade.pnl} />
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}

function Fig({
  label,
  value,
  children,
}: {
  label: string;
  value: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="jx-figure">
      <span className="jx-label">{label}</span>
      <strong className="pd-num">{value}</strong>
      <span className="jx-sub">{children}</span>
    </div>
  );
}

function DayTile({ day, today, summary }: { day: string; today: string; summary?: DaySummary }) {
  const at = Date.parse(`${day}T00:00:00Z`);
  const traded = summary && summary.notes.length > 0;
  const pnl = summary?.group.pnl ?? 0;
  const rs = (summary?.notes ?? []).map((n) => rOf(n) ?? Math.sign(n.trade.pnl));
  const max = Math.max(1, ...rs.map(Math.abs));
  return (
    <div
      className="jx-day"
      data-tone={traded ? (pnl >= 0 ? "up" : "down") : "off"}
      data-today={day === today || undefined}
    >
      <span className="jx-day-head">
        <span>{dateFormat(WEEKDAY).format(at)}</span>
        <span className="pd-num">{new Date(at).getUTCDate()}</span>
      </span>
      {traded && summary ? (
        <>
          <Money value={pnl} />
          <span className="jx-sub">{t("plan.tradesN", { n: summary.notes.length })}</span>
          <span className="jx-sub">{t("plan.x.scoreN", { n: summary.score })}</span>
          <span className="jx-day-bars" aria-hidden>
            {rs.map((r, i) => (
              <i
                // biome-ignore lint/suspicious/noArrayIndexKey: a day's trades in order
                key={i}
                data-tone={r >= 0 ? "up" : "down"}
                style={{ height: `${Math.max(12, (Math.abs(r) / max) * 100)}%` }}
              />
            ))}
          </span>
        </>
      ) : (
        <span className="jx-sub">
          {day === today ? t("plan.x.today") : day > today ? "" : t("plan.x.noTrades")}
        </span>
      )}
    </div>
  );
}

function VsRow({ label, group }: { label: string; group: Group }) {
  const r = avgR(group);
  return (
    <div className="jx-vs-row">
      <div>
        <span className="jx-name">
          {label}
          <small>{t("plan.winPct", { v: pct(winRate(group)) })}</small>
        </span>
        <strong>
          <RText r={r} />
        </strong>
      </div>
      <Diverge value={r ?? 0} max={0.8} />
    </div>
  );
}

function FindingCard({
  f,
  ctx,
  name,
}: {
  f: Finding;
  ctx: PlanContext;
  name: (id: string) => string;
}) {
  const short = dateFormat(SHORT_DATE);
  const [icon, text, action, go] =
    f.kind === "skippedMost"
      ? [
          <LuBan key="i" size={14} aria-hidden />,
          t("plan.r.skippedMost", { name: name(f.playbookId), n: f.skipped, of: f.trades }),
          t("plan.x.openPlaybooks"),
          () => ctx.goTo("playbooks"),
        ]
      : f.kind === "worstDay"
        ? [
            <LuCalendar key="i" size={14} aria-hidden />,
            t("plan.r.worstDayLine", {
              day: short.format(Date.parse(f.day)),
              pnl: formatMoney(f.pnl),
              n: f.trades,
            }),
            t("plan.x.openDay"),
            () => ctx.openDay(f.day),
          ]
        : f.kind === "gaveBack"
          ? [
              <LuTrendingUp key="i" size={14} aria-hidden />,
              t("plan.r.gaveBack", {
                day: short.format(Date.parse(f.day)),
                peak: formatR(f.peakR, 1),
                end: formatR(f.endR, 1),
              }),
              t("plan.x.openDay"),
              () => ctx.openDay(f.day),
            ]
          : [
              <LuEye key="i" size={14} aria-hidden />,
              t("plan.r.lucky", { n: f.count }),
              t("plan.x.openJournal"),
              () => ctx.goTo("journal"),
            ];
  return (
    <li
      className="jx-finding"
      data-warn={f.kind === "skippedMost" || f.kind === "worstDay" || undefined}
    >
      <span className="jx-icon jx-icon-sm">{icon}</span>
      <div>
        <p>{text}</p>
        <button type="button" className="jx-link" onClick={go}>
          {action}
        </button>
      </div>
    </li>
  );
}
