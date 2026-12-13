import type {
  Market,
  Order,
  OrderAmend,
  OrderBook,
  OrderRequest,
  Position,
} from "@pewterdesk/core";
import {
  EmptyState,
  type FlowTrade,
  formatNumber,
  type MessageKey,
  Select,
  Switch,
  shortVolume,
  t,
} from "@pewterdesk/ui";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { LuCrosshair, LuX } from "react-icons/lu";
import { useStoredChoice } from "../../hooks/useStoredChoice";
import {
  buildLadder,
  clickOrder,
  LADDER_GROUPS,
  LADDER_HALF,
  type LadderGroup,
  type LadderRefusal,
  movesTo,
  rowOf,
  stepDecimals,
} from "../../lib/ladder";

// The price ladder (DOM), after Insilico's and Quantower's: a row per price
// with the book's size either side, what traded there while it was open,
// and the trader's own orders. Armed, a click in the bid column rests a buy
// there, one in the ask column a sell; an order is dragged to another row to
// move it, and its × cancels it. It adds no trading command: every order
// goes through the same place, amend and cancel as the ticket, with the
// `ladder` origin, so the switch, the rules and the log apply as they do
// there. A click never crosses the spread, and the panel disarms itself
// whenever the market changes.

const GROUP_KEY = "pd.ladder.group";
const GROUPS = LADDER_GROUPS.map(String) as readonly `${LadderGroup}`[];

interface LadderPanelProps {
  market?: Market;
  book?: OrderBook;
  /** The account's open orders (on any market; the ladder shows this one's). */
  orders?: readonly Order[];
  position?: Position;
  /** Trades on this market collected while the panel is open. */
  trades?: readonly FlowTrade[];
  place?: (request: OrderRequest) => Promise<void>;
  cancel?: (order: Order) => Promise<void>;
  amend?: (order: Order, change: OrderAmend) => Promise<void>;
  /** Why it can't trade now, in words; unset when it can. */
  unavailable?: string;
  /** Orders go to the paper (or replay) account: said on the panel. */
  paper?: string;
}

const KEEP = { action: "keep" } as const;

export function LadderPanel({
  market,
  book,
  orders,
  position,
  trades,
  place,
  cancel,
  amend,
  unavailable,
  paper,
}: LadderPanelProps) {
  const [group, setGroup] = useStoredChoice<`${LadderGroup}`>(GROUP_KEY, GROUPS, "1");
  const [size, setSize] = useState("");
  const [postOnly, setPostOnly] = useState(true);
  const [reduceOnly, setReduceOnly] = useState(false);
  const [armed, setArmed] = useState(false);
  const [follow, setFollow] = useState(true);
  const [center, setCenter] = useState<number>();
  const [note, setNote] = useState<{ text: string; tone: "warn" }>();
  const [dragging, setDragging] = useState<Order>();
  const [over, setOver] = useState<number>();
  const scroller = useRef<HTMLDivElement>(null);

  const marketId = market?.id;
  // A new market (or the account going away) never inherits an armed ladder.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs on the market or the means to trade changing
  useEffect(() => {
    setArmed(false);
    setCenter(undefined);
    setFollow(true);
    setNote(undefined);
  }, [marketId, place === undefined]);
  useEffect(() => {
    if (!note) return;
    const id = setTimeout(() => setNote(undefined), 4000);
    return () => clearTimeout(id);
  }, [note]);

  const tick = Number(market?.tickSize) || 0;
  const mine = useMemo(
    () => (orders ?? []).filter((o) => o.market === marketId && o.price !== undefined),
    [orders, marketId],
  );
  const ladder = useMemo(
    () =>
      tick > 0
        ? buildLadder({
            book,
            tick,
            group: Number(group),
            orders: mine,
            trades,
            center: follow ? undefined : center,
          })
        : undefined,
    [book, tick, group, mine, trades, follow, center],
  );
  const rowsKey = ladder ? `${ladder.rows[0]?.index}` : "";

  // Following the mid, its row stays in the middle of the panel.
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-centres when the window of rows moves
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el || !follow) return;
    const row = el.querySelector<HTMLElement>(`[data-row="${LADDER_HALF}"]`);
    if (row) el.scrollTop = row.offsetTop - el.clientHeight / 2 + row.offsetHeight / 2;
  }, [follow, rowsKey, group]);

  if (!market || tick <= 0) {
    return <EmptyState>{t("ladder.noMarket")}</EmptyState>;
  }
  if (!ladder) return null;

  const canTrade = Boolean(place) && !unavailable;
  const say = (text: string) => setNote({ text, tone: "warn" });
  const run = (what: Promise<void> | undefined) => {
    what?.catch((e: unknown) => say(e instanceof Error ? e.message : String(e)));
  };
  const refusal = (why: LadderRefusal) => t(`ladder.refused.${why}` as MessageKey);

  const clickAt = (side: "buy" | "sell", price: number) => {
    if (!canTrade || !place) {
      say(unavailable ?? t("ladder.cantTrade"));
      return;
    }
    if (!armed) {
      say(t("ladder.notArmed"));
      return;
    }
    const made = clickOrder({
      market,
      side,
      price,
      size: Number(size),
      postOnly,
      reduceOnly,
      book,
    });
    if ("refused" in made) {
      say(refusal(made.refused));
      return;
    }
    run(place(made.request));
  };

  const moveTo = (order: Order, price: number) => {
    setDragging(undefined);
    setOver(undefined);
    if (!amend || !canTrade || !movesTo(order, price, tick)) return;
    // A move keeps the order on its own side of the spread.
    const bestBid = Number(book?.bids[0]?.price);
    const bestAsk = Number(book?.asks[0]?.price);
    if ((order.side === "buy" && price >= bestAsk) || (order.side === "sell" && price <= bestBid)) {
      say(refusal("crosses"));
      return;
    }
    const change: OrderAmend = {
      price: price.toFixed(stepDecimals(tick)),
      takeProfit: KEEP,
      stopLoss: KEEP,
    };
    run(amend(order, change));
  };

  const posRow =
    position && Number(position.entryPrice) > 0
      ? rowOf(Number(position.entryPrice), ladder.step, "bid")
      : undefined;
  const liqRow =
    position?.liquidationPrice && Number(position.liquidationPrice) > 0
      ? rowOf(Number(position.liquidationPrice), ladder.step, "bid")
      : undefined;
  const sizeTitle = (n: number) => formatNumber(n);

  return (
    <div className="ladder" data-armed={armed || undefined}>
      <div className="ladder-bar">
        <label className="ladder-size">
          <span>{t("ladder.size")}</span>
          <input
            className="pd-input pd-num"
            inputMode="decimal"
            value={size}
            placeholder={market.minSize}
            onChange={(e) => setSize(e.target.value)}
            aria-label={t("ladder.size")}
          />
          <span className="ladder-unit">{market.base}</span>
        </label>
        <Select
          label={t("ladder.group")}
          value={group}
          options={GROUPS.map((g) => ({
            value: g,
            label: formatNumber(Number(g) * tick),
          }))}
          onChange={setGroup}
        />
        <span className="ladder-option">
          <Switch checked={postOnly} onChange={setPostOnly} label={t("algo.postOnly")} />
          {t("algo.postOnly")}
        </span>
        <span className="ladder-option">
          <Switch checked={reduceOnly} onChange={setReduceOnly} label={t("ticket.reduceOnly")} />
          {t("ticket.reduceOnly")}
        </span>
        <button
          type="button"
          className="ladder-center"
          data-on={follow || undefined}
          onClick={() => setFollow(true)}
          title={t("ladder.follow")}
          aria-label={t("ladder.follow")}
        >
          <LuCrosshair aria-hidden />
        </button>
        <span className="ladder-option ladder-arm">
          <Switch
            checked={armed}
            onChange={(on) => setArmed(on && canTrade)}
            label={t("ladder.arm")}
          />
          {armed ? t("ladder.armed") : t("ladder.arm")}
        </span>
      </div>
      {(paper || unavailable) && (
        <p className="ladder-status" data-tone={unavailable ? "warn" : undefined}>
          {unavailable ?? t("ladder.paper", { account: paper ?? "" })}
        </p>
      )}
      <div className="ladder-head pd-num" aria-hidden>
        <span>{t("ladder.col.mine")}</span>
        <span>{t("ladder.col.bid")}</span>
        <span>{t("ladder.col.price")}</span>
        <span>{t("ladder.col.ask")}</span>
        <span>{t("ladder.col.mine")}</span>
        <span>{t("ladder.col.traded")}</span>
      </div>
      <div
        className="ladder-rows pd-num"
        ref={scroller}
        onWheel={() => {
          if (!follow) return;
          // Scrolling looks elsewhere: the window stays where it is.
          setCenter(ladder.rows[LADDER_HALF]?.index);
          setFollow(false);
        }}
      >
        {ladder.rows.map((row, i) => {
          const bidSide = ladder.askRow === undefined || row.index < ladder.askRow;
          const askSide = ladder.bidRow === undefined || row.index > ladder.bidRow;
          const buys = row.orders.filter((o) => o.side === "buy");
          const sells = row.orders.filter((o) => o.side === "sell");
          const chip = (o: Order) => (
            // biome-ignore lint/a11y/noStaticElementInteractions: a drag source; its cancel is a button, and the ticket and Orders tab move orders by keyboard
            <span
              key={o.id}
              className="ladder-chip"
              data-side={o.side}
              draggable={Boolean(amend) && canTrade}
              onDragStart={(e) => {
                e.dataTransfer.effectAllowed = "move";
                e.dataTransfer.setData("text/plain", o.id);
                setDragging(o);
              }}
              onDragEnd={() => {
                setDragging(undefined);
                setOver(undefined);
              }}
              title={t("ladder.orderHint")}
            >
              {formatNumber(Number(o.size) - Number(o.filledSize ?? 0))}
              {cancel && (
                <button
                  type="button"
                  className="ladder-chip-x"
                  aria-label={t("ladder.cancelOrder")}
                  onClick={(e) => {
                    e.stopPropagation();
                    run(cancel(o));
                  }}
                >
                  <LuX aria-hidden />
                </button>
              )}
            </span>
          );
          const tradedTotal = row.bought + row.sold;
          return (
            // biome-ignore lint/a11y/noStaticElementInteractions: a drop target for a dragged order; its cells are buttons
            <div
              key={row.index}
              className="ladder-row"
              data-row={i}
              data-best={
                row.index === ladder.bidRow
                  ? "bid"
                  : row.index === ladder.askRow
                    ? "ask"
                    : undefined
              }
              data-entry={row.index === posRow || undefined}
              data-liq={row.index === liqRow || undefined}
              data-over={(dragging && over === row.index) || undefined}
              onDragOver={(e) => {
                if (!dragging) return;
                e.preventDefault();
                setOver(row.index);
              }}
              onDrop={(e) => {
                e.preventDefault();
                if (dragging) moveTo(dragging, row.price);
              }}
            >
              <span className="ladder-mine">{buys.map(chip)}</span>
              <button
                type="button"
                className="ladder-cell"
                data-side="bid"
                disabled={!bidSide}
                onClick={() => clickAt("buy", row.price)}
                title={bidSide ? t("ladder.buyAt", { price: formatNumber(row.price) }) : undefined}
              >
                {row.bid > 0 && (
                  <>
                    <span
                      className="ladder-bar-fill"
                      style={{ width: `${(row.bid / (ladder.most || 1)) * 100}%` }}
                    />
                    <span className="ladder-num" title={sizeTitle(row.bid)}>
                      {shortVolume(row.bid)}
                    </span>
                  </>
                )}
              </button>
              <span className="ladder-price">{formatNumber(row.price)}</span>
              <button
                type="button"
                className="ladder-cell"
                data-side="ask"
                disabled={!askSide}
                onClick={() => clickAt("sell", row.price)}
                title={askSide ? t("ladder.sellAt", { price: formatNumber(row.price) }) : undefined}
              >
                {row.ask > 0 && (
                  <>
                    <span
                      className="ladder-bar-fill"
                      style={{ width: `${(row.ask / (ladder.most || 1)) * 100}%` }}
                    />
                    <span className="ladder-num" title={sizeTitle(row.ask)}>
                      {shortVolume(row.ask)}
                    </span>
                  </>
                )}
              </button>
              <span className="ladder-mine">{sells.map(chip)}</span>
              <span className="ladder-traded">
                {tradedTotal > 0 && (
                  <>
                    <span
                      className="ladder-traded-fill"
                      data-side="buy"
                      style={{ width: `${(row.bought / (ladder.mostTraded || 1)) * 100}%` }}
                    />
                    <span
                      className="ladder-traded-fill"
                      data-side="sell"
                      style={{ width: `${(row.sold / (ladder.mostTraded || 1)) * 100}%` }}
                    />
                    <span className="ladder-num">{shortVolume(tradedTotal)}</span>
                  </>
                )}
              </span>
            </div>
          );
        })}
      </div>
      {note && (
        <p className="ladder-note" role="status" data-tone={note.tone}>
          {note.text}
        </p>
      )}
    </div>
  );
}
