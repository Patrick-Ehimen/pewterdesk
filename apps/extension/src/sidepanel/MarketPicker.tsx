import type { VenueId } from "@pewterdesk/core";
import { PreMarketTag } from "@pewterdesk/ui/src/components/trading/PreMarketTag";
import { t } from "@pewterdesk/ui/src/i18n";
import { useEffect, useMemo, useRef, useState } from "react";
import { pct, price, usd } from "../lib/format";
import { useQuotes, useStored } from "../ui/hooks";
import { Coin, Empty, Icon, SkeletonRows, signed, VenueSelect } from "../ui/parts";

// The market picker (design/extension 06d): the market header or "/" opens
// it; a search over one venue's markets, its starred ones or all of them.

const SHOWN = 60;

export function MarketPicker({
  venue: startVenue,
  venues,
  onPick,
  onClose,
}: {
  venue: VenueId;
  venues: VenueId[];
  onPick: (venue: VenueId, coin: string) => void;
  onClose: () => void;
}) {
  const [venue, setVenue] = useState(startVenue);
  const [query, setQuery] = useState("");
  const [only, setOnly] = useState<"all" | "starred">("all");
  const [watchlist] = useStored("watchlist");
  const { byCoin, markets, status } = useQuotes(venue);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);

  const builders = useMemo(
    () => new Map((markets ?? []).map((m) => [m.id, m.listedBy] as const)),
    [markets],
  );
  const categories = useMemo(
    () => new Map((markets ?? []).map((m) => [m.id, m.category] as const)),
    [markets],
  );
  const preMarket = useMemo(
    () => new Set((markets ?? []).filter((m) => m.preMarket).map((m) => m.id)),
    [markets],
  );
  const rows = useMemo(() => {
    const q = query
      .trim()
      .toUpperCase()
      .replace(/[-/ ].*$/, "");
    const starred = new Set(watchlist);
    const list = [...byCoin.values()].filter(
      (x) =>
        (only === "all" || starred.has(x.coin)) &&
        (!q || x.coin.includes(q) || x.symbol.toUpperCase().includes(q)),
    );
    const rank = (coin: string) => (!q ? 0 : coin === q ? 0 : coin.startsWith(q) ? 1 : 2);
    return list.sort((a, b) => rank(a.coin) - rank(b.coin) || b.volume - a.volume).slice(0, SHOWN);
  }, [byCoin, query, only, watchlist]);

  return (
    <div className="picker">
      <form
        className="picker-q"
        onSubmit={(e) => {
          e.preventDefault();
          const first = rows[0];
          if (first) onPick(venue, first.coin);
        }}
      >
        <label className="input">
          <Icon name="search" />
          <input
            ref={input}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") onClose();
            }}
            placeholder={t("ext.picker.search")}
            aria-label={t("ext.picker.search")}
          />
          <button type="button" className="kbd" onClick={onClose}>
            esc
          </button>
        </label>
      </form>
      <div className="chips picker-chips">
        <VenueSelect venues={venues} value={venue} onChange={setVenue} />
        <button
          type="button"
          className={only === "starred" ? "chip on" : "chip"}
          onClick={() => setOnly("starred")}
        >
          {t("ext.watch.starred")}
        </button>
        <button
          type="button"
          className={only === "all" ? "chip on" : "chip"}
          onClick={() => setOnly("all")}
        >
          {t("ext.picker.all")}
        </button>
      </div>
      <div className="scroll">
        {byCoin.size === 0 && status !== "off" ? <SkeletonRows rows={8} /> : null}
        {byCoin.size > 0 && rows.length === 0 ? (
          <Empty title={t("ext.search.none", { query: query.trim() || "★" })} />
        ) : null}
        {rows.map((q) => {
          const builder = builders.get(q.market);
          const category = categories.get(q.market);
          return (
            <button
              key={q.market}
              type="button"
              className="wl-row picker-row"
              onClick={() => onPick(venue, q.coin)}
            >
              <Coin coin={q.coin} price={q.price} venue={q.venue} market={q.market} />
              <div className="nm">
                <b>
                  {builder ? q.symbol : q.coin}
                  {builder ? <span className="tag">HIP-3</span> : null}
                  <PreMarketTag market={{ preMarket: preMarket.has(q.market) }} />
                </b>
                <span>
                  {t(
                    category === "stock" || category === "etf"
                      ? "ext.picker.stockPerp"
                      : "ext.picker.perp",
                    { volume: usd(q.volume) },
                  )}
                </span>
              </div>
              <div className="px">
                <b>{price(q.price)}</b>
                <span className={signed(q.change)}>{pct(q.change, 1)}</span>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
