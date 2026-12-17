import type { MessageKey } from "@pewterdesk/ui";
import type { Page } from "./pages";

// The walkthrough: what it shows, in order, whether it's still owed to this
// trader, and where its card goes. It only points at things: it places
// nothing and changes no setting (App puts back the map it found on screen).

const KEY = "pd.tour";

/**
 * Owes the walkthrough to a new trader: called once their first-run setup is
 * done (on the web, which has none, on the first visit). Not to one who has
 * had it, so running setup again doesn't bring it back.
 */
export function queueTour() {
  try {
    if (localStorage.getItem(KEY) === null) localStorage.setItem(KEY, "pending");
  } catch {
    // Storage unavailable: no walkthrough on its own; Settings still has it.
  }
}

/** Whether the walkthrough is owed: it stays so until finished or skipped. */
export function tourPending(): boolean {
  try {
    return localStorage.getItem(KEY) === "pending";
  } catch {
    return false;
  }
}

export function finishTour() {
  try {
    localStorage.setItem(KEY, "done");
  } catch {
    // Storage unavailable: nothing was owed either.
  }
}

export interface TourStep {
  id: string;
  title: MessageKey;
  body: MessageKey;
  /** The page it's on: a page's steps come together, and can be skipped together. */
  page: Page;
  /**
   * What it points at, as CSS selectors: the first one on screen. With none
   * there (a layout without that panel), the card shows in the middle.
   */
  target: readonly string[];
  /** On Maps: the view to show (`VIEWS` in MapsPage.tsx). */
  map?: string;
  /** On Plan & journal: the tab to show. */
  plan?: "today" | "plan" | "journal" | "review";
}

/** A step as listed: what the web says instead, or that it leaves it out. */
interface Listed extends TourStep {
  webBody?: MessageKey;
  /** Nothing to see there without the desktop app. */
  desktopOnly?: true;
}

const panel = (kind: string) => `.ws-panel[data-kind="${kind}"] .ws-panel-frame`;

const at = (
  page: Page,
  id: string,
  title: MessageKey,
  body: MessageKey,
  target: readonly string[],
  more: Partial<Listed> = {},
): Listed => ({ id, page, title, body, target, ...more });

/** In order: the trading screen, then each page in the page menu. */
const STEPS: readonly Listed[] = [
  at("trade", "welcome", "tour.welcome.title", "tour.welcome.body", []),
  at("trade", "pages", "tour.pages.title", "tour.pages.body", [".app-tabs"]),
  at("trade", "venues", "tour.venues.title", "tour.venues.body", [".venue-switch"]),
  at("trade", "market", "tour.market.title", "tour.market.body", [".app-market-pill"]),
  at("trade", "chart", "tour.chart.title", "tour.chart.body", [panel("markets")]),
  at("trade", "book", "tour.book.title", "tour.book.body", [panel("orderBook")]),
  at("trade", "ticket", "tour.ticket.title", "tour.ticket.body", [panel("trade")]),
  // The switch shows only on a venue that has paper trading.
  at("trade", "paper", "tour.paper.title", "tour.paper.body", [".paper-switch", ".venue-switch"], {
    webBody: "tour.paper.webBody",
  }),
  at("trade", "positions", "tour.positions.title", "tour.positions.body", [panel("positions")]),
  at(
    "trade",
    "connect",
    "tour.connect.title",
    "tour.connect.body",
    [".app-connect", ".app-wallet-chip"],
    { webBody: "tour.connect.webBody" },
  ),
  at("trade", "tools", "tour.tools.title", "tour.tools.body", [".app-actions"]),

  at("charts", "charts", "tour.charts.title", "tour.charts.body", [".mc-bar"]),
  at("screener", "screener", "tour.screener.title", "tour.screener.body", [".screener-body"]),

  at("maps", "maps", "tour.maps.title", "tour.maps.body", [".maps-head"], { map: "rsi" }),
  at("maps", "mapRsi", "tour.mapRsi.title", "tour.mapRsi.body", [".maps-body"], { map: "rsi" }),
  at("maps", "mapScanner", "tour.mapScanner.title", "tour.mapScanner.body", [".maps-body"], {
    map: "scanner",
  }),
  at("maps", "mapFunding", "tour.mapFunding.title", "tour.mapFunding.body", [".maps-body"], {
    map: "funding",
  }),
  at("maps", "mapLiq", "tour.mapLiq.title", "tour.mapLiq.body", [".maps-body"], { map: "liqmap" }),

  at("news", "news", "tour.news.title", "tour.news.body", [".news-main"], {
    webBody: "tour.news.webBody",
  }),
  at("news", "newsCalendar", "tour.newsCalendar.title", "tour.newsCalendar.body", [".news-views"]),

  at("ai", "ai", "tour.ai.title", "tour.ai.body", [".ai-main"], { desktopOnly: true }),
  at("traders", "traders", "tour.traders.title", "tour.traders.body", [".tr-board-page"], {
    desktopOnly: true,
  }),
  at("ideas", "ideas", "tour.ideas.title", "tour.ideas.body", [".ideas-bar"], {
    desktopOnly: true,
  }),

  at("plan", "planToday", "tour.planToday.title", "tour.planToday.body", ['[data-tab="today"]'], {
    plan: "today",
    webBody: "tour.planToday.webBody",
  }),
  at("plan", "planPlan", "tour.planPlan.title", "tour.planPlan.body", ['[data-tab="plan"]'], {
    plan: "plan",
  }),
  at(
    "plan",
    "planJournal",
    "tour.planJournal.title",
    "tour.planJournal.body",
    ['[data-tab="journal"]'],
    { plan: "journal" },
  ),
  at(
    "plan",
    "planReview",
    "tour.planReview.title",
    "tour.planReview.body",
    ['[data-tab="review"]'],
    { plan: "review" },
  ),

  at("rules", "rules", "tour.rules.title", "tour.rules.body", [".rules-page"], {
    webBody: "tour.rules.webBody",
  }),
  at("rules", "rulesHold", "tour.rulesHold.title", "tour.rulesHold.body", [".rules-page"]),

  at("backtest", "backtest", "tour.backtest.title", "tour.backtest.body", [".lab-body"], {
    webBody: "tour.backtest.webBody",
  }),
  at("backtest", "backtestTabs", "tour.backtestTabs.title", "tour.backtestTabs.body", [
    ".lab-tabs",
  ]),

  at("settings", "settings", "tour.settings.title", "tour.settings.body", [".settings-tour"]),
];

/** The steps for this app, the web terminal or the desktop. */
export function tourSteps(web: boolean): TourStep[] {
  return STEPS.filter((s) => !(web && s.desktopOnly)).map(
    ({ webBody, desktopOnly: _, ...step }) => ({
      ...step,
      body: web && webBody ? webBody : step.body,
    }),
  );
}

/** The next page's first step, for leaving the rest of this one's; none on the last page. */
export function nextPage(steps: readonly TourStep[], index: number): number | undefined {
  const page = steps[index]?.page;
  const to = steps.findIndex((s, i) => i > index && s.page !== page);
  return to < 0 ? undefined : to;
}

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}
type Size = Pick<Box, "width" | "height">;

/** Between the card and what it points at, and around the window's edge. */
const GAP = 14;
const EDGE = 12;

const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(n, max));

/**
 * Where the card goes: below what it points at, or beside or above it,
 * wherever it fits whole; inside its lower corner when that fills the window;
 * the middle of the window when there's nothing to point at.
 */
export function placeCard(
  hole: Box | undefined,
  card: Size,
  view: Size,
): Pick<Box, "left" | "top"> {
  const maxLeft = Math.max(EDGE, view.width - card.width - EDGE);
  const maxTop = Math.max(EDGE, view.height - card.height - EDGE);
  if (!hole) {
    return {
      left: clamp((view.width - card.width) / 2, EDGE, maxLeft),
      top: clamp((view.height - card.height) / 2, EDGE, maxTop),
    };
  }
  const right = hole.left + hole.width;
  const bottom = hole.top + hole.height;
  const midLeft = clamp(hole.left + (hole.width - card.width) / 2, EDGE, maxLeft);
  const midTop = clamp(hole.top + (hole.height - card.height) / 2, EDGE, maxTop);
  if (bottom + GAP <= maxTop) return { left: midLeft, top: bottom + GAP };
  if (right + GAP <= maxLeft) return { left: right + GAP, top: midTop };
  if (hole.left - GAP - card.width >= EDGE)
    return { left: hole.left - GAP - card.width, top: midTop };
  if (hole.top - GAP - card.height >= EDGE)
    return { left: midLeft, top: hole.top - GAP - card.height };
  return {
    left: clamp(right - card.width - GAP, EDGE, maxLeft),
    top: clamp(bottom - card.height - GAP, EDGE, maxTop),
  };
}

/** The card moved off what would cover it (the toasts): above it, or else to its left. */
export function clearOf(
  at: Pick<Box, "left" | "top">,
  card: Size,
  cover: Box | undefined,
): Pick<Box, "left" | "top"> {
  if (
    !cover ||
    at.left >= cover.left + cover.width ||
    at.left + card.width <= cover.left ||
    at.top >= cover.top + cover.height ||
    at.top + card.height <= cover.top
  ) {
    return at;
  }
  const above = cover.top - GAP - card.height;
  if (above >= EDGE) return { left: at.left, top: above };
  const beside = cover.left - GAP - card.width;
  return beside >= EDGE ? { left: beside, top: at.top } : at;
}

/** The light around a target: a little larger than it, kept inside the window. */
export function holeAround(target: Box, view: Size, pad = 4): Box | undefined {
  const left = clamp(target.left - pad, 2, view.width - 2);
  const top = clamp(target.top - pad, 2, view.height - 2);
  const right = clamp(target.left + target.width + pad, 2, view.width - 2);
  const bottom = clamp(target.top + target.height + pad, 2, view.height - 2);
  return right > left && bottom > top
    ? { left, top, width: right - left, height: bottom - top }
    : undefined;
}
