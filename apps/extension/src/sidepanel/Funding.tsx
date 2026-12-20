import type { FundingRate, VenueId } from "@pewterdesk/core";
import { dateFormat, t } from "@pewterdesk/ui/src/i18n";
import { type CSSProperties, useCallback, useEffect, useMemo, useState } from "react";
import { apr, clockSecs, num, pct, usd } from "../lib/format";
import type { Quote } from "../lib/quotes";
import { VENUE_NAMES } from "../lib/settings";
import { useQuotes } from "../ui/hooks";
import { Coin, Empty, Icon, Seg, SkeletonRows, signed, VenueLogo, VenueSelect } from "../ui/parts";
import { type FundingRange, useFundingHistory } from "./FundingHistory";
import { extremes, fundingRows } from "./fundingRows";
import { intervalOf, meanRate } from "./marketMath";

// Funding across venues (design/extension 07b, 07c): the spread between
// venues for each coin listed on two or more, each venue's extremes, and a
// coin's history on every venue. The highest and lowest of a row are
// outlined in pewter, never green or red: they're figures, not a signal;
// green and red are only the rate's sign (who pays). Crypto markets only.

type View = "spread" | "extremes" | "history";
type Mode = "apr" | "rate";

const HOURS_A_YEAR = 365 * 24;
/** A line hue per venue, from the tag palette (BRAND.md): none near green or red. */
const HUES: Record<VenueId, number> = {
  hyperliquid: 200,
  aster: 300,
  bybit: 80,
  binance: 250,
  blofin: 340,
};

/** Reads one venue's quotes and hands them up; draws nothing. */
function VenueFeed({
  venue,
  onQuotes,
}: {
  venue: VenueId;
  onQuotes: (v: VenueId, q: ReadonlyMap<string, Quote>, at: number | undefined) => void;
}) {
  const { byCoin, markets, updatedAt } = useQuotes(venue);
  // Crypto only: a builder's stock perp and a venue's TradFi one aren't the
  // same market, and some of the latter pay no funding at all.
  const crypto = useMemo(() => {
    const kept = new Set(
      (markets ?? [])
        .filter((m) => !m.listedBy && (!m.category || m.category === "innovation"))
        .map((m) => m.id),
    );
    return new Map([...byCoin].filter(([, q]) => kept.has(q.market)));
  }, [byCoin, markets]);
  useEffect(() => onQuotes(venue, crypto, updatedAt), [venue, crypto, updatedAt, onQuotes]);
  return null;
}

/** An annualised rate, or the hour's rate in Rate mode. */
const shown = (yearly: number, mode: Mode) =>
  mode === "apr" ? pct(yearly, 1) : pct(yearly / HOURS_A_YEAR, 4);

export function Funding({
  venues,
  coin,
  onOpen,
}: {
  venues: VenueId[];
  /** The side panel's market, the history's coin to start. */
  coin: string;
  onOpen: (venue: VenueId, coin: string) => void;
}) {
  const [view, setView] = useState<View>("spread");
  const [mode, setMode] = useState<Mode>("apr");
  const [byVenue, setByVenue] = useState<ReadonlyMap<VenueId, ReadonlyMap<string, Quote>>>(
    new Map(),
  );
  const [updated, setUpdated] = useState<ReadonlyMap<VenueId, number>>(new Map());
  const onQuotes = useCallback(
    (venue: VenueId, quotes: ReadonlyMap<string, Quote>, at: number | undefined) => {
      setByVenue((m) => new Map(m).set(venue, quotes));
      if (at) setUpdated((m) => new Map(m).set(venue, at));
    },
    [],
  );
  // Only venues that answered: one that can't be reached would be a column of dashes.
  const live = venues.filter((v) => (byVenue.get(v)?.size ?? 0) > 0);
  const last = Math.max(0, ...venues.map((v) => updated.get(v) ?? 0));

  return (
    <>
      {venues.map((v) => (
        <VenueFeed key={v} venue={v} onQuotes={onQuotes} />
      ))}
      <div className="fd-bar">
        <Seg
          label={t("ext.funding.view")}
          value={view}
          onChange={setView}
          options={[
            { id: "spread", label: t("ext.funding.spread") },
            { id: "extremes", label: t("ext.funding.extremes") },
            { id: "history", label: t("ext.funding.history") },
          ]}
        />
        <span className="sp" />
        {view === "spread" ? (
          <Seg
            label={t("ext.funding.mode")}
            value={mode}
            onChange={setMode}
            options={[
              { id: "apr", label: t("ext.fh.apr") },
              { id: "rate", label: t("ext.fh.rate") },
            ]}
          />
        ) : null}
      </div>
      <div className="scroll">
        {view === "spread" && (
          <Spread venues={venues} live={live} byVenue={byVenue} mode={mode} onOpen={onOpen} />
        )}
        {view === "extremes" && <Extremes venues={venues} byVenue={byVenue} onOpen={onOpen} />}
        {view === "history" && <History venues={live} byVenue={byVenue} start={coin} />}
      </div>
      <footer className="p-foot">
        <span>
          {last > 0
            ? t("ext.funding.updated", { time: clockSecs(last), count: live.length })
            : t("ext.funding.venuesOn", { count: live.length })}
        </span>
      </footer>
    </>
  );
}

function Spread({
  venues,
  live,
  byVenue,
  mode,
  onOpen,
}: {
  venues: VenueId[];
  live: VenueId[];
  byVenue: ReadonlyMap<VenueId, ReadonlyMap<string, Quote>>;
  mode: Mode;
  onOpen: (venue: VenueId, coin: string) => void;
}) {
  const rows = useMemo(() => fundingRows(venues, byVenue).slice(0, 60), [venues, byVenue]);
  if (venues.length < 2) return <Empty title={t("ext.funding.needTwo")} />;
  if (rows.length === 0) {
    return (
      <>
        <p className="fd-note">
          {live.length < 2
            ? t("ext.funding.waiting", {
                venues: live.map((v) => VENUE_NAMES[v]).join(", ") || "—",
              })
            : t("ext.funding.intro")}
        </p>
        <SkeletonRows rows={8} coin={false} />
      </>
    );
  }
  const widest = rows[0];
  return (
    <>
      <p className="fd-note">{t("ext.funding.intro")}</p>
      <table className="tbl fd-tbl">
        <thead>
          <tr>
            <th className="l">{t("ext.col.coin")}</th>
            {live.map((v) => (
              <th key={v} title={VENUE_NAMES[v]}>
                <VenueLogo venue={v} />
              </th>
            ))}
            <th className="sort">{t("ext.funding.spreadCol")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.coin}>
              <td className="l">
                <b>{row.coin}</b>
              </td>
              {live.map((v) => {
                const rate = row.rates.get(v);
                const mark =
                  rate === undefined
                    ? ""
                    : rate === row.high
                      ? " hi"
                      : rate === row.low
                        ? " lo"
                        : "";
                return (
                  <td key={v} className="fd-cell">
                    {rate === undefined ? (
                      <span className="dim">–</span>
                    ) : (
                      <button
                        type="button"
                        className={`fd-rate ${signed(rate) ?? ""}${mark}`}
                        onClick={() => onOpen(v, row.coin)}
                        title={VENUE_NAMES[v]}
                      >
                        {shown(rate, mode)}
                      </button>
                    )}
                  </td>
                );
              })}
              <td className="mono">
                {mode === "apr"
                  ? (row.spread * 100).toFixed(1)
                  : pct(row.spread / HOURS_A_YEAR, 4).replace("+", "")}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {widest ? <Widest row={widest} /> : null}
    </>
  );
}

/** The widest spread, read out: who pays whom on each side, and how often. */
function Widest({ row }: { row: ReturnType<typeof fundingRows>[number] }) {
  const venueAt = (rate: number) => [...row.rates].find(([, r]) => r === rate)?.[0];
  const high = venueAt(row.high);
  const low = venueAt(row.low);
  const leg = (venue: VenueId | undefined, rate: number) => {
    if (!venue) return null;
    const q = row.quotes.get(venue);
    const hours = q && q.fundingIntervalSecs > 0 ? q.fundingIntervalSecs / 3600 : undefined;
    return (
      <div className="fd-leg">
        <VenueLogo venue={venue} />
        <span>
          {rate > 0
            ? t("ext.funding.paysShorts", { venue: VENUE_NAMES[venue] })
            : rate < 0
              ? t("ext.funding.paysLongs", { venue: VENUE_NAMES[venue] })
              : VENUE_NAMES[venue]}
        </span>
        <b className={signed(rate)}>{pct(rate, 1)}</b>
        {hours ? <span className="dim">· {t("ext.funding.every", { hours })}</span> : null}
      </div>
    );
  };
  return (
    <div className="fd-widest">
      <div className="fd-widest-h">
        <Icon name="swap" />
        <b>{row.coin}</b>
        <span className="dim">{t("ext.funding.widest")}</span>
        <span className="sp" />
        <b className="up">{t("ext.funding.pts", { value: (row.spread * 100).toFixed(1) })}</b>
      </div>
      {leg(high, row.high)}
      {leg(low, row.low)}
      <p className="dim">{t("ext.funding.disclaimer")}</p>
    </div>
  );
}

function Extremes({
  venues,
  byVenue,
  onOpen,
}: {
  venues: VenueId[];
  byVenue: ReadonlyMap<VenueId, ReadonlyMap<string, Quote>>;
  onOpen: (venue: VenueId, coin: string) => void;
}) {
  const [venue, setVenue] = useState<VenueId>(venues[0] ?? "hyperliquid");
  const quotes = byVenue.get(venue);
  const list = quotes ? [...quotes.values()] : [];
  const section = (side: "longs" | "shorts") => {
    const rows = extremes(list, side);
    return (
      <>
        <div className="sec-h">
          {t(side === "longs" ? "ext.funding.longsPay" : "ext.funding.shortsPay")}
        </div>
        {rows.length === 0 ? (
          <p className="fd-note">{t("ext.funding.noneSide")}</p>
        ) : (
          rows.map((q) => (
            <button
              key={q.market}
              type="button"
              className="fd-x"
              onClick={() => onOpen(venue, q.coin)}
            >
              <Coin coin={q.coin} size="sm" price={q.price} venue={venue} market={q.market} />
              <b>{q.coin}</b>
              <span className={signed(q.funding)}>{pct(q.funding, 4)}</span>
              <span className={signed(q.funding)}>
                {pct(apr(q.funding, q.fundingIntervalSecs), 1)}
              </span>
              <span className="dim">
                {q.oi > 0 ? t("ext.funding.oi", { value: usd(q.oi) }) : ""}
              </span>
            </button>
          ))
        )}
      </>
    );
  };
  return (
    <>
      <div className="fd-sub">
        <span className="dim">{t("ext.funding.extremesIntro")}</span>
        <span className="sp" />
        <VenueSelect venues={venues} value={venue} onChange={setVenue} />
      </div>
      {!quotes ? (
        <SkeletonRows rows={8} />
      ) : (
        <>
          {section("longs")}
          {section("shorts")}
        </>
      )}
    </>
  );
}

/** One venue's history of a coin, handed up; draws nothing. */
function VenueHistory({
  venue,
  market,
  range,
  onRates,
}: {
  venue: VenueId;
  market: string;
  range: FundingRange;
  onRates: (v: VenueId, rates: FundingRate[] | undefined, failed: boolean) => void;
}) {
  const { rates, failed } = useFundingHistory(venue, market, range);
  useEffect(() => onRates(venue, rates, failed), [venue, rates, failed, onRates]);
  return null;
}

const W = 400;
const H = 140;

function History({
  venues,
  byVenue,
  start,
}: {
  venues: VenueId[];
  byVenue: ReadonlyMap<VenueId, ReadonlyMap<string, Quote>>;
  start: string;
}) {
  const [coin, setCoin] = useState(start);
  const [draft, setDraft] = useState(start);
  const [range, setRange] = useState<FundingRange>("7d");
  const [got, setGot] = useState<ReadonlyMap<VenueId, { rates?: FundingRate[]; failed: boolean }>>(
    new Map(),
  );
  const onRates = useCallback(
    (v: VenueId, rates: FundingRate[] | undefined, failed: boolean) =>
      setGot((m) => new Map(m).set(v, { rates, failed })),
    [],
  );
  const on = venues.flatMap((v) => {
    const q = byVenue.get(v)?.get(coin);
    return q ? [{ venue: v, q }] : [];
  });
  // Each payment as a yearly rate, so 1h and 8h venues share an axis.
  const series = on.flatMap(({ venue, q }) => {
    const rates = got.get(venue)?.rates;
    if (!rates || rates.length === 0) return [];
    const every = intervalOf(rates, q.fundingIntervalSecs);
    return [
      {
        venue,
        every,
        avg: apr(meanRate(rates), every),
        points: rates.map((r) => ({ time: r.time, value: apr(num(r.rate), every) })),
      },
    ];
  });
  const times = series.flatMap((s) => s.points.map((p) => p.time));
  const values = series.flatMap((s) => s.points.map((p) => p.value));
  const t0 = Math.min(...times);
  const t1 = Math.max(...times);
  const lo = Math.min(0, ...values);
  const hi = Math.max(0, ...values);
  const x = (time: number) => (t1 > t0 ? ((time - t0) / (t1 - t0)) * W : 0);
  const y = (v: number) => (hi > lo ? H - ((v - lo) / (hi - lo)) * H : H / 2);
  const day = dateFormat({ month: "short", day: "numeric" });
  const loading = on.some(({ venue }) => !got.get(venue)?.rates && !got.get(venue)?.failed);

  return (
    <>
      {on.map(({ venue, q }) => (
        <VenueHistory
          key={`${venue}:${q.market}`}
          venue={venue}
          market={q.market}
          range={range}
          onRates={onRates}
        />
      ))}
      <div className="fd-sub">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const next = draft.trim().toUpperCase();
            if (/^[A-Z0-9]{1,12}$/.test(next)) {
              setGot(new Map());
              setCoin(next);
            }
          }}
        >
          <label className="input">
            <Icon name="search" />
            <input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              aria-label={t("ext.market.coin")}
              placeholder={t("ext.market.coin")}
              maxLength={12}
            />
          </label>
        </form>
        <span className="sp" />
        <Seg
          label={t("ext.fh.range")}
          value={range}
          onChange={(r) => {
            setGot(new Map());
            setRange(r);
          }}
          options={(["24h", "7d", "30d"] as const).map((id) => ({ id, label: id }))}
        />
      </div>
      {on.length === 0 ? (
        <Empty title={t("ext.funding.historyNone", { coin })} />
      ) : series.length === 0 ? (
        loading ? (
          <SkeletonRows rows={6} coin={false} />
        ) : (
          <Empty title={t("ext.fh.none")} />
        )
      ) : (
        <>
          <svg
            className="fd-lines"
            viewBox={`0 0 ${W} ${H}`}
            preserveAspectRatio="none"
            aria-hidden
          >
            <line className="fd-zero" x1={0} x2={W} y1={y(0)} y2={y(0)} />
            {series.map((s) => (
              <polyline
                key={s.venue}
                style={{ "--h": HUES[s.venue] } as CSSProperties}
                points={s.points.map((p) => `${x(p.time)},${y(p.value)}`).join(" ")}
              />
            ))}
          </svg>
          <div className="fh-axis">
            <span>{day.format(t0)}</span>
            <span>{day.format(t1)}</span>
          </div>
          <table className="tbl">
            <thead>
              <tr>
                <th className="l">{t("ext.card.venue")}</th>
                <th>{t("ext.funding.avgApr")}</th>
                <th>{t("ext.funding.now")}</th>
                <th>{t("ext.funding.interval")}</th>
              </tr>
            </thead>
            <tbody>
              {on.map(({ venue, q }) => {
                const s = series.find((x) => x.venue === venue);
                const now = apr(q.funding, q.fundingIntervalSecs);
                return (
                  <tr key={venue}>
                    <td className="l">
                      <span className="fd-key" style={{ "--h": HUES[venue] } as CSSProperties} />
                      <VenueLogo venue={venue} /> {VENUE_NAMES[venue]}
                    </td>
                    <td className={s ? signed(s.avg) : "dim"}>
                      {s ? pct(s.avg, 1) : got.get(venue)?.failed ? t("ext.card.noAnswer") : "…"}
                    </td>
                    <td className={signed(now)}>{pct(now, 1)}</td>
                    <td className="dim">
                      {t("ext.funding.everyShort", {
                        hours: (s?.every ?? q.fundingIntervalSecs) / 3600,
                      })}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </>
      )}
    </>
  );
}
