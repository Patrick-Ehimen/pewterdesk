import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PAGES } from "./pages";
import {
  clearOf,
  finishTour,
  holeAround,
  nextPage,
  placeCard,
  queueTour,
  tourPending,
  tourSteps,
} from "./tour";

const view = { width: 1440, height: 900 };
const card = { width: 360, height: 200 };

describe("whether the tour is owed", () => {
  beforeEach(() => {
    const kept = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => kept.get(k) ?? null,
      setItem: (k: string, v: string) => void kept.set(k, v),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("isn't, to someone who was here before it existed", () => {
    expect(tourPending()).toBe(false);
  });

  it("is after setup, until it's finished or skipped, and not again", () => {
    queueTour();
    expect(tourPending()).toBe(true);
    finishTour();
    expect(tourPending()).toBe(false);
    queueTour();
    expect(tourPending()).toBe(false);
  });
});

describe("the steps", () => {
  it("go through every page but Portfolio and Venues on the desktop", () => {
    const shown = new Set(tourSteps(false).map((s) => s.page));
    expect(PAGES.filter((p) => !shown.has(p))).toEqual(["portfolio", "venues"]);
  });

  it("leave out on the web what only the desktop app has, and say what the web can do", () => {
    const web = tourSteps(true);
    const pages = new Set(web.map((s) => s.page));
    for (const page of ["ai", "traders", "ideas"] as const) expect(pages.has(page)).toBe(false);
    for (const page of ["maps", "news", "plan", "rules", "backtest"] as const)
      expect(pages.has(page)).toBe(true);
    for (const id of ["connect", "planToday", "rules", "backtest"])
      expect(web.find((s) => s.id === id)?.body).toBe(`tour.${id}.webBody`);
    expect(tourSteps(false).some((s) => s.body.endsWith("webBody"))).toBe(false);
  });

  it("keep a page's steps together, so they can be skipped together", () => {
    for (const steps of [tourSteps(false), tourSteps(true)]) {
      const turns = steps.filter((s, i) => s.page !== steps[i - 1]?.page).map((s) => s.page);
      expect(new Set(turns).size).toBe(turns.length);
      expect(new Set(steps.map((s) => s.id)).size).toBe(steps.length);
      const maps = steps.findIndex((s) => s.page === "maps");
      expect(steps[nextPage(steps, maps) ?? -1]?.page).toBe("news");
      expect(nextPage(steps, steps.length - 1)).toBeUndefined();
    }
  });

  it("end in Settings, where the tour can be taken again", () => {
    expect(tourSteps(false).at(-1)?.page).toBe("settings");
    expect(tourSteps(true).at(-1)?.page).toBe("settings");
  });
});

describe("where the card goes", () => {
  it("the middle, with nothing to point at", () => {
    expect(placeCard(undefined, card, view)).toEqual({ left: 540, top: 350 });
  });

  it("under a header button, kept inside the window", () => {
    const at = placeCard({ left: 1300, top: 8, width: 120, height: 36 }, card, view);
    expect(at).toEqual({ left: 1440 - 360 - 12, top: 58 });
  });

  it("beside a tall panel, on the side with room", () => {
    const tall = { top: 100, width: 300, height: 780 };
    expect(placeCard({ ...tall, left: 10 }, card, view).left).toBe(324);
    expect(placeCard({ ...tall, left: 1130 }, card, view).left).toBe(756);
  });

  it("above a wide panel at the foot", () => {
    const at = placeCard({ left: 8, top: 500, width: 1400, height: 390 }, card, view);
    expect(at.top).toBe(286);
  });

  it("inside one that fills the window, and never off a small one", () => {
    const full = placeCard({ left: 2, top: 2, width: 1436, height: 896 }, card, view);
    expect(full.left + card.width).toBeLessThan(view.width);
    expect(full.top + card.height).toBeLessThan(view.height);
    expect(placeCard(undefined, card, { width: 300, height: 150 })).toEqual({ left: 12, top: 12 });
  });

  it("out from under the toasts", () => {
    const at = { left: 1060, top: 680 };
    const toast = { left: 1044, top: 760, width: 380, height: 100 };
    expect(clearOf(at, card, undefined)).toEqual(at);
    expect(clearOf({ left: 100, top: 680 }, card, toast)).toEqual({ left: 100, top: 680 });
    expect(clearOf(at, card, toast)).toEqual({ left: 1060, top: 546 });
    // Too many of them to go above: beside them.
    expect(clearOf(at, card, { ...toast, top: 100, height: 760 })).toEqual({ left: 670, top: 680 });
  });

  it("lights only what's inside the window", () => {
    expect(holeAround({ left: -50, top: 800, width: 200, height: 400 }, view)).toEqual({
      left: 2,
      top: 796,
      width: 152,
      height: 102,
    });
    expect(holeAround({ left: 0, top: 2000, width: 200, height: 400 }, view)).toBeUndefined();
  });
});
