import type { Market, MarketSummary, VenueId } from "@pewterdesk/core";
import {
  EmptyState,
  formatNumber,
  formatSigned,
  type MessageKey,
  TokenIcon,
  t,
  trendClass,
} from "@pewterdesk/ui";
import { useEffect, useMemo, useState } from "react";
import { useBetas } from "../../hooks/useBetas";
import { useEconomicCalendar, useMarketSummaries, useMarkets } from "../../hooks/useVenueFeeds";
import { countdown, nextMajor } from "../../lib/calendar";
import { findMarket } from "../../lib/commands";
import {
  dayChange,
  INSTRUMENTS,
  type Instrument,
  MACRO_GROUPS,
  MACRO_VENUES,
  marketFor,
} from "../../lib/macro";
import { VENUES } from "../../lib/venues";

// The macro monitor, in the spirit of Bloomberg's BTMM: stock indexes,
// commodities, Treasury yields and currencies from the venues' own
// non-crypto perps, each with its day's move and its correlation to BTC,
// and the next high-impact release. Reads only; a row opens its market.

const live = <T,>(feed: { status: string; data?: T }) =>
  feed.status === "live" || feed.status === "closed" ? feed.data : undefined;

interface Row {
  instrument: Instrument;
  market: Market;
  summary?: MarketSummary;
}

export function MacroPanel({
  onOpen,
}: {
  /** Opens a market on the Trade page, on its venue. */
  onOpen: (venue: VenueId, market: string) => void;
}) {
  // Every venue's markets and summaries: the streams the status bar already keeps open.
  const markets: Partial<Record<VenueId, readonly Market[]>> = {
    binance: live(useMarkets("binance")),
    hyperliquid: live(useMarkets("hyperliquid")),
    bybit: live(useMarkets("bybit")),
    blofin: live(useMarkets("blofin")),
    aster: live(useMarkets("aster")),
  };
  const summaries: Partial<Record<VenueId, readonly MarketSummary[]>> = {
    binance: live(useMarketSummaries("binance", true)),
    hyperliquid: live(useMarketSummaries("hyperliquid", true)),
    bybit: live(useMarketSummaries("bybit", true)),
    blofin: live(useMarketSummaries("blofin", true)),
    aster: live(useMarketSummaries("aster", true)),
  };
  const marketsKey = MACRO_VENUES.map((v) => markets[v]?.length ?? 0).join(",");
  // biome-ignore lint/correctness/useExhaustiveDependencies: worked out again as the venues' lists arrive
  const found = useMemo(
    () =>
      INSTRUMENTS.flatMap((instrument) => {
        const market = marketFor(instrument, markets);
        return market ? [{ instrument, market }] : [];
      }),
    [marketsKey],
  );
  const rows: Row[] = found.map((r) => ({
    ...r,
    summary: summaries[r.market.venue]?.find((s) => s.market === r.market.id),
  }));

  // Correlation to BTC, each against BTC on its own venue.
  const on = (venue: VenueId) =>
    found.filter((r) => r.market.venue === venue).map((r) => r.market.id);
  const btcOf = (venue: VenueId) => {
    const list = markets[venue];
    return list ? findMarket("BTC", list)?.id : undefined;
  };
  const corr = {
    binance: useBetas("binance", on("binance"), btcOf("binance")).correlations,
    hyperliquid: useBetas("hyperliquid", on("hyperliquid"), btcOf("hyperliquid")).correlations,
    bybit: useBetas("bybit", on("bybit"), btcOf("bybit")).correlations,
    blofin: useBetas("blofin", on("blofin"), btcOf("blofin")).correlations,
    aster: useBetas("aster", on("aster"), btcOf("aster")).correlations,
  } satisfies Record<VenueId, ReadonlyMap<string, number>>;

  const calendar = live(useEconomicCalendar());
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);
  const next = calendar && nextMajor(calendar, now);
  const loading = MACRO_VENUES.every((v) => markets[v] === undefined);

  return (
    <div className="macro">
      <div className="macro-next">
        <span className="macro-next-label">{t("macro.next")}</span>
        {next ? (
          <>
            <strong className="macro-next-title">
              {next.currency} · {next.title}
            </strong>
            <span className="pd-num macro-next-in">{countdown(next.time, now)}</span>
          </>
        ) : (
          <span className="pd-muted">{calendar ? t("macro.noEvents") : "…"}</span>
        )}
      </div>
      {rows.length === 0 ? (
        <EmptyState>{loading ? t("macro.loading") : t("macro.none")}</EmptyState>
      ) : (
        <div className="macro-scroll">
          <table className="pd-table macro-table">
            <thead>
              <tr>
                <th />
                <th className="pd-num">{t("macro.col.price")}</th>
                <th className="pd-num">{t("macro.col.change")}</th>
                <th className="pd-num" title={t("macro.corrHint")}>
                  {t("macro.col.corr")}
                </th>
              </tr>
            </thead>
            {MACRO_GROUPS.map((group) => {
              const inGroup = rows.filter((r) => r.instrument.group === group);
              if (inGroup.length === 0) return null;
              return (
                <tbody key={group}>
                  <tr className="macro-group">
                    <th colSpan={4} scope="colgroup">
                      {t(`macro.group.${group}` as MessageKey)}
                    </th>
                  </tr>
                  {inGroup.map(({ instrument, market, summary }) => {
                    const change = dayChange(summary);
                    const c = corr[market.venue].get(market.id);
                    const venue = VENUES[market.venue]?.label ?? market.venue;
                    return (
                      <tr
                        key={instrument.id}
                        className="macro-row"
                        tabIndex={0}
                        title={t("macro.open", { symbol: market.symbol, venue })}
                        onClick={() => onOpen(market.venue, market.id)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") onOpen(market.venue, market.id);
                        }}
                      >
                        <td>
                          <span className="macro-name">
                            <TokenIcon market={market} size={18} />
                            <span>
                              {t(`macro.inst.${instrument.id}` as MessageKey)}
                              <span className="macro-where">
                                {market.symbol} · {venue}
                              </span>
                            </span>
                          </span>
                        </td>
                        <td className="pd-num">
                          {summary ? formatNumber(summary.markPrice) : "—"}
                        </td>
                        <td className={`pd-num ${change === undefined ? "" : trendClass(change)}`}>
                          {change === undefined ? "—" : `${formatSigned(change, 2)}%`}
                        </td>
                        <td className="pd-num">
                          {c === undefined ? (
                            "—"
                          ) : (
                            <span className="macro-corr">
                              <span className="macro-corr-bar" aria-hidden>
                                <span
                                  style={{
                                    left: c < 0 ? `${50 + c * 50}%` : "50%",
                                    width: `${Math.abs(c) * 50}%`,
                                  }}
                                />
                              </span>
                              {formatSigned(c, 2)}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              );
            })}
          </table>
        </div>
      )}
    </div>
  );
}
