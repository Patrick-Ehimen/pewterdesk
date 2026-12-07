import type { BotTrade, RunResult } from "@pewterdesk/core";
import { t } from "@pewterdesk/ui";
import { useMemo, useState } from "react";
import { type Breakdown, grossOf, monthly, type RunStats } from "../../lib/backtestLab";
import {
  type Bucket,
  byHeld,
  byHour,
  byWeekday,
  byYear,
  excursions,
  yearReturn,
} from "../../lib/backtestReport";
import { dayTime, Help, held, money, pct, price, tone } from "./parts";
import { ExcursionPlot, heat } from "./ReportView";

const MONTHS = Array.from({ length: 12 }, (_, i) =>
  new Date(Date.UTC(2000, i, 1)).toLocaleDateString("en-US", { month: "short", timeZone: "UTC" }),
);
// 2024-01-01 was a Monday.
const WEEKDAYS = Array.from({ length: 7 }, (_, i) =>
  new Date(Date.UTC(2024, 0, 1 + i)).toLocaleDateString("en-US", {
    weekday: "short",
    timeZone: "UTC",
  }),
);

/** The holding-time buckets' names, as `HELD_EDGES` cuts them. */
const HELD_LABELS = ["<1h", "1–4h", "4–12h", "12–24h", "1–3d", "3–7d", "7d+"];

const winPct = (x: number) => `${Math.round(x * 100)}%`;
const signedR = (r: number) => `${r >= 0 ? "+" : ""}${r.toFixed(2)}R`;

/**
 * The run in one row: what it made against holding, then the figures a
 * trader reads first - net, drawdown, profit factor, trades won and lost,
 * and each side's count and win rate.
 */
export function SummaryBar({
  s,
  b,
  capital,
  title,
}: {
  s: RunStats;
  b: Breakdown;
  capital: number;
  title: string;
}) {
  return (
    <section className="lab-panel lab-sum">
      <div className="lab-sum-head">
        <span className="lab-label">
          {title} <Help title={title} text={t("bt.help.summary")} />
        </span>
        <b className={`lab-sum-big ${tone(s.ret) ?? ""}`}>{pct(s.ret)}</b>
        <span className="lab-dim">
          {t("bt.v.holding").toLowerCase()} {pct(s.buyHold)}
        </span>
      </div>
      <dl className="lab-sum-cells">
        <div>
          <dt>{t("bt.v.net")}</dt>
          <dd className={tone(s.net)}>{money(s.net, true)}</dd>
          <small>{t("bt.v.on", { capital: money(capital) })}</small>
        </div>
        <div>
          <dt>{t("bt.v.maxDd")}</dt>
          <dd>{pct(s.maxDrawdown)}</dd>
        </div>
        <div>
          <dt>{t("bt.v.pf")}</dt>
          <dd>{s.profitFactor === undefined ? "–" : s.profitFactor.toFixed(2)}</dd>
        </div>
        <div>
          <dt>{t("bt.res.trades")}</dt>
          <dd>{b.all.n}</dd>
          <small>
            <span className="up">{b.all.wins}</span> /{" "}
            <span className="dn">{b.all.n - b.all.wins}</span>
          </small>
        </div>
        <div>
          <dt>{t("bt.v.winRate")}</dt>
          <dd>{winPct(b.all.winRate)}</dd>
          <small>{t("bt.res.expectancy", { r: signedR(b.all.avgR) })}</small>
        </div>
        <div>
          <dt>{t("bt.res.long")}</dt>
          <dd>
            {b.long.n}
            <span className="lab-sum-rate">{b.long.n ? winPct(b.long.winRate) : "–"}</span>
          </dd>
          <small className={tone(b.long.net)}>{money(b.long.net, true)}</small>
        </div>
        <div>
          <dt>{t("bt.res.short")}</dt>
          <dd>
            {b.short.n}
            <span className="lab-sum-rate">{b.short.n ? winPct(b.short.winRate) : "–"}</span>
          </dd>
          <small className={tone(b.short.net)}>{money(b.short.net, true)}</small>
        </div>
      </dl>
    </section>
  );
}

/** How the trades went: by side, by how they ended, their results in R, and the figures behind them. */
export function AnalyticsTab({ run, b, s }: { run: RunResult; b: Breakdown; s: RunStats }) {
  const trades = run.trades;
  const xs = useMemo(() => excursions(trades), [trades]);
  const hours = useMemo(() => byHour(trades), [trades]);
  const weekdays = useMemo(() => byWeekday(trades), [trades]);
  const helds = useMemo(() => byHeld(trades), [trades]);
  // Results in R, half an R a column, from −2R to +4R.
  const bins = useMemo(() => {
    const edges = Array.from({ length: 12 }, (_, i) => -2 + i * 0.5);
    return edges.map((lo, i) => ({
      lo,
      n: trades.filter((tr) =>
        i === 0
          ? tr.r < lo + 0.5
          : i === edges.length - 1
            ? tr.r >= lo
            : tr.r >= lo && tr.r < lo + 0.5,
      ).length,
    }));
  }, [trades]);
  const most = Math.max(1, ...bins.map((x) => x.n));
  const side = (label: string, x: Breakdown["all"]) => (
    <tr>
      <td className="l">{label}</td>
      <td>{x.n}</td>
      <td>{x.n ? winPct(x.winRate) : "–"}</td>
      <td className={tone(x.avgR)}>{x.n ? signedR(x.avgR) : "–"}</td>
      <td className={tone(x.net)}>{money(x.net, true)}</td>
    </tr>
  );
  return (
    <div className="lab-ana">
      <MonthsCard run={run} />
      <section className="lab-ana-card">
        <span className="lab-label">
          {t("bt.res.rDist")} <Help title={t("bt.res.rDist")} text={t("bt.help.rDist")} />
        </span>
        <div className="lab-rbars" role="img" aria-label={t("bt.res.rDist")}>
          {bins.map((x) => (
            <div key={x.lo} className="lab-rbar" title={`${x.lo}R · ${x.n}`}>
              <i className={x.lo < 0 ? "dn" : "up"} style={{ height: `${(x.n / most) * 100}%` }} />
              <span>{x.lo % 1 === 0 ? `${x.lo}` : ""}</span>
            </div>
          ))}
        </div>
      </section>

      <section className="lab-ana-card">
        <span className="lab-label">
          {t("bt.res.excursions")} <Help title={t("bt.res.excursions")} text={t("bt.help.ran")} />
        </span>
        {xs.length === 0 ? (
          <p className="lab-dim">{t("bt.report.ranNoRisk")}</p>
        ) : (
          <>
            <ExcursionPlot xs={xs} />
            <span className="lab-dim lab-ana-axes">
              <span>{t("bt.res.axisWorst")}</span>
              <span>{t("bt.res.axisBest")}</span>
            </span>
          </>
        )}
      </section>

      <section className="lab-ana-card">
        <span className="lab-label">
          {t("bt.res.byHour")} <Help title={t("bt.res.byHour")} text={t("bt.help.byHour")} />
        </span>
        <PnlBars
          buckets={hours}
          label={t("bt.res.byHour")}
          tick={(i) => (i % 4 === 0 ? String(i) : "")}
          name={(i) => `${String(i).padStart(2, "0")}:00`}
        />
      </section>

      <section className="lab-ana-card">
        <span className="lab-label">
          {t("bt.res.byWeekday")}{" "}
          <Help title={t("bt.res.byWeekday")} text={t("bt.help.byWeekday")} />
        </span>
        <PnlBars
          buckets={weekdays}
          label={t("bt.res.byWeekday")}
          tick={(i) => WEEKDAYS[i] ?? ""}
          name={(i) => WEEKDAYS[i] ?? ""}
        />
      </section>

      <section className="lab-ana-card">
        <span className="lab-label">
          {t("bt.res.bySide")} <Help title={t("bt.res.bySide")} text={t("bt.help.bySide")} />
        </span>
        <table className="lab-table">
          <thead>
            <tr>
              <th className="l" />
              <th>{t("bt.res.trades")}</th>
              <th>{t("bt.v.winRate")}</th>
              <th>{t("bt.res.avgR")}</th>
              <th>{t("bt.res.net")}</th>
            </tr>
          </thead>
          <tbody>
            {side(t("bt.res.long"), b.long)}
            {side(t("bt.res.short"), b.short)}
            {side(t("bt.res.allSides"), b.all)}
          </tbody>
        </table>
      </section>

      <section className="lab-ana-card">
        <span className="lab-label">
          {t("bt.res.numbers")} <Help title={t("bt.res.numbers")} text={t("bt.help.numbers")} />
        </span>
        <dl className="lab-kv">
          <dt>{t("bt.res.avgWin")}</dt>
          <dd className="up">{money(b.avgWin, true)}</dd>
          <dt>{t("bt.res.avgLoss")}</dt>
          <dd className="dn">{money(b.avgLoss, true)}</dd>
          <dt>{t("bt.res.best")}</dt>
          <dd className={tone(b.best?.pnl ?? 0)}>
            {b.best ? `#${b.best.n} · ${money(b.best.pnl, true)}` : "–"}
          </dd>
          <dt>{t("bt.res.worst")}</dt>
          <dd className={tone(b.worst?.pnl ?? 0)}>
            {b.worst ? `#${b.worst.n} · ${money(b.worst.pnl, true)}` : "–"}
          </dd>
          <dt>{t("bt.res.winStreak")}</dt>
          <dd>{b.winStreak}</dd>
          <dt>{t("bt.res.lossStreak")}</dt>
          <dd>{b.lossStreak}</dd>
          <dt>{t("bt.res.avgHeld")}</dt>
          <dd>{held(b.avgHeld)}</dd>
          <dt>{t("bt.res.costs")}</dt>
          <dd className="dn">{money(-Math.abs(s.fees + s.funding), true)}</dd>
        </dl>
      </section>

      <section className="lab-ana-card">
        <span className="lab-label">
          {t("bt.res.byReason")} <Help title={t("bt.res.byReason")} text={t("bt.help.byReason")} />
        </span>
        <table className="lab-table">
          <tbody>
            {b.byReason.map((x) => (
              <tr key={x.reason}>
                <td className="l">{t(`bt.reason.${x.reason}`)}</td>
                <td>{x.n}</td>
                <td className={tone(x.net)}>{money(x.net, true)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {b.byReason.length === 0 && <p className="lab-dim">{t("bt.trades.none")}</p>}
      </section>

      <section className="lab-ana-card">
        <span className="lab-label">
          {t("bt.res.byHeld")} <Help title={t("bt.res.byHeld")} text={t("bt.help.byHeld")} />
        </span>
        <PnlBars
          buckets={helds}
          label={t("bt.res.byHeld")}
          tick={(i) => HELD_LABELS[i] ?? ""}
          name={(i) => HELD_LABELS[i] ?? ""}
        />
      </section>
    </div>
  );
}

/** Each month's return on the balance it began with, by year, and what the year came to. */
function MonthsCard({ run }: { run: RunResult }) {
  const months = useMemo(() => monthly(run), [run]);
  const years = useMemo(() => byYear(months), [months]);
  const max = Math.max(0.0001, ...months.map((m) => Math.abs(m.ret)));
  const fmt = (v: number) => `${v >= 0 ? "+" : "−"}${Math.abs(v * 100).toFixed(1)}`;
  return (
    <section className="lab-ana-card wide">
      <span className="lab-label">
        {t("bt.res.byMonth")} <Help title={t("bt.res.byMonth")} text={t("bt.help.byMonth")} />
      </span>
      <div className="lab-ana-months">
        <span />
        {MONTHS.map((m) => (
          <span key={m} className="lab-dim lab-mhead">
            {m}
          </span>
        ))}
        <span className="lab-dim lab-mhead">{t("bt.res.year")}</span>
        {years.map((y) => {
          const yr = yearReturn(y.months);
          return [
            <span key={`${y.year}`} className="lab-dim">
              {y.year}
            </span>,
            ...y.months.map((m, i) =>
              m ? (
                <span
                  // biome-ignore lint/suspicious/noArrayIndexKey: a month's place in its year
                  key={`${y.year}-${i}`}
                  className={`lab-mcell${m.heldOut ? " out" : ""}`}
                  style={{ background: heat(m.ret, max) }}
                  title={`${MONTHS[i]} ${y.year} · ${fmt(m.ret)}%`}
                >
                  {fmt(m.ret)}
                </span>
              ) : (
                // biome-ignore lint/suspicious/noArrayIndexKey: a month's place in its year
                <span key={`${y.year}-${i}`} className="lab-mcell none">
                  ·
                </span>
              ),
            ),
            <span
              key={`${y.year}-y`}
              className="lab-mcell year"
              style={{ background: heat(yr, Math.max(max, Math.abs(yr))) }}
            >
              {fmt(yr)}
            </span>,
          ];
        })}
      </div>
    </section>
  );
}

/** P&L per bucket as bars above and below a zero line; a bar's title gives its trades and P&L. */
function PnlBars({
  buckets,
  label,
  tick,
  name,
}: {
  buckets: readonly Bucket[];
  label: string;
  tick: (i: number) => string;
  name: (i: number) => string;
}) {
  const up = Math.max(0, ...buckets.map((x) => x.pnl));
  const down = Math.max(0, ...buckets.map((x) => -x.pnl));
  const range = up + down || 1;
  // Where zero sits, from the bottom: the room below it is the deepest loss's.
  const zero = (down / range) * 100;
  return (
    <div className="lab-pbars" role="img" aria-label={label}>
      <div className="lab-pbars-plot">
        <span className="lab-pbars-zero" style={{ bottom: `${zero}%` }} />
        {buckets.map((x, i) => (
          <div
            // biome-ignore lint/suspicious/noArrayIndexKey: a bucket's place is its hour or day
            key={i}
            className="lab-pbar"
            title={`${name(i)} · ${t("bt.cmp.trades", { n: x.n })} · ${money(x.pnl, true)}`}
          >
            {x.n > 0 && (
              <i
                className={x.pnl >= 0 ? "up" : "dn"}
                style={
                  x.pnl >= 0
                    ? { bottom: `${zero}%`, height: `${Math.max(0.8, (x.pnl / range) * 100)}%` }
                    : {
                        top: `${100 - zero}%`,
                        height: `${Math.max(0.8, (-x.pnl / range) * 100)}%`,
                      }
                }
              />
            )}
          </div>
        ))}
      </div>
      <div className="lab-pbars-ticks">
        {buckets.map((_, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: a bucket's place is its hour or day
          <span key={i}>{tick(i)}</span>
        ))}
      </div>
    </div>
  );
}

/**
 * A trade's worst and best while open and where it closed, in R: red from
 * its worst to zero, green from zero to its best, a tick at the exit.
 */
function RangeBar({ tr, scale }: { tr: BotTrade; scale: { lo: number; span: number } }) {
  if (!(tr.risk > 0)) return <span className="lab-dim">–</span>;
  const worst = Math.min(0, tr.mae / tr.risk);
  const best = Math.max(0, tr.mfe / tr.risk);
  const at = (r: number) => `${((r - scale.lo) / scale.span) * 100}%`;
  const w = (a: number, b: number) => `${((b - a) / scale.span) * 100}%`;
  return (
    <span
      className="lab-range-bar"
      title={t("bt.trades.wbeOf", {
        worst: signedR(worst),
        best: signedR(best),
        exit: signedR(tr.r),
        worstUsd: money(Math.min(0, tr.mae), true, 2),
        bestUsd: money(Math.max(0, tr.mfe), true, 2),
      })}
    >
      <i className="dn" style={{ left: at(worst), width: w(worst, 0) }} />
      <i className="up" style={{ left: at(0), width: w(0, best) }} />
      <b style={{ left: at(Math.min(best, Math.max(worst, tr.r))) }} />
    </span>
  );
}

type LogFilter = "all" | "won" | "lost" | "long" | "short" | "out";
const LOG_FILTERS: readonly LogFilter[] = ["all", "won", "lost", "long", "short", "out"];

/** Every trade, as a broker's statement lists them; a row picks its trade on the chart. */
export function TradeLogTab({
  trades,
  b,
  market,
  focus,
  onPick,
  onExport,
}: {
  trades: readonly BotTrade[];
  b: Breakdown;
  market: string;
  focus?: number;
  onPick: (n: number) => void;
  onExport: () => void;
}) {
  const [filter, setFilter] = useState<LogFilter>("all");
  // One scale for every row, in R, so the bars compare: from the deepest worst to the highest best.
  const scale = useMemo(() => {
    const rs = trades.filter((tr) => tr.risk > 0);
    const lo = Math.min(-1, ...rs.map((tr) => Math.min(0, tr.mae / tr.risk, tr.r)));
    const hi = Math.max(1, ...rs.map((tr) => Math.max(0, tr.mfe / tr.risk, tr.r)));
    return { lo, span: hi - lo };
  }, [trades]);
  const shown = trades.filter((tr) =>
    filter === "won"
      ? tr.pnl > 0
      : filter === "lost"
        ? tr.pnl <= 0
        : filter === "long" || filter === "short"
          ? tr.side === filter
          : filter === "out"
            ? tr.outOfSample
            : true,
  );
  return (
    <div className="lab-log">
      <div className="lab-log-bar">
        <span className="lab-seg">
          {LOG_FILTERS.map((f) => (
            <button
              key={f}
              type="button"
              className={filter === f ? "on" : undefined}
              onClick={() => setFilter(f)}
            >
              {f === "long" || f === "short" ? t(`bt.res.${f}`) : t(`bt.trades.${f}`)}
            </button>
          ))}
        </span>
        <span className="lab-grow" />
        <span className="lab-dim">{t("bt.trades.hint")}</span>
        <button
          type="button"
          className="lab-btn small"
          disabled={trades.length === 0}
          onClick={onExport}
        >
          {t("bt.trades.export")}
        </button>
      </div>
      <div className="lab-table-wrap lab-log-wrap">
        <table className="lab-table lab-log-table">
          <thead>
            <tr>
              <th className="l">#</th>
              <th className="l">{t("bt.trades.opened")}</th>
              <th className="l">{t("bt.res.closed")}</th>
              <th className="l">{t("bt.res.symbol")}</th>
              <th className="l">{t("bt.trades.side")}</th>
              <th>{t("bt.res.size")}</th>
              <th>{t("bt.trades.entry")}</th>
              <th>{t("bt.res.sl")}</th>
              <th>{t("bt.res.tp")}</th>
              <th>{t("bt.trades.exit")}</th>
              <th className="l">{t("bt.trades.why")}</th>
              <th>{t("bt.trades.held")}</th>
              <th>{t("bt.res.fees")}</th>
              <th>{t("bt.res.funding")}</th>
              <th>{t("bt.res.gross")}</th>
              <th>{t("bt.res.net")}</th>
              <th>R</th>
              <th className="l" title={t("bt.trades.wbeTip")}>
                {t("bt.trades.wbe")}
              </th>
              <th>{t("bt.res.balance")}</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((tr) => (
              <tr
                key={tr.n}
                className={tr.n === focus ? "sel" : undefined}
                onClick={() => onPick(tr.n)}
                tabIndex={0}
                onKeyDown={(e) => e.key === "Enter" && onPick(tr.n)}
              >
                <td className="l lab-dim">
                  {tr.n}
                  {tr.outOfSample && (
                    <span className="lab-pill info">{t("bt.trades.heldOutTag")}</span>
                  )}
                </td>
                <td className="l lab-mut">{dayTime(tr.openTime)}</td>
                <td className="l lab-mut">{dayTime(tr.closeTime)}</td>
                <td className="l">{market}</td>
                <td className="l">
                  <span className={tr.side === "long" ? "up" : "dn"}>
                    {tr.side === "long" ? "▲" : "▼"} {t(`bt.side.${tr.side}`)}
                  </span>
                </td>
                <td>{tr.size.toPrecision(4)}</td>
                <td>{price(tr.entry)}</td>
                <td className="lab-mut">
                  {tr.initialStop === undefined ? "–" : price(tr.initialStop)}
                </td>
                <td className="lab-mut">
                  {tr.initialTarget === undefined ? "–" : price(tr.initialTarget)}
                </td>
                <td>{price(tr.exit)}</td>
                <td className="l lab-mut">{t(`bt.reason.${tr.exitReason}`)}</td>
                <td className="lab-mut">{held(tr.closeTime - tr.openTime)}</td>
                <td className="lab-mut">{money(tr.fees, true, 2)}</td>
                <td className="lab-mut">{money(tr.funding, true, 2)}</td>
                <td className={tone(grossOf(tr))}>{money(grossOf(tr), true, 2)}</td>
                <td className={tone(tr.pnl)}>{money(tr.pnl, true, 2)}</td>
                <td className={tone(tr.r)}>{signedR(tr.r)}</td>
                <td className="l">
                  <RangeBar tr={tr} scale={scale} />
                </td>
                <td>{money(b.balance.get(tr.n) ?? 0, false, 2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {shown.length === 0 && <p className="lab-empty">{t("bt.trades.none")}</p>}
      </div>
    </div>
  );
}
