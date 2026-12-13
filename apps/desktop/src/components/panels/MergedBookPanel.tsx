import type { Market, OrderBook, VenueId } from "@pewterdesk/core";
import {
  cumulative,
  EmptyState,
  formatNumber,
  type MergedLevel,
  mergeBooks,
  niceStep,
  Select,
  shortVolume,
  t,
  type VenueBook,
} from "@pewterdesk/ui";
import { type CSSProperties, useCallback, useEffect, useMemo, useState } from "react";
import { useStoredChoice } from "../../hooks/useStoredChoice";
import { useMarkets, useOrderBook } from "../../hooks/useVenueFeeds";
import { coinOf, marketForCoin } from "../../lib/multiVenue";
import { VENUES } from "../../lib/venues";

// One coin's order book across venues, after Velo's and Bookmap's
// consolidated books: each venue's book for the coin (whatever it calls it -
// kPEPE, 1000PEPE - in coins at coin prices), added into one ladder of
// price buckets, each level split by venue. Read-only: it reads the books
// the venues already stream and places nothing.

/** Each venue's hue, at the tag palette's lightness and chroma: none near red, green or brass. */
const HUE: Record<VenueId, number> = {
  hyperliquid: 190,
  binance: 225,
  blofin: 260,
  aster: 295,
  bybit: 330,
};
const venueColor = (venue: string) =>
  `oklch(var(--pd-tag-l) var(--pd-tag-c) ${HUE[venue as VenueId] ?? 250})`;

/** Bucket sizes, as multiples of an automatic one about 0.05% of the price. */
const SCALES = ["1", "2", "5", "10", "25"] as const;
type Scale = (typeof SCALES)[number];
const LEVELS = 25;

/** How the book is laid out, after the exchanges' book view buttons. */
const VIEWS = ["both", "bids", "asks", "side"] as const;
type View = (typeof VIEWS)[number];

/** A view's button: the sides as blocks, asks in the sell colour, bids in the buy colour. */
function ViewIcon({ view }: { view: View }) {
  const ask = "var(--pd-sell)";
  const bid = "var(--pd-buy)";
  const lines = (x: number, y: number, n: number, w: number) =>
    Array.from({ length: n }, (_, i) => (
      // biome-ignore lint/suspicious/noArrayIndexKey: fixed decoration
      <rect key={i} x={x} y={y + i * 3} width={w} height={1.5} rx={0.5} fill="currentColor" />
    ));
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
      {view === "both" && (
        <>
          <rect x={1} y={1.5} width={4} height={5.5} rx={0.5} fill={ask} />
          <rect x={1} y={9} width={4} height={5.5} rx={0.5} fill={bid} />
          {lines(7, 2, 2, 8)}
          {lines(7, 9.5, 2, 8)}
        </>
      )}
      {view === "bids" && (
        <>
          <rect x={1} y={1.5} width={4} height={13} rx={0.5} fill={bid} />
          {lines(7, 2, 5, 8)}
        </>
      )}
      {view === "asks" && (
        <>
          <rect x={1} y={1.5} width={4} height={13} rx={0.5} fill={ask} />
          {lines(7, 2, 5, 8)}
        </>
      )}
      {view === "side" && (
        <>
          <rect x={1} y={1.5} width={6.5} height={13} rx={0.5} fill={bid} />
          <rect x={8.5} y={1.5} width={6.5} height={13} rx={0.5} fill={ask} />
        </>
      )}
    </svg>
  );
}

interface Report {
  market?: Market;
  book?: OrderBook;
  error?: string;
}

/** One venue's market for `coin` and its book, reported up; draws nothing. */
function VenueFeed({
  venue,
  coin,
  quote,
  onReport,
}: {
  venue: VenueId;
  coin: string;
  /** The quote of the market on screen, preferred where the venue lists the coin in it. */
  quote?: string;
  onReport: (venue: VenueId, report: Report | undefined) => void;
}) {
  const markets = useMarkets(venue);
  const list = markets.status === "live" ? markets.data : undefined;
  const market = useMemo(
    () => (list ? marketForCoin(list, coin, quote) : undefined),
    [list, coin, quote],
  );
  const book = useOrderBook(venue, market?.id);
  const data = book.status === "live" || book.status === "closed" ? book.data : undefined;
  const error =
    markets.status === "error"
      ? markets.message
      : book.status === "error"
        ? book.message
        : undefined;
  useEffect(() => {
    onReport(venue, list ? { market, book: data, error } : error ? { error } : undefined);
  }, [venue, list, market, data, error, onReport]);
  useEffect(() => () => onReport(venue, undefined), [venue, onReport]);
  return null;
}

export function MergedBookPanel({
  venues,
  coin: screenCoin,
  quote,
}: {
  /** The venues turned on in the header. */
  venues: readonly VenueId[];
  /** The coin on screen (a market's base, e.g. "kPEPE"). */
  coin?: string;
  /** The quote of the market on screen (USDT, USDC). */
  quote?: string;
}) {
  const coin = screenCoin ? coinOf(screenCoin).coin : undefined;
  const [scale, setScale] = useStoredChoice<Scale>("pd.mergedBook.scale", SCALES, "1");
  const [view, setView] = useStoredChoice<View>("pd.mergedBook.view", VIEWS, "both");
  const [off, setOff] = useState<ReadonlySet<VenueId>>(new Set());
  const [reports, setReports] = useState<Partial<Record<VenueId, Report>>>({});
  const onReport = useCallback((venue: VenueId, report: Report | undefined) => {
    setReports((was) => {
      if (was[venue] === report) return was;
      const next = { ...was };
      if (report) next[venue] = report;
      else delete next[venue];
      return next;
    });
  }, []);
  // A new coin starts from nothing, not the last coin's books.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the coin changes
  useEffect(() => setReports({}), [coin]);

  const books: VenueBook[] = [];
  for (const venue of venues) {
    const r = reports[venue];
    if (off.has(venue) || !r?.market || !r.book) continue;
    books.push({ venue, book: r.book, units: coinOf(r.market.base).units });
  }
  const anyPrice = (() => {
    for (const b of books) {
      const p = Number(b.book.bids[0]?.price) / (b.units || 1);
      if (p > 0) return p;
    }
    return 0;
  })();
  const step = anyPrice > 0 ? niceStep(anyPrice * 0.0005) * Number(scale) : 0;
  const merged = mergeBooks(books, step, LEVELS);
  // Prices to the bucket's own decimals (a PEPE bucket is 0.0000001 wide).
  const dp = step > 0 ? Math.max(0, Math.ceil(-Math.log10(step) - 1e-9)) : 2;
  const price = (p: number) => formatNumber(p, dp);
  const asks = [...merged.asks].reverse();
  const askSums = cumulative(merged.asks).reverse();
  const bidSums = cumulative(merged.bids);
  // Asks best first, for the views that list them downwards.
  const askRun = cumulative(merged.asks);
  const most = Math.max(
    1e-12,
    ...merged.bids.map((l) => l.size),
    ...merged.asks.map((l) => l.size),
  );
  const spread =
    merged.bestBid && merged.bestAsk ? merged.bestAsk.price - merged.bestBid.price : undefined;

  const spreadText =
    spread !== undefined
      ? t("mergedBook.spread", {
          spread: price(spread),
          bps: formatNumber(merged.bestBid ? (spread / merged.bestBid.price) * 10_000 : 0, 1),
        })
      : null;
  const head = (
    <div className="merged-head" aria-hidden>
      <span>{t("mergedBook.price")}</span>
      <span />
      <span>{t("mergedBook.size")}</span>
      <span>{t("mergedBook.total")}</span>
    </div>
  );

  const feeds = coin
    ? venues.map((v) => (
        <VenueFeed key={`${v}:${coin}`} venue={v} coin={coin} quote={quote} onReport={onReport} />
      ))
    : null;
  if (!coin) {
    return <EmptyState>{t("mergedBook.noCoin")}</EmptyState>;
  }

  const row = (level: MergedLevel, sum: number, side: "bid" | "ask", mirror = false) => {
    let x = 0;
    return (
      <div
        key={`${side}${level.price}`}
        className="merged-row"
        data-side={side}
        data-mirror={mirror || undefined}
      >
        <span className="merged-price">{price(level.price)}</span>
        <span className="merged-bar" title={byVenueText(level)}>
          {venues.map((v) => {
            const size = level.by.get(v);
            if (!size) return null;
            const w = (size / most) * 100;
            const style: CSSProperties = {
              [mirror ? "right" : "left"]: `${x}%`,
              width: `${w}%`,
              background: venueColor(v),
            };
            x += w;
            return <span key={v} className="merged-seg" style={style} />;
          })}
        </span>
        <span className="merged-size">{shortVolume(level.size)}</span>
        <span className="merged-sum">{shortVolume(sum)}</span>
      </div>
    );
  };

  return (
    <div className="merged-book">
      {feeds}
      <div className="merged-top">
        {/* The coin and its bucket size, the view buttons at the far right of the line */}
        <div className="merged-title">
          <strong className="merged-coin">{coin}</strong>
          <Select
            className="merged-bucket"
            label={t("mergedBook.bucket")}
            value={scale}
            options={SCALES.map((s) => ({
              value: s,
              label: step > 0 ? price((step / Number(scale)) * Number(s)) : s,
            }))}
            onChange={setScale}
          />
          <fieldset className="merged-views" aria-label={t("mergedBook.view")}>
            {VIEWS.map((v) => (
              <button
                key={v}
                type="button"
                className="merged-view"
                aria-pressed={view === v}
                aria-label={t(`mergedBook.view.${v}`)}
                title={t(`mergedBook.view.${v}`)}
                onClick={() => setView(v)}
              >
                <ViewIcon view={v} />
              </button>
            ))}
          </fieldset>
        </div>
        {merged.bestBid && merged.bestAsk && (
          <span className="merged-best pd-num">
            {t("mergedBook.best", {
              bid: price(merged.bestBid.price),
              bidVenue: VENUES[merged.bestBid.venue as VenueId]?.label ?? merged.bestBid.venue,
              ask: price(merged.bestAsk.price),
              askVenue: VENUES[merged.bestAsk.venue as VenueId]?.label ?? merged.bestAsk.venue,
            })}
          </span>
        )}
      </div>
      <ul className="merged-venues">
        {venues.map((v) => {
          const r = reports[v];
          const state = !r
            ? t("mergedBook.loading")
            : r.error
              ? t("mergedBook.error")
              : !r.market
                ? t("mergedBook.notListed")
                : !r.book
                  ? t("mergedBook.loading")
                  : undefined;
          const shown = !off.has(v);
          return (
            <li key={v}>
              <button
                type="button"
                className="merged-venue"
                data-off={!shown || undefined}
                aria-pressed={shown}
                disabled={!r?.market}
                onClick={() =>
                  setOff((was) => {
                    const next = new Set(was);
                    if (next.has(v)) next.delete(v);
                    else next.add(v);
                    return next;
                  })
                }
                title={r?.error}
              >
                <span className="merged-swatch" style={{ background: venueColor(v) }} />
                {VENUES[v].label}
                {r?.market && <span className="merged-symbol">{r.market.symbol}</span>}
                {state && <span className="merged-state">{state}</span>}
              </button>
            </li>
          );
        })}
      </ul>
      {books.length === 0 ? (
        <EmptyState>{t("mergedBook.empty")}</EmptyState>
      ) : (
        <div className="merged-ladder pd-num" data-view={view}>
          {view === "side" ? (
            <>
              <div className="merged-spread">{spreadText}</div>
              <div className="merged-columns">
                <div className="merged-side" data-side="bid">
                  <div className="merged-head" data-mirror aria-hidden>
                    <span>{t("mergedBook.price")}</span>
                    <span />
                    <span>{t("mergedBook.size")}</span>
                    <span>{t("mergedBook.total")}</span>
                  </div>
                  {merged.bids.map((l, i) => row(l, bidSums[i] ?? 0, "bid", true))}
                </div>
                <div className="merged-side" data-side="ask">
                  {head}
                  {merged.asks.map((l, i) => row(l, askRun[i] ?? 0, "ask"))}
                </div>
              </div>
            </>
          ) : (
            <>
              {head}
              {view === "both" && (
                <div className="merged-side" data-side="ask">
                  {asks.map((l, i) => row(l, askSums[i] ?? 0, "ask"))}
                </div>
              )}
              <div className="merged-spread">{spreadText}</div>
              {view === "asks" && (
                <div className="merged-side" data-side="ask">
                  {merged.asks.map((l, i) => row(l, askRun[i] ?? 0, "ask"))}
                </div>
              )}
              {view !== "asks" && (
                <div className="merged-side" data-side="bid">
                  {merged.bids.map((l, i) => row(l, bidSums[i] ?? 0, "bid"))}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

/** "Hyperliquid 2.1 · Bybit 0.4": a level's share by venue. */
function byVenueText(level: MergedLevel): string {
  return [...level.by.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([v, size]) => `${VENUES[v as VenueId]?.label ?? v} ${formatNumber(size)}`)
    .join(" · ");
}
