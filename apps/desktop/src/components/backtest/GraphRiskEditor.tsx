import { type MessageKey, t } from "@pewterdesk/ui";
import { LuPlus, LuX } from "react-icons/lu";
import {
  type AccountLimits,
  FORM_STOPS,
  type GraphRisk,
  guardsFrom,
  limitsOf,
  MAX_TAKES,
  type Management,
  readRisk,
  SIZINGS,
  type SizePreview,
  type SizingType,
  type StopType,
  sameGuards,
  setLimits,
  setManagement,
  setSizing,
  setStop,
  setTargetValue,
} from "../../lib/graphRisk";
import { type Graph, optionName } from "../../lib/strategyGraph";
import type { RulesView } from "../../lib/tradingRules";
import { InlineNum, Switch } from "./controls";
import { price as fmtPrice, money, NumField, Seg } from "./parts";

/** Each sizing's card: its name and a line on it. */
const SIZE_CARD: Record<SizingType, [MessageKey, MessageKey]> = {
  balancePct: ["bt.sizing.risk", "bt.sizing.riskBody"],
  equityPct: ["bt.sizing.equity", "bt.sizing.equityBody"],
  fixedUsd: ["bt.gr.size.fixedUsd", "bt.gr.size.fixedUsdBody"],
  fixedSize: ["bt.gr.size.fixedSize", "bt.gr.size.fixedSizeBody"],
  volTarget: ["bt.sizing.volatility", "bt.sizing.volatilityBody"],
  kelly: ["bt.sizing.kelly", "bt.sizing.kellyBody"],
};

/** A sizing's value when it's picked: kept where it means the same thing. */
function valueFor(type: SizingType, was: GraphRisk["sizing"]): number {
  const pct = was && (was.type === "balancePct" || was.type === "kelly") ? was.value : 1;
  switch (type) {
    case "balancePct":
      return pct;
    case "kelly":
      return Math.max(1, pct * 2);
    case "equityPct":
      return 100;
    case "fixedUsd":
      return 100;
    case "fixedSize":
      return 1;
    case "volTarget":
      return 1;
  }
}

const STOP_NAME: Record<StopType, MessageKey> = {
  pctOfPrice: "bt.stopKind.fixed",
  atr: "bt.stopKind.atr",
  beyondSwing: "bt.stopKind.swing",
  beyondZone: "bt.gr.stopZone",
  level: "bt.gr.stopLevel",
};

/**
 * The Risk step for a strategy drawn on the canvas, after the Builder's Risk
 * screen: how big each trade is, where it's wrong, how it's taken off, and
 * the account's guard rails. Sizing, the stop and the management are the
 * entry's own nodes, changed here as on the canvas; leverage, margin and
 * the guard rails are the strategy's.
 */
export function GraphRiskEditor({
  graph: g,
  onChange,
  capital,
  base,
  lastPrice,
  preview,
  ruleSets,
  accountName,
  onCanvas,
}: {
  graph: Graph;
  onChange: (g: Graph) => void;
  capital: number;
  /** The market's base asset ("BTC"). */
  base: string;
  lastPrice?: number;
  preview?: SizePreview;
  ruleSets: readonly RulesView[];
  accountName: (v: RulesView) => string;
  onCanvas: () => void;
}) {
  const r = readRisk(g);
  const lim = limitsOf(g);
  const setLim = (patch: Partial<AccountLimits>) => onChange(setLimits(g, patch));
  const manage = (patch: Partial<Management>) =>
    onChange(
      setManagement(g, {
        breakeven: r.breakeven,
        trail: r.trail,
        takes: r.takes,
        ...patch,
      }),
    );
  const gd = lim.guards;
  const setGuards = (patch: Partial<AccountLimits["guards"]>) =>
    setLim({ guards: { ...gd, ...patch } });
  const synced = ruleSets.find((v) => sameGuards(guardsFrom(v), gd));
  const firstSet = ruleSets[0];
  const closed = r.takes.reduce((a, x) => a + x.close, 0);
  const setTake = (i: number, patch: Partial<GraphRisk["takes"][number]>) =>
    manage({ takes: r.takes.map((x, k) => (k === i ? { ...x, ...patch } : x)) });
  const sizing = r.sizing;
  const stop = r.stop;

  if (r.entries.length === 0) {
    return (
      <div className="lab-sec">
        <p className="lab-dim">{t("bt.gr.noEntry")}</p>
        <button type="button" className="lab-btn" onClick={onCanvas}>
          {t("bt.g.openCanvas")}
        </button>
      </div>
    );
  }

  return (
    <>
      {r.mixed && (
        <p className="lab-callout-line lab-dim" role="note">
          {t("bt.gr.mixed", { n: r.entries.length })}
        </p>
      )}
      <div className="lab-sec">
        <div className="lab-sh">
          <h3>{t("bt.risk.size")}</h3>
          <p>{t("bt.risk.sizeHint")}</p>
        </div>
        <fieldset className="lab-size-cards six" aria-label={t("bt.risk.size")}>
          {SIZINGS.map((k) => (
            <button
              key={k}
              type="button"
              aria-pressed={sizing?.type === k}
              className={sizing?.type === k ? "on" : undefined}
              onClick={() => onChange(setSizing(g, k, valueFor(k, sizing)))}
            >
              <b>{t(SIZE_CARD[k][0])}</b>
              <span>{t(SIZE_CARD[k][1])}</span>
            </button>
          ))}
        </fieldset>
        <div className="lab-grid4">
          {sizing && (
            <NumField
              label={
                sizing.type === "balancePct"
                  ? t("bt.risk.riskTrade")
                  : sizing.type === "kelly"
                    ? t("bt.risk.kellyAtMost")
                    : sizing.type === "equityPct"
                      ? t("bt.risk.share")
                      : sizing.type === "volTarget"
                        ? t("bt.risk.target")
                        : sizing.type === "fixedUsd"
                          ? t("bt.gr.loseAtStop")
                          : t("bt.gr.size")
              }
              value={sizing.value}
              step={sizing.type === "fixedSize" ? undefined : 0.25}
              unit={
                sizing.type === "fixedUsd"
                  ? "$"
                  : sizing.type === "fixedSize"
                    ? base
                    : sizing.type === "volTarget"
                      ? t("bt.gr.anAtr")
                      : t("bt.unit.ofEquity")
              }
              onChange={(v) => v > 0 && onChange(setSizing(g, sizing.type, v))}
            />
          )}
          <NumField
            label={t("bt.p.maxLeverage")}
            value={lim.maxLeverage}
            unit="×"
            onChange={(v) => v > 0 && setLim({ maxLeverage: v })}
          />
          <div className="lab-field">
            <span>{t("bt.risk.margin")}</span>
            <Seg<"isolated" | "cross">
              label={t("bt.risk.margin")}
              value={lim.margin ?? "cross"}
              onChange={(margin) => setLim({ margin })}
              options={[
                { value: "isolated", label: t("bt.risk.isolated") },
                { value: "cross", label: t("bt.risk.cross") },
              ]}
            />
          </div>
          <NumField
            label={t("bt.risk.neverAbove")}
            value={Number(((lim.maxShare ?? 0) * 100).toFixed(2))}
            blankZero
            placeholder={t("bt.risk.noCap")}
            unit={t("bt.gr.ofEquityMargin")}
            onChange={(v) => setLim({ maxShare: v > 0 ? Math.min(1, v / 100) : undefined })}
          />
        </div>
        {sizing?.type === "kelly" && (
          <p className="lab-dim lab-note-line">{t("bt.risk.kellyNote", { fraction: 0.25 })}</p>
        )}
        <div className="lab-callout-line">
          {preview && lastPrice ? (
            <>
              {t("bt.risk.onCapital", { capital: money(capital) })}{" "}
              {preview.stopAt !== undefined &&
                t("bt.risk.stopAway", {
                  pct: ((Math.abs(lastPrice - preview.stopAt) / lastPrice) * 100).toFixed(1),
                })}
              :{" "}
              <b className="lab-num">
                {preview.size.toLocaleString("en-US", { maximumSignificantDigits: 4 })} {base}
              </b>
              , <b className="lab-num">{money(preview.notional)}</b>{" "}
              {t("bt.risk.ofBase", { base, x: preview.leverage.toFixed(2) })}
              {preview.liquidation !== undefined && (
                <>
                  {" "}
                  {t("bt.risk.liqAt")} <b className="lab-num">${fmtPrice(preview.liquidation)}</b>
                  {preview.further !== undefined &&
                    (preview.further > 1
                      ? t("bt.risk.liqSafe", { x: preview.further.toFixed(1) })
                      : t("bt.risk.liqFirst"))}
                </>
              )}
            </>
          ) : (
            <span className="lab-dim">
              {lastPrice ? t("bt.gr.noPreview") : t("bt.risk.noPrice")}
            </span>
          )}
        </div>
      </div>

      <div className="lab-sec">
        <div className="lab-sh">
          <h3>{t("bt.risk.stop")}</h3>
          <p>{t("bt.risk.stopHint")}</p>
          {stop && (
            <span className="lab-sh-r">
              <Seg<StopType>
                label={t("bt.risk.stop")}
                value={stop.type}
                onChange={(type) =>
                  onChange(
                    setStop(g, {
                      type,
                      value: type === "pctOfPrice" ? 2 : type === "atr" ? 2 : stop.value,
                    }),
                  )
                }
                options={[
                  ...FORM_STOPS.map((k) => ({ value: k, label: t(STOP_NAME[k]) })),
                  ...(FORM_STOPS.includes(stop.type as (typeof FORM_STOPS)[number])
                    ? []
                    : [{ value: stop.type, label: t(STOP_NAME[stop.type]) }]),
                ]}
              />
            </span>
          )}
        </div>
        <div className="lab-grid4">
          {stop?.type === "pctOfPrice" && (
            <NumField
              label={t("bt.risk.distance")}
              value={stop.value}
              step={0.25}
              unit={t("bt.risk.fromEntry")}
              onChange={(v) => v > 0 && onChange(setStop(g, { value: v }))}
            />
          )}
          {stop?.type === "atr" && (
            <NumField
              label={t("bt.risk.distance")}
              value={stop.value}
              digits={1}
              step={0.25}
              unit="× ATR 14"
              onChange={(v) => v > 0 && onChange(setStop(g, { value: v }))}
            />
          )}
          {stop && (stop.type === "beyondSwing" || stop.type === "beyondZone") && (
            <div className="lab-field">
              <span>{t("bt.risk.distance")}</span>
              <span className="lab-input lab-readonly">
                {stop.type === "beyondSwing" ? t("bt.gr.swingNote") : t("bt.gr.zoneNote")}
              </span>
            </div>
          )}
          {stop?.type === "level" && (
            <div className="lab-field">
              <span>{t("bt.risk.distance")}</span>
              <span className="lab-input lab-readonly">{t("bt.gr.levelNote")}</span>
            </div>
          )}
          <div className="lab-field">
            <span>{t("bt.risk.moveToEntry")}</span>
            <span className="lab-input lab-switch-field">
              {t("bt.risk.after")}
              <InlineNum
                label={t("bt.risk.moveToEntry")}
                value={r.breakeven?.at ?? 1}
                suffix="R"
                onChange={(at) =>
                  r.breakeven && at > 0 && manage({ breakeven: { ...r.breakeven, at } })
                }
              />
              <Switch
                on={r.breakeven !== undefined}
                label={t("bt.risk.moveToEntry")}
                onChange={(on) => manage({ breakeven: on ? { at: 1, lock: 0 } : undefined })}
              />
            </span>
          </div>
          <div className="lab-field">
            <span>{t("bt.risk.trailBy")}</span>
            <span className="lab-input lab-switch-field">
              <InlineNum
                label={t("bt.risk.trailBy")}
                value={r.trail?.atr ?? 3}
                suffix="× ATR"
                onChange={(atr) => r.trail && atr > 0 && manage({ trail: { ...r.trail, atr } })}
              />
              <Switch
                on={r.trail !== undefined}
                label={t("bt.risk.trailBy")}
                onChange={(on) => manage({ trail: on ? { atr: 3, fromR: 2 } : undefined })}
              />
            </span>
          </div>
          <NumField
            label={t("bt.risk.trailFrom")}
            value={r.trail?.fromR ?? 2}
            unit="R"
            onChange={(fromR) => r.trail && fromR >= 0 && manage({ trail: { ...r.trail, fromR } })}
          />
        </div>
      </div>

      <div className="lab-sec">
        <div className="lab-sh">
          <h3>{t("bt.risk.takeProfit")}</h3>
          <p>{t("bt.risk.takeProfitHint")}</p>
        </div>
        <div className="lab-tp">
          {r.takes.map((x, i) => {
            const before = r.takes.slice(0, i).reduce((a, y) => a + y.close, 0);
            return (
              // biome-ignore lint/suspicious/noArrayIndexKey: the steps are kept in order; it's their identity
              <div key={i} className="lab-tp-row">
                <span className="lab-dim">{i + 1}</span>
                <span>
                  {t("bt.risk.at")}{" "}
                  <InlineNum
                    label={t("bt.risk.at")}
                    value={x.atR}
                    suffix="R"
                    onChange={(atR) => atR > 0 && setTake(i, { atR })}
                  />
                </span>
                <span className="lab-tp-bar">
                  <i style={{ left: `${before * 100}%`, width: `${x.close * 100}%` }} />
                </span>
                <span>
                  {t("bt.risk.close")}{" "}
                  <InlineNum
                    label={t("bt.risk.close")}
                    value={x.close}
                    scale={100}
                    suffix="%"
                    onChange={(v) => v > 0 && setTake(i, { close: Math.min(1, v) })}
                  />
                </span>
                <button
                  type="button"
                  className="lab-x"
                  aria-label={t("bt.cond.remove")}
                  onClick={() => manage({ takes: r.takes.filter((_, k) => k !== i) })}
                >
                  <LuX size={12} />
                </button>
              </div>
            );
          })}
          <div className="lab-tp-row rest">
            <span className="lab-dim">{r.takes.length + 1}</span>
            <span>{t("bt.risk.theRest")}</span>
            <span className="lab-tp-bar">
              <i
                className="rest"
                style={{
                  left: `${Math.min(1, closed) * 100}%`,
                  width: `${Math.max(0, 1 - closed) * 100}%`,
                }}
              />
            </span>
            <span>
              {r.target?.type === "rMultiple" ? (
                <>
                  {t("bt.gr.toTarget")}{" "}
                  <InlineNum
                    label={t("bt.gr.toTarget")}
                    value={r.target.value}
                    suffix="R"
                    onChange={(v) => v > 0 && onChange(setTargetValue(g, v))}
                  />
                </>
              ) : r.target ? (
                t("bt.gr.toTargetKind", { kind: optionName(r.target.type).toLowerCase() })
              ) : r.trail ? (
                t("bt.risk.ridesTrail")
              ) : (
                t("bt.risk.ridesStop")
              )}
            </span>
            <span />
          </div>
          {closed > 1 + 1e-9 && <p className="lab-warn">{t("bt.problem.targets")}</p>}
          <button
            type="button"
            className="lab-add-btn"
            disabled={closed >= 1 || r.takes.length >= MAX_TAKES}
            onClick={() =>
              manage({
                takes: [
                  ...r.takes,
                  {
                    atR: (r.takes.at(-1)?.atR ?? 0) + 1,
                    close: Math.min(0.3, Math.max(0.05, Number((1 - closed).toFixed(2)))),
                  },
                ],
              })
            }
          >
            <LuPlus size={13} aria-hidden /> {t("bt.risk.addTarget")}
          </button>
        </div>
      </div>

      <div className="lab-sec">
        <div className="lab-sh">
          <h3>{t("bt.risk.guards")}</h3>
          <p>{t("bt.risk.guardsHint")}</p>
        </div>
        {firstSet && (
          <div className="lab-sync">
            <Switch
              on={synced !== undefined}
              label={t("bt.risk.useRules")}
              onChange={(on) => setLim({ guards: on ? guardsFrom(synced ?? firstSet) : {} })}
            />
            <span>
              {t("bt.risk.useRulesOf")} <b>{accountName(synced ?? firstSet)}</b>
              {t("bt.risk.useRulesWhy")}
            </span>
            {synced && <span className="lab-info lab-sync-state">{t("bt.risk.synced")}</span>}
          </div>
        )}
        <div className="lab-guards">
          <div className="lab-guard">
            <Switch
              on={gd.dailyLoss !== undefined}
              label={t("bt.guard.daily")}
              onChange={(on) => setGuards({ dailyLoss: on ? 0.03 : undefined })}
            />
            <span>
              <b>
                {t("bt.guard.daily")}{" "}
                <InlineNum
                  label={t("bt.guard.daily")}
                  value={gd.dailyLoss ?? 0.03}
                  scale={100}
                  suffix="%"
                  onChange={(v) =>
                    gd.dailyLoss !== undefined && v > 0 && v < 1 && setGuards({ dailyLoss: v })
                  }
                />
              </b>
              <small>{t("bt.guard.dailyHint")}</small>
            </span>
          </div>
          <div className="lab-guard">
            <Switch
              on={gd.maxDrawdown !== undefined}
              label={t("bt.guard.drawdown")}
              onChange={(on) => setGuards({ maxDrawdown: on ? 0.12 : undefined })}
            />
            <span>
              <b>
                {t("bt.guard.drawdown")}{" "}
                <InlineNum
                  label={t("bt.guard.drawdown")}
                  value={gd.maxDrawdown ?? 0.12}
                  scale={100}
                  suffix="%"
                  onChange={(v) =>
                    gd.maxDrawdown !== undefined && v > 0 && v < 1 && setGuards({ maxDrawdown: v })
                  }
                />{" "}
                {t("bt.guard.fromHigh")}
              </b>
              <small>{t("bt.guard.drawdownHint")}</small>
            </span>
          </div>
          <div className="lab-guard">
            <Switch
              on={gd.tradesPerDay !== undefined}
              label={t("bt.guard.trades")}
              onChange={(on) => setGuards({ tradesPerDay: on ? 3 : undefined })}
            />
            <span>
              <b>
                {t("bt.guard.atMost")}{" "}
                <InlineNum
                  label={t("bt.guard.trades")}
                  value={gd.tradesPerDay ?? 3}
                  onChange={(v) =>
                    gd.tradesPerDay !== undefined &&
                    v >= 1 &&
                    setGuards({ tradesPerDay: Math.round(v) })
                  }
                />{" "}
                {t("bt.guard.tradesADay")}
              </b>
              <small>{t("bt.guard.tradesHint")}</small>
            </span>
          </div>
          <div className="lab-guard">
            <Switch
              on={gd.coolOff !== undefined}
              label={t("bt.guard.cool")}
              onChange={(on) => setGuards({ coolOff: on ? { losses: 3, hours: 24 } : undefined })}
            />
            <span>
              <b>
                {t("bt.guard.after")}{" "}
                <InlineNum
                  label={t("bt.guard.cool")}
                  value={gd.coolOff?.losses ?? 3}
                  onChange={(v) =>
                    gd.coolOff &&
                    v >= 1 &&
                    setGuards({ coolOff: { ...gd.coolOff, losses: Math.round(v) } })
                  }
                />{" "}
                {t("bt.guard.lossesWait")}{" "}
                <InlineNum
                  label={t("bt.guard.coolHours")}
                  value={gd.coolOff?.hours ?? 24}
                  suffix="h"
                  onChange={(v) =>
                    gd.coolOff && v > 0 && setGuards({ coolOff: { ...gd.coolOff, hours: v } })
                  }
                />
              </b>
              <small>{t("bt.guard.coolHint")}</small>
            </span>
          </div>
        </div>
      </div>
    </>
  );
}
