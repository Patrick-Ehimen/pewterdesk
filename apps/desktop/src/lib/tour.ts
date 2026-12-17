import type { MessageKey } from "@pewterdesk/ui";
import type { Page } from "./pages";

// The walkthrough: what it shows, in order, whether it's still owed to this
// trader, and where its card goes. It only points at things: it places
// nothing and changes no setting.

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
  /** The page it's on. */
  page: Page;
  /**
   * What it points at, as CSS selectors: the first one on screen. With none
   * there (a layout without that panel), the card shows in the middle.
   */
  target: readonly string[];
}

const panel = (kind: string) => `.ws-panel[data-kind="${kind}"] .ws-panel-frame`;

/** The steps, in order: the trading screen first, then a few of the pages. */
export function tourSteps(web: boolean): TourStep[] {
  const steps: TourStep[] = [
    {
      id: "welcome",
      title: "tour.welcome.title",
      body: "tour.welcome.body",
      page: "trade",
      target: [],
    },
    {
      id: "pages",
      title: "tour.pages.title",
      body: "tour.pages.body",
      page: "trade",
      target: [".app-tabs"],
    },
    {
      id: "venues",
      title: "tour.venues.title",
      body: "tour.venues.body",
      page: "trade",
      target: [".venue-switch"],
    },
    {
      id: "market",
      title: "tour.market.title",
      body: "tour.market.body",
      page: "trade",
      target: [".app-market-pill"],
    },
    {
      id: "chart",
      title: "tour.chart.title",
      body: "tour.chart.body",
      page: "trade",
      target: [panel("markets")],
    },
    {
      id: "book",
      title: "tour.book.title",
      body: "tour.book.body",
      page: "trade",
      target: [panel("orderBook")],
    },
    {
      id: "ticket",
      title: "tour.ticket.title",
      body: "tour.ticket.body",
      page: "trade",
      target: [panel("trade")],
    },
    {
      id: "paper",
      title: "tour.paper.title",
      body: web ? "tour.paper.webBody" : "tour.paper.body",
      page: "trade",
      // The switch shows only on a venue that has paper trading.
      target: [".paper-switch", ".venue-switch"],
    },
    {
      id: "positions",
      title: "tour.positions.title",
      body: "tour.positions.body",
      page: "trade",
      target: [panel("positions")],
    },
    {
      id: "connect",
      title: "tour.connect.title",
      body: web ? "tour.connect.webBody" : "tour.connect.body",
      page: "trade",
      target: [".app-connect", ".app-wallet-chip"],
    },
    {
      id: "tools",
      title: "tour.tools.title",
      body: "tour.tools.body",
      page: "trade",
      target: [".app-actions"],
    },
    {
      id: "screener",
      title: "tour.screener.title",
      body: "tour.screener.body",
      page: "screener",
      target: [".screener-body"],
    },
    {
      id: "plan",
      title: "tour.plan.title",
      body: "tour.plan.body",
      page: "plan",
      target: [],
    },
    {
      id: "settings",
      title: "tour.settings.title",
      body: "tour.settings.body",
      page: "settings",
      target: [".settings-tour"],
    },
  ];
  // The web terminal has no PewterDesk Cloud to sign in to.
  return steps.filter((s) => !(web && s.id === "plan"));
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
