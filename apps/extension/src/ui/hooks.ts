import type { Candle, Market, MarketHistory, MarketSummary, VenueId } from "@pewterdesk/core";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { connectEngine, type Engine, snapshot } from "../engine/client";
import type { ToBackground } from "../engine/protocol";
import { bundledLogos } from "../lib/bundledLogos";
import { coinOf, marketRank } from "../lib/coins";
import { num } from "../lib/format";
import { ASTER_LOGO_LIST, asterLogos, hyperliquidLogos, type LogoIndex } from "../lib/logos";
import { allQuotes, byMarket, type Quote } from "../lib/quotes";
import { DEFAULTS, load, type Stored, save } from "../lib/settings";

// --- storage -----------------------------------------------------------------

/** What tells the service worker to look again when it changes. */
const WATCHED: ReadonlySet<keyof Stored> = new Set(["settings", "watchlist"]);

/** Each stored value as this page last read or wrote it. */
const storedSeen = new Map<keyof Stored, unknown>();

/** A stored value, kept in step with every other page's changes. */
export function useStored<K extends keyof Stored>(key: K) {
  // What this page last read, so a part opened later (the market picker)
  // starts on it rather than on the defaults until storage answers.
  const [value, setValueState] = useState<Stored[K]>(
    () => (storedSeen.get(key) as Stored[K] | undefined) ?? DEFAULTS[key],
  );
  const [ready, setReady] = useState(() => storedSeen.has(key));
  const setValue = useCallback(
    (v: Stored[K]) => {
      storedSeen.set(key, v);
      setValueState(v);
    },
    [key],
  );
  useEffect(() => {
    let live = true;
    void load(key).then((v) => {
      if (!live) return;
      setValue(v);
      setReady(true);
    });
    const onChange = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === "local" && key in changes) void load(key).then((v) => live && setValue(v));
    };
    chrome.storage.onChanged.addListener(onChange);
    return () => {
      live = false;
      chrome.storage.onChanged.removeListener(onChange);
    };
  }, [key, setValue]);
  const set = useCallback(
    async (next: Stored[K] | ((prev: Stored[K]) => Stored[K])) => {
      const resolved =
        typeof next === "function"
          ? (next as (prev: Stored[K]) => Stored[K])(await load(key))
          : next;
      setValue(resolved);
      await save(key, resolved);
      if (WATCHED.has(key)) {
        void chrome.runtime.sendMessage({ type: "settings:changed" } satisfies ToBackground);
      }
    },
    [key, setValue],
  );
  return [value, set, ready] as const;
}

// --- coin logos ----------------------------------------------------------------

/** How long the logo index is kept before it's read again. */
const LOGO_INDEX_MS = 30 * 60_000;
const LOGO_INDEX_KEY = "logos:v2";

let logoIndexOnce: Promise<LogoIndex> | undefined;
/** The logo index once read, for parts mounted after it (no skeleton flash). */
let logoIndexRead: LogoIndex | undefined;

/** A venue's quotes from one read of its markets and summaries. */
async function venueQuotes(venue: VenueId): Promise<Quote[]> {
  shared ??= connectEngine();
  const engine = await shared;
  const [markets, summaries] = await Promise.all([
    engine.call<Market[]>("markets", { venue }),
    snapshot<MarketSummary[]>(engine, "subscribe_market_summaries", { venue }),
  ]);
  return allQuotes(markets, byMarket(summaries));
}

/** Aster's logo list, as it answers (checked by `asterLogos`). */
async function asterLogoList(): Promise<unknown> {
  const res = await fetch(ASTER_LOGO_LIST, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{}",
    credentials: "omit",
    redirect: "error",
    referrerPolicy: "no-referrer",
  });
  if (!res.ok) throw new Error(`logo list ${res.status}`);
  return res.json();
}

/**
 * Every source's logos by coin, for `Coin`: the kept copy, else one read of
 * Hyperliquid's and Aster's markets and Aster's logo list. A source that
 * fails is left out (and the copy not kept, so the next page tries again).
 */
function readLogoIndex(): Promise<LogoIndex> {
  logoIndexOnce ??= (async () => {
    const bundled = bundledLogos();
    const got = (await chrome.storage.session.get(LOGO_INDEX_KEY))[LOGO_INDEX_KEY] as
      | Kept<Omit<LogoIndex, "bundled">>
      | undefined;
    if (got && Date.now() - got.at < LOGO_INDEX_MS) return { ...got.value, bundled };
    const [hl, aster, list] = await Promise.allSettled([
      venueQuotes("hyperliquid"),
      venueQuotes("aster"),
      asterLogoList(),
    ]);
    const value = {
      hyperliquid: hl.status === "fulfilled" ? hyperliquidLogos(hl.value) : {},
      aster:
        list.status === "fulfilled"
          ? asterLogos(list.value, aster.status === "fulfilled" ? aster.value : [])
          : {},
    };
    if (hl.status === "fulfilled" && list.status === "fulfilled" && aster.status === "fulfilled") {
      await chrome.storage.session
        .set({ [LOGO_INDEX_KEY]: { at: Date.now(), value } satisfies Kept<typeof value> })
        .catch(() => {});
    } else {
      // Tried again by the next page opened.
      logoIndexOnce = undefined;
    }
    return { ...value, bundled };
  })().catch(() => {
    logoIndexOnce = undefined;
    return { hyperliquid: {}, aster: {}, bundled: bundledLogos() };
  });
  return logoIndexOnce;
}

/** The logo index once it's read; undefined while it's being read. */
export function useLogoIndex(): LogoIndex | undefined {
  const [index, setIndex] = useState<LogoIndex | undefined>(() => logoIndexRead);
  useEffect(() => {
    let live = true;
    readLogoIndex().then((i) => {
      logoIndexRead = i;
      if (live) setIndex(i);
    });
    return () => {
      live = false;
    };
  }, []);
  return index;
}

// --- connection ----------------------------------------------------------------

/** Whether the browser says it's online, kept up to date. */
export function useOnline(): boolean {
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    // The events can be missed (a page opened while it changed), so look again now and then.
    const look = setInterval(() => setOnline(navigator.onLine), 5_000);
    return () => {
      clearInterval(look);
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);
  return online;
}

// --- shortcuts ---------------------------------------------------------------

/** The extension's commands, by their manifest names. */
export type Command = "_execute_action" | "open-side-panel";

/**
 * A command's shortcut as Chrome has it set, written the way this computer
 * writes keys (⌥⇧P on a Mac, Alt+Shift+P elsewhere); "" when none is set,
 * as when another extension already took it, or the trader cleared it.
 */
export function useShortcut(command: Command): string | undefined {
  const [keys, setKeys] = useState<string>();
  useEffect(() => {
    let live = true;
    chrome.commands
      .getAll()
      .then((all) => {
        if (live) setKeys(all.find((c) => c.name === command)?.shortcut ?? "");
      })
      .catch(() => live && setKeys(""));
    return () => {
      live = false;
    };
  }, [command]);
  return keys;
}

// --- the engine --------------------------------------------------------------

let shared: Promise<Engine> | undefined;

/** The page's one connection to the offscreen engine. */
export function useEngine(): Engine | undefined {
  const [engine, setEngine] = useState<Engine>();
  useEffect(() => {
    shared ??= connectEngine();
    let live = true;
    shared.then(
      (e) => live && setEngine(e),
      () => {
        shared = undefined;
      },
    );
    return () => {
      live = false;
    };
  }, []);
  return engine;
}

export type FeedStatus = "loading" | "live" | "stale" | "off";

/** After this long without an update a stream reads as stale. */
const STALE_MS = 20_000;
/**
 * A stream with nothing by now reads as off: a venue this network can't reach
 * (some block Bybit's hosts outright) never errors, it only stays silent.
 */
const FIRST_MS = 15_000;
/** How often a venue that's down or stale is asked again. */
export const RETRY_MS = 15_000;

/** A stream's updates, folded into state by `reduce`; ended on unmount or a change of `key`. */
export function useStream<T, S>(
  command: string | undefined,
  args: Record<string, unknown>,
  key: string,
  initial: S,
  reduce: (state: S, update: T) => S,
): { data: S; status: FeedStatus; at: number } {
  const engine = useEngine();
  const [data, setData] = useState<S>(initial);
  const [status, setStatus] = useState<FeedStatus>("loading");
  // When the last update came (0 for none yet), and how many times it's been tried again.
  const [at, setAt] = useState(0);
  const [retry, setRetry] = useState(0);
  const last = useRef(0);
  const opened = useRef<string | undefined>(undefined);
  const reducer = useRef(reduce);
  reducer.current = reduce;
  const argsRef = useRef(args);
  argsRef.current = args;
  const initialRef = useRef(initial);
  initialRef.current = initial;

  // `key` stands for the arguments: a new one ends the stream and opens
  // another. A retry opens it again but keeps what it had shown.
  // biome-ignore lint/correctness/useExhaustiveDependencies: see above
  useEffect(() => {
    if (!engine || !command) return;
    if (opened.current !== key) {
      opened.current = key;
      setData(initialRef.current);
      setStatus("loading");
      setAt(0);
      last.current = 0;
    }
    const stop = engine.subscribe<T>(
      command,
      argsRef.current,
      (update) => {
        const now = Date.now();
        // A state change a second at most, so a busy stream doesn't redraw for the clock.
        if (now - last.current > 1_000) setAt(now);
        last.current = now;
        setStatus("live");
        setData((s) => reducer.current(s, update));
      },
      () => setStatus("off"),
    );
    const started = Date.now();
    const watch = setInterval(() => {
      if (last.current && Date.now() - last.current > STALE_MS) setStatus("stale");
      if (Date.now() - Math.max(last.current, started) > FIRST_MS && !last.current) {
        setStatus("off");
      }
    }, 5_000);
    return () => {
      clearInterval(watch);
      stop();
    };
  }, [engine, command, key, retry]);

  // A venue that's down or stale is asked again every `RETRY_MS`; each retry
  // starts the wait over, since the status may not change between tries.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `retry` restarts the timer
  useEffect(() => {
    if (status !== "off" && status !== "stale") return;
    const again = setTimeout(() => setRetry((n) => n + 1), RETRY_MS);
    return () => clearTimeout(again);
  }, [status, retry]);
  return { data, status, at };
}

/** A one-off call's answer, asked again when `key` changes. */
export function useCall<T>(
  command: string | undefined,
  args: Record<string, unknown>,
  key: string,
) {
  const engine = useEngine();
  const [state, setState] = useState<{ data?: T; error?: unknown; key?: string }>({});
  const argsRef = useRef(args);
  argsRef.current = args;
  useEffect(() => {
    if (!engine || !command) return;
    let live = true;
    engine.call<T>(command, argsRef.current).then(
      (data) => live && setState({ data, key }),
      (error) => live && setState({ error, key }),
    );
    return () => {
      live = false;
    };
  }, [engine, command, key]);
  return state.key === key ? state : {};
}

// --- market data ---------------------------------------------------------------

const replace = <T>(_: T, next: T) => next;

// What a page last saw of a venue, kept in the session's storage (the
// background's badge keeps the main venue's there too, by the same keys), so
// the next page opens on it at once instead of on dashes while the feeds start.

interface Kept<T> {
  at: number;
  value: T;
}

/** The kept copy of `key`, whatever its age, once it's read. */
function useKept<T>(key: string): T | undefined {
  return useKeptAt<T>(key)?.value;
}

/**
 * The newest copy of each kept value this page has, as `useKeep` saw it: a
 * part mounted later (the market picker over the market view) opens on it in
 * its first frame, with no wait on the session storage or the worker.
 */
const keptSeen = new Map<string, Kept<unknown>>();

/** The kept copy of `key` and when it was kept. */
function useKeptAt<T>(key: string): { value: T; at: number } | undefined {
  const [kept, setKept] = useState<{ key: string; value: T; at: number } | undefined>(() => {
    const seen = keptSeen.get(key) as Kept<T> | undefined;
    return seen ? { key, value: seen.value, at: seen.at } : undefined;
  });
  useEffect(() => {
    let live = true;
    const seen = keptSeen.get(key) as Kept<T> | undefined;
    if (seen) {
      setKept({ key, value: seen.value, at: seen.at });
      return;
    }
    chrome.storage.session
      .get(key)
      .then((got) => {
        const k = got[key] as Kept<T> | undefined;
        if (live && k?.value !== undefined) setKept({ key, value: k.value, at: k.at });
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [key]);
  return kept?.key === key ? kept : undefined;
}

/** Keeps `value` under `key`, at most once every `everyMs`. */
function useKeep<T>(key: string, value: T | undefined, everyMs: number) {
  const wrote = useRef<{ key: string; at: number } | undefined>(undefined);
  useEffect(() => {
    if (value === undefined) return;
    const now = Date.now();
    keptSeen.set(key, { at: now, value });
    if (wrote.current?.key === key && now - wrote.current.at < everyMs) return;
    wrote.current = { key, at: now };
    void chrome.storage.session
      .set({ [key]: { at: now, value } satisfies Kept<T> })
      .catch(() => {});
  }, [key, value, everyMs]);
}

/** The venue's market list (the kept one until the venue's answers), and whether it failed. */
function useMarketList(venue: VenueId) {
  // Asked again every `RETRY_MS` while it fails.
  const [tries, setTries] = useState(0);
  const { data, error } = useCall<Market[]>("markets", { venue }, `${venue}:${tries}`);
  useEffect(() => {
    if (error === undefined) return;
    const again = setTimeout(() => setTries((n) => n + 1), RETRY_MS);
    return () => clearTimeout(again);
  }, [error]);
  const kept = useKept<Market[]>(`markets:${venue}`);
  useKeep(`markets:${venue}`, data, 60_000);
  return { markets: data ?? kept, failed: error !== undefined && !kept };
}

/** A venue's summaries by market id, live. */
export function useSummaries(venue: VenueId) {
  const { data, status, at } = useStream<MarketSummary[], MarketSummary[]>(
    "subscribe_market_summaries",
    { venue },
    venue,
    [],
    replace,
  );
  const kept = useKeptAt<MarketSummary[]>(`summaries:${venue}`);
  const live = data.length > 0 ? data : undefined;
  useKeep(`summaries:${venue}`, live, 5_000);
  const shown = live ?? kept?.value ?? data;
  return {
    summaries: useMemo(() => byMarket(shown), [shown]),
    status,
    // When the prices shown are from: the last update, else the kept copy's.
    updatedAt: live ? at : kept?.at,
  };
}

/** A venue's markets as quotes, with a coin index. */
export function useQuotes(venue: VenueId) {
  const { markets, failed } = useMarketList(venue);
  const feed = useSummaries(venue);
  const summaries = feed.summaries;
  // Live only once the market list is in too; off if either can't be had.
  const status: FeedStatus =
    failed || feed.status === "off"
      ? "off"
      : !markets && feed.status === "live"
        ? "loading"
        : feed.status;
  const quotes = useMemo(
    () => (markets ? allQuotes(markets, summaries) : []),
    [markets, summaries],
  );
  const byCoin = useMemo(() => {
    const rank = new Map((markets ?? []).map((m) => [m.id, marketRank(m)] as const));
    const out = new Map<string, Quote>();
    // Where a venue lists a coin several times, the market `marketForCoin`
    // picks (USDT's first), so the watchlist and the chart agree.
    for (const q of quotes) {
      const had = out.get(q.coin);
      const r = rank.get(q.market) ?? 99;
      const hr = had ? (rank.get(had.market) ?? 99) : Number.POSITIVE_INFINITY;
      if (!had || r < hr || (r === hr && q.volume > had.volume)) out.set(q.coin, q);
    }
    return out;
  }, [quotes, markets]);
  // When the prices shown are from; none when there are none to show.
  const updatedAt = quotes.length > 0 ? feed.updatedAt : undefined;
  return { markets, quotes, byCoin, summaries, status, updatedAt };
}

/** The last day of hourly closes per market, for sparklines, in coin units. */
export function useSparks(venue: VenueId, markets: readonly Market[] | undefined) {
  const units = useMemo(
    () => new Map((markets ?? []).map((m) => [m.id, coinOf(m.base).units] as const)),
    [markets],
  );
  const { data } = useStream<MarketHistory, ReadonlyMap<string, number[]>>(
    "subscribe_market_history",
    { venue },
    venue,
    new Map(),
    (state, h) => {
      const next = new Map(state);
      next.set(
        h.market,
        h.candles.slice(-24).map((c) => num(c.close)),
      );
      return next;
    },
  );
  return useCallback(
    (market: string) => {
      const closes = data.get(market);
      const u = units.get(market) ?? 1;
      return closes?.map((c) => c / u);
    },
    [data, units],
  );
}

/** A candle as kept: [openTime, open, high, low, close, volume], numbers to keep it small. */
type KeptCandle = [number, number, number, number, number, number];
const pack = (c: Candle): KeptCandle => [
  c.openTime,
  Number(c.open),
  Number(c.high),
  Number(c.low),
  Number(c.close),
  Number(c.volume),
];
const unpack = ([openTime, open, high, low, close, volume]: KeptCandle): Candle => ({
  openTime,
  open: String(open),
  high: String(high),
  low: String(low),
  close: String(close),
  volume: String(volume),
});

/**
 * Every market's last week of hourly candles on a venue, by market id, as
 * they come in (oldest first): what the Screener's readings are worked from.
 * A venue sends them a market at a time, busiest first (Hyperliquid one every
 * 2 seconds, for its rate limits), so what came is kept for the browser
 * session and the next look starts from it.
 */
export function useHistories(venue: VenueId) {
  const { data, status } = useStream<MarketHistory, ReadonlyMap<string, Candle[]>>(
    "subscribe_market_history",
    { venue },
    venue,
    new Map(),
    (state, h) => new Map(state).set(h.market, h.candles),
  );
  const key = `history:${venue}`;
  const kept = useKept<Record<string, KeptCandle[]>>(key);
  const histories = useMemo(() => {
    const out = new Map<string, Candle[]>();
    for (const [market, candles] of Object.entries(kept ?? {})) {
      out.set(market, candles.map(unpack));
    }
    for (const [market, candles] of data) out.set(market, candles);
    return out;
  }, [kept, data]);
  const packed = useMemo(
    () =>
      data.size > 0
        ? Object.fromEntries([...histories].map(([m, c]) => [m, c.map(pack)] as const))
        : undefined,
    [histories, data.size],
  );
  useKeep(key, packed, 15_000);
  return { histories, status };
}
