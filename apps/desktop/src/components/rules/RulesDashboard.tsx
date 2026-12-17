import {
  dateFormat,
  formatNumber,
  formatSigned,
  type MessageKey,
  t,
  trendClass,
} from "@pewterdesk/ui";
import { type CSSProperties, type ReactNode, useEffect, useId, useRef, useState } from "react";
import type { IconType } from "react-icons";
import {
  LuActivity,
  LuCalendarDays,
  LuChartColumnIncreasing,
  LuClock,
  LuCrosshair,
  LuFlame,
  LuGauge,
  LuHourglass,
  LuLock,
  LuNewspaper,
  LuPencil,
  LuReceipt,
  LuRepeat,
  LuScale,
  LuShield,
  LuShieldCheck,
  LuSnowflake,
  LuTrash2,
  LuTrendingDown,
  LuTrophy,
} from "react-icons/lu";
import {
  amounts,
  hasTarget,
  hoursNow,
  type RulesStatus,
  type RulesView,
  ruleChanges,
  WARN_AT,
} from "../../lib/tradingRules";
import { ChangeList, InfoTip } from "./explain";
import { Badge, Bar, clockTime, money, Ring, span, type Tone, usedTone } from "./parts";
import { MAX_KIND_NAME, PRESET_NAME } from "./RulesEditor";

const pct = (share: number) => `${(share * 100).toFixed(1)}%`;
/** "07:00" as the rules list shows it: "07". */
const hour = (clock: string) => (clock.endsWith(":00") ? clock.slice(0, 2) : clock);

/**
 * An icon in a badge of its own label hue: a grade of the theme's accent, as
 * the Plan page's labels are (`--hue`, see `.rules-icon`). Identity only.
 */
function Icon({ icon: Glyph, hue, size = 15 }: { icon: IconType; hue: number; size?: number }) {
  return (
    <span className="rules-icon" style={{ "--hue": hue } as CSSProperties} aria-hidden>
      <Glyph size={size} />
    </span>
  );
}

/** One of the trader's rules: where it stands, its limit, and a bar. */
function RuleRow({
  title,
  icon,
  hue,
  tone,
  help,
  badge,
  value,
  limit,
  bar,
  note,
}: {
  title: string;
  icon: IconType;
  /** The icon's label hue. */
  hue: number;
  /** How close it is to its limit, for the row's edge; unset while unknown. */
  tone?: Tone;
  /** The "?" beside the name. */
  help?: MessageKey;
  badge?: ReactNode;
  value: ReactNode;
  limit: ReactNode;
  bar?: ReactNode;
  note?: ReactNode;
}) {
  return (
    <div className="rules-rule" data-tone={tone}>
      <div className="rules-rule-head">
        <Icon icon={icon} hue={hue} size={14} />
        <strong className="rules-rule-title">
          {title}
          {help && <InfoTip label={title} help={help} />}
        </strong>
        {badge}
      </div>
      <div className="rules-rule-values">
        <span className="pd-num">{value}</span>
        <span className="rules-rule-limit">
          {t("rules.limit")} <b className="pd-num">{limit}</b>
        </span>
      </div>
      {bar}
      {note && <p className="rules-rule-note">{note}</p>}
    </div>
  );
}

/** One of the challenge's four numbers. */
function ChallengeCard({
  label,
  icon,
  hue,
  share,
  value,
  limit,
  tone,
  note,
}: {
  label: string;
  icon: IconType;
  hue: number;
  share?: number;
  value: ReactNode;
  limit: ReactNode;
  tone: Tone;
  note: ReactNode;
}) {
  return (
    <div className="rules-stat" data-tone={tone} style={{ "--hue": hue } as CSSProperties}>
      <div className="rules-stat-main">
        <div className="rules-stat-text">
          <div className="rules-stat-head">
            <Icon icon={icon} hue={hue} size={13} />
            <span>{label}</span>
          </div>
          <div className="rules-stat-value pd-num">{value}</div>
          <div className="rules-stat-limit pd-num">
            {t("rules.limit")} {limit}
          </div>
        </div>
        <Ring label={label} share={share} tone={tone} />
      </div>
      <p className="rules-stat-note">{note}</p>
    </div>
  );
}

interface Level {
  label: string;
  value: number;
  tone: "target" | "daily" | "max" | "start";
}

/** The least room between two labels, as a share of the chart's height. */
const LABEL_GAP = 0.075;

/**
 * `items` with their places (0 at the top, 1 at the bottom) moved apart
 * until each is at least `gap` from the next, staying inside the chart
 * where there's room for them all.
 */
export function spread<T extends { at: number }>(items: readonly T[], gap: number): T[] {
  const out = [...items].sort((a, b) => a.at - b.at).map((item) => ({ ...item }));
  // Down from the top, each pushed clear of the one above...
  for (const [i, item] of out.entries()) {
    const above = out[i - 1];
    if (above && item.at < above.at + gap) item.at = above.at + gap;
  }
  // ...then back up from the bottom, for any pushed past the end.
  for (let i = out.length - 1; i >= 0; i--) {
    const item = out[i];
    const below = out[i + 1];
    if (!item) continue;
    const limit = below ? below.at - gap : 1;
    if (item.at > limit) item.at = Math.max(limit, 0);
  }
  return out;
}

/** Equity since the challenge began, against the lines it must stay between. */
function EquityChart({
  curve,
  levels,
  peak,
}: {
  curve?: RulesStatus["curve"];
  levels: readonly Level[];
  peak?: number;
}) {
  const values = [...levels.map((l) => l.value), ...(curve ?? []).map((p) => p.equity)];
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const pad = (hi - lo || 1) * 0.12;
  // A value's place, as a share of the height from the top.
  const y = (v: number) => (hi + pad - v) / (hi - lo + 2 * pad);
  const first = curve?.[0];
  const last = curve?.at(-1);
  const x = (at: number) =>
    first && last && last.at > first.at ? (at - first.at) / (last.at - first.at) : 0;
  const path = (curve ?? [])
    .map(
      (p, i) => `${i ? "L" : "M"}${(x(p.at) * 100).toFixed(2)},${(y(p.equity) * 100).toFixed(2)}`,
    )
    .join("");
  // The area under the line, down to the foot of the chart.
  const area =
    curve && curve.length > 1 && first && last
      ? `${path}L${(x(last.at) * 100).toFixed(2)},100L${(x(first.at) * 100).toFixed(2)},100Z`
      : undefined;
  const fill = useId();
  // Past the target, and under the account's floor: shaded bands.
  const target = levels.find((l) => l.tone === "target");
  const floor = levels.find((l) => l.tone === "max");
  const top = curve?.find((p) => p.equity === peak);
  // With one reading there's no line yet: where the equity is, as a dot and a label.
  const alone = curve?.length === 1 ? last : undefined;
  // The labels beside the lines, kept apart where the lines sit close together.
  const labels = spread(
    [
      ...levels.map((l) => ({ key: l.tone as string, text: l.label, at: y(l.value) })),
      ...(alone
        ? [
            {
              key: "equity",
              text: `${t("rules.legend.equity")} ${formatNumber(alone.equity, 2)}`,
              at: y(alone.equity),
            },
          ]
        : []),
    ],
    LABEL_GAP,
  );
  return (
    <div className="rules-chart">
      <div className="rules-chart-plot">
        {target && (
          <div
            className="rules-chart-zone"
            data-tone="target"
            style={{ top: 0, height: `${Math.max(y(target.value), 0) * 100}%` }}
          />
        )}
        {floor && (
          <div
            className="rules-chart-zone"
            data-tone="max"
            style={{ top: `${Math.min(y(floor.value), 1) * 100}%`, bottom: 0 }}
          />
        )}
        {levels.map((l) => (
          <div
            key={l.tone}
            className="rules-chart-line"
            data-tone={l.tone}
            style={{ top: `${y(l.value) * 100}%` }}
          />
        ))}
        {labels.map((l) => (
          <span
            key={l.key}
            className="pd-num rules-chart-label"
            data-tone={l.key}
            style={{ top: `${l.at * 100}%` }}
          >
            {l.text}
          </span>
        ))}
        {curve && curve.length > 1 ? (
          <>
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
              <defs>
                <linearGradient id={fill} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" className="rules-chart-fill-top" />
                  <stop offset="100%" className="rules-chart-fill-end" />
                </linearGradient>
              </defs>
              {area && <path className="rules-chart-area" d={area} fill={`url(#${fill})`} />}
              <path className="rules-chart-path" d={path} />
            </svg>
            {last && (
              <span
                className="rules-chart-dot"
                style={{ left: `${x(last.at) * 100}%`, top: `${y(last.equity) * 100}%` }}
              />
            )}
            {top && peak !== undefined && (
              <span
                className="rules-chart-peak pd-num"
                style={
                  {
                    left: `${x(top.at) * 100}%`,
                    top: `${y(top.equity) * 100}%`,
                    "--peak-x": x(top.at) < 0.12 ? 0 : x(top.at) > 0.88 ? 1 : 0.5,
                  } as CSSProperties
                }
              >
                {t("rules.peak", { equity: formatNumber(peak, 0) })}
              </span>
            )}
          </>
        ) : (
          <>
            {alone && (
              <span
                className="rules-chart-dot"
                style={{ left: "100%", top: `${y(alone.equity) * 100}%` }}
              />
            )}
            <p className="rules-chart-empty">
              <span className="rules-chart-hint">
                {t(curve ? "rules.chartSoon" : "rules.notTracked")}
              </span>
            </p>
          </>
        )}
      </div>
      {first && last && (
        <div className="rules-chart-axis pd-num">
          <span>{dateFormat({ month: "short", day: "numeric" }).format(first.at)}</span>
          <span>{t("rules.today")}</span>
        </div>
      )}
    </div>
  );
}

interface RulesDashboardProps {
  /** The chosen account's rules. */
  view: RulesView;
  /** The chosen account's venue, by name. */
  venue: string;
  /** The connected account's equity, where there is one. */
  equity?: number;
  /** Where the account stands; unset while the rules aren't its. */
  status?: RulesStatus;
  /** Why the account couldn't be read, when it couldn't. */
  error?: string;
  /** A market's coin, for the lists. */
  coinOf: (market: string) => string;
  /** The time, for the trading hours. */
  now: Date;
  onEdit: () => void;
  /** Deletes these rules; rejects with why not. */
  onDelete: () => Promise<void>;
  /** Saves the rules in force again, dropping a change that's waiting. */
  onKeep?: () => Promise<void>;
}

/**
 * The rules at a glance: each of the trader's limits and how much of it is
 * used, the challenge's numbers with equity drawn against its floors, the
 * tilt signals, and today's trades.
 */
export function RulesDashboard({
  view,
  venue,
  equity,
  status,
  error,
  now,
  coinOf,
  onEdit,
  onDelete,
  onKeep,
}: RulesDashboardProps) {
  const [keeping, setKeeping] = useState(false);
  // Deleting asks first, in a dialog.
  const [deleting, setDeleting] = useState<"asking" | "busy">();
  const [deleteFailed, setDeleteFailed] = useState<string>();
  const dialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (deleting && !dialog.open) dialog.showModal();
    if (!deleting && dialog.open) dialog.close();
  }, [deleting]);
  const confirmDelete = async () => {
    setDeleting("busy");
    setDeleteFailed(undefined);
    try {
      await onDelete();
    } catch (e) {
      setDeleteFailed(e instanceof Error ? e.message : String(e));
    }
    setDeleting(undefined);
  };
  const { rules } = view;
  const { challenge, tilt } = rules;
  const usd = amounts(rules);
  const none = "–";

  // The day's loss, and the account's fall from where the drawdown is measured.
  const dayLoss = status ? Math.max(-status.dayPnl, 0) : undefined;
  const dayShare = dayLoss === undefined ? undefined : dayLoss / (usd.daily || 1);
  // What the overall drawdown is measured from: Rust says (the start, or the peak).
  const from = status?.peak;
  const fall = status && from !== undefined ? Math.max(from - status.equity, 0) : undefined;
  const fallShare = fall === undefined ? undefined : fall / (usd.max || 1);
  const profit = status ? status.equity - challenge.size : undefined;
  const locked = status?.lock ?? undefined;

  const lastRisk = status?.lastRisk ?? undefined;
  const riskShare = lastRisk === undefined ? undefined : lastRisk / (usd.tradeLoss || 1);
  const sizeShare = status?.position
    ? status.position.notional / (rules.position.usd || 1)
    : undefined;
  const leverageShare = status?.position
    ? status.position.leverage / (rules.position.leverage || 1)
    : undefined;
  const pending = view.pending ?? undefined;
  const pendingChanges = pending ? ruleChanges(rules, pending.rules) : [];
  const tradesLeft = status ? Math.max(rules.tradesPerDay - status.tradesToday, 0) : undefined;
  const hours = hoursNow(rules.hours, now);
  const cooling = status?.coolOffUntil != null;
  // Whose rules these are, and whether anything is waiting.
  const state =
    (deleteFailed ?? error)
      ? (deleteFailed ?? error)
      : !view.on
        ? t("rules.offNote")
        : t("rules.footer");

  const maxLabel = `${t("rules.maxDrawdown")} · ${challenge.maxPct}% ${t(MAX_KIND_NAME[challenge.maxKind])}`;
  const staticFloor = challenge.size - usd.max;
  const levels: Level[] = [
    ...(hasTarget(rules.preset) && challenge.targetPct > 0
      ? [
          {
            tone: "target" as const,
            value: challenge.size + usd.target,
            label: `${t("rules.legend.target")} ${formatNumber(challenge.size + usd.target, 0)}`,
          },
        ]
      : []),
    {
      tone: "start",
      value: challenge.size,
      label: `${t("rules.legend.start")} ${formatNumber(challenge.size, 0)}`,
    },
    ...(status
      ? [
          {
            tone: "daily" as const,
            value: status.dayStart - usd.daily,
            label: `${t("rules.legend.dailyFloor")} ${formatNumber(status.dayStart - usd.daily, 0)}`,
          },
        ]
      : []),
    {
      tone: "max",
      value: from === undefined ? staticFloor : from - usd.max,
      label: `${t("rules.legend.maxFloor")} ${formatNumber(from === undefined ? staticFloor : from - usd.max, 0)}`,
    },
  ];

  const lastSize = status?.sizes?.recent.at(-1);
  const creep =
    status?.sizes && lastSize !== undefined && status.sizes.usual > 0
      ? lastSize / status.sizes.usual
      : undefined;
  const pace =
    status?.pace && status.pace.average > 0 ? status.pace.today / status.pace.average : undefined;
  const firing = [
    tilt.revenge.on && status?.revenge !== undefined,
    tilt.sizeCreep.on && creep !== undefined && creep >= tilt.sizeCreep.factor,
    tilt.overtrading.on && pace !== undefined && pace >= tilt.overtrading.factor,
  ];
  const biggest = Math.max(...(status?.sizes?.recent ?? [1]), 1);
  const time = dateFormat({ hour: "2-digit", minute: "2-digit", hour12: false });
  const onOff = (on: boolean) => <Badge>{t(on ? "rules.state.on" : "rules.off")}</Badge>;

  return (
    <div className="rules rules-dash">
      {/* The trader's own limits */}
      <aside className="rules-panel rules-mine">
        <header className="rules-mine-head">
          <span className="rules-head-icon" aria-hidden>
            <LuShield size={16} />
          </span>
          <h2>{t("rules.yours")}</h2>
          <button type="button" className="rules-button rules-edit" onClick={onEdit}>
            <LuPencil size={13} aria-hidden />
            {t("rules.edit")}
          </button>
          <button
            type="button"
            className="pd-icon-button rules-delete"
            aria-label={t("rules.remove")}
            title={t("rules.remove")}
            onClick={() => setDeleting("asking")}
          >
            <LuTrash2 size={15} aria-hidden />
          </button>
        </header>
        <div className="rules-mine-list">
          {pending && (
            <div className="rules-save-notice rules-pending" data-waits>
              <div className="rules-save-notice-head">
                <LuClock size={16} aria-hidden />
                <strong>{t("rules.pending.title", { time: clockTime(pending.at) })}</strong>
              </div>
              <p>{t("rules.pending.body")}</p>
              <ChangeList
                changes={pendingChanges}
                was={rules}
                next={pending.rules}
                turnsOff={view.on && !pending.on}
              />
              {onKeep && (
                <button
                  type="button"
                  className="rules-link"
                  title={t("rules.pending.keepTip")}
                  disabled={keeping}
                  onClick={() => {
                    setKeeping(true);
                    void onKeep().finally(() => setKeeping(false));
                  }}
                >
                  {t("rules.pending.keep")}
                </button>
              )}
            </div>
          )}
          <RuleRow
            title={t("rules.dailyLoss")}
            icon={LuTrendingDown}
            hue={200}
            tone={dayShare === undefined ? undefined : usedTone(dayShare)}
            help="rules.help.daily"
            badge={
              dayShare !== undefined && (
                <Badge tone={usedTone(dayShare)}>{t("rules.used", { pct: pct(dayShare) })}</Badge>
              )
            }
            value={status ? formatSigned(Math.min(status.dayPnl, 0)) : none}
            limit={`${money(usd.daily)} USD`}
            bar={
              <Bar
                label={t("rules.dailyLoss")}
                share={dayShare}
                tone={usedTone(dayShare ?? 0)}
                tick={rules.breach === "warnLock" ? WARN_AT : undefined}
              />
            }
            note={
              rules.breach === "warnLock"
                ? t("rules.dailyNote.warnLock", { warn: money(usd.daily * WARN_AT) })
                : t(rules.breach === "lock" ? "rules.dailyNote.lock" : "rules.dailyNote.warn")
            }
          />
          <RuleRow
            title={t("rules.tradeLoss")}
            icon={LuCrosshair}
            hue={240}
            tone={riskShare === undefined ? undefined : usedTone(riskShare)}
            help="rules.help.tradeLoss"
            badge={
              status &&
              (riskShare === undefined ? (
                status.needsStop &&
                rules.tradeLoss.mode === "stop" && <Badge tone="warn">{t("rules.needsStop")}</Badge>
              ) : (
                <Badge tone={usedTone(riskShare)}>{t("rules.used", { pct: pct(riskShare) })}</Badge>
              ))
            }
            value={
              lastRisk === undefined ? none : t("rules.onLastEntry", { risk: money(lastRisk) })
            }
            limit={`${money(usd.tradeLoss)} USD`}
            bar={
              <Bar
                label={t("rules.tradeLoss")}
                share={riskShare}
                tone={usedTone(riskShare ?? 0)}
                tick={WARN_AT}
              />
            }
            note={t(
              rules.tradeLoss.mode === "stop"
                ? "rules.tradeLossNote.stop"
                : "rules.tradeLossNote.warn",
            )}
          />
          <RuleRow
            title={t("rules.dash.position")}
            icon={LuScale}
            hue={270}
            tone={sizeShare === undefined ? undefined : usedTone(sizeShare)}
            help="rules.help.position"
            badge={
              sizeShare !== undefined && (
                <Badge tone={usedTone(sizeShare)}>
                  {sizeShare > 1 ? t("rules.over") : t("rules.used", { pct: pct(sizeShare) })}
                </Badge>
              )
            }
            value={status?.position ? `${money(status.position.notional)} USD` : none}
            limit={t("rules.dash.positionLimit", { amount: formatNumber(rules.position.usd, 0) })}
            bar={
              <Bar
                label={t("rules.dash.position")}
                share={sizeShare}
                tone={usedTone(sizeShare ?? 0)}
                tick={WARN_AT}
              />
            }
          />
          <RuleRow
            title={t("rules.dash.leverage")}
            icon={LuGauge}
            hue={300}
            tone={leverageShare === undefined ? undefined : usedTone(leverageShare)}
            help="rules.help.leverage"
            badge={
              leverageShare !== undefined && (
                <Badge tone={usedTone(leverageShare)}>
                  {leverageShare > 1
                    ? t("rules.over")
                    : t("rules.used", { pct: pct(leverageShare) })}
                </Badge>
              )
            }
            value={
              status?.position
                ? t("rules.dash.leverageValue", {
                    leverage: formatNumber(status.position.leverage, 2),
                    exposure: money(status.position.leverage * status.equity),
                  })
                : none
            }
            limit={`${rules.position.leverage}×`}
            bar={
              <Bar
                label={t("rules.dash.leverage")}
                share={leverageShare}
                tone={usedTone(leverageShare ?? 0)}
                tick={WARN_AT}
              />
            }
          />
          <RuleRow
            title={t("rules.tradesPerDay")}
            icon={LuRepeat}
            hue={330}
            tone={
              tradesLeft === undefined
                ? undefined
                : tradesLeft === 0
                  ? "over"
                  : tradesLeft <= 1
                    ? "warn"
                    : "ok"
            }
            help="rules.help.tradesPerDay"
            badge={
              tradesLeft !== undefined && (
                <Badge tone={tradesLeft === 0 ? "over" : tradesLeft <= 1 ? "warn" : "ok"}>
                  {t("rules.left", { count: tradesLeft })}
                </Badge>
              )
            }
            value={
              status
                ? t("rules.countOf", { used: status.tradesToday, limit: rules.tradesPerDay })
                : none
            }
            limit={rules.tradesPerDay}
            bar={
              <Bar
                label={t("rules.tradesPerDay")}
                share={status ? status.tradesToday / (rules.tradesPerDay || 1) : undefined}
                tone={usedTone(status ? status.tradesToday / (rules.tradesPerDay || 1) : 0)}
                tick={WARN_AT}
              />
            }
          />
          <RuleRow
            title={t("rules.hours")}
            icon={LuClock}
            hue={170}
            help="rules.help.hours"
            badge={
              <Badge tone={hours.open ? "ok" : "muted"}>
                {t(hours.open ? "rules.open" : "rules.closed")}
              </Badge>
            }
            value={
              hours.minutes === undefined
                ? t(hours.open ? "rules.open" : "rules.closed")
                : t(hours.open ? "rules.openLeft" : "rules.closedOpens", {
                    time: span(hours.minutes),
                  })
            }
            limit={`${hour(rules.hours.from)}–${hour(rules.hours.to)} UTC`}
          />
          {rules.news.on && (
            <RuleRow
              title={t("rules.news")}
              icon={LuNewspaper}
              hue={140}
              tone={status?.news?.active ? "warn" : undefined}
              help="rules.help.news"
              badge={
                status?.news?.active ? (
                  <Badge tone="warn">{t("rules.newsActive")}</Badge>
                ) : (
                  <Badge tone="ok">{t("rules.newsClear")}</Badge>
                )
              }
              value={
                !status
                  ? none
                  : status.news
                    ? t(status.news.active ? "rules.newsNow" : "rules.newsNext", {
                        title: `${status.news.currency} ${status.news.title}`,
                        time: clockTime(status.news.at),
                        left: span(
                          Math.max(0, Math.round((status.news.at - now.getTime()) / 60_000)),
                        ),
                      })
                    : t("rules.newsNone")
              }
              limit={t("rules.newsLimit", { minutes: rules.news.minutes })}
            />
          )}
          <RuleRow
            title={t("rules.coolOff")}
            icon={LuSnowflake}
            hue={360}
            tone={cooling ? "warn" : undefined}
            help="rules.help.coolOff"
            badge={
              cooling ? (
                <Badge tone="warn">{t("rules.cooling")}</Badge>
              ) : status?.coolOffServed ? (
                <Badge tone="info">{t("rules.served")}</Badge>
              ) : undefined
            }
            value={status ? t("rules.streak", { count: status.lossStreak }) : none}
            limit={`${rules.coolOff.losses} → ${rules.coolOff.minutes} ${t("rules.min")}`}
          />
        </div>
        <footer
          className="rules-mine-foot"
          data-failed={(deleteFailed ?? error) ? true : undefined}
        >
          <LuLock size={15} aria-hidden />
          <span>{state}</span>
        </footer>
      </aside>

      {/* The challenge, and equity against its floors */}
      <section className="rules-panel rules-challenge">
        <header className="rules-challenge-head">
          <span className="rules-hero-icon" aria-hidden>
            {rules.preset === "own" ? <LuShieldCheck size={22} /> : <LuTrophy size={22} />}
          </span>
          <div className="rules-hero-text">
            <h1>
              {t(PRESET_NAME[rules.preset])}
              {status && (
                <Badge tone={locked ? "over" : "ok"}>
                  {t(locked ? "rules.locked" : "rules.onTrack")}
                </Badge>
              )}
            </h1>
            <p>
              {t(rules.preset === "own" ? "rules.checkedOn" : "rules.simulated", {
                venue,
                size: formatNumber(challenge.size, 0),
              })}
              {status &&
                ` · ${t("rules.started", {
                  date: dateFormat({ month: "short", day: "numeric" }).format(status.startedAt),
                })}`}
            </p>
          </div>
          <div className="rules-equity" data-locked={locked ? true : undefined}>
            <span>{t("account.equity")}</span>
            <strong className="pd-num">
              {status ? money(status.equity) : equity !== undefined ? money(equity) : none}
            </strong>
          </div>
        </header>
        <div className="rules-stats">
          {hasTarget(rules.preset) && challenge.targetPct > 0 && (
            <ChallengeCard
              label={`${t("rules.target")} · ${challenge.targetPct}%`}
              icon={LuTrophy}
              hue={250}
              share={profit === undefined ? undefined : Math.max(profit, 0) / (usd.target || 1)}
              tone="brass"
              value={profit === undefined ? none : formatSigned(profit)}
              limit={money(usd.target)}
              note={
                profit === undefined
                  ? t("rules.targetEquity", { equity: money(challenge.size + usd.target) })
                  : t("rules.toGo", {
                      amount: money(Math.max(usd.target - profit, 0)),
                      equity: money(challenge.size + usd.target),
                    })
              }
            />
          )}
          <ChallengeCard
            label={`${t("rules.dailyDrawdown")} · ${challenge.dailyPct}%`}
            icon={LuTrendingDown}
            hue={200}
            share={dayShare}
            tone={usedTone(dayShare ?? 0)}
            value={status ? formatSigned(Math.min(status.dayPnl, 0)) : none}
            limit={money(usd.daily)}
            note={
              status
                ? t("rules.floor.day", {
                    start: money(status.dayStart),
                    floor: money(status.dayStart - usd.daily),
                  })
                : t("rules.resets")
            }
          />
          <ChallengeCard
            label={maxLabel}
            icon={LuShieldCheck}
            hue={300}
            share={fallShare}
            tone={usedTone(fallShare ?? 0)}
            value={fall === undefined ? none : formatSigned(-fall)}
            limit={money(usd.max)}
            note={
              from === undefined
                ? challenge.maxKind === "static"
                  ? t("rules.floor.start", {
                      start: money(challenge.size),
                      floor: money(staticFloor),
                    })
                  : t("rules.floor.trails")
                : t(challenge.maxKind === "static" ? "rules.floor.start" : "rules.floor.peak", {
                    start: money(from),
                    floor: money(from - usd.max),
                  })
            }
          />
          {hasTarget(rules.preset) && (challenge.minDays > 0 || challenge.maxDays > 0) && (
            <ChallengeCard
              label={t("rules.tradingDays")}
              icon={LuCalendarDays}
              hue={340}
              share={
                status && challenge.minDays > 0 ? status.tradingDays / challenge.minDays : undefined
              }
              tone="ok"
              value={status ? status.tradingDays : none}
              limit={t("rules.minN", { days: challenge.minDays })}
              note={
                status && challenge.maxDays > 0
                  ? `${t("rules.dayOf", { day: status.day, days: challenge.maxDays })}${
                      status.tradingDays >= challenge.minDays ? ` · ${t("rules.minMet")}` : ""
                    }`
                  : challenge.maxDays > 0
                    ? t("rules.maxDaysNote", { days: challenge.maxDays })
                    : t("rules.noTimeLimit")
              }
            />
          )}
        </div>
        <div className="rules-chart-head">
          <span>{t("rules.chart")}</span>
          <span className="rules-legend">
            <i data-tone="equity" /> {t("rules.legend.equity")}
            {levels
              .filter((l) => l.tone !== "start")
              .map((l) => (
                <span key={l.tone}>
                  <i data-tone={l.tone} />{" "}
                  {t(
                    l.tone === "target"
                      ? "rules.legend.target"
                      : l.tone === "daily"
                        ? "rules.legend.dailyFloor"
                        : "rules.legend.maxFloor",
                  )}
                </span>
              ))}
          </span>
        </div>
        <EquityChart curve={status?.curve} levels={levels} peak={status?.peak} />
        <footer className="rules-challenge-foot">
          <span>{t("rules.measured")}</span>
          <button type="button" className="rules-link" onClick={onEdit}>
            {t("rules.changePreset")}
          </button>
        </footer>
      </section>

      {/* Tilt signals, and today's trades */}
      <div className="rules-side">
        <section className="rules-panel">
          <header className="rules-side-head">
            <span className="rules-head-icon" aria-hidden>
              <LuActivity size={16} />
            </span>
            <h2>{t("rules.tilt")}</h2>
            {status && (
              <Badge tone={firing.some(Boolean) ? "warn" : "ok"}>
                {t("rules.active", { count: firing.filter(Boolean).length })}
              </Badge>
            )}
          </header>
          <div className="rules-signal" data-firing={firing[0] || undefined}>
            <div className="rules-signal-head">
              <Icon icon={LuFlame} hue={200} />
              <strong>{t("rules.revenge")}</strong>
              {firing[0] && status?.revenge ? (
                <Badge tone="warn">{t("rules.countToday", { count: status.revenge.count })}</Badge>
              ) : (
                onOff(tilt.revenge.on)
              )}
            </div>
            <p>
              {firing[0] && status?.revenge
                ? t("rules.revengeHit", {
                    coin: coinOf(status.revenge.market),
                    minutes: status.revenge.minutes,
                  })
                : t("rules.revengeRule", { minutes: tilt.revenge.minutes })}
            </p>
          </div>
          <div className="rules-signal" data-firing={firing[1] || undefined}>
            <div className="rules-signal-head">
              <Icon icon={LuChartColumnIncreasing} hue={270} />
              <strong>{t("rules.sizeCreep")}</strong>
              {tilt.sizeCreep.on && creep !== undefined ? (
                <Badge tone={firing[1] ? "warn" : "ok"}>{creep.toFixed(1)}×</Badge>
              ) : (
                onOff(tilt.sizeCreep.on)
              )}
            </div>
            <p>
              {firing[1] && status?.sizes && lastSize !== undefined
                ? t("rules.sizeCreepHit", {
                    size: formatNumber(lastSize, 0),
                    usual: formatNumber(status.sizes.usual, 0),
                  })
                : t("rules.sizeCreepRule", { factor: tilt.sizeCreep.factor })}
            </p>
            {tilt.sizeCreep.on && status?.sizes && (
              <div className="rules-sizes" aria-hidden>
                {status.sizes.recent.map((size, i, all) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: a trade is its place among the last few
                  <span key={i} className="rules-size">
                    <i
                      data-hot={(i === all.length - 1 && firing[1]) || undefined}
                      style={{ height: `${Math.max((size / biggest) * 100, 8)}%` }}
                    />
                    <small>#{i + 1}</small>
                  </span>
                ))}
              </div>
            )}
          </div>
          <div className="rules-signal" data-firing={firing[2] || undefined}>
            <div className="rules-signal-head">
              <Icon icon={LuHourglass} hue={330} />
              <strong>{t("rules.overtrading")}</strong>
              {tilt.overtrading.on && pace !== undefined ? (
                <Badge tone={firing[2] ? "warn" : "ok"}>
                  {t("rules.pace", { factor: pace.toFixed(1) })}
                </Badge>
              ) : (
                onOff(tilt.overtrading.on)
              )}
            </div>
            <p>{t("rules.overtradingRule", { factor: tilt.overtrading.factor })}</p>
            {tilt.overtrading.on && status?.pace && (
              <div className="rules-pace">
                <div className="rules-pace-row">
                  <span>{t("rules.paceToday")}</span>
                  <b className="pd-num">{status.pace.today}</b>
                </div>
                <Bar
                  label={t("rules.paceToday")}
                  share={status.pace.today / Math.max(status.pace.today, status.pace.average, 1)}
                  tone={firing[2] ? "warn" : "ok"}
                />
                <div className="rules-pace-row">
                  <span>{t("rules.paceAverage")}</span>
                  <b className="pd-num">{formatNumber(status.pace.average, 1)}</b>
                </div>
                <Bar
                  label={t("rules.paceAverage")}
                  share={status.pace.average / Math.max(status.pace.today, status.pace.average, 1)}
                  tone="muted"
                />
              </div>
            )}
          </div>
        </section>

        <section className="rules-panel rules-day">
          <header className="rules-side-head">
            <span className="rules-head-icon" aria-hidden>
              <LuReceipt size={16} />
            </span>
            <h2>{t("rules.today")}</h2>
            {status && (
              <span className={`pd-num ${trendClass(status.dayPnl)}`}>
                {formatSigned(status.dayPnl)}
              </span>
            )}
          </header>
          {status && status.trades.length > 0 ? (
            <ul className="rules-trades">
              {status.trades.map((trade) => (
                <li key={`${trade.at}:${trade.market}:${trade.tag ?? ""}`} data-side={trade.side}>
                  <time className="pd-num">{time.format(trade.at)}</time>
                  <strong>{coinOf(trade.market)}</strong>
                  <span
                    className={`rules-side-pill ${trade.side === "long" ? "pd-up" : "pd-down"}`}
                  >
                    {t(trade.side === "long" ? "side.long" : "side.short")}
                  </span>
                  {trade.tag && (
                    <Badge tone={trade.tag === "revenge" ? "warn" : "info"}>
                      {t(trade.tag === "revenge" ? "rules.tag.revenge" : "rules.tag.open")}
                    </Badge>
                  )}
                  <span className={`pd-num rules-trade-pnl ${trendClass(trade.pnl)}`}>
                    {formatSigned(trade.pnl)}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="rules-day-empty">{t(status ? "rules.noTrades" : "rules.notTracked")}</p>
          )}
        </section>
      </div>
      {/* Deleting is at once, on or off: asked first. */}
      <dialog
        ref={dialogRef}
        className="pd-confirm rules-confirm"
        aria-labelledby="rules-delete-title"
        onClose={() => setDeleting(undefined)}
      >
        <div className="pd-confirm-head">
          <h3 id="rules-delete-title">{t("rules.deleteTitle")}</h3>
        </div>
        <div className="pd-confirm-body">
          <p className="rules-confirm-text">
            {t(view.on ? "rules.deleteBodyOn" : "rules.deleteBody", {
              name: view.name || venue,
            })}
          </p>
          <div className="rules-confirm-actions">
            <button
              type="button"
              className="rules-button"
              disabled={deleting === "busy"}
              onClick={() => setDeleting(undefined)}
            >
              {t("protect.cancel")}
            </button>
            <button
              type="button"
              className="rules-button rules-danger"
              disabled={deleting === "busy"}
              onClick={() => void confirmDelete()}
            >
              {t("rules.deleteNow")}
            </button>
          </div>
        </div>
      </dialog>
    </div>
  );
}
