import type { VenueId } from "@pewterdesk/core";
import { type MessageKey, t } from "@pewterdesk/ui/src/i18n";
import { useMemo } from "react";
import { pct, price, usd } from "../lib/format";
import {
  hasListingDates,
  MIN_VOLUME,
  type MoverScope,
  type MoverSort,
  moverRows,
  NEW_DAYS,
} from "../lib/moverList";
import { VENUE_NAMES } from "../lib/settings";
import { useQuotes, useStored } from "../ui/hooks";
import { Coin, Icon, openPanel, Seg, SkeletonRows, signed, VenueSelect } from "../ui/parts";
import { isDown, useNow, VenueDown } from "../ui/states";

// The Movers tab (design/extension 02a): a venue's day from its summaries,
// as gainers, losers, the most extreme funding or the busiest, among its
// crypto coins, everything, or its new listings. A row opens the market in
// the side panel; "Screener" opens the side panel's screener. Reads only.

type Data = ReturnType<typeof useQuotes>;

const SORTS: readonly MoverSort[] = ["gainers", "losers", "funding", "volume"];

export function Movers({
  mainVenue,
  mainData,
  venues,
  onMainVenue,
}: {
  mainVenue: VenueId;
  mainData: Data;
  venues: VenueId[];
  onMainVenue: (venue: VenueId) => void;
}) {
  const [settings, setSettings] = useStored("settings");
  const venue = venues.includes(settings.moversVenue) ? settings.moversVenue : mainVenue;
  const pick = (moversVenue: VenueId) => void setSettings((s) => ({ ...s, moversVenue }));
  // The main venue's feed is already open; another venue gets its own.
  return venue === mainVenue ? (
    <MoversOn
      venue={venue}
      data={mainData}
      venues={venues}
      onVenue={pick}
      onMainVenue={onMainVenue}
    />
  ) : (
    <OtherVenue venue={venue} venues={venues} onVenue={pick} onMainVenue={onMainVenue} />
  );
}

function OtherVenue(props: {
  venue: VenueId;
  venues: VenueId[];
  onVenue: (venue: VenueId) => void;
  onMainVenue: (venue: VenueId) => void;
}) {
  const data = useQuotes(props.venue);
  return <MoversOn {...props} data={data} />;
}

function MoversOn({
  venue,
  data,
  venues,
  onVenue,
}: {
  venue: VenueId;
  data: Data;
  venues: VenueId[];
  onVenue: (venue: VenueId) => void;
  onMainVenue: (venue: VenueId) => void;
}) {
  const [settings, setSettings] = useStored("settings");
  const now = useNow(60_000);
  const sort = settings.moversSort;
  const markets = data.markets ?? [];
  const dated = hasListingDates(markets);
  const scope: MoverScope =
    settings.moversScope === "new" && !dated ? "crypto" : settings.moversScope;
  const rows = useMemo(
    () => moverRows(data.byCoin.values(), markets, sort, scope, now),
    [data.byCoin, markets, sort, scope, now],
  );
  const loading = data.byCoin.size === 0 && data.status !== "off";
  const down = isDown(data.status);
  const scopes: MoverScope[] = dated ? ["crypto", "all", "new"] : ["crypto", "all"];

  return (
    <>
      <div className="mv-bar">
        <VenueSelect venues={venues} value={venue} onChange={onVenue} />
        <span className="sp" />
        <Seg<MoverSort>
          label={t("ext.movers.sortLabel")}
          value={sort}
          onChange={(moversSort) => void setSettings((s) => ({ ...s, moversSort }))}
          options={SORTS.map((id) => ({ id, label: t(`ext.movers.sort.${id}` as MessageKey) }))}
        />
      </div>
      <div className="chips mv-scopes" role="toolbar" aria-label={t("ext.movers.scopeLabel")}>
        {scopes.map((id) => (
          <button
            key={id}
            type="button"
            className={scope === id ? "chip on" : "chip"}
            aria-pressed={scope === id}
            onClick={() => void setSettings((s) => ({ ...s, moversScope: id }))}
          >
            {t(`ext.movers.scope.${id}` as MessageKey)}
          </button>
        ))}
      </div>
      <VenueDown
        venue={venue}
        status={data.status}
        updatedAt={data.updatedAt}
        venues={venues}
        onSwitch={onVenue}
      />
      <div className="scroll">
        {loading ? (
          <SkeletonRows rows={7} />
        ) : rows.length === 0 ? (
          <div className="empty state-view">
            <div className="ill">
              <Icon name="chart" />
            </div>
            <h3>{t(`ext.movers.empty.${scope === "new" ? "new" : sort}` as MessageKey)}</h3>
            <p>
              {scope === "new"
                ? t("ext.movers.emptyNewBody", { venue: VENUE_NAMES[venue], days: NEW_DAYS })
                : t("ext.movers.emptyBody", { venue: VENUE_NAMES[venue] })}
            </p>
            {scope !== "all" ? (
              <button
                type="button"
                className="btn"
                onClick={() => void setSettings((s) => ({ ...s, moversScope: "all" }))}
              >
                {t("ext.movers.showAll")}
              </button>
            ) : null}
          </div>
        ) : (
          <div className={down ? "wl mv-list dimmed" : "wl mv-list"}>
            {rows.map(({ quote: q, share }, i) => (
              <button
                key={q.market}
                type="button"
                className="wl-row mv-row"
                onClick={() => void openPanel(venue, q.coin).then(() => window.close())}
              >
                <span className="mv-n">{i + 1}</span>
                <Coin coin={q.coin} price={q.price} venue={q.venue} market={q.market} />
                <div className="nm">
                  <b>{q.coin}</b>
                  <span>
                    {t("ext.movers.sub", { volume: usd(q.volume), funding: pct(q.funding, 4) })}
                  </span>
                </div>
                <div className="px">
                  <b>{price(q.price)}</b>
                  {sort === "funding" ? (
                    <span className={signed(q.funding)}>{pct(q.funding, 4)}</span>
                  ) : (
                    <span className={signed(q.change)}>{pct(q.change)}</span>
                  )}
                  <i
                    className={`mv-bar-fill ${sort === "volume" ? "flat" : (signed(sort === "funding" ? q.funding : q.change) ?? "flat")}`}
                    style={{ width: `${Math.max(4, share * 100)}%` }}
                  />
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="mv-foot">
        <span>
          {t("ext.movers.foot", {
            venue: VENUE_NAMES[venue],
            count: markets.length,
            min: usd(MIN_VOLUME),
          })}
        </span>
        <span className="sp" />
        <button
          type="button"
          className="link"
          onClick={() =>
            void openPanel(venue, rows[0]?.quote.coin ?? "BTC", "screener").then(() =>
              window.close(),
            )
          }
        >
          {t("ext.movers.screener")}
        </button>
      </div>
    </>
  );
}
