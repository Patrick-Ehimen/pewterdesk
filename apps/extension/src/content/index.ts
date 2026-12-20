// Hover cards (design/extension 04): on the sites the trader turned on
// (Options › Hover cards, each granted by Chrome's own prompt), a cashtag
// like $HYPE gets a dotted underline, and hovering it shows the coin: its
// day as a chart, every venue's price and funding, and a few readings. With
// selection lookup on, selecting a ticker offers a "Look up" pill.
//
// The card is drawn in a closed shadow root from elements and text, never
// markup, so the page can't read or restyle it, and it carries no link. Its
// buttons (Star, Chart, a pick) act only on a person's click and only
// ask the service worker, which checks each request; a content script never
// reaches the engine itself, and nothing here trades.

import type { VenueId } from "@pewterdesk/core";
import tokens from "../../../../.claude/brand/pewterdesk-tokens.css?inline";
import type { ToBackground } from "../engine/protocol";
import { isCardLogo } from "../lib/cardLogo";
import { selectionCoin } from "../lib/coinNames";
import { cashtags } from "../lib/coins";
import { price } from "../lib/format";
import type { Quote } from "../lib/quotes";
import { load, type Settings } from "../lib/settings";
import { type CardHost, groupFor, leadOf, renderCard, renderLoading, type Tab } from "./card";
import { cardCss } from "./cardStyle";
import type { CardAnswer, CardChart, CardStats } from "./cardTypes";
import { brandMark, toneOf } from "./mark";

const MARK = "data-pd-tag";
const SKIP = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEXTAREA", "INPUT", "SELECT", "CODE", "PRE"]);
const DELAY = { instant: 0, hover: 300, click: -1 } as const;
const SITE = location.origin;
/** How many times an open card asks again for venues still answering (about 45 s). */
const CARD_TRIES = 12;

let settings: Settings | undefined;

/** How long the content script waits on the service worker before going on without it. */
const ASK_MS = 15_000;

// A script left behind in an open tab when the extension is reloaded or
// updated can't reach the service worker any more (sending throws). It stands
// down rather than draw a card that never fills, and so does any copy older
// than the one that last started here: the newest one owns the page.
const INSTANCE = crypto.randomUUID();
const OWNER = "data-pd-cards";
let retired = false;

function connected(): boolean {
  try {
    return chrome.runtime?.id !== undefined;
  } catch {
    return false;
  }
}

/** Whether this copy still runs the cards here; stands it down if not. */
function current(): boolean {
  if (retired) return false;
  if (connected() && document.documentElement.getAttribute(OWNER) === INSTANCE) return true;
  retired = true;
  showing = undefined;
  host.remove();
  return false;
}

function ask<T>(message: ToBackground): Promise<T | undefined> {
  if (!current()) return Promise.resolve(undefined);
  let sent: Promise<T | undefined>;
  try {
    sent = (chrome.runtime.sendMessage(message) as Promise<T>).catch(() => undefined);
  } catch {
    current();
    return Promise.resolve(undefined);
  }
  return Promise.race([
    sent,
    new Promise<undefined>((done) => setTimeout(() => done(undefined), ASK_MS)),
  ]);
}

/** Whether cards are off for `coin` here: hidden everywhere, or ignored on this site. */
function quiet(coin: string): boolean {
  if (!settings) return true;
  if (settings.hiddenTags.includes(coin)) return true;
  return Object.entries(settings.picks).some(
    ([site, picks]) => site.startsWith(SITE) && picks[coin] === "ignore",
  );
}

// --- marking cashtags ----------------------------------------------------------

function skip(node: Node): boolean {
  for (let el = node.parentElement; el; el = el.parentElement) {
    if (SKIP.has(el.tagName) || el.isContentEditable || el.hasAttribute(MARK)) return true;
  }
  return false;
}

function mark(root: Node) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const found: Text[] = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const text = n.nodeValue ?? "";
    if (text.includes("$") && cashtags(text).length > 0 && !skip(n)) found.push(n as Text);
  }
  for (const node of found) wrap(node);
}

function wrap(node: Text) {
  const text = node.nodeValue ?? "";
  const tags = cashtags(text).filter((t) => !quiet(t.coin));
  if (tags.length === 0) return;
  const frag = document.createDocumentFragment();
  let at = 0;
  for (const tag of tags) {
    frag.append(text.slice(at, tag.index));
    const span = document.createElement("span");
    span.setAttribute(MARK, tag.coin);
    span.textContent = text.slice(tag.index, tag.index + tag.length);
    if (settings?.cards.underline !== false) {
      span.style.borderBottom = "1.5px dotted currentColor";
    }
    span.style.cursor = "default";
    frag.append(span);
    at = tag.index + tag.length;
  }
  frag.append(text.slice(at));
  node.replaceWith(frag);
}

// --- the card ------------------------------------------------------------------

const host = document.createElement("div");
host.style.cssText = "all:initial;position:fixed;z-index:2147483647;top:0;left:0;";
const shadow = host.attachShadow({ mode: "closed" });
const style = document.createElement("style");
style.textContent = `${tokens}\n${cardCss}`;
const card = document.createElement("div");
card.className = "hc";
card.hidden = true;
const pill = document.createElement("button");
pill.type = "button";
pill.className = "pill";
pill.hidden = true;
pill.style.position = "fixed";
shadow.append(style, card, pill);

interface Showing {
  coin: string;
  anchor: () => DOMRect;
  answer?: CardAnswer;
  logo?: string;
  chart?: CardChart | "failed";
  stats?: CardStats;
  tab: Tab;
  expanded: boolean;
  hint?: boolean;
}

let showing: Showing | undefined;
let venueLogos: Partial<Record<VenueId, string>> = {};
/** The last answer for each coin this page saw, to open on at once. */
const lastSeen = new Map<string, Quote>();

function themeCard() {
  card.dataset.theme = settings?.theme ?? "monokai";
  if (settings?.colorblind) card.dataset.market = "colorblind";
  else delete card.dataset.market;
  card.dataset.tone = toneOf(card);
}

function place(rect: DOMRect) {
  const w = card.offsetWidth || 330;
  const h = card.offsetHeight || 300;
  const left = Math.max(8, Math.min(window.innerWidth - w - 8, rect.left));
  const below = rect.bottom + 8;
  const top = below + h > window.innerHeight - 8 ? Math.max(8, rect.top - h - 8) : below;
  host.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
}

function draw() {
  const s = showing;
  if (!s?.answer) return;
  const cardHost: CardHost = {
    mainVenue: settings?.mainVenue ?? "hyperliquid",
    compact: settings?.cards.compact ?? false,
    logo: s.logo,
    venueLogos,
    chart: s.chart,
    stats: s.stats,
    tab: s.tab,
    expanded: s.expanded,
    hint: s.hint,
    setTab: (tab) => {
      s.tab = tab;
      if (tab === "stats") void loadStats(s);
      draw();
    },
    expand: () => {
      s.expanded = true;
      draw();
    },
    star: () => {
      void ask<boolean>({ type: "card:star", coin: s.coin }).then((on) => {
        if (s.answer && on !== undefined) s.answer.starred = on;
        draw();
      });
    },
    openChart: (lead) => {
      void ask<boolean>({ type: "card:chart-panel", venue: lead.venue, coin: s.coin }).then(
        (ok) => {
          s.hint = !ok;
          draw();
        },
      );
    },
    openApp: settings?.openInApp
      ? (lead) => void ask({ type: "app:open", venue: lead.venue, market: lead.market })
      : undefined,
    pick: (choice) => {
      void ask({ type: "card:pick", coin: s.coin, site: SITE, choice }).then(() => {
        if (choice === "ignore") {
          hide();
          return;
        }
        if (s.answer) s.answer.pick = choice;
        void loadMore(s);
        draw();
      });
    },
    hide: () => void ask({ type: "card:hide", coin: s.coin }).then(hide),
    lookFor: (coin) => void show(coin, s.anchor),
  };
  renderCard(card, s.answer, cardHost);
  place(s.anchor());
}

/** The logo and the day's chart, once it's known which market the card leads with. */
/** The market a card leads with, to tell a late answer for another one. */
function leadKey(s: Showing): string | undefined {
  const group = s.answer && groupFor(s.answer);
  const lead = group && leadOf(group, settings?.mainVenue ?? "hyperliquid");
  return lead && `${lead.venue}:${lead.market}`;
}

async function loadMore(s: Showing) {
  const group = s.answer && groupFor(s.answer);
  const lead = group && leadOf(group, settings?.mainVenue ?? "hyperliquid");
  if (!lead) return;
  const key = leadKey(s);
  const aster = group.find((q) => q.venue === "aster");
  void ask<string | null>({ type: "logo", coin: s.coin, price: lead.price, aster }).then((logo) => {
    if (showing === s && isCardLogo(logo)) {
      s.logo = logo;
      draw();
    }
  });
  const chart = await ask<CardChart>({
    type: "card:chart",
    venue: lead.venue,
    market: lead.market,
  });
  if (showing !== s || leadKey(s) !== key) return;
  s.chart = chart && chart.closes.length > 1 ? chart : "failed";
  draw();
}

async function loadStats(s: Showing) {
  if (s.stats) return;
  const group = s.answer && groupFor(s.answer);
  const lead = group && leadOf(group, settings?.mainVenue ?? "hyperliquid");
  if (!lead) return;
  const key = leadKey(s);
  const stats = await ask<CardStats>({
    type: "card:stats",
    venue: lead.venue,
    market: lead.market,
    intervalSecs: lead.fundingIntervalSecs,
  });
  if (showing !== s || leadKey(s) !== key) return;
  s.stats = stats ?? {};
  draw();
}

async function show(coin: string, anchor: () => DOMRect) {
  if (!current() || quiet(coin)) return;
  const s: Showing = { coin, anchor, tab: "chart", expanded: false };
  showing = s;
  pill.hidden = true;
  if (!host.isConnected) document.documentElement.append(host);
  themeCard();
  renderLoading(card, coin, lastSeen.get(coin));
  card.hidden = false;
  place(anchor());
  // A venue slow to answer is asked again (it may still be connecting). A
  // coin is called unlisted only on the venues that answered, and the card
  // turns into the coin's if a slow one turns out to list it.
  for (let tries = 0; tries < CARD_TRIES; tries++) {
    const answer = await ask<CardAnswer>({ type: "quote", coin, site: SITE });
    if (showing !== s) return;
    if (answer?.pick === "ignore") {
      hide();
      return;
    }
    if (!answer) {
      // No reply at all (the service worker restarting, say): a card already
      // drawn stays as it is; one still loading goes.
      if (!s.answer) hide();
      return;
    }
    const slow = answer.slow?.length ?? 0;
    const more =
      !s.answer ||
      answer.quotes.length > s.answer.quotes.length ||
      slow < (s.answer.slow?.length ?? 0) ||
      (answer.near !== undefined && s.answer.near === undefined);
    if (answer.quotes.length > 0 || slow < answer.venues.length || tries >= 2) {
      if (more) {
        const was = s.answer && groupFor(s.answer);
        const before = was && leadOf(was, settings?.mainVenue ?? "hyperliquid");
        s.answer = answer;
        const group = groupFor(answer);
        const lead = group && leadOf(group, settings?.mainVenue ?? "hyperliquid");
        if (lead) lastSeen.set(coin, lead);
        // A venue that answered late may lead (the main venue): its chart and stats, then.
        const moved = lead?.venue !== before?.venue || lead?.market !== before?.market;
        if (moved) {
          s.chart = undefined;
          s.stats = undefined;
        }
        draw();
        if (moved) {
          void loadMore(s);
          if (s.tab === "stats") void loadStats(s);
        }
      }
      if (slow === 0) return;
    }
    await new Promise((r) => setTimeout(r, 2_500));
    if (showing !== s) return;
  }
}

function hide() {
  showing = undefined;
  card.hidden = true;
}

// --- pointer and keys --------------------------------------------------------------

let timer: ReturnType<typeof setTimeout> | undefined;
let hideTimer: ReturnType<typeof setTimeout> | undefined;

function tagOf(event: Event): Element | null {
  const t = event.target;
  return t instanceof Element ? t.closest(`[${MARK}]`) : null;
}

const anchorOf = (tag: Element) => () => tag.getBoundingClientRect();

document.addEventListener("mouseover", (e) => {
  const tag = tagOf(e);
  if (!tag || !settings || retired) return;
  clearTimeout(hideTimer);
  const delay = DELAY[settings.cards.delay];
  const coin = tag.getAttribute(MARK);
  if (delay < 0 || !coin || showing?.coin === coin) return;
  clearTimeout(timer);
  timer = setTimeout(() => void show(coin, anchorOf(tag)), delay);
});

document.addEventListener("mouseout", (e) => {
  if (!tagOf(e)) return;
  clearTimeout(timer);
  hideTimer = setTimeout(hide, 250);
});

// The card stays while the pointer is on it, so its tabs and buttons can be used.
card.addEventListener("mouseenter", () => clearTimeout(hideTimer));
card.addEventListener("mouseleave", () => {
  hideTimer = setTimeout(hide, 250);
});

document.addEventListener("click", (e) => {
  const tag = tagOf(e);
  if (!tag || settings?.cards.delay !== "click") return;
  const coin = tag.getAttribute(MARK);
  if (!coin) return;
  if (showing?.coin === coin) hide();
  else void show(coin, anchorOf(tag));
});

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    hide();
    pill.hidden = true;
  }
});
window.addEventListener(
  "scroll",
  () => {
    hide();
    pill.hidden = true;
  },
  { passive: true },
);

// --- selection lookup (design/extension 04h) ----------------------------------------

let lookingUp: string | undefined;

document.addEventListener("mouseup", (e) => {
  if (!e.isTrusted || !settings?.cards.lookup || retired) return;
  if (e.composedPath().includes(host)) return;
  setTimeout(() => {
    const sel = window.getSelection();
    const coin = sel && !sel.isCollapsed ? selectionCoin(sel.toString()) : undefined;
    if (!coin || !sel || quiet(coin)) {
      pill.hidden = true;
      return;
    }
    const rect = sel.getRangeAt(0).getBoundingClientRect();
    lookingUp = coin;
    void ask<CardAnswer>({ type: "quote", coin, site: SITE }).then((answer) => {
      // Only a coin the venues list gets a pill: never a guess.
      const group = answer && groupFor(answer);
      const lead = group && leadOf(group, settings?.mainVenue ?? "hyperliquid");
      if (lookingUp !== coin || !answer || !lead) return;
      lastSeen.set(coin, lead);
      pill.dataset.theme = settings?.theme ?? "monokai";
      pill.replaceChildren();
      const b = document.createElement("b");
      b.textContent = coin;
      const v = document.createElement("span");
      v.className = `mono ${lead.change > 0 ? "up" : lead.change < 0 ? "dn" : "dim"}`;
      v.textContent = price(lead.price);
      pill.append(...brandMark(), answer.labels.lookup, b, v);
      if (!host.isConnected) document.documentElement.append(host);
      host.style.transform = "none";
      pill.hidden = false;
      pill.dataset.tone = toneOf(pill);
      pill.style.left = `${Math.max(8, rect.left + rect.width / 2 - pill.offsetWidth / 2)}px`;
      pill.style.top = `${Math.max(8, rect.top - pill.offsetHeight - 8)}px`;
      pill.onclick = (ev) => {
        if (!ev.isTrusted) return;
        pill.hidden = true;
        void show(coin, () => rect);
      };
    });
  }, 0);
});

// --- start -----------------------------------------------------------------------

async function start() {
  document.documentElement.setAttribute(OWNER, INSTANCE);
  settings = await load("settings");
  mark(document.body);
  venueLogos = (await ask<Partial<Record<VenueId, string>>>({ type: "card:venue-logos" })) ?? {};
  let pending: Node[] = [];
  let queued = false;
  new MutationObserver((records) => {
    for (const r of records) for (const n of r.addedNodes) pending.push(n);
    if (queued) return;
    queued = true;
    setTimeout(() => {
      queued = false;
      const nodes = pending;
      pending = [];
      for (const n of nodes) if (n.isConnected && n !== host) mark(n);
    }, 250);
  }).observe(document.body, { childList: true, subtree: true });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.settings) {
      void load("settings").then((s) => {
        settings = s;
      });
    }
  });
}

void start();
