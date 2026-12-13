import type { AccountSnapshot, Market } from "@pewterdesk/core";
import {
  EmptyState,
  formatMoney,
  formatNumber,
  formatPercent,
  formatSigned,
  formatSignedMoney,
  Switch,
  TokenIcon,
  t,
  trendClass,
} from "@pewterdesk/ui";
import { useMemo, useState } from "react";
import { useBetas } from "../../hooks/useBetas";
import { useStoredChoice } from "../../hooks/useStoredChoice";
import { findMarket } from "../../lib/commands";
import { btcExposure, MAX_MOVE, runScenario, SCENARIO_MOVES } from "../../lib/scenarios";

const SAME_MOVE = ["on", "off"] as const;

/**
 * The Portfolio page's Scenarios tab: BTC moved by a chosen percent, every
 * other market by its beta to BTC, and what that does to each position and
 * the account - with the book's exposure in BTC terms. Reads only.
 */
export function PortfolioScenarios({
  snapshot,
  markets,
}: {
  snapshot: AccountSnapshot;
  markets: readonly Market[];
}) {
  const [move, setMove] = useState(-10);
  const [typed, setTyped] = useState("-10");
  const [same, setSame] = useStoredChoice("pd.portfolio.sameMove", SAME_MOVE, "on");
  const btc = useMemo(() => findMarket("BTC", markets), [markets]);
  const positions = snapshot.positions;
  const held = useMemo(() => positions.map((p) => p.market), [positions]);
  const { betas, btcPrice: btcClose } = useBetas(snapshot.venue, held, btc?.id);
  const equity = Number(snapshot.equity) || 0;
  const scenario = useMemo(
    () => runScenario(positions, equity, move, betas, btc?.id, same === "on"),
    [positions, equity, move, betas, btc?.id, same],
  );
  // BTC's price now: a BTC position's mark where there is one, else its last hourly close.
  const btcPrice = Number(positions.find((p) => p.market === btc?.id)?.markPrice) || btcClose;
  const exposure = btcExposure(scenario, equity, btcPrice);
  const waiting = held.some((m) => m !== btc?.id && !betas.has(m));
  const marketOf = (id: string) => markets.find((m) => m.id === id);

  if (positions.length === 0) {
    return <EmptyState>{t("positions.empty")}</EmptyState>;
  }

  const pick = (pct: number) => {
    setMove(pct);
    setTyped(String(pct));
  };

  return (
    <div className="sc">
      <div className="sc-controls">
        <span className="pf-label">{t("scenario.btcMoves")}</span>
        <div className="sc-moves">
          {SCENARIO_MOVES.map((pct) => (
            <button
              key={pct}
              type="button"
              className="sc-move"
              aria-pressed={move === pct}
              onClick={() => pick(pct)}
            >
              {pct > 0 ? `+${pct}` : pct}%
            </button>
          ))}
        </div>
        <input
          className="pd-input sc-input pd-num"
          inputMode="decimal"
          aria-label={t("scenario.move")}
          value={typed}
          onChange={(e) => {
            setTyped(e.target.value);
            const n = Number(e.target.value);
            if (Number.isFinite(n) && Math.abs(n) <= MAX_MOVE) setMove(n);
          }}
        />
        <span className="sc-same">
          <Switch
            checked={same === "on"}
            onChange={(on) => setSame(on ? "on" : "off")}
            label={t("scenario.sameMove")}
          />
          <span aria-hidden>{t("scenario.sameMove")}</span>
        </span>
      </div>

      <div className="sc-stats">
        <div className="pf-stat">
          <span className="pf-label">{t("scenario.pnl")}</span>
          <strong className={`pd-num pf-value ${trendClass(scenario.pnl)}`}>
            {formatSignedMoney(scenario.pnl)}
          </strong>
          <span className="pd-muted">
            {t("scenario.ofEquity", { pct: formatPercent(scenario.pnlShare, 1) })}
          </span>
        </div>
        <div className="pf-stat">
          <span className="pf-label">{t("scenario.equityAfter")}</span>
          <strong className="pd-num pf-value">{formatMoney(scenario.equityAfter)}</strong>
        </div>
        <div className="pf-stat">
          <span className="pf-label">{t("scenario.liquidated")}</span>
          <strong className="pd-num pf-value" data-warn={scenario.liquidated > 0 || undefined}>
            {t("scenario.liquidatedCount", {
              n: scenario.liquidated,
              total: scenario.rows.length,
            })}
          </strong>
        </div>
        <div className="pf-stat">
          <span className="pf-label">{t("scenario.exposure")}</span>
          <strong className={`pd-num pf-value ${trendClass(exposure.value)}`}>
            {formatSignedMoney(exposure.value)}
          </strong>
          <span className="pd-muted">
            {t("scenario.exposureDetail", {
              btc: exposure.btc === undefined ? "—" : formatSigned(exposure.btc, 3),
              lev: formatNumber(Math.abs(exposure.leverage), 2),
            })}
          </span>
        </div>
      </div>

      {scenario.equityAfter <= 0 && <p className="sc-warn">{t("scenario.wiped")}</p>}

      <div className="pf-table-scroll">
        <table className="pd-table">
          <thead>
            <tr>
              <th>{t("portfolio.col.asset")}</th>
              <th className="pd-num">{t("scenario.col.beta")}</th>
              <th className="pd-num">{t("scenario.col.price")}</th>
              <th className="pd-num">{t("scenario.col.pnl")}</th>
              <th className="pd-num">{t("scenario.col.upnl")}</th>
              <th className="pd-num">{t("scenario.col.liq")}</th>
            </tr>
          </thead>
          <tbody>
            {scenario.rows.map((r) => {
              const m = marketOf(r.position.market);
              return (
                <tr key={`${r.position.market}:${r.position.side}`}>
                  <td className="pd-strong page-asset">
                    <span className="page-asset-name">
                      <TokenIcon market={m} size={20} />
                      {m?.base ?? r.position.market}
                      <span className={`sc-side ${trendClass(r.size)}`}>
                        {t(r.position.side === "long" ? "side.long" : "side.short")}
                      </span>
                    </span>
                  </td>
                  <td className="pd-num">
                    {r.measured ? (
                      formatNumber(r.beta, 2)
                    ) : (
                      <span className="pd-muted">
                        {t(same === "on" ? "scenario.noBeta" : "scenario.noBetaStill")}
                      </span>
                    )}
                  </td>
                  <td className="pd-num">
                    {formatNumber(r.mark)} → {formatNumber(r.price)}{" "}
                    <span className={trendClass(r.move)}>({formatSigned(r.move, 1)}%)</span>
                  </td>
                  <td className={`pd-num ${trendClass(r.pnl)}`}>{formatSignedMoney(r.pnl)}</td>
                  <td className={`pd-num ${trendClass(r.upnlAfter)}`}>
                    {formatSignedMoney(r.upnlAfter)}
                  </td>
                  <td className="pd-num">
                    {r.liquidation === undefined ? "—" : formatNumber(r.liquidation)}
                    {r.liquidated && <span className="sc-liq">{t("scenario.liquidated")}</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="sc-note">
        {waiting && `${t("scenario.betaLoading")} `}
        {t("scenario.note")}
      </p>
    </div>
  );
}
