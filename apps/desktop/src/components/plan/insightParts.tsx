import { t } from "@pewterdesk/ui";
import type { ReactNode } from "react";
import type { BookPoint, DaySummary } from "../../lib/journalStats";
import { formatR } from "./parts";

/**
 * The pieces of the Insights and Review views (mockups 118 and 119): a panel
 * with an icon tile, a bar that grows either way from zero, the discipline
 * bars, the entry-hour chart and the cumulative curve with its by-the-book
 * line. Colours come from plan.css's tokens (`jx-*` in planInsights.css).
 */

export function Panel({
  icon,
  title,
  sub,
  actions,
  span,
  className,
  children,
  foot,
}: {
  icon: ReactNode;
  title: ReactNode;
  sub?: ReactNode;
  actions?: ReactNode;
  /** Columns taken in the view's grid. */
  span?: 1 | 2 | 3 | 4;
  className?: string;
  children: ReactNode;
  foot?: ReactNode;
}) {
  return (
    <section className={`jx-panel ${className ?? ""}`} data-span={span}>
      <header className="jx-head">
        <span className="jx-icon">{icon}</span>
        <div className="jx-titles">
          <h3>{title}</h3>
          {sub && <p>{sub}</p>}
        </div>
        {actions && <div className="jx-actions">{actions}</div>}
      </header>
      {children}
      {foot && <footer className="jx-foot">{foot}</footer>}
    </section>
  );
}

/** A bar from a centre line: right and green for a gain, left and red for a loss. */
export function Diverge({ value, max }: { value: number; max: number }) {
  const width = max > 0 ? Math.min(50, (Math.abs(value) / max) * 50) : 0;
  return (
    <span className="jx-div" aria-hidden>
      <i data-tone={value >= 0 ? "up" : "down"} style={{ width: `${width}%` }} />
    </span>
  );
}

/** A thin progress bar; `accent` in brass, otherwise in the text colour. */
export function Track({ share, accent }: { share: number; accent?: boolean }) {
  return (
    <span className="jx-track" data-accent={accent || undefined} aria-hidden>
      <i style={{ width: `${Math.max(0, Math.min(1, share)) * 100}%` }} />
    </span>
  );
}

/** A ring in brass around a figure. */
export function Ring({
  value,
  size = 112,
  children,
}: {
  /** 0 to 100. */
  value: number;
  size?: number;
  children: ReactNode;
}) {
  const stroke = 9;
  const r = size / 2 - stroke / 2 - 1;
  const c = 2 * Math.PI * r;
  return (
    <div className="jx-ring" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} className="jx-ring-track" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          className="jx-ring-fill"
          strokeWidth={stroke}
          strokeDasharray={`${(c * Math.max(0, Math.min(100, value))) / 100} ${c}`}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </svg>
      <div className="jx-ring-label">{children}</div>
    </div>
  );
}

const dayOf = (day: string) => String(Number(day.slice(8, 10)));

/** One bar a day for its discipline score, a dot under it for how the day ended. */
export function DisciplineBars({ days }: { days: readonly DaySummary[] }) {
  return (
    <div className="jx-dbars">
      <div className="jx-dbars-cols">
        {days.map((d) => (
          <span
            key={d.day}
            className="jx-dbar"
            title={t("plan.x.dayBar", {
              day: d.day,
              score: d.score,
              r: formatR(d.group.withR ? d.group.totalR : undefined),
            })}
          >
            <i
              data-band={d.score >= 80 ? "high" : d.score < 60 ? "low" : "mid"}
              style={{ height: `${Math.max(4, d.score)}%` }}
            />
          </span>
        ))}
      </div>
      <div className="jx-dbars-row">
        {days.map((d) => (
          <span key={d.day}>
            <i data-tone={d.group.pnl > 0 ? "up" : d.group.pnl < 0 ? "down" : undefined} />
          </span>
        ))}
      </div>
      <div className="jx-dbars-row jx-dbars-axis">
        {days.map((d) => (
          <span key={d.day}>{dayOf(d.day)}</span>
        ))}
      </div>
    </div>
  );
}

/** The trading session's UTC hours, from the plan's "HH:MM" times. */
export function sessionHours(start?: string, end?: string): Set<number> {
  const out = new Set<number>();
  const s = Number(start?.slice(0, 2));
  const e = Number(end?.slice(0, 2));
  if (!Number.isFinite(s) || !Number.isFinite(e) || start === end) return out;
  for (let h = s; h !== e; h = (h + 1) % 24) {
    out.add(h);
    if (out.size >= 24) break;
  }
  return out;
}

/** Average R by the hour of entry, 24 columns either side of zero. */
export function HourChart({
  hours,
  session,
}: {
  hours: readonly { hour: number; r: number | undefined; trades: number }[];
  session: ReadonlySet<number>;
}) {
  const byHour = new Map(hours.map((h) => [h.hour, h]));
  const max = Math.max(0.1, ...hours.map((h) => Math.abs(h.r ?? 0)));
  return (
    <div className="jx-hours">
      <div className="jx-hours-cols">
        {Array.from({ length: 24 }, (_, hour) => {
          const h = byHour.get(hour);
          const r = h?.r;
          return (
            <span
              // biome-ignore lint/suspicious/noArrayIndexKey: the hour is the key
              key={hour}
              className="jx-hour"
              data-session={session.has(hour) || undefined}
              title={
                h
                  ? t("plan.x.hourBar", {
                      hour: String(hour).padStart(2, "0"),
                      n: h.trades,
                      r: formatR(r),
                    })
                  : undefined
              }
            >
              {r !== undefined && (
                <i
                  data-tone={r >= 0 ? "up" : "down"}
                  style={{ height: `${Math.max(3, (Math.abs(r) / max) * 48)}%` }}
                />
              )}
            </span>
          );
        })}
      </div>
      <div className="jx-hours-axis">
        {["00", "06", "12", "18", "23"].map((x) => (
          <span key={x}>{x}</span>
        ))}
      </div>
    </div>
  );
}

/** Cumulative R, its by-the-book line dashed, a ring on each rule-breaking trade. */
export function BookCurve({
  points,
  width = 760,
  height = 240,
}: {
  points: readonly BookPoint[];
  width?: number;
  height?: number;
}) {
  if (points.length === 0) return <p className="jr-empty">{t("plan.noR")}</p>;
  const W = width;
  const H = height;
  const pad = { l: 44, r: 14, t: 12, b: 12 };
  const all = [0, ...points.flatMap((p) => [p.r, p.book])];
  const lo = Math.floor(Math.min(...all));
  const hi = Math.ceil(Math.max(...all));
  const span = Math.max(1, hi - lo);
  const x = (i: number) => pad.l + ((W - pad.l - pad.r) * i) / Math.max(1, points.length);
  const y = (r: number) => pad.t + ((H - pad.t - pad.b) * (hi - r)) / span;
  const line = (pick: (p: BookPoint) => number) =>
    [`M${x(0)},${y(0)}`, ...points.map((p, i) => `L${x(i + 1)},${y(pick(p))}`)].join(" ");
  const main = line((p) => p.r);
  const area = `${main} L${x(points.length)},${y(lo)} L${x(0)},${y(lo)} Z`;
  const step = Math.max(1, Math.ceil(span / 6));
  const ticks: number[] = [];
  for (let v = lo; v <= hi; v += step) ticks.push(v);
  const last = points[points.length - 1];
  return (
    <svg
      className="jx-curve"
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="none"
      role="img"
      aria-label={t("plan.cumulativeR")}
    >
      <defs>
        <linearGradient id="jx-curve-fill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" className="jx-curve-stop-a" />
          <stop offset="1" className="jx-curve-stop-b" />
        </linearGradient>
      </defs>
      {ticks.map((v) => (
        <g key={v}>
          <line
            x1={pad.l}
            x2={W - pad.r}
            y1={y(v)}
            y2={y(v)}
            className={v === 0 ? "jx-zero" : "jx-gridline"}
          />
          <text x={pad.l - 8} y={y(v)} textAnchor="end" dominantBaseline="central">
            {formatR(v, 0)}
          </text>
        </g>
      ))}
      <path d={area} fill="url(#jx-curve-fill)" className="jx-curve-area" />
      <path d={line((p) => p.book)} className="jx-curve-book" />
      <path d={main} className="jx-curve-line" data-tone={last && last.r < 0 ? "down" : "up"} />
      {points.map((p, i) =>
        p.broke ? (
          <circle key={p.at} cx={x(i + 1)} cy={y(p.r)} r={5} className="jx-curve-break">
            <title>{formatR(p.r)}</title>
          </circle>
        ) : null,
      )}
      {last && <circle cx={x(points.length)} cy={y(last.r)} r={4} className="jx-curve-end" />}
    </svg>
  );
}
