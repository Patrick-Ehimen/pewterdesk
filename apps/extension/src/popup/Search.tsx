import type { VenueId } from "@pewterdesk/core";
import { t } from "@pewterdesk/ui/src/i18n";
import { type RefObject, useCallback, useEffect, useMemo, useState } from "react";
import { coinOf } from "../lib/coins";
import { usd } from "../lib/format";
import type { Quote } from "../lib/quotes";
import { VENUE_NAMES } from "../lib/settings";
import { type FeedStatus, useQuotes } from "../ui/hooks";
import { Coin, Icon, openPanel, SkeletonRows, VenueLogo } from "../ui/parts";

// The watchlist's search (design/extension 01c): every turned-on venue's
// markets, matched by coin (`coinOf`, so kPEPE and 1000PEPE are PEPE), each
// with the venues that list it. Add puts the coin on the watchlist; a click
// opens it in the side panel. Arrow keys move, Enter adds.

const MAX = 20;

/**
 * What's typed, as a coin: `$btc`, `BTC-USDT`, `btc/usdc`, `BTCUSDT.P` and
 * `1000PEPE` read as BTC and PEPE, so a pair copied from anywhere finds it.
 */
export function searchCoin(typed: string): string {
  let s = typed.trim().toUpperCase().replace(/^\$/, "");
  s = s.replace(/[-_/ ]?(PERP|SWAP)$|\.P$/, "");
  s = s.replace(/[-_/ ]?(USDT|USDC|USD)$/, "") || s;
  s = s.replace(/[^A-Z0-9]/g, "");
  return s ? coinOf(s).coin : "";
}

/** How many edits turn `a` into `b` (insert, delete, change one letter). */
function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(
        (row[j] ?? 0) + 1,
        (next[j - 1] ?? 0) + 1,
        (row[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    row = next;
  }
  return row[b.length] ?? 0;
}

/** Coins to suggest when nothing matches: a letter or two off what's typed, else the busiest. */
export function suggestions(q: string, coins: ReadonlyMap<string, number>, count = 5): string[] {
  const byVolume = [...coins].sort((a, b) => b[1] - a[1]);
  const near = byVolume
    .map(([coin, volume]) => ({ coin, volume, d: distance(q, coin) }))
    .filter((c) => c.d <= Math.max(1, Math.floor(q.length / 3)))
    .sort((a, b) => a.d - b.d || b.volume - a.volume)
    .map((c) => c.coin);
  return (near.length ? near : byVolume.map(([coin]) => coin)).slice(0, count);
}

interface Found {
  coin: string;
  /** The venues listing it, the main one first. */
  venues: VenueId[];
  /** Its quote on the venue it opens on. */
  quote: Quote;
  /** The day's volume, every venue shown added up, in dollars. */
  volume: number;
}

/** One venue's quotes, handed up: a component, so each venue is its own hook. */
function Feed({
  venue,
  onQuotes,
}: {
  venue: VenueId;
  onQuotes: (venue: VenueId, quotes: ReadonlyMap<string, Quote>, status: FeedStatus) => void;
}) {
  const { byCoin, status } = useQuotes(venue);
  useEffect(() => onQuotes(venue, byCoin, status), [venue, byCoin, status, onQuotes]);
  return null;
}

export function Search({
  query,
  mainVenue,
  venues,
  watchlist,
  onToggle,
  input,
  onQuery,
}: {
  query: string;
  onQuery: (query: string) => void;
  mainVenue: VenueId;
  venues: VenueId[];
  watchlist: string[];
  onToggle: (coin: string) => void;
  input: RefObject<HTMLInputElement | null>;
}) {
  const [only, setOnly] = useState<VenueId>();
  const [feeds, setFeeds] = useState<
    Partial<Record<VenueId, { quotes: ReadonlyMap<string, Quote>; status: FeedStatus }>>
  >({});
  const [at, setAt] = useState(0);
  const onQuotes = useCallback(
    (venue: VenueId, quotes: ReadonlyMap<string, Quote>, status: FeedStatus) =>
      setFeeds((f) => ({ ...f, [venue]: { quotes, status } })),
    [],
  );

  const q = searchCoin(query);
  const searched = only ? [only] : venues;
  const ordered = [mainVenue, ...searched.filter((v) => v !== mainVenue)].filter((v) =>
    searched.includes(v),
  );

  const found = useMemo(() => {
    const byCoin = new Map<string, Found>();
    for (const venue of ordered) {
      for (const [coin, quote] of feeds[venue]?.quotes ?? []) {
        if (!coin.includes(q)) continue;
        const had = byCoin.get(coin);
        if (had) {
          had.venues.push(venue);
          had.volume += quote.volume;
        } else byCoin.set(coin, { coin, venues: [venue], quote, volume: quote.volume });
      }
    }
    // A name starting with what's typed first (the exact one at the top), then the busiest.
    const score = (f: Found) => (f.coin === q ? 0 : f.coin.startsWith(q) ? 1 : 2);
    return [...byCoin.values()]
      .sort((a, b) => score(a) - score(b) || b.volume - a.volume)
      .slice(0, MAX);
  }, [feeds, ordered, q]);

  // Every coin searched and its volume, for the suggestions when nothing matches.
  const near = useMemo(() => {
    if (found.length > 0) return [];
    const all = new Map<string, number>();
    for (const venue of ordered) {
      for (const [coin, quote] of feeds[venue]?.quotes ?? []) {
        all.set(coin, (all.get(coin) ?? 0) + quote.volume);
      }
    }
    return suggestions(q, all);
  }, [feeds, ordered, q, found.length]);

  const loading = ordered.some((v) => (feeds[v]?.status ?? "loading") === "loading");

  // Back to the top as the words change; the keys move through the results.
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new query starts at the top
  useEffect(() => setAt(0), [q, only]);
  useEffect(() => {
    const el = input.current;
    if (!el) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setAt((i) => Math.min(i + 1, found.length - 1));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setAt((i) => Math.max(i - 1, 0));
      } else if (e.key === "Enter") {
        const f = found[at];
        if (f) {
          e.preventDefault();
          onToggle(f.coin);
        }
      }
    };
    el.addEventListener("keydown", onKey);
    return () => el.removeEventListener("keydown", onKey);
  }, [input, found, at, onToggle]);

  const open = (f: Found) =>
    void openPanel(f.venues[0] ?? mainVenue, f.coin).then(() => window.close());

  return (
    <>
      {venues.map((v) => (
        <Feed key={v} venue={v} onQuotes={onQuotes} />
      ))}
      <div className="chips search-venues" role="toolbar" aria-label={t("ext.venue")}>
        <button
          type="button"
          className={only === undefined ? "chip on" : "chip"}
          onClick={() => setOnly(undefined)}
        >
          {t("ext.search.allVenues")}
        </button>
        {venues.map((v) => (
          <button
            key={v}
            type="button"
            className={only === v ? "chip on" : "chip"}
            onClick={() => setOnly(only === v ? undefined : v)}
          >
            <VenueLogo venue={v} />
            {VENUE_NAMES[v]}
          </button>
        ))}
      </div>
      <div className="scroll">
        <div className="sec-h search-h">
          <span>{t("ext.search.markets")}</span>
          <span className="sp" />
          <span>{t("ext.search.results", { count: found.length })}</span>
        </div>
        {found.length === 0 ? (
          loading ? (
            <SkeletonRows rows={4} />
          ) : (
            <div className="empty no-match">
              <div className="ill">
                <Icon name="search" />
              </div>
              <h3>{t("ext.search.none", { query: query.trim() })}</h3>
              <p>
                {only
                  ? t("ext.search.noneOne", { venue: VENUE_NAMES[only] })
                  : t("ext.search.noneAll", { count: ordered.length })}
              </p>
              {near.length > 0 && (
                <>
                  <span className="no-match-h">
                    {near.some((c) => distance(q, c) <= 2)
                      ? t("ext.search.didYouMean")
                      : t("ext.search.popular")}
                  </span>
                  <div className="chips no-match-chips">
                    {near.map((coin) => (
                      <button
                        key={coin}
                        type="button"
                        className="chip"
                        onClick={() => onQuery(coin)}
                      >
                        <Coin coin={coin} size="sm" />
                        {coin}
                      </button>
                    ))}
                  </div>
                </>
              )}
              <div className="no-match-do">
                {only && (
                  <button type="button" className="btn" onClick={() => setOnly(undefined)}>
                    {t("ext.search.everyVenue")}
                  </button>
                )}
                <button type="button" className="btn ghost" onClick={() => onQuery("")}>
                  {t("ext.search.clear")}
                </button>
              </div>
            </div>
          )
        ) : (
          <div className="wl">
            {found.map((f, i) => {
              const added = watchlist.includes(f.coin);
              return (
                // biome-ignore lint/a11y/useSemanticElements: the row holds the Add button
                <div
                  key={f.coin}
                  className={i === at ? "wl-row found hov" : "wl-row found"}
                  role="button"
                  tabIndex={-1}
                  onPointerEnter={() => setAt(i)}
                  onClick={() => open(f)}
                  onKeyDown={() => {}}
                >
                  <Coin
                    coin={f.coin}
                    price={f.quote.price}
                    venue={f.quote.venue}
                    market={f.quote.market}
                  />
                  <div className="nm">
                    <b>{f.coin}</b>
                    <span>
                      {f.venues.length > 2
                        ? t("ext.search.onVenues", {
                            count: f.venues.length,
                            volume: usd(f.volume),
                          })
                        : t("ext.search.onFew", {
                            venues: f.venues.map((v) => VENUE_NAMES[v]).join(", "),
                            volume: usd(f.volume),
                          })}
                    </span>
                  </div>
                  <span className="logos">
                    {f.venues.map((v) => (
                      <VenueLogo key={v} venue={v} />
                    ))}
                  </span>
                  <button
                    type="button"
                    className={added ? "add on" : "add"}
                    aria-label={t(added ? "ext.watch.unstar" : "ext.watch.star", {
                      coin: f.coin,
                    })}
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggle(f.coin);
                    }}
                  >
                    {added ? t("ext.watch.added") : t("ext.watch.add")}
                  </button>
                </div>
              );
            })}
          </div>
        )}
        <div className="sec-h search-h">
          <span>{t("ext.search.goTo")}</span>
        </div>
        <button
          type="button"
          className="wl-row goto"
          onClick={() =>
            void openPanel(only ?? mainVenue, q || "BTC", "screener").then(() => window.close())
          }
        >
          <span className="coin">
            <Icon name="chart" />
          </span>
          <span className="nm">
            <b>{t("ext.tab.screener")}</b>
            <span>{t("ext.watch.sidePanel")}</span>
          </span>
        </button>
      </div>
      <div className="search-keys">{t("ext.search.keys")}</div>
    </>
  );
}
