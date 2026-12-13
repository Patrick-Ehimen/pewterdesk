import { type MessageKey, t } from "@pewterdesk/ui";

/** Every kind of panel the workspace can hold. Each goes in a layout once (`addPanel`). */
export type PanelKind =
  | "markets"
  | "orderBook"
  | "trade"
  | "account"
  | "positions"
  | "cli"
  | "calendar"
  | "wire"
  | "algos"
  | "multi"
  | "ideas"
  | "paper"
  | "ladder"
  | "mergedBook"
  | "macro";

export interface PanelSpec {
  titleKey: MessageKey;
  /** Size when dropped from the palette, in grid units. */
  w: number;
  h: number;
  minW: number;
  minH: number;
}

export const PANELS: Record<PanelKind, PanelSpec> = {
  markets: { titleKey: "panel.markets", w: 12, h: 12, minW: 6, minH: 5 },
  orderBook: { titleKey: "panel.orderBook", w: 5, h: 16, minW: 4, minH: 8 },
  trade: { titleKey: "panel.trade", w: 5, h: 16, minW: 4, minH: 10 },
  account: { titleKey: "panel.account", w: 5, h: 10, minW: 4, minH: 4 },
  positions: { titleKey: "panel.positions", w: 16, h: 8, minW: 8, minH: 4 },
  // In no built-in layout: added from the palette when wanted.
  cli: { titleKey: "panel.cli", w: 10, h: 8, minW: 6, minH: 4 },
  calendar: { titleKey: "panel.calendar", w: 8, h: 12, minW: 5, minH: 5 },
  wire: { titleKey: "panel.wire", w: 7, h: 14, minW: 5, minH: 6 },
  algos: { titleKey: "panel.algos", w: 9, h: 12, minW: 6, minH: 6 },
  multi: { titleKey: "panel.multi", w: 14, h: 12, minW: 9, minH: 8 },
  ideas: { titleKey: "panel.ideas", w: 6, h: 14, minW: 4, minH: 6 },
  // Added when paper mode is first turned on (or from the palette).
  paper: { titleKey: "panel.paper", w: 9, h: 16, minW: 6, minH: 8 },
  // Order flow, from the palette: the price ladder and the venues' books as one.
  ladder: { titleKey: "panel.ladder", w: 7, h: 20, minW: 6, minH: 10 },
  mergedBook: { titleKey: "panel.mergedBook", w: 7, h: 18, minW: 5, minH: 10 },
  macro: { titleKey: "panel.macro", w: 7, h: 16, minW: 5, minH: 8 },
};

/** A panel's title in the interface language. */
export const panelTitle = (kind: PanelKind) => t(PANELS[kind].titleKey);

export const PANEL_KINDS = Object.keys(PANELS) as PanelKind[];

/**
 * Kinds that became a view of another: the Balances panel is the Account
 * panel's all-venues view now (its panels open on it, `lib/accountView`).
 */
const FORMER: Readonly<Record<string, PanelKind>> = { balances: "account" };

/** Panel ids are `<kind>:<suffix>`, so the kind survives a save and reload. */
export function panelKindOf(id: string): PanelKind | undefined {
  const kind = id.slice(0, id.indexOf(":"));
  return kind in PANELS ? (kind as PanelKind) : FORMER[kind];
}

export function newPanelId(kind: PanelKind): string {
  return `${kind}:${crypto.randomUUID().slice(0, 8)}`;
}
