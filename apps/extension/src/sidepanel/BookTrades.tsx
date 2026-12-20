import type { OrderBook, Trade } from "@pewterdesk/core";
import { dateFormat, t } from "@pewterdesk/ui/src/i18n";
import { useMemo } from "react";
import { num, pct, price } from "../lib/format";
import { SkeletonRows } from "../ui/parts";
import { depthOf, type Level, withTotals } from "./marketMath";

// The market tab's lower half (design/extension 06, 06b): the book beside the
// tape, and the book's depth near the mid. Both from streams the market tab
// already keeps; they draw only.

const LEVELS = 7;
const CLOCK: Intl.DateTimeFormatOptions = {
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: false,
};

/** A size: three decimals, or two significant figures for a crumb (0.00041). */
const size = (v: number) =>
  v > 0 && v < 0.001 ? v.toPrecision(2) : v.toLocaleString("en-US", { maximumFractionDigits: 3 });

/** The book and the tape side by side; stacked in a narrow panel (CSS). */
export function BookTrades({
  book,
  trades,
  units,
}: {
  book: OrderBook | undefined;
  trades: readonly Trade[];
  units: number;
}) {
  return (
    <div className="bt">
      <Book book={book} units={units} />
      <Tape trades={trades} units={units} />
    </div>
  );
}

function Book({ book, units }: { book: OrderBook | undefined; units: number }) {
  if (!book) {
    return (
      <section className="book">
        <SkeletonRows rows={8} coin={false} />
      </section>
    );
  }
  const asks = withTotals(book.asks, LEVELS, units);
  const bids = withTotals(book.bids, LEVELS, units);
  const most = Math.max(asks.at(-1)?.total ?? 0, bids.at(-1)?.total ?? 0) || 1;
  const bestAsk = asks[0]?.price ?? Number.NaN;
  const bestBid = bids[0]?.price ?? Number.NaN;
  const spread = bestAsk - bestBid;
  const row = (side: "a" | "b") => (l: Level) => (
    <div key={`${side}${l.price}`} className={`book-r ${side}`}>
      <span>{price(l.price)}</span>
      <span>{size(l.size)}</span>
      <span>{size(l.total)}</span>
      <i style={{ width: `${Math.min(100, (l.total / most) * 100)}%` }} />
    </div>
  );
  return (
    <section className="book">
      <div className="book-h">
        <span>{t("ext.card.price")}</span>
        <span>{t("ext.market.size")}</span>
        <span>{t("ext.market.total")}</span>
      </div>
      {[...asks].reverse().map(row("a"))}
      <div className="book-mid">
        <b>{price((bestAsk + bestBid) / 2)}</b>
        <span className="dim">
          {t("ext.market.spread", {
            value: price(spread).replace(/\.?0+$/, ""),
            pct: pct(bestBid > 0 ? spread / bestBid : Number.NaN, 3).replace("+", ""),
          })}
        </span>
      </div>
      {bids.map(row("b"))}
    </section>
  );
}

function Tape({ trades, units }: { trades: readonly Trade[]; units: number }) {
  return (
    <section className="book tape">
      <div className="book-h">
        <span>{t("ext.card.price")}</span>
        <span>{t("ext.market.size")}</span>
        <span>{t("ext.market.time")}</span>
      </div>
      {trades.length === 0 ? <SkeletonRows rows={8} coin={false} /> : null}
      {trades.slice(0, LEVELS * 2 + 1).map((tr) => (
        <div key={tr.id} className="book-r">
          <span className={tr.side === "buy" ? "up" : "dn"}>{price(num(tr.price) / units)}</span>
          <span>{size(num(tr.size) * units)}</span>
          <span className="dim">{dateFormat(CLOCK).format(tr.time)}</span>
        </div>
      ))}
    </section>
  );
}

const W = 400;
const H = 200;

/** Cumulative bids and asks within 1% of the mid (06b). */
export function DepthChart({
  book,
  units,
  coin,
}: {
  book: OrderBook | undefined;
  units: number;
  coin: string;
}) {
  const depth = useMemo(
    () => (book ? depthOf(book.bids, book.asks, units) : undefined),
    [book, units],
  );
  if (!depth) {
    return (
      <div className="depth">
        <SkeletonRows rows={6} coin={false} />
      </div>
    );
  }
  const { mid, reach, bids, asks } = depth;
  const lo = mid * (1 - reach);
  const hi = mid * (1 + reach);
  const top = Math.max(bids.at(-1)?.total ?? 0, asks.at(-1)?.total ?? 0) * 1.08 || 1;
  const x = (p: number) => ((p - lo) / (hi - lo)) * W;
  const y = (total: number) => H - (total / top) * H;
  // A step line out from the mid: each level holds its total until the next.
  const path = (levels: Level[], edge: number) => {
    let d = `M${x(mid)},${H}`;
    let last = 0;
    for (const l of levels) {
      d += ` L${x(l.price)},${y(last)} L${x(l.price)},${y(l.total)}`;
      last = l.total;
    }
    d += ` L${x(edge)},${y(last)} L${x(edge)},${H} Z`;
    return d;
  };
  const bidTotal = bids.at(-1)?.total ?? 0;
  const askTotal = asks.at(-1)?.total ?? 0;
  return (
    <div className="depth">
      <div className="depth-mid">{price(mid)}</div>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden>
        <path className="depth-b" d={path(bids, lo)} />
        <path className="depth-a" d={path(asks, hi)} />
        <line className="depth-axis" x1={W / 2} x2={W / 2} y1={0} y2={H} />
      </svg>
      <div className="depth-ends">
        <span>{price(lo)}</span>
        <span>{price(hi)}</span>
      </div>
      <div className="depth-foot">
        <span>
          {t("ext.depth.bids")} <b className="up">{`${size(bidTotal)} ${coin}`}</b>
        </span>
        <span className="dim">{`±${(reach * 100).toFixed(reach < 0.01 ? 2 : 0)}%`}</span>
        <span>
          {t("ext.depth.asks")} <b className="dn">{`${size(askTotal)} ${coin}`}</b>
        </span>
      </div>
    </div>
  );
}
