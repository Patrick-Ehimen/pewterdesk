import type { Candle, VenueId } from "@pewterdesk/core";
import { type MessageKey, t } from "@pewterdesk/ui/src/i18n";
import { useEffect, useMemo, useRef, useState } from "react";
import { coinOf } from "../lib/coins";
import { num, pct, price, usd } from "../lib/format";
import { STARRED, toggleCoin, type WatchList } from "../lib/lists";
import type { Quote } from "../lib/quotes";
import { VENUE_NAMES, type WatchFigure, type WatchSort } from "../lib/settings";
import { CandleChart } from "../sidepanel/CandleChart";
import { useCall, useQuotes, useStored } from "../ui/hooks";
import {
  Coin,
  Icon,
  openInApp,
  openPanel,
  Seg,
  SkeletonBlock,
  SkeletonRows,
  Spark,
  signed,
  VenueLogo,
  VenueSelect,
} from "../ui/parts";
import { isDown, VenueDown } from "../ui/states";
import { ListsSheet, type SheetMode } from "./Lists";
import { Search } from "./Search";

// The popup's watchlist (design/extension 01): the starred coins on the main
// venue, a row opening in place on its day's candles, range, volume and open
// interest and the same coin on every venue turned on, and a search across
// the venues that adds coins to it. It reads market data and places nothing.

type Data = ReturnType<typeof useQuotes>;

const SORTS: readonly WatchSort[] = ["mine", "change", "volume", "funding"];

/** A funding rate as an hour's, so venues with 1h and 8h intervals compare. */
export const hourly = (q: Pick<Quote, "funding" | "fundingIntervalSecs">) =>
  q.funding * (3600 / (q.fundingIntervalSecs || 3600));

export function Watchlist({
  venue,
  data,
  searchFocus,
}: {
  venue: VenueId;
  data: Data;
  /** Bumped when the header's search button is pressed. */
  searchFocus: number;
}) {
  const [starred, setStarred] = useStored("watchlist");
  const [lists, setLists] = useStored("lists");
  const [settings, setSettings] = useStored("settings");
  const [sheet, setSheet] = useState<SheetMode>();
  // The list on screen: Starred, or one of the trader's (Starred again if it was deleted).
  const list = lists.find((l) => l.id === settings.watchList);
  const watchlist = list ? list.coins : starred;
  const listName = list ? list.name : t("ext.watch.starred");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<string>();
  const input = useRef<HTMLInputElement>(null);

  // The header's search button, and "/" from anywhere in the popup.
  useEffect(() => {
    if (searchFocus > 0) input.current?.focus();
  }, [searchFocus]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "/" && document.activeElement !== input.current) {
        e.preventDefault();
        input.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Add and take off act on the list on screen.
  const toggle = (coin: string) =>
    list
      ? void setLists((all) =>
          all.map((l) => (l.id === list.id ? { ...l, coins: toggleCoin(l.coins, coin) } : l)),
        )
      : void setStarred((coins) => toggleCoin(coins, coin));
  const pick = (id: string) => {
    setOpen(undefined);
    void setSettings((s) => ({ ...s, watchList: id }));
  };

  const coins = useMemo(() => {
    if (settings.watchSort === "mine") return watchlist;
    const figure = (coin: string) => {
      const q = data.byCoin.get(coin);
      if (!q) return Number.NEGATIVE_INFINITY;
      return settings.watchSort === "change"
        ? q.change
        : settings.watchSort === "volume"
          ? q.volume
          : hourly(q);
    };
    return [...watchlist].sort((a, b) => figure(b) - figure(a));
  }, [watchlist, settings.watchSort, data.byCoin]);

  const searching = query.trim().length > 0;

  return (
    <>
      <div className="wl-search">
        <label className="input">
          <Icon name="search" />
          <input
            ref={input}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape" && query) {
                e.preventDefault();
                setQuery("");
              }
            }}
            placeholder={t("ext.watch.search")}
            aria-label={t("ext.watch.search")}
          />
          {query ? <kbd>esc</kbd> : <kbd>/</kbd>}
        </label>
      </div>
      {searching ? (
        <Search
          query={query}
          onQuery={(next) => {
            setQuery(next);
            input.current?.focus();
          }}
          mainVenue={venue}
          venues={settings.venues}
          watchlist={watchlist}
          onToggle={toggle}
          input={input}
        />
      ) : (
        <>
          <div className="wl-bar">
            <VenueSelect
              venues={settings.venues}
              value={venue}
              onChange={(mainVenue) => void setSettings({ ...settings, mainVenue })}
            />
            <ListMenu
              name={listName}
              current={list ? list.id : STARRED}
              starred={starred.length}
              lists={lists}
              onPick={pick}
              onSheet={setSheet}
              count={watchlist.length}
              sort={settings.watchSort}
              onSort={(watchSort) => void setSettings({ ...settings, watchSort })}
            />
            <span className="sp" />
            <Seg<WatchFigure>
              label={t("ext.watch.figure")}
              value={settings.watchFigure}
              onChange={(watchFigure) => void setSettings({ ...settings, watchFigure })}
              options={[
                { id: "change", label: t("ext.watch.figure.change") },
                { id: "funding", label: t("ext.watch.figure.funding") },
                { id: "oi", label: t("ext.watch.figure.oi") },
              ]}
            />
          </div>
          <VenueDown
            venue={venue}
            status={data.status}
            updatedAt={data.updatedAt}
            venues={settings.venues}
            onSwitch={(mainVenue) => void setSettings((s) => ({ ...s, mainVenue }))}
          />
          <div className="scroll">
            {coins.length === 0 ? (
              <EmptyList
                name={list?.name}
                venue={venue}
                data={data}
                onAdd={toggle}
                onFind={() => input.current?.focus()}
              />
            ) : data.status === "loading" && data.byCoin.size === 0 ? (
              <SkeletonRows rows={Math.min(coins.length, 6)} />
            ) : (
              <div className={isDown(data.status) ? "wl dimmed" : "wl"}>
                {coins.map((coin) => (
                  <Row
                    key={coin}
                    coin={coin}
                    venue={venue}
                    data={data}
                    figure={settings.watchFigure}
                    open={open === coin}
                    onOpen={() => setOpen(open === coin ? undefined : coin)}
                    onUnstar={() => toggle(coin)}
                    venues={settings.venues}
                  />
                ))}
              </div>
            )}
          </div>
        </>
      )}
      {sheet ? (
        <ListsSheet
          mode={sheet}
          lists={lists}
          onLists={(next) => void setLists(next)}
          onCreated={(id) => {
            setSheet(undefined);
            pick(id);
            setTimeout(() => input.current?.focus(), 0);
          }}
          showing={watchlist}
          onClose={() => setSheet(undefined)}
        />
      ) : null}
    </>
  );
}

/** "Starred · 8": the list shown, the others to switch to, and the order it's in. */
function ListMenu({
  name,
  current,
  starred,
  lists,
  onPick,
  onSheet,
  count,
  sort,
  onSort,
}: {
  name: string;
  current: string;
  starred: number;
  lists: WatchList[];
  onPick: (id: string) => void;
  onSheet: (mode: SheetMode) => void;
  count: number;
  sort: WatchSort;
  onSort: (sort: WatchSort) => void;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  return (
    <div className="menu-wrap" ref={root}>
      <button
        type="button"
        className="chip menu-chip"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {t("ext.watch.listCount", { name, count })}
        <svg viewBox="0 0 10 10" width={9} height={9} aria-hidden>
          <path d="M2 3.5 5 6.5 8 3.5" fill="none" stroke="currentColor" strokeWidth={1.4} />
        </svg>
      </button>
      {open ? (
        <div className="menu" role="menu">
          <div className="menu-h">{t("ext.watch.lists")}</div>
          <button
            type="button"
            className={current === STARRED ? "menu-i on" : "menu-i"}
            role="menuitemradio"
            aria-checked={current === STARRED}
            onClick={() => {
              onPick(STARRED);
              setOpen(false);
            }}
          >
            <span className="menu-ic">★</span>
            {t("ext.watch.starred")}
            <span className="sp" />
            <span className="dim mono">{starred}</span>
          </button>
          {lists.map((l) => (
            <button
              key={l.id}
              type="button"
              className={current === l.id ? "menu-i on" : "menu-i"}
              role="menuitemradio"
              aria-checked={current === l.id}
              onClick={() => {
                onPick(l.id);
                setOpen(false);
              }}
            >
              <svg className="menu-ic" viewBox="0 0 16 16" aria-hidden>
                <path d="M3 4h10M3 8h10M3 12h6" />
              </svg>
              <span className="menu-name">{l.name}</span>
              <span className="sp" />
              <span className="dim mono">{l.coins.length}</span>
            </button>
          ))}
          <div className="menu-sep" />
          <button
            type="button"
            className="menu-i"
            role="menuitem"
            onClick={() => {
              onSheet("new");
              setOpen(false);
            }}
          >
            <svg className="menu-ic" viewBox="0 0 16 16" aria-hidden>
              <path d="M8 3v10M3 8h10" />
            </svg>
            {t("ext.lists.newMenu")}
          </button>
          <button
            type="button"
            className="menu-i"
            role="menuitem"
            onClick={() => {
              onSheet("edit");
              setOpen(false);
            }}
          >
            <svg className="menu-ic" viewBox="0 0 16 16" aria-hidden>
              <path d="M3 11.5V13h1.5L12 5.5 10.5 4z" />
            </svg>
            {t("ext.lists.editMenu")}
          </button>
          <div className="menu-sep" />
          <div className="menu-h">{t("ext.watch.sortBy")}</div>
          {SORTS.map((s) => (
            <button
              key={s}
              type="button"
              role="menuitemradio"
              aria-checked={sort === s}
              className={sort === s ? "menu-i on" : "menu-i"}
              onClick={() => {
                onSort(s);
                setOpen(false);
              }}
            >
              {t(`ext.watch.sort.${s}` as MessageKey)}
              <span className="sp" />
              {sort === s ? "✓" : null}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** The day in hourly closes, for the row's line: its own request, so it's there at once. */
function useDayLine(venue: VenueId, market: string | undefined, units: number) {
  const [before] = useState(() => Date.now() + 60_000);
  const { data } = useCall<Candle[]>(
    market ? "candles" : undefined,
    { venue, market, interval: "1h", before, count: 25 },
    `${venue}:${market}:line`,
  );
  return useMemo(() => data?.map((c) => num(c.close) / units), [data, units]);
}

function Row({
  coin,
  venue,
  data,
  figure,
  open,
  onOpen,
  onUnstar,
  venues,
}: {
  coin: string;
  venue: VenueId;
  data: Data;
  figure: WatchFigure;
  open: boolean;
  onOpen: () => void;
  onUnstar: () => void;
  venues: VenueId[];
}) {
  const q = data.byCoin.get(coin);
  const market = data.markets?.find((m) => m.id === q?.market);
  const units = market ? coinOf(market.base).units : 1;
  const line = useDayLine(venue, q?.market, units);
  const below = !q ? null : figure === "change" ? (
    <span className={signed(q.change)}>{pct(q.change)}</span>
  ) : figure === "funding" ? (
    <span className={signed(q.funding)}>{pct(hourly(q), 4)}</span>
  ) : (
    <span className="dim">{q.oi > 0 ? usd(q.oi) : "—"}</span>
  );
  return (
    <div>
      {/* biome-ignore lint/a11y/useSemanticElements: the row holds the star's own button */}
      <div
        className={open ? "wl-row open" : "wl-row"}
        role="button"
        tabIndex={0}
        aria-expanded={open}
        onClick={onOpen}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onOpen();
          }
        }}
      >
        <Coin coin={coin} price={q?.price} venue={venue} market={q?.market} />
        <div className="nm">
          <b>
            {coin}
            <button
              type="button"
              className="star on"
              aria-label={t("ext.watch.unstar", { coin })}
              onClick={(e) => {
                e.stopPropagation();
                onUnstar();
              }}
            >
              ★
            </button>
          </b>
          <span>
            {q
              ? `${q.symbol} · F ${pct(q.funding, 4)}`
              : data.status === "off"
                ? t("ext.watch.unavailable")
                : data.status === "loading"
                  ? t("ext.loading")
                  : t("ext.watch.notListed", { venue: VENUE_NAMES[venue] })}
          </span>
        </div>
        {line ? <Spark values={line} /> : <span className="skel spark-skel" />}
        <div className="px">
          <b>{q ? price(q.price) : "—"}</b>
          {below}
        </div>
      </div>
      {open && q ? <Opened coin={coin} q={q} units={units} venues={venues} /> : null}
    </div>
  );
}

/** A row opened in place: the day's candles and volume, its figures, and every venue's. */
function Opened({
  coin,
  q,
  units,
  venues,
}: {
  coin: string;
  q: Quote;
  units: number;
  venues: VenueId[];
}) {
  const [settings] = useStored("settings");
  const [before] = useState(() => Date.now() + 60_000);
  const { data: candles } = useCall<Candle[]>(
    "candles",
    { venue: q.venue, market: q.market, interval: "15m", before, count: 96 },
    `${q.venue}:${q.market}:day`,
  );
  const range = useMemo(() => {
    if (!candles?.length) return undefined;
    const day = candles.filter((c) => c.openTime >= Date.now() - 86_400_000);
    const hi = Math.max(...day.map((c) => num(c.high))) / units;
    const lo = Math.min(...day.map((c) => num(c.low))) / units;
    return Number.isFinite(hi) && Number.isFinite(lo) ? { hi, lo } : undefined;
  }, [candles, units]);
  // The main venue first, then the rest in the order they're turned on.
  const shown = [q.venue, ...venues.filter((v) => v !== q.venue)];
  return (
    <div className="wl-open">
      {candles ? (
        <CandleChart
          candles={candles}
          units={units}
          height={120}
          volume
          axis={false}
          watermark={{ title: q.symbol, sub: `15m · ${VENUE_NAMES[q.venue]}` }}
        />
      ) : (
        <SkeletonBlock height={120} />
      )}
      <div className="stats">
        <div className="stat">
          <small>{t("ext.stat.range")}</small>
          <b>{range ? `${price(range.lo)}–${price(range.hi)}` : "—"}</b>
        </div>
        <div className="stat">
          <small>{t("ext.stat.volume")}</small>
          <b>{usd(q.volume)}</b>
        </div>
        <div className="stat">
          <small>{t("ext.stat.oi")}</small>
          <b>{q.oi > 0 ? usd(q.oi) : "—"}</b>
        </div>
      </div>
      <table className="vt boxed">
        <thead>
          <tr>
            <th>{t("ext.card.venue")}</th>
            <th>{t("ext.card.price")}</th>
            <th>{t("ext.watch.funding1h")}</th>
            <th>{t("ext.card.oi")}</th>
          </tr>
        </thead>
        <tbody>
          {shown.map((v) => (
            <VenueRow key={v} venue={v} coin={coin} />
          ))}
        </tbody>
      </table>
      <div className="row-actions">
        <button
          type="button"
          className="btn sm"
          onClick={() => void openPanel(q.venue, coin).then(() => window.close())}
        >
          <Icon name="panel" />
          {t("ext.watch.sidePanel")}
        </button>
        {settings.openInApp && (
          <button
            type="button"
            className="btn sm"
            title={t("ext.app.openHint")}
            onClick={() => openInApp(q.venue, q.market)}
          >
            <Icon name="app" />
            {t("ext.app.open")}
          </button>
        )}
      </div>
    </div>
  );
}

function VenueRow({ venue, coin }: { venue: VenueId; coin: string }) {
  const { byCoin, status } = useQuotes(venue);
  const q = byCoin.get(coin);
  const missing =
    status === "loading"
      ? null
      : status === "off"
        ? t("ext.watch.unavailable")
        : t("ext.watch.notThere");
  return (
    <tr className={q || status === "loading" ? undefined : "dimmed"}>
      <td>
        <VenueLogo venue={venue} />
        {VENUE_NAMES[venue]}
      </td>
      {q ? (
        <>
          <td>{price(q.price)}</td>
          <td className={signed(q.funding)}>{pct(hourly(q), 4)}</td>
          <td>{q.oi > 0 ? usd(q.oi) : "—"}</td>
        </>
      ) : missing ? (
        <td colSpan={3}>{missing}</td>
      ) : (
        <td colSpan={3}>
          <span className="skel" style={{ width: "70%", marginLeft: "auto" }} />
        </td>
      )}
    </tr>
  );
}

/** Coins offered on an empty list, the majors, each only where the venue lists it. */
const QUICK = ["BTC", "ETH", "SOL", "HYPE", "XRP", "DOGE"];

/**
 * An empty list (design/extension 02b): what it's for, quick-add chips for
 * the majors the venue lists, and the one primary action, search.
 */
function EmptyList({
  name,
  venue,
  data,
  onAdd,
  onFind,
}: {
  /** A list of the trader's own; Starred when undefined. */
  name?: string;
  venue: VenueId;
  data: Data;
  onAdd: (coin: string) => void;
  onFind: () => void;
}) {
  const listed = data.byCoin.size > 0;
  const quick = QUICK.filter((c) => !listed || data.byCoin.has(c)).slice(0, 4);
  return (
    <div className="empty state-view">
      <div className="ill">
        {name ? (
          <svg viewBox="0 0 24 24" aria-hidden>
            <path d="M5 6h14M5 12h14M5 18h8" />
          </svg>
        ) : (
          <svg viewBox="0 0 24 24" aria-hidden>
            <path d="M12 3.2l2.7 5.5 6 .9-4.4 4.2 1 6-5.3-2.8-5.4 2.8 1-6L3.3 9.6l6-.9z" />
          </svg>
        )}
      </div>
      <h3>{name ? t("ext.lists.emptyTitle", { name }) : t("ext.watch.emptyTitle")}</h3>
      <p>
        {name ? t("ext.lists.emptyBody") : t("ext.watch.emptyBody", { venue: VENUE_NAMES[venue] })}
      </p>
      <div className="chips quick-add">
        {quick.map((coin) => (
          <button
            key={coin}
            type="button"
            className="chip"
            aria-label={t("ext.watch.star", { coin })}
            onClick={() => onAdd(coin)}
          >
            <Coin coin={coin} size="sm" price={data.byCoin.get(coin)?.price} />+ {coin}
          </button>
        ))}
      </div>
      <button type="button" className="btn primary" onClick={onFind}>
        <Icon name="search" />
        {t("ext.watch.findMarket")}
      </button>
    </div>
  );
}
