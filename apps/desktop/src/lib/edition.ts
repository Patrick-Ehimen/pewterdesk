import type { Page } from "./pages";
import type { PanelKind } from "./panels";

/**
 * Which build this is, fixed when it's built (`VITE_PEWTERDESK_EDITION`,
 * `make dev-lite` / `make bundle-lite`): the full app, or the lite one shared
 * with others. Lite shows every page, panel and Maps view, but the locked
 * ones carry a lock and don't open. Fixed at build time on purpose: a
 * setting kept on the machine could be turned back on by whoever has it.
 */
export type Edition = "full" | "lite";

export const EDITION: Edition =
  import.meta.env.VITE_PEWTERDESK_EDITION === "lite" ? "lite" : "full";

const lite = EDITION === "lite";

/** The pages lite shows locked: Backtest & Bots, PewterDesk AI, Plan & journal, Ideas. */
const LOCKED_PAGES: ReadonlySet<Page> = new Set<Page>(["backtest", "ai", "plan", "ideas"]);

/** The panels lite shows locked in the layout editor: the algo orders and Ideas. */
const LOCKED_PANELS: ReadonlySet<PanelKind> = new Set<PanelKind>(["algos", "ideas"]);

/** The Maps views lite opens; every other view shows locked. */
const OPEN_MAP_VIEWS: ReadonlySet<string> = new Set([
  "rsi",
  "perf",
  "heatmap",
  "funding",
  "liquidations",
]);

export const pageLocked = (page: Page): boolean => lite && LOCKED_PAGES.has(page);

export const panelLocked = (kind: PanelKind): boolean => lite && LOCKED_PANELS.has(kind);

export const mapViewLocked = (view: string): boolean => lite && !OPEN_MAP_VIEWS.has(view);
