// The hover card's views (design/extension 04): the full card with its Chart,
// Venues and Stats tabs, the compact line, the ambiguous and unlisted cards,
// and the loading state. Everything is built from elements and text nodes,
// never markup: what the venues say is text here. Buttons act only on a
// trusted click (`isTrusted`), so the page can't press them.

import type { VenueId } from "@pewterdesk/core";
import { assets, groupKey, inRange } from "../lib/cardStats";
import { apr, pct, price, usd } from "../lib/format";
import type { Quote } from "../lib/quotes";
import { VENUE_NAMES } from "../lib/settings";
import type { CardAnswer, CardChart, CardLabel, CardLabels, CardStats } from "./cardTypes";
import { brandMark } from "./mark";

export type Tab = "chart" | "venues" | "stats";

/** What the card needs from the script that shows it. */
export interface CardHost {
  /** The trader's main venue, shown first where it lists the coin. */
  mainVenue: VenueId;
  compact: boolean;
  logo?: string;
  venueLogos: Partial<Record<VenueId, string>>;
  chart?: CardChart | "failed";
  stats?: CardStats;
  tab: Tab;
  expanded: boolean;
  hint?: boolean;
  setTab: (tab: Tab) => void;
  expand: () => void;
  star: () => void;
  openChart: (lead: Quote) => void;
  /** "Open in PewterDesk" on the lead market; left out when Options turned it off. */
  openApp?: (lead: Quote) => void;
  pick: (choice: VenueId | "ignore") => void;
  hide: () => void;
  lookFor: (coin: string) => void;
}

const SVG = "http://www.w3.org/2000/svg";

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

function fill(labels: CardLabels, key: CardLabel, vars: Record<string, string | number> = {}) {
  return labels[key].replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? ""));
}

const signed = (v: number | undefined) => (v === undefined ? "" : v > 0 ? "up" : v < 0 ? "dn" : "");

/** A button that acts only on a person's click. */
function button(cls: string, text: string, act: () => void, icon?: string) {
  const b = el("button", cls);
  b.type = "button";
  if (icon) b.append(svgIcon(icon));
  b.append(text);
  b.addEventListener("click", (e) => {
    if (!e.isTrusted) return;
    e.preventDefault();
    e.stopPropagation();
    act();
  });
  return b;
}

const ICONS: Record<string, string> = {
  star: "M8 1.8l1.9 3.9 4.3.6-3.1 3 .7 4.3L8 11.6l-3.8 2 .7-4.3-3.1-3 4.3-.6z",
  panel: "M2.5 3.5h11v9h-11zM10 3.5v9",
  app: "M9 2.5h4.5V7M13.5 2.5L8 8M11.5 9.5v4h-9v-9h4",
};

function svgIcon(name: string) {
  const s = document.createElementNS(SVG, "svg");
  s.setAttribute("viewBox", "0 0 16 16");
  const p = document.createElementNS(SVG, "path");
  p.setAttribute("d", ICONS[name] ?? "");
  s.append(p);
  return s;
}

function brand() {
  const b = el("span", "brand");
  b.append(...brandMark(), "pewterdesk");
  return b;
}

function coinBadge(coin: string, logo?: string) {
  const c = el("div", logo ? "coin logo" : "coin");
  if (logo) {
    const img = el("img");
    img.alt = "";
    img.src = logo;
    // A site whose CSP refuses `data:` images keeps the letters.
    img.addEventListener("error", () => {
      img.remove();
      c.className = "coin";
      c.textContent = coin.slice(0, 4);
    });
    c.append(img);
  } else c.textContent = coin.slice(0, 4);
  return c;
}

function venueLogo(host: CardHost, venue: VenueId) {
  const src = host.venueLogos[venue];
  if (!src) return undefined;
  const img = el("img", "vl");
  img.alt = "";
  img.src = src;
  img.addEventListener("error", () => img.remove());
  return img;
}

/** The quote the card leads with: the main venue's, else the busiest. */
export function leadOf(group: readonly Quote[], mainVenue: VenueId): Quote | undefined {
  return group.find((q) => q.venue === mainVenue) ?? group[0];
}

/** The quotes the card is about: the one asset, the picked one, or undefined when a pick is wanted. */
export function groupFor(answer: CardAnswer): Quote[] | undefined {
  const groups = assets(answer.quotes);
  if (groups.length <= 1) return groups[0];
  if (answer.pick && answer.pick !== "ignore") {
    return groups.find((g) => g.some((q) => q.venue === answer.pick));
  }
  return undefined;
}

// --- the views -----------------------------------------------------------------

export function renderCard(card: HTMLElement, answer: CardAnswer, host: CardHost) {
  card.replaceChildren();
  card.classList.remove("is-compact");
  const L = answer.labels;
  const tag = `$${answer.coin}`;

  if (answer.quotes.length === 0) {
    unlisted(card, answer, host, tag);
    return;
  }
  const group = groupFor(answer);
  if (!group) {
    ambiguous(card, answer, host, tag);
    return;
  }
  const lead = leadOf(group, host.mainVenue) as Quote;

  if (host.compact && !host.expanded) {
    card.classList.add("is-compact");
    const line = button("compact", "", host.expand);
    line.title = L.expand;
    line.append(
      coinBadge(answer.coin, host.logo),
      el("b", undefined, answer.coin),
      el("span", "sp"),
    );
    line.append(
      el("span", "mono", price(lead.price)),
      el("span", `mono ${signed(lead.change)}`, pct(lead.change)),
    );
    card.append(line);
    return;
  }

  card.append(header(answer, host, lead, group));
  const tabs = el("div", "tabs");
  for (const [id, key] of [
    ["chart", "tabChart"],
    ["venues", "tabVenues"],
    ["stats", "tabStats"],
  ] as const) {
    tabs.append(button(host.tab === id ? "on" : "", L[key], () => host.setTab(id)));
  }
  card.append(tabs);

  const body = el("div", "body");
  if (host.tab === "chart") chartTab(body, L, lead, host);
  else if (host.tab === "venues") venuesTab(body, L, lead, group, host, answer.slow ?? []);
  else statsTab(body, L, lead, host.stats);
  card.append(body);

  if (host.hint) card.append(el("div", "hint", L.panelHint));
  const foot = el("div", "foot");
  foot.append(
    button(
      answer.starred ? "btn on" : "btn",
      answer.starred ? L.starred : L.star,
      host.star,
      "star",
    ),
    button("btn", L.chart, () => host.openChart(lead), "panel"),
  );
  const openApp = host.openApp;
  if (openApp) {
    const app = button("btn icon", "", () => openApp(lead), "app");
    app.title = L.openApp;
    app.setAttribute("aria-label", L.openApp);
    foot.append(app);
  }
  foot.append(brand());
  card.append(foot);
}

function header(answer: CardAnswer, host: CardHost, lead: Quote, group: Quote[]) {
  const L = answer.labels;
  const h = el("div", "hc-h");
  h.append(coinBadge(answer.coin, host.logo));
  const t = el("div", "t");
  const nm = el("div", "nm");
  nm.append(el("b", undefined, answer.coin), el("span", "tag", L.perp));
  const sub = el("div", "sub");
  if (host.tab === "venues" && group.length > 1) {
    sub.append(fill(L, "sameCoin", { count: group.length }));
  } else {
    const logo = venueLogo(host, lead.venue);
    if (logo) sub.append(logo);
    sub.append(fill(L, "day", { venue: VENUE_NAMES[lead.venue] }));
  }
  t.append(nm, sub);
  const p = el("div", "p mono");
  p.append(el("b", undefined, price(lead.price)));
  const abs = lead.price - lead.price / (1 + lead.change);
  const move = Number.isFinite(abs)
    ? `${abs >= 0 ? "+" : "−"}${price(Math.abs(abs))} (${pct(lead.change)})`
    : "";
  p.append(el("span", signed(lead.change), move));
  h.append(t, p);
  return h;
}

/** The hourly rate of a quote's funding, so venues with 1h and 8h intervals compare. */
const hourly = (q: Quote) => q.funding * (3600 / (q.fundingIntervalSecs || 3600));

function tile(label: string, value: string, cls = "") {
  const d = el("div", "tile");
  d.append(el("span", undefined, label), el("b", `mono ${cls}`, value));
  return d;
}

function chartTab(body: HTMLElement, L: CardLabels, lead: Quote, host: CardHost) {
  const chart = host.chart;
  if (chart === undefined) {
    body.append(el("span", "sk chart"));
  } else if (chart === "failed" || chart.closes.length < 2) {
    body.append(el("p", "note", fill(L, "noChart", { venue: VENUE_NAMES[lead.venue] })));
  } else {
    body.append(area(chart.closes));
    const range = el("div", "range mono");
    range.append(
      fill(L, "low", { price: price(chart.low) }),
      el("span", undefined, L.range),
      fill(L, "high", { price: price(chart.high) }),
    );
    const bar = el("div", "bar");
    const mark = el("i");
    mark.style.left = `${(inRange(lead.price, chart.low, chart.high) * 100).toFixed(1)}%`;
    bar.append(mark);
    body.append(range, bar);
  }
  const tiles = el("div", "tiles");
  const f = hourly(lead);
  tiles.append(
    tile(L.funding1h, pct(f, 4), signed(f)),
    tile(L.oi, lead.oi > 0 ? usd(lead.oi) : "—"),
    tile(L.vol, usd(lead.volume)),
  );
  body.append(tiles);
}

/** The day's line as an area, green when it ends higher, red lower. */
function area(closes: readonly number[]) {
  const w = 306;
  const h = 96;
  const lo = Math.min(...closes);
  const hi = Math.max(...closes);
  const span = hi - lo || 1;
  const pts = closes.map((c, i) => [
    (i / (closes.length - 1)) * w,
    4 + (1 - (c - lo) / span) * (h - 8),
  ]);
  const line = pts
    .map(([x, y], i) => `${i ? "L" : "M"}${x?.toFixed(1)} ${y?.toFixed(1)}`)
    .join(" ");
  const up = (closes.at(-1) ?? 0) >= (closes[0] ?? 0);
  const color = up ? "var(--pd-buy)" : "var(--pd-sell)";
  const s = document.createElementNS(SVG, "svg");
  s.setAttribute("class", "chart");
  s.setAttribute("viewBox", `0 0 ${w} ${h}`);
  s.setAttribute("preserveAspectRatio", "none");
  const grad = document.createElementNS(SVG, "linearGradient");
  grad.setAttribute("id", "pd-fill");
  grad.setAttribute("x1", "0");
  grad.setAttribute("x2", "0");
  grad.setAttribute("y1", "0");
  grad.setAttribute("y2", "1");
  for (const [offset, opacity] of [
    ["0", "0.28"],
    ["1", "0"],
  ]) {
    const stop = document.createElementNS(SVG, "stop");
    stop.setAttribute("offset", offset as string);
    stop.setAttribute("stop-color", color);
    stop.setAttribute("stop-opacity", opacity as string);
    grad.append(stop);
  }
  const defs = document.createElementNS(SVG, "defs");
  defs.append(grad);
  const fillPath = document.createElementNS(SVG, "path");
  fillPath.setAttribute("d", `${line} L${w} ${h} L0 ${h} Z`);
  fillPath.setAttribute("fill", "url(#pd-fill)");
  const stroke = document.createElementNS(SVG, "path");
  stroke.setAttribute("d", line);
  stroke.setAttribute("fill", "none");
  stroke.setAttribute("stroke", color);
  stroke.setAttribute("stroke-width", "1.5");
  stroke.setAttribute("vector-effect", "non-scaling-stroke");
  s.append(defs, fillPath, stroke);
  return s;
}

function venuesTab(
  body: HTMLElement,
  L: CardLabels,
  lead: Quote,
  group: Quote[],
  host: CardHost,
  slow: readonly VenueId[],
) {
  const table = el("table", "vt mono");
  const head = el("tr");
  for (const h of [L.venue, L.price, L.funding, L.apr]) head.append(el("th", undefined, h));
  table.append(head);
  const rows = [lead, ...group.filter((q) => q !== lead)];
  for (const q of rows) {
    const tr = el("tr", q === lead ? "lead" : undefined);
    const name = el("td");
    const logo = venueLogo(host, q.venue);
    if (logo) name.append(logo);
    name.append(VENUE_NAMES[q.venue]);
    const yearly = apr(q.funding, q.fundingIntervalSecs);
    tr.append(
      name,
      el("td", undefined, price(q.price)),
      el("td", signed(q.funding), pct(q.funding, 4)),
      el("td", signed(yearly), pct(yearly, 1)),
    );
    table.append(tr);
  }
  // A turned-on venue that hasn't answered says so, rather than going missing.
  for (const venue of slow) {
    const tr = el("tr", "quiet");
    const name = el("td");
    const logo = venueLogo(host, venue);
    if (logo) name.append(logo);
    name.append(VENUE_NAMES[venue]);
    const note = el("td", undefined, L.noAnswer);
    note.colSpan = 3;
    tr.append(name, note);
    table.append(tr);
  }
  body.append(table);
  const prices = group.map((q) => q.price);
  const spread = Math.max(...prices) / Math.min(...prices) - 1;
  body.append(el("p", "note", fill(L, "venuesNote", { spread: pct(spread) })));
}

function statsTab(body: HTMLElement, L: CardLabels, lead: Quote, stats: CardStats | undefined) {
  const rows = el("div", "rows");
  const row = (label: string, value: Node | string) => {
    const r = el("div", "row");
    r.append(el("span", undefined, label));
    const v = el("span", "mono");
    v.append(value);
    r.append(v);
    rows.append(r);
  };
  if (!stats) {
    for (const label of [L.changes, L.rsi, L.volatility, L.longShort, L.oiChange, L.nextFunding]) {
      const r = el("div", "row");
      r.append(el("span", undefined, label), el("span", "sk line"));
      rows.append(r);
    }
    body.append(rows);
    return;
  }
  const dash = "—";
  const changes = document.createDocumentFragment();
  [stats.change1h, stats.change7d, stats.change30d].forEach((c, i) => {
    if (i) changes.append(" · ");
    changes.append(el("span", signed(c), c === undefined ? dash : pct(c, 1)));
  });
  row(L.changes, changes);
  const r = (v?: number) => (v === undefined ? dash : v.toFixed(1));
  row(L.rsi, `${r(stats.rsi1h)} · ${r(stats.rsi4h)}`);
  row(
    L.volatility,
    stats.volatility === undefined
      ? dash
      : fill(L, "perDay", { value: `${(stats.volatility * 100).toFixed(1)}%` }),
  );
  if (stats.longShort) {
    row(L.longShort, `${stats.longShort.ratio.toFixed(2)} (${VENUE_NAMES[stats.longShort.venue]})`);
  }
  if (stats.oiChange) {
    const v = el("span", signed(stats.oiChange.change), pct(stats.oiChange.change, 1));
    const f = document.createDocumentFragment();
    f.append(v);
    if (stats.oiChange.venue !== lead.venue) f.append(` (${VENUE_NAMES[stats.oiChange.venue]})`);
    row(L.oiChange, f);
  }
  if (stats.nextFundingMs !== undefined) {
    const minutes = Math.round(stats.nextFundingMs / 60_000);
    row(
      L.nextFunding,
      minutes < 60
        ? fill(L, "inMin", { minutes })
        : fill(L, "inHours", { hours: Math.floor(minutes / 60), minutes: minutes % 60 }),
    );
  }
  if (stats.leverage) row(L.leverage, `${stats.leverage}×`);
  body.append(rows);
}

/** A tag that names several assets: each one to pick, remembered for the site. */
function ambiguous(card: HTMLElement, answer: CardAnswer, host: CardHost, tag: string) {
  const L = answer.labels;
  const head = el("div", "pick-h");
  head.append(el("b", undefined, fill(L, "ambiguous", { tag })), el("span", undefined, L.pickOne));
  card.append(head);
  for (const group of assets(answer.quotes)) {
    const lead = group[0] as Quote;
    const volume = group.reduce((s, q) => s + q.volume, 0);
    const choice = button("choice", "", () => host.pick(groupKey(group) as VenueId));
    const t = el("div", "t");
    t.append(
      el("b", undefined, answer.coin),
      el(
        "div",
        "sub",
        fill(L, "onVenues", {
          venues: group.map((q) => VENUE_NAMES[q.venue]).join(", "),
          volume: usd(volume),
        }),
      ),
    );
    const p = el("div", "p mono");
    p.append(
      el("b", undefined, price(lead.price)),
      el("span", signed(lead.change), pct(lead.change)),
    );
    choice.append(coinBadge(answer.coin), t, p);
    card.append(choice);
  }
  const foot = el("div", "small-foot");
  foot.append(
    button("", fill(L, "ignoreSite", { tag }), () => host.pick("ignore")),
    brand(),
  );
  card.append(foot);
}

/** A tag no venue turned on lists: says so, offers a near miss, and a way to stop seeing it. */
function unlisted(card: HTMLElement, answer: CardAnswer, host: CardHost, tag: string) {
  const L = answer.labels;
  const answered = answer.venues.filter((v) => !answer.slow?.includes(v));
  const h = el("div", "hc-h");
  const c = el("div", "coin", "?");
  const t = el("div", "t");
  t.append(
    el("b", undefined, tag),
    el(
      "div",
      "note",
      // Only the venues that answered: a slow one may yet list it. With none
      // answered, it says so rather than "not listed".
      answered.length === 0
        ? L.unreachable
        : fill(L, "unlisted", { venues: answered.map((v) => VENUE_NAMES[v]).join(", ") }),
    ),
  );
  h.append(c, t);
  card.append(h);
  if (answer.near) {
    const near = answer.near;
    const b = button("choice", "", () => host.lookFor(near));
    const nt = el("div", "t");
    nt.append(el("b", undefined, near), el("div", "sub", fill(L, "didYouMean", { coin: near })));
    b.append(coinBadge(near), nt);
    card.append(b);
  }
  const foot = el("div", "small-foot");
  foot.style.borderTop = "1px solid var(--pd-border)";
  foot.append(button("", fill(L, "hide", { tag }), host.hide), brand());
  card.append(foot);
}

/** The card while its quotes come: the last price seen if there is one, skeletons for the rest. */
export function renderLoading(
  card: HTMLElement,
  coin: string,
  last: Quote | undefined,
  labels?: CardLabels,
) {
  card.replaceChildren();
  card.classList.remove("is-compact");
  const h = el("div", "hc-h");
  h.append(coinBadge(coin));
  const t = el("div", "t");
  const nm = el("div", "nm");
  nm.append(el("b", undefined, coin));
  if (labels) nm.append(el("span", "tag", labels.perp));
  t.append(nm);
  if (last) t.append(el("div", "sub", VENUE_NAMES[last.venue]));
  else t.append(el("span", "sk line"));
  const p = el("div", "p mono");
  if (last) p.append(el("b", undefined, price(last.price)));
  p.append(el("span", "dim", labels?.loading ?? "…"));
  h.append(t, p);
  const body = el("div", "body");
  body.append(el("span", "sk chart"));
  const tiles = el("div", "tiles");
  tiles.style.marginTop = "10px";
  for (let i = 0; i < 3; i++) {
    const d = el("div", "tile");
    d.append(el("span", "sk line"));
    tiles.append(d);
  }
  body.append(tiles);
  card.append(h, body);
}
