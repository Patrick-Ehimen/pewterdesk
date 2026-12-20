// The service worker: the badge and hover cards' quotes, on a
// 30-second alarm (Chrome's shortest), plus the menus and shortcuts. It
// can't keep a socket open, so it asks the engine in the offscreen document
// for snapshots and lets go. It reads public market data only: no key, no
// account, nothing that trades.
import asterVenue from "@pewterdesk/assets/venues/aster.svg";
import binanceVenue from "@pewterdesk/assets/venues/binance.svg";
import blofinVenue from "@pewterdesk/assets/venues/blofin.png";
import bybitVenue from "@pewterdesk/assets/venues/bybit.svg";
import hyperliquidVenue from "@pewterdesk/assets/venues/hyperliquid.svg";
import type {
  Candle,
  LongShortPoint,
  Market,
  MarketSummary,
  OpenInterestPoint,
  VenueId,
} from "@pewterdesk/core";
import { type MessageKey, t } from "@pewterdesk/ui/src/i18n";
import {
  CARD_LABELS,
  type CardAnswer,
  type CardChart,
  type CardLabels,
  type CardStats,
} from "../content/cardTypes";
import { type Engine, engineOver, type PortLike, snapshot } from "../engine/client";
import { ENGINE_PORT, PANEL_TARGET, type PanelTarget, type ToBackground } from "../engine/protocol";
import { appLink } from "../lib/appLink";
import { badgeFor } from "../lib/badge";
import { bundledLogos } from "../lib/bundledLogos";
import { dataUrl, isCardLogo, MAX_LOGO_BYTES, sniff } from "../lib/cardLogo";
import { changeOver, dailyVolatility, every, nextFunding, rsi } from "../lib/cardStats";
import { selectionCoin } from "../lib/coinNames";
import { coinOf } from "../lib/coins";
import { pct, price } from "../lib/format";
import { toggleCoin } from "../lib/lists";
import { ASTER_LOGO_LIST, asterLogoOk, asterLogos, logoUrl } from "../lib/logos";
import { byMarket, type Quote, quoteFor } from "../lib/quotes";
import { load, type Settings, sitePattern, update, VENUE_NAMES, VENUES } from "../lib/settings";

const TICK = "tick";
/** Summaries younger than this answer a card without asking the venue again. */
const FRESH_MS = 15_000;
/** How long a card waits on one venue's positioning before drawing without it. */
const CARD_VENUE_MS = 4_000;
/** Once one venue has answered a card, how long it waits for the rest. */
const CARD_GRACE_MS = 2_500;
/** The longest a card waits for its first venue: past it, every venue counts as slow. */
const CARD_FIRST_MS = 8_000;
/** When each venue last failed a card, so the next card doesn't wait on it. */
const failedAt = new Map<VenueId, number>();
const FAILED_MS = 60_000;
/** Summaries this young answer a card: a card is a glance, not a ticker. */
const CARD_FRESH_MS = 30_000;

/** `p`, or a rejection once `ms` have gone by. */
function within<T>(ms: number, p: Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("timeout")), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}
const MARKETS_MS = 60 * 60_000;
const CARDS_ID = "pd-cards";

// --- the engine -------------------------------------------------------------

let opening: Promise<void> | undefined;

async function ensureOffscreen(): Promise<void> {
  const url = chrome.runtime.getURL("offscreen.html");
  const open = await chrome.runtime.getContexts({
    contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT],
    documentUrls: [url],
  });
  if (open.length > 0) return;
  opening ??= chrome.offscreen
    .createDocument({
      url: "offscreen.html",
      reasons: [chrome.offscreen.Reason.WORKERS],
      justification: "Keeps the venues' market data connections open for the popup and side panel.",
    })
    .finally(() => {
      opening = undefined;
    });
  await opening;
}

async function withEngine<T>(work: (engine: Engine) => Promise<T>): Promise<T> {
  await ensureOffscreen();
  const engine = engineOver(chrome.runtime.connect({ name: ENGINE_PORT }) as unknown as PortLike);
  try {
    return await work(engine);
  } finally {
    engine.close();
  }
}

// --- cached market data -----------------------------------------------------

interface Cached<T> {
  at: number;
  value: T;
}

/** Reads under way, by key: a second ask waits on the first rather than starting over. */
const inFlight = new Map<string, Promise<unknown>>();

async function cached<T>(key: string, maxAge: number, fetch: () => Promise<T>): Promise<T> {
  const got = (await chrome.storage.session.get(key))[key] as Cached<T> | undefined;
  if (got && Date.now() - got.at < maxAge) return got.value;
  const running = inFlight.get(key) as Promise<T> | undefined;
  if (running) return running;
  const read = (async () => {
    const value = await fetch();
    await chrome.storage.session.set({ [key]: { at: Date.now(), value } satisfies Cached<T> });
    return value;
  })();
  inFlight.set(key, read);
  try {
    return await read;
  } finally {
    inFlight.delete(key);
  }
}

/** The longest a venue read may take: one that hangs must not hold every card after it. */
const CALL_MS = 20_000;

const marketsOf = (engine: Engine, venue: VenueId) =>
  cached(`markets:${venue}`, MARKETS_MS, () =>
    within(CALL_MS, engine.call<Market[]>("markets", { venue })),
  );

const summariesOf = (engine: Engine, venue: VenueId, maxAge = FRESH_MS) =>
  cached(`summaries:${venue}`, maxAge, () =>
    snapshot<MarketSummary[]>(engine, "subscribe_market_summaries", { venue }),
  );

async function quotesOn(
  engine: Engine,
  venue: VenueId,
  coins: readonly string[],
  maxAge = FRESH_MS,
) {
  const [markets, summaries] = await Promise.all([
    marketsOf(engine, venue),
    summariesOf(engine, venue, maxAge),
  ]);
  const index = byMarket(summaries);
  return new Map(coins.map((coin) => [coin, quoteFor(markets, index, coin)] as const));
}

// --- the tick: the badge ----------------------------------------------------

async function tick(): Promise<void> {
  const settings = await load("settings");
  if (settings.badge === "none") {
    await paintBadge(settings);
    return;
  }
  let pinned: Quote | undefined;
  await withEngine(async (engine) => {
    const got = await quotesOn(engine, settings.mainVenue, [settings.pinned]);
    pinned = got.get(settings.pinned);
  }).catch(() => {});
  await paintBadge(settings, pinned);
}

async function paintBadge(settings: Settings, pinned?: Quote) {
  const badge = badgeFor({
    mode: settings.badge,
    change: pinned?.change,
    price: pinned?.price,
    colorblind: settings.colorblind,
  });
  await chrome.action.setBadgeText({ text: badge.text });
  await chrome.action.setBadgeBackgroundColor({ color: badge.color });
  // The toolbar's tooltip says what the badge's figure is.
  const figures = pinned && {
    coin: pinned.coin,
    venue: VENUE_NAMES[settings.mainVenue],
    price: price(pinned.price),
    change: pct(pinned.change),
  };
  await chrome.action.setTitle({
    title: !figures
      ? t("ext.title")
      : settings.badge === "change"
        ? t("ext.title.badgeChange", figures)
        : settings.badge === "price"
          ? t("ext.title.badgePrice", figures)
          : t("ext.title.pinned", figures),
  });
}

// --- hover cards -------------------------------------------------------------

// --- hover cards' data (design/extension 04) -----------------------------------

const cardLabels = (): CardLabels =>
  Object.fromEntries(CARD_LABELS.map((k) => [k, t(`ext.card.${k}` as MessageKey)])) as CardLabels;

/** The site a card runs on, as one of the trader's `sites`, or undefined if it isn't one. */
function siteOf(settings: Settings, origin: unknown): string | undefined {
  if (typeof origin !== "string") return undefined;
  const pattern = sitePattern(origin) ?? (origin.startsWith("http://") ? `${origin}/*` : null);
  return pattern && settings.sites.includes(pattern) ? pattern : undefined;
}

/** A listed coin one letter off `coin` on the main venue, for "Did you mean". */
async function nearCoin(
  engine: Engine,
  settings: Settings,
  coin: string,
): Promise<string | undefined> {
  const markets = await marketsOf(engine, settings.mainVenue).catch(() => []);
  const coins = new Set(markets.map((m) => coinOf(m.base).coin));
  const off = (a: string, b: string) => {
    if (Math.abs(a.length - b.length) > 1 || a === b) return false;
    let i = 0;
    while (i < a.length && a[i] === b[i]) i++;
    return (
      a.slice(i + 1) === b.slice(i + 1) ||
      a.slice(i) === b.slice(i + 1) ||
      a.slice(i + 1) === b.slice(i)
    );
  };
  return [...coins].find((c) => off(coin, c));
}

/**
 * A card's answer, handed to `answer` as soon as it's ready. The engine stays
 * open after that until the slower venues finish, so their prices land in the
 * cache for the card's next ask instead of being cut off with the connection.
 */
async function cardAnswer(
  coin: string,
  site: string | undefined,
  answer: (a: CardAnswer) => void,
): Promise<void> {
  const [settings, starred] = await Promise.all([load("settings"), load("watchlist")]);
  const base = {
    coin,
    venues: settings.venues,
    starred: starred.includes(coin),
    pick: site ? settings.picks[site]?.[coin] : undefined,
    labels: cardLabels(),
  };
  return withEngine(async (engine) => {
    // Every venue is asked at once. The card waits for the first to settle
    // (the engine may still be starting), then gives the rest a moment: a
    // venue slower than that is left out, and the card asks again for it.
    type Got = { q?: Quote; lev?: number };
    const got = new Map<VenueId, Got>();
    const asks = settings.venues.map(async (venue) => {
      try {
        const [markets, quotes] = await Promise.all([
          marketsOf(engine, venue),
          quotesOn(engine, venue, [coin], CARD_FRESH_MS),
        ]);
        const q = quotes.get(coin);
        got.set(venue, { q, lev: q && markets.find((m) => m.id === q.market)?.maxLeverage });
        failedAt.delete(venue);
        return true;
      } catch {
        // Unanswered, like a slow venue: asked again, and never taken as "not listed".
        failedAt.set(venue, Date.now());
        return false;
      }
    });
    // The first venue that answers, not the first to fail (one that refuses
    // this network fails at once).
    await within(
      CARD_FIRST_MS,
      new Promise<void>((done) => {
        for (const ask of asks) void ask.then((ok) => ok && done());
        void Promise.allSettled(asks).then(() => done());
      }),
    ).catch(() => undefined);
    // A venue that failed a moment ago is still asked, but not waited for.
    const waited = asks.filter((_, i) => {
      const at = failedAt.get(settings.venues[i] as VenueId);
      return at === undefined || Date.now() - at > FAILED_MS;
    });
    await within(CARD_GRACE_MS, Promise.all(waited)).catch(() => undefined);
    const each = [...got.values()];
    const slow = settings.venues.filter((v) => !got.has(v));
    const quotes = each.flatMap((e) => (e.q ? [e.q] : []));
    const leverage: CardAnswer["leverage"] = {};
    for (const e of each) if (e.q && e.lev) leverage[e.q.venue] = e.lev;
    const near =
      quotes.length === 0 && !slow.includes(settings.mainVenue)
        ? await nearCoin(engine, settings, coin)
        : undefined;
    answer({ ...base, quotes, leverage, near, slow });
    await Promise.allSettled(asks);
  });
}

const isVenue = (v: unknown): v is VenueId => VENUES.includes(v as VenueId);
const isMarketId = (m: unknown): m is string =>
  typeof m === "string" && /^[A-Za-z0-9:_-]{1,40}$/.test(m);

/** The day on one market, as 15-minute closes, for the Chart tab. */
async function cardChart(venue: VenueId, market: string): Promise<CardChart> {
  return withEngine(async (engine) => {
    const candles = await engine.call<Candle[]>("candles", {
      venue,
      market,
      interval: "15m",
      before: Date.now() + 60_000,
      count: 96,
    });
    const closes = candles.map((c) => Number(c.close));
    return {
      closes,
      low: Math.min(...candles.map((c) => Number(c.low))),
      high: Math.max(...candles.map((c) => Number(c.high))),
    };
  });
}

/** The Stats tab: arithmetic over a month of hourly candles, the positioning a venue publishes, and funding's clock. */
async function cardStats(venue: VenueId, market: string, intervalSecs: number): Promise<CardStats> {
  const settings = await load("settings");
  return withEngine(async (engine) => {
    const [candles, markets] = await Promise.all([
      engine
        .call<Candle[]>("candles", {
          venue,
          market,
          interval: "1h",
          before: Date.now() + 60_000,
          count: 721,
        })
        .catch(() => [] as Candle[]),
      marketsOf(engine, venue).catch(() => [] as Market[]),
    ]);
    const closes = candles.map((c) => Number(c.close));
    const stats: CardStats = {
      change1h: changeOver(closes, 1),
      change7d: changeOver(closes, 168),
      change30d: changeOver(closes, 720),
      rsi1h: rsi(closes),
      rsi4h: rsi(every(closes, 4)),
      volatility: dailyVolatility(closes),
      nextFundingMs: nextFunding(Date.now(), intervalSecs),
      leverage: markets.find((m) => m.id === market)?.maxLeverage,
    };
    const coin = coinOf(markets.find((m) => m.id === market)?.base ?? market).coin;
    // Positioning: this venue's where it publishes it, else Bybit's or Binance's for the same coin.
    const sources = [venue, "bybit", "binance"].filter(
      (v, i, all): v is VenueId => all.indexOf(v) === i && settings.venues.includes(v as VenueId),
    );
    for (const v of sources) {
      if (stats.longShort && stats.oiChange) break;
      const id =
        v === venue
          ? market
          : (await within(CARD_VENUE_MS, quotesOn(engine, v, [coin])).catch(() => undefined))?.get(
              coin,
            )?.market;
      if (!id) continue;
      if (!stats.longShort) {
        const ls = await within(
          CARD_VENUE_MS,
          engine.call<LongShortPoint[]>("long_short_ratio", { venue: v, market: id, hours: 24 }),
        ).catch(() => []);
        const last = ls.at(-1);
        const short = last ? Number(last.shortRatio) : 0;
        if (last && short > 0)
          stats.longShort = { ratio: Number(last.longRatio) / short, venue: v };
      }
      if (!stats.oiChange) {
        const oi = await within(
          CARD_VENUE_MS,
          engine.call<OpenInterestPoint[]>("open_interest_history", {
            venue: v,
            market: id,
            hours: 25,
          }),
        ).catch(() => []);
        const first = oi.find((p) => p.time >= Date.now() - 24 * 3_600_000);
        const last = oi.at(-1);
        if (first && last && Number(first.openInterest) > 0 && first !== last) {
          stats.oiChange = {
            change: Number(last.openInterest) / Number(first.openInterest) - 1,
            venue: v,
          };
        }
      }
    }
    return stats;
  });
}

// --- hover cards' logos (lib/cardLogo.ts) ------------------------------------

const ASTER_LIST_KEY = "logos:aster-list";
const ASTER_LIST_MS = 6 * 60 * 60_000;

/** Aster's logo list as kept (asset → address on its logo host), read once a few hours. */
async function asterLogoList(): Promise<unknown> {
  const got = (await chrome.storage.session.get(ASTER_LIST_KEY))[ASTER_LIST_KEY] as
    | Cached<unknown>
    | undefined;
  if (got && Date.now() - got.at < ASTER_LIST_MS) return got.value;
  const res = await fetch(ASTER_LOGO_LIST, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{}",
    credentials: "omit",
    redirect: "error",
  });
  if (!res.ok) throw new Error(`logo list ${res.status}`);
  const value = await res.json();
  await chrome.storage.session.set({ [ASTER_LIST_KEY]: { at: Date.now(), value } }).catch(() => {});
  return value;
}

/** A logo's bytes, read whole only up to `MAX_LOGO_BYTES`. */
async function logoBytes(url: string): Promise<Uint8Array | undefined> {
  const res = await fetch(url, { credentials: "omit", redirect: "error" });
  if (!res.ok) return undefined;
  const size = Number(res.headers.get("content-length") ?? 0);
  if (size > MAX_LOGO_BYTES) return undefined;
  const bytes = new Uint8Array(await res.arrayBuffer());
  return bytes.length <= MAX_LOGO_BYTES ? bytes : undefined;
}

const logoMisses = new Map<string, number>();

/**
 * `coin`'s logo as a `data:` image for a card, from Aster's logos (taken at
 * about `price`, as the popup takes another venue's) or the bundled ones;
 * undefined when neither has it.
 */
async function cardLogo(coin: string, price: number, aster?: Quote): Promise<string | undefined> {
  const key = `card-logo:${coin}`;
  const kept = (await chrome.storage.session.get(key))[key];
  if (isCardLogo(kept)) return kept;
  if ((logoMisses.get(coin) ?? 0) > Date.now() - 10 * 60_000) return undefined;
  const list = await asterLogoList().catch(() => undefined);
  const index = {
    hyperliquid: {},
    aster: list ? asterLogos(list, aster ? [aster] : []) : {},
    bundled: bundledLogos(),
  };
  const url = logoUrl(index, coin, price);
  const own = chrome.runtime.getURL("");
  const file = url && !asterLogoOk(url) ? new URL(url, own).href : undefined;
  let logo: string | undefined;
  if (url && asterLogoOk(url)) {
    const bytes = await logoBytes(url).catch(() => undefined);
    const type = bytes && sniff(bytes);
    if (bytes && type) logo = dataUrl(bytes, type);
  } else if (file?.startsWith(own)) {
    // A file of the extension's own: SVG allowed, as it ships with it.
    const bytes = await logoBytes(file).catch(() => undefined);
    const type = bytes && sniff(bytes, true);
    if (bytes && type) logo = dataUrl(bytes, type);
  }
  if (!isCardLogo(logo)) {
    logoMisses.set(coin, Date.now());
    return undefined;
  }
  await chrome.storage.session.set({ [key]: logo }).catch(() => {});
  return logo;
}

const VENUE_FILES: Record<VenueId, string> = {
  hyperliquid: hyperliquidVenue,
  aster: asterVenue,
  bybit: bybitVenue,
  binance: binanceVenue,
  blofin: blofinVenue,
};
let venueLogoData: Promise<Partial<Record<VenueId, string>>> | undefined;

/** The venues' logos, the extension's own files, as `data:` images for cards. */
function venueLogos(): Promise<Partial<Record<VenueId, string>>> {
  venueLogoData ??= (async () => {
    const own = chrome.runtime.getURL("");
    const out: Partial<Record<VenueId, string>> = {};
    for (const venue of VENUES) {
      const url = new URL(VENUE_FILES[venue], own).href;
      if (!url.startsWith(own)) continue;
      const bytes = await logoBytes(url).catch(() => undefined);
      const type = bytes && sniff(bytes, true);
      const logo = bytes && type ? dataUrl(bytes, type) : undefined;
      if (isCardLogo(logo)) out[venue] = logo;
    }
    return out;
  })();
  return venueLogoData;
}

// --- content scripts, on the sites the trader allowed ---------------------

async function registerSites(): Promise<void> {
  const settings = await load("settings");
  const granted: string[] = [];
  for (const site of settings.sites) {
    if (await chrome.permissions.contains({ origins: [site] })) granted.push(site);
  }
  const existing = await chrome.scripting.getRegisteredContentScripts({ ids: [CARDS_ID] });
  if (existing.length > 0) await chrome.scripting.unregisterContentScripts({ ids: [CARDS_ID] });
  if (granted.length === 0) return;
  await chrome.scripting.registerContentScripts([
    { id: CARDS_ID, js: ["content.js"], matches: granted, runAt: "document_idle" },
  ]);
}

/**
 * After an update, the tabs already open on the trader's sites still run the
 * last version's script, cut off from this one (Chrome adds registered
 * scripts only to pages loaded after). Each gets this version's: the old one
 * stands down when it sees it, so cards work without reloading the tab. Only
 * sites the trader added and Chrome granted, as registration does.
 */
async function refreshOpenTabs(): Promise<void> {
  const settings = await load("settings");
  const granted: string[] = [];
  for (const site of settings.sites) {
    if (await chrome.permissions.contains({ origins: [site] })) granted.push(site);
  }
  if (granted.length === 0) return;
  const tabs = await chrome.tabs.query({ url: granted }).catch(() => []);
  await Promise.allSettled(
    tabs.flatMap((tab) =>
      tab.id === undefined
        ? []
        : [chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["content.js"] })],
    ),
  );
}

// --- the side panel ----------------------------------------------------------

async function openPanel(
  windowId: number | undefined,
  target?: PanelTarget | Promise<PanelTarget | undefined>,
) {
  // Chrome opens the panel only while the click that asked for it still
  // counts, so nothing may be awaited first: open it, then say which market
  // (the panel re-reads its target when it changes).
  const opening = windowId !== undefined ? chrome.sidePanel.open({ windowId }) : undefined;
  const saving = Promise.resolve(target).then(
    (t) => t && chrome.storage.session.set({ [PANEL_TARGET]: t }),
  );
  await Promise.all([opening, saving]);
}

/** The coin in a selection like "$HYPE", "hype" or "1000PEPEUSDT", if it reads as one. */
// --- the desktop app ---------------------------------------------------------

/**
 * Hands a `pewterdesk://` link to Chrome, which asks the trader before it
 * opens the desktop app. The link goes to the tab it came from (a card's) or
 * the window's active tab: Chrome hands an app's scheme over without leaving
 * the page. A tab Chrome won't send it from gets a new one.
 */
async function openApp(url: string, tabId: number | undefined) {
  const target =
    tabId ?? (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0]?.id;
  if (target !== undefined) {
    try {
      await chrome.tabs.update(target, { url });
      return;
    } catch {
      // A page Chrome won't navigate from an extension (the Web Store's).
    }
  }
  await chrome.tabs.create({ url });
}

// --- wiring ------------------------------------------------------------------

function menus() {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: "lookup",
      title: t("ext.menu.lookup"),
      contexts: ["selection"],
    });
    chrome.contextMenus.create({
      id: "panel",
      title: t("ext.menu.panel"),
      contexts: ["action"],
    });
  });
}

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  menus();
  await chrome.alarms.create(TICK, { periodInMinutes: 0.5 });
  await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false });
  if (reason === chrome.runtime.OnInstalledReason.INSTALL) {
    await chrome.tabs.create({ url: chrome.runtime.getURL("welcome.html") });
  }
  await registerSites();
  if (reason === chrome.runtime.OnInstalledReason.UPDATE) await refreshOpenTabs();
  await tick();
});

chrome.runtime.onStartup.addListener(async () => {
  if (!(await chrome.alarms.get(TICK))) await chrome.alarms.create(TICK, { periodInMinutes: 0.5 });
  await registerSites();
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === TICK) void tick();
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === "panel") void openPanel(tab?.windowId);
  if (info.menuItemId === "lookup") {
    const coin = selectionCoin(info.selectionText ?? "");
    void openPanel(
      tab?.windowId,
      coin ? load("settings").then((s) => ({ venue: s.mainVenue, coin })) : undefined,
    );
  }
});

chrome.commands.onCommand.addListener((command, tab) => {
  if (command === "open-side-panel") void openPanel(tab?.windowId);
});

chrome.permissions.onRemoved.addListener(() => void registerSites());

chrome.runtime.onMessage.addListener((message: ToBackground, sender, reply) => {
  // Only this extension's own pages and its content scripts send these.
  if (sender.id !== chrome.runtime.id) return false;
  switch (message.type) {
    case "engine:ensure":
      ensureOffscreen().then(
        () => reply(true),
        () => reply(false),
      );
      return true;
    case "engine:idle":
      void chrome.offscreen.closeDocument().catch(() => {});
      return false;
    case "quote": {
      const coin = typeof message.coin === "string" ? message.coin.toUpperCase() : "";
      if (!/^[A-Z0-9]{1,12}$/.test(coin)) return false;
      void load("settings")
        .then((settings) => cardAnswer(coin, siteOf(settings, message.site), reply))
        .catch(() => reply(undefined));
      return true;
    }
    case "card:venue-logos":
      venueLogos().then(reply, () => reply({}));
      return true;
    case "card:chart": {
      if (!isVenue(message.venue) || !isMarketId(message.market)) return false;
      cardChart(message.venue, message.market).then(reply, () => reply(undefined));
      return true;
    }
    case "card:stats": {
      const secs = Number(message.intervalSecs);
      if (!isVenue(message.venue) || !isMarketId(message.market)) return false;
      cardStats(message.venue, message.market, secs > 0 && secs <= 86_400 ? secs : 0).then(
        reply,
        () => reply(undefined),
      );
      return true;
    }
    case "card:star": {
      const coin = typeof message.coin === "string" ? message.coin.toUpperCase() : "";
      if (!/^[A-Z0-9]{1,12}$/.test(coin)) return false;
      void update("watchlist", (list) => toggleCoin(list, coin)).then((list) =>
        reply(list.includes(coin)),
      );
      return true;
    }
    case "card:chart-panel": {
      const coin = typeof message.coin === "string" ? message.coin.toUpperCase() : "";
      if (!isVenue(message.venue) || !/^[A-Z0-9]{1,12}$/.test(coin)) return false;
      openPanel(sender.tab?.windowId, { venue: message.venue, coin }).then(
        () => reply(true),
        () => reply(false),
      );
      return true;
    }
    case "card:pick":
    case "card:hide": {
      const coin = typeof message.coin === "string" ? message.coin.toUpperCase() : "";
      if (!/^[A-Z0-9]{1,12}$/.test(coin)) return false;
      void update("settings", (s) => {
        if (message.type === "card:hide") {
          return s.hiddenTags.includes(coin) ? s : { ...s, hiddenTags: [...s.hiddenTags, coin] };
        }
        const site = siteOf(s, message.site);
        const choice = message.choice;
        if (!site || !(choice === "ignore" || isVenue(choice))) return s;
        return { ...s, picks: { ...s.picks, [site]: { ...s.picks[site], [coin]: choice } } };
      }).then(() => reply(true));
      return true;
    }
    case "logo": {
      const coin = typeof message.coin === "string" ? message.coin.toUpperCase() : "";
      const at = typeof message.price === "number" ? message.price : Number.NaN;
      if (!/^[A-Z0-9]{1,12}$/.test(coin) || !(at > 0)) return false;
      const aster = message.aster;
      cardLogo(coin, at, aster && aster.coin === coin && aster.price > 0 ? aster : undefined).then(
        (logo) => reply(logo ?? null),
        () => reply(null),
      );
      return true;
    }
    case "app:open": {
      const url = appLink(message.venue, message.market);
      if (!url) return false;
      void load("settings")
        .then((s) => (s.openInApp ? openApp(url, sender.tab?.id) : undefined))
        .then(
          () => reply(true),
          () => reply(false),
        );
      return true;
    }
    case "settings:changed":
      void registerSites().then(tick);
      return false;
  }
  return false;
});
