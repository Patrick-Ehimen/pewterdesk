import type { Asked, BotView, RunResult } from "@pewterdesk/core";
import { t } from "@pewterdesk/ui";
import { useEffect, useMemo, useState } from "react";
import { LuArrowLeft, LuCheck, LuMinus, LuPlus } from "react-icons/lu";
import { drift } from "../../lib/botDrift";
import { botEngine } from "../../lib/botEngine";
import { VENUES } from "../../lib/venues";
import { Help, money, pct, tone } from "./parts";

const when = (ms: number) =>
  new Date(ms).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "UTC",
  });

/** An ask in a few words: "buy 0.5 at market", "sell 1 at 2,400", "cancel". */
function askText(a: Asked): string {
  const i = a.intent as { kind: string; side?: string; size?: number; price?: number };
  const side = i.side ? t(`bt.bots.${i.side}` as "bt.bots.buy") : "";
  switch (i.kind) {
    case "market":
      return t("bt.bot.askMarket", { side, size: i.size ?? 0 });
    case "limit":
      return t("bt.bot.askLimit", { side, size: i.size ?? 0, price: i.price ?? 0 });
    default:
      return t(`bt.bot.ask.${i.kind}` as "bt.bot.ask.cancel");
  }
}

/**
 * One bot, read closely: what it asked for against what a backtest of its
 * strategy asked for on the same candles (paper trading uses the backtest's
 * fill model, so a bot that ran every candle asks the same), its figures
 * against the backtest's, and the strategy's equity over its days. It reads;
 * it places nothing.
 */
export function BotPage({ view, onBack }: { view: BotView; onBack: () => void }) {
  const since = (view.mode === "live" ? view.liveSince : view.paperSince) ?? view.createdAt;
  const [asked, setAsked] = useState<Asked[]>();
  const [test, setTest] = useState<RunResult>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    let live = true;
    setError(undefined);
    Promise.all([botEngine.asked(view.id), botEngine.backtest(view.spec, since)]).then(
      ([a, r]) => {
        if (!live) return;
        setAsked(a);
        setTest(r);
      },
      (e: unknown) => live && setError(e instanceof Error ? e.message : String(e)),
    );
    return () => {
      live = false;
    };
  }, [view.id, view.spec, since]);

  const last = asked?.at(-1)?.time ?? test?.bars.at(-1)?.time ?? since;
  const d = useMemo(
    () => (asked && test ? drift(asked, test.asked, since, last) : undefined),
    [asked, test, since, last],
  );
  const testNet = test ? (test.equity.at(-1) ?? 0) - (test.equity[0] ?? 0) : undefined;
  const capital = view.spec.paperCapital;

  return (
    <div className="lab-bot-page">
      <div className="lab-bots-bar">
        <button type="button" className="lab-btn ghost" onClick={onBack}>
          <LuArrowLeft size={13} aria-hidden />
          {t("bt.bot.back")}
        </button>
        <b className="lab-bot-page-name">{view.spec.name || view.spec.market}</b>
        <span className="lab-dim">
          {view.spec.market} · {VENUES[view.spec.venue]?.label} · {view.spec.interval} ·{" "}
          {t("bt.bot.since", { when: when(since) })}
        </span>
      </div>

      {error && <div className="lab-stale">{error}</div>}

      <div className="lab-bots-top lab-bot-page-tiles">
        <section className="lab-panel lab-rob-tile">
          <span className="lab-label">
            {t("bt.bot.agreement")}{" "}
            <Help title={t("bt.bot.agreement")} text={t("bt.help.botDrift")} />
          </span>
          <b
            className={
              d?.agreement === undefined
                ? undefined
                : d.agreement >= 0.9
                  ? "up"
                  : d.agreement < 0.6
                    ? "dn"
                    : undefined
            }
          >
            {d?.agreement === undefined ? "–" : `${Math.round(d.agreement * 100)}%`}
          </b>
          <small className="lab-dim">
            {d
              ? t("bt.bot.agreementHint", { matched: d.matched, missed: d.missed, extra: d.extra })
              : t("bt.bot.reading")}
          </small>
        </section>
        <section className="lab-panel lab-rob-tile">
          <span className="lab-label">{t("bt.bot.botPnl")}</span>
          <b className={tone(view.pnlTotal)}>{money(view.pnlTotal, true, 2)}</b>
          <small className="lab-dim">
            {view.mode === "paper"
              ? t("bt.bot.onPaper", { pct: pct(view.pnlTotal / capital, 2) })
              : t("bt.bot.onLive")}
          </small>
        </section>
        <section className="lab-panel lab-rob-tile">
          <span className="lab-label">{t("bt.bot.testPnl")}</span>
          <b className={testNet === undefined ? undefined : tone(testNet)}>
            {testNet === undefined ? "–" : money(testNet, true, 2)}
          </b>
          <small className="lab-dim">
            {testNet === undefined
              ? t("bt.bot.reading")
              : t("bt.bot.gap", { gap: money(view.pnlTotal - testNet, true, 2) })}
          </small>
        </section>
        <section className="lab-panel lab-rob-tile">
          <span className="lab-label">{t("bt.bot.trades")}</span>
          <b>{view.trades}</b>
          <small className="lab-dim">
            {test ? t("bt.bot.testTrades", { n: test.trades.length }) : t("bt.bot.reading")}
          </small>
        </section>
      </div>

      <div className="lab-bot-page-main">
        <section className="lab-panel">
          <div className="lab-ph">
            <h2>{t("bt.bot.equity")}</h2>
            <Help title={t("bt.bot.equity")} text={t("bt.help.botEquity")} />
          </div>
          {test && test.equity.length > 1 ? (
            <Line values={test.equity} end={capital + view.pnlTotal} />
          ) : (
            <p className="lab-read-line lab-dim">{error ? "" : t("bt.bot.reading")}</p>
          )}
        </section>
        <section className="lab-panel">
          <div className="lab-ph">
            <h2>{t("bt.bot.asks")}</h2>
            <span className="lab-ph-r lab-dim">{t("bt.bot.asksHint")}</span>
          </div>
          {d && d.rows.length === 0 && (
            <p className="lab-read-line lab-dim">{t("bt.bot.noAsks")}</p>
          )}
          {d && d.rows.length > 0 && (
            <div className="lab-table-wrap lab-bot-asks">
              <table className="lab-table">
                <thead>
                  <tr>
                    <th className="l">{t("bt.bot.when")}</th>
                    <th className="l">{t("bt.bot.what")}</th>
                    <th className="l">{t("bt.bot.match")}</th>
                  </tr>
                </thead>
                <tbody>
                  {d.rows.slice(0, 200).map((r, i) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: asks at one candle can repeat
                    <tr key={`${r.ask.time}:${i}`}>
                      <td className="l lab-mut">{when(r.ask.time)}</td>
                      <td className="l">{askText(r.ask)}</td>
                      <td className={`l lab-bot-match ${r.where}`}>
                        {r.where === "both" ? (
                          <>
                            <LuCheck size={12} aria-hidden /> {t("bt.bot.both")}
                          </>
                        ) : r.where === "bot" ? (
                          <>
                            <LuPlus size={12} aria-hidden /> {t("bt.bot.botOnly")}
                          </>
                        ) : (
                          <>
                            <LuMinus size={12} aria-hidden /> {t("bt.bot.testOnly")}
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

/** The backtest's equity over the bot's days, and where the bot stands now. */
function Line({ values, end }: { values: readonly number[]; end: number }) {
  const lo = Math.min(...values, end);
  const hi = Math.max(...values, end);
  const span = hi - lo || 1;
  const w = 1000;
  const h = 240;
  const y = (v: number) => h - 8 - ((v - lo) / span) * (h - 16);
  const path = values
    .map(
      (v, i) => `${i ? "L" : "M"}${((i / (values.length - 1)) * w).toFixed(1)},${y(v).toFixed(1)}`,
    )
    .join("");
  return (
    <div className="lab-bot-line">
      <svg
        viewBox={`0 0 ${w} ${h}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={t("bt.bot.equity")}
      >
        <path d={path} className="lab-bot-line-test" vectorEffect="non-scaling-stroke" />
        <line
          x1={0}
          x2={w}
          y1={y(end)}
          y2={y(end)}
          className="lab-bot-line-now"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      <span className="lab-bot-line-label" style={{ top: `${(y(end) / h) * 100}%` }}>
        {t("bt.bot.botNow", { v: money(end, false, 0) })}
      </span>
    </div>
  );
}
