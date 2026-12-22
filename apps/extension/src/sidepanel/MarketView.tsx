import type { Candle, CandleInterval, OrderBook, Trade, VenueId } from "@pewterdesk/core";
import { PreMarketTag } from "@pewterdesk/ui/src/components/trading/PreMarketTag";
import { t } from "@pewterdesk/ui/src/i18n";
import { useEffect, useMemo, useState } from "react";
import { nextFunding } from "../lib/cardStats";
import { coinOf, marketForCoin } from "../lib/coins";
import { num, pct, price, priceAs, usd } from "../lib/format";
import { toggleCoin } from "../lib/lists";
import { VENUE_NAMES } from "../lib/settings";
import { useCall, useQuotes, useStored, useStream } from "../ui/hooks";
import {
  Coin,
  Empty,
  Icon,
  Live,
  Loader,
  openInApp,
  Seg,
  SkeletonBlock,
  signed,
  Tabs,
  VenueLogo,
} from "../ui/parts";
import { BookTrades, DepthChart } from "./BookTrades";
import { CandleChart } from "./CandleChart";
import { FundingHistory } from "./FundingHistory";
import { MarketPicker } from "./MarketPicker";

// One market (design/extension 06): its price and figures, a chart, and
// below it the book beside the tape, the depth, or the funding history. The
// market header or "/" opens the picker (06d). Reads market data only.

const INTERVALS: readonly CandleInterval[] = ["5m", "15m", "1h", "4h", "1d"];
const TAPE = 40;

type Lower = "book" | "depth" | "funding";

export function MarketView({
  venue,
  coin,
  venues,
  onChange,
}: {
  venue: VenueId;
  coin: string;
  venues: VenueId[];
  onChange: (venue: VenueId, coin: string) => void;
}) {
  const { markets, byCoin, status } = useQuotes(venue);
  const [watchlist, setWatchlist] = useStored("watchlist");
  const [settings] = useStored("settings");
  const [interval, setFrame] = useState<CandleInterval>("1h");
  const [lower, setLower] = useState<Lower>("book");
  const [picking, setPicking] = useState(false);

  // "/" opens the picker, as the app's search does.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (e.key !== "/" || target?.closest("input, textarea, select")) return;
      e.preventDefault();
      setPicking(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const market = useMemo(
    () => (markets ? marketForCoin(markets, coin) : undefined),
    [markets, coin],
  );
  const units = market ? coinOf(market.base).units : 1;
  const q = byCoin.get(coin);
  const starred = watchlist.includes(coin);
  const id = market?.id ?? "";
  const feed = `${venue}:${id}`;

  // The book and the tape run whichever lower tab is open: the header's
  // price is the last trade, and switching tabs finds them filled.
  const book = useStream<OrderBook, OrderBook | undefined>(
    market ? "subscribe_order_book" : undefined,
    { venue, market: id },
    feed,
    undefined,
    (_, b) => b,
  );
  const tape = useStream<Trade[], Trade[]>(
    market ? "subscribe_trades" : undefined,
    { venue, market: id },
    feed,
    [],
    (list, update) => [...[...update].reverse(), ...list].slice(0, TAPE),
  );
  const last = tape.data[0];
  const shownPrice = last ? num(last.price) / units : q?.price;
  const change = q?.change ?? Number.NaN;
  const moved = shownPrice !== undefined ? shownPrice - shownPrice / (1 + change) : Number.NaN;

  // The picker opens over the market, which stays mounted beneath it, so
  // its feeds keep running and closing the picker finds it as it was.
  return (
    <>
      {picking ? (
        <MarketPicker
          venue={venue}
          venues={venues}
          onClose={() => setPicking(false)}
          onPick={(v, c) => {
            setPicking(false);
            onChange(v, c);
          }}
        />
      ) : null}
      <div style={{ display: picking ? "none" : "contents" }}>
        <div className="scroll mk">
          {!markets ? (
            <Loader label={t("ext.market.loading", { venue: VENUE_NAMES[venue] })} />
          ) : !market ? (
            <Empty
              title={t("ext.market.notListed", { coin, venue: VENUE_NAMES[venue] })}
              action={
                <button type="button" className="btn sm" onClick={() => setPicking(true)}>
                  {t("ext.picker.open")}
                </button>
              }
            />
          ) : (
            <>
              <div className="mk-h">
                <Coin coin={coin} size="lg" price={q?.price} venue={venue} market={market.id} />
                <div className="t">
                  <button
                    type="button"
                    className="mk-name"
                    onClick={() => setPicking(true)}
                    aria-label={t("ext.picker.open")}
                  >
                    <b>{market.listedBy ? market.symbol : `${coin}-USD`}</b>
                    <span className="tag">{t("ext.market.perp")}</span>
                    <PreMarketTag market={market} />
                    <span className="mk-caret" aria-hidden>
                      ▾
                    </span>
                  </button>
                  <span className="mk-venue">
                    <VenueLogo venue={venue} />
                    {VENUE_NAMES[venue]}
                    {market.maxLeverage > 0 ? ` · ${market.maxLeverage}×` : ""}
                    <button
                      type="button"
                      className={starred ? "star on" : "star"}
                      aria-label={t(starred ? "ext.watch.unstar" : "ext.watch.star", { coin })}
                      onClick={() => void setWatchlist((l) => toggleCoin(l, coin))}
                    >
                      {starred ? "★" : "☆"}
                    </button>
                    {settings.openInApp && (
                      <button
                        type="button"
                        className="mk-app"
                        title={t("ext.app.openHint")}
                        aria-label={t("ext.app.openOn", { venue: VENUE_NAMES[venue] })}
                        onClick={() => openInApp(venue, market.id)}
                      >
                        <Icon name="app" />
                      </button>
                    )}
                  </span>
                </div>
                <div className="p">
                  <b className={signed(change)}>
                    {shownPrice !== undefined ? price(shownPrice) : "—"}
                  </b>
                  <span className={signed(change)}>
                    {Number.isFinite(moved)
                      ? `${moved >= 0 ? "+" : "−"}${priceAs(Math.abs(moved), shownPrice ?? 0)} (${pct(change)})`
                      : ""}
                  </span>
                </div>
              </div>
              <div className="mk-stats">
                <div>
                  <small>{t("ext.market.mark")}</small>
                  <b>{q ? price(q.price) : "—"}</b>
                </div>
                <div>
                  <small>
                    {t("ext.market.funding")}
                    {q ? <Countdown intervalSecs={q.fundingIntervalSecs} /> : null}
                  </small>
                  <b className={q ? signed(q.funding) : undefined}>{q ? pct(q.funding, 4) : "—"}</b>
                </div>
                <div>
                  <small>{t("ext.stat.oi")}</small>
                  <b>{q && q.oi > 0 ? usd(q.oi) : "—"}</b>
                </div>
                <div>
                  <small>{t("ext.market.vol24")}</small>
                  <b>{q ? usd(q.volume) : "—"}</b>
                </div>
              </div>
              <div className="mk-frames">
                <Seg
                  label={t("ext.market.interval")}
                  value={interval}
                  onChange={setFrame}
                  options={INTERVALS.map((i) => ({ id: i, label: i === "1d" ? "1D" : i }))}
                />
              </div>
              <Chart
                venue={venue}
                market={market.id}
                symbol={market.symbol}
                interval={interval}
                units={units}
              />
              <Tabs
                line
                value={lower}
                onChange={setLower}
                tabs={[
                  { id: "book", label: t("ext.market.bookTrades") },
                  { id: "depth", label: t("ext.market.depth") },
                  { id: "funding", label: t("ext.market.fundingHistory") },
                ]}
              />
              {lower === "book" && <BookTrades book={book.data} trades={tape.data} units={units} />}
              {lower === "depth" && <DepthChart book={book.data} units={units} coin={coin} />}
              {lower === "funding" && (
                <FundingHistory
                  venue={venue}
                  market={market.id}
                  intervalSecs={q?.fundingIntervalSecs ?? 3600}
                />
              )}
            </>
          )}
        </div>
        <footer className="p-foot">
          <Live status={status} />
          <span>{VENUE_NAMES[venue]}</span>
          <span className="sp" />
          <span>{t("ext.readOnlyShort")}</span>
        </footer>
      </div>
    </>
  );
}

/** Time to the next funding payment, ticking. */
function Countdown({ intervalSecs }: { intervalSecs: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, []);
  const left = nextFunding(now, intervalSecs);
  if (left === undefined) return null;
  const s = Math.floor(left / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const two = (n: number) => String(n).padStart(2, "0");
  return <> · {h > 0 ? `${h}:${two(m)}:${two(s % 60)}` : `${m}:${two(s % 60)}`}</>;
}

function mergeCandles(list: Candle[], update: Candle[]): Candle[] {
  const out = [...list];
  for (const c of update) {
    const last = out[out.length - 1];
    if (last && last.openTime === c.openTime) out[out.length - 1] = c;
    else if (!last || c.openTime > last.openTime) out.push(c);
  }
  return out.slice(-400);
}

function Chart({
  venue,
  market,
  symbol,
  interval,
  units,
}: {
  venue: VenueId;
  market: string;
  symbol: string;
  interval: CandleInterval;
  units: number;
}) {
  const key = `${venue}:${market}:${interval}`;
  const [before] = useState(() => Date.now() + 60_000);
  const past = useCall<Candle[]>("candles", { venue, market, interval, before, count: 200 }, key);
  const live = useStream<Candle[], Candle[]>(
    "subscribe_candles",
    { venue, market, interval },
    key,
    [],
    mergeCandles,
  );
  const candles = useMemo(() => mergeCandles(past.data ?? [], live.data), [past.data, live.data]);
  return (
    <div className="mk-chart">
      {candles.length === 0 ? (
        <SkeletonBlock height={220} />
      ) : (
        <CandleChart
          candles={candles}
          units={units}
          volume
          watermark={{ title: symbol, sub: `${interval} · ${VENUE_NAMES[venue]}` }}
        />
      )}
    </div>
  );
}
