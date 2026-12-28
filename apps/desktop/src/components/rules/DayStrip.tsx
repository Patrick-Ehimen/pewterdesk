import { formatSigned, Hint, Tooltip, t } from "@pewterdesk/ui";
import type { CSSProperties } from "react";
import { dayStretch, openStretches, type Stretch, utcDay } from "../../lib/rulesRoom";
import type { RulesStatus, TradingRules } from "../../lib/tradingRules";
import { utcClock } from "./parts";

const DAY_MS = 86_400_000;
const HOURS = [0, 4, 8, 12, 16, 20, 24];
const pct = (share: number) => `${share * 100}%`;
const place = (s: Stretch): CSSProperties => ({ left: pct(s.from), width: pct(s.to - s.from) });

interface DayStripProps {
  rules: TradingRules;
  status: RulesStatus;
  now: Date;
  /** A market's coin. */
  coinOf: (market: string) => string;
}

/**
 * The UTC day as one line: when new positions are allowed, what pauses them,
 * and each of today's trades, up for a gain and down for a loss.
 */
export function DayStrip({ rules, status, now, coinOf }: DayStripProps) {
  const at = now.getTime();
  const start = utcDay(at);
  const here = (at - start) / DAY_MS;
  const minute = 60_000;
  const cooling =
    status.coolOffUntil != null
      ? dayStretch(status.coolOffUntil - rules.coolOff.minutes * minute, status.coolOffUntil, at)
      : undefined;
  const news = status.news
    ? dayStretch(
        status.news.at - rules.news.minutes * minute,
        status.news.at + rules.news.minutes * minute,
        at,
      )
    : undefined;
  const biggest = Math.max(...status.trades.map((trade) => Math.abs(trade.pnl)), 1e-9);
  return (
    <div className="rules-day" style={{ "--now": here } as CSSProperties}>
      <div className="rules-day-marks" aria-hidden>
        {cooling && (
          // Now is inside it, so its name stands to the left.
          <span data-tone="info" style={{ right: `calc(${pct(1 - here)} + 26px)` }}>
            {t("rules.day.coolOffMark")}
          </span>
        )}
        <b className="pd-num" style={{ left: pct(here) }}>
          {utcClock(at)}
        </b>
        {news && status.news && here < 0.8 && (
          <span
            data-tone="warn"
            style={{ left: `max(${pct(Math.min(news.from, 0.8))}, calc(${pct(here)} + 26px))` }}
          >
            {status.news.title} {utcClock(status.news.at)}
          </span>
        )}
      </div>
      <div className="rules-day-track">
        {openStretches(rules.hours, now).map((s) => (
          <i key={s.from} className="rules-day-open" style={place(s)} />
        ))}
        <i className="rules-day-gone" style={{ width: pct(here) }} />
        {cooling && <i className="rules-day-cool" style={place(cooling)} />}
        {news && <i className="rules-day-news" style={place(news)} />}
        {status.lock && (
          <i className="rules-day-stopped" style={{ left: pct(here) }}>
            {here < 0.8 && t(status.lock.until ? "rules.day.stopped" : "rules.day.stoppedOpen")}
          </i>
        )}
        <i className="rules-day-axis" />
        {status.trades.map((trade) => {
          const coin = coinOf(trade.market);
          const side = t(trade.side === "long" ? "side.long" : "side.short");
          const when = `${utcClock(trade.at)} UTC`;
          return (
            <span
              key={`${trade.at}:${trade.market}:${trade.tag ?? ""}`}
              className="rules-day-trade"
              data-down={trade.pnl < 0 || undefined}
              data-open={trade.tag === "open" || undefined}
              // One still open from another day stands at the day's start.
              style={
                {
                  left: pct(Math.min(Math.max((trade.at - start) / DAY_MS, 0), 1)),
                  "--size": Math.abs(trade.pnl) / biggest,
                } as CSSProperties
              }
            >
              <Tooltip
                className="rules-day-hit"
                content={
                  <Hint title={`${coin} ${side} ${formatSigned(trade.pnl)}`}>
                    {when}
                    {trade.tag === "open" && ` · ${t("rules.day.stillOpen")}`}
                    {trade.tag === "revenge" && ` · ${t("rules.revenge")}`}
                  </Hint>
                }
              >
                <span className="pd-visually-hidden">
                  {coin} {side} {formatSigned(trade.pnl)}, {when}
                </span>
              </Tooltip>
            </span>
          );
        })}
        <i className="rules-day-now" style={{ left: pct(here) }} />
      </div>
      <div className="rules-day-hours pd-num" aria-hidden>
        {HOURS.map((h) => (
          <span key={h} style={{ left: pct(h / 24) }}>
            {String(h).padStart(2, "0")}:00{h === 24 && " UTC"}
          </span>
        ))}
      </div>
    </div>
  );
}
