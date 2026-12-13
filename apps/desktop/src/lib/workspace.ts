import { newPanelId, PANELS, type PanelKind, panelKindOf } from "./panels";

/** The grid the workspace snaps to. Rows stretch to fill the window's height. */
/**
 * `rows` is how many rows fill the window; a layout may run deeper, and the
 * workspace then scrolls (Default's bottom row does).
 */
export const GRID = { cols: 24, rows: 24, margin: 8 } as const;

/** One placed panel, in grid units. `i` is the panel id (see panels.ts). */
export interface Placement {
  i: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export type Layout = Placement[];

export interface SavedLayout {
  name: string;
  layout: Layout;
}

export interface WorkspaceState {
  layout: Layout;
  /** Name of the preset or saved layout last applied. */
  active: string;
  saved: SavedLayout[];
}

function place(kind: PanelKind, x: number, y: number, w: number, h: number): Placement {
  return { i: `${kind}:${kind}`, x, y, w, h };
}

/**
 * The market stats bar: fixed in the grid (static - not draggable, resizable
 * or removable), one per layout, across the top left of Account.
 */
export const STATS_BAR_ID = "stats:bar";
/** The bar's height in grid rows; never changes. */
export const STATS_BAR_ROWS = 2;
export const isStatsBar = (id: string) => id === STATS_BAR_ID;

/** The Multi-venue layout's Account panel: it opens on every venue's accounts. */
export const ALL_VENUES_ACCOUNT = "account:all";

const bar = (w: number): Placement => ({ i: STATS_BAR_ID, x: 0, y: 0, w, h: STATS_BAR_ROWS });

/** Built-in layouts, after the design's presets. Read-only; "Save as…" copies. */
export const PRESETS: readonly SavedLayout[] = [
  {
    name: "Default",
    // The order ticket takes the right column; the account sits under it,
    // beside positions. The chart and book fill the window; the bottom row
    // runs past it, so the workspace scrolls to show all of it.
    layout: [
      bar(19),
      place("markets", 0, 2, 14, 17),
      place("orderBook", 14, 2, 5, 17),
      place("trade", 19, 0, 5, 19),
      place("positions", 0, 19, 19, 12),
      place("account", 19, 19, 5, 12),
    ],
  },
  {
    name: "Scalping",
    layout: [
      bar(18),
      place("orderBook", 0, 2, 6, 22),
      place("markets", 6, 2, 12, 12),
      place("account", 18, 0, 6, 14),
      place("positions", 6, 14, 18, 10),
    ],
  },
  {
    // After Tealstreet's developer view: a command line beside the chart,
    // and nothing else. Orders, closes and cancels are typed.
    name: "Developer",
    layout: [bar(24), place("cli", 0, 2, 9, 22), place("markets", 9, 2, 15, 22)],
  },
  {
    name: "Swing",
    layout: [
      bar(16),
      place("markets", 0, 2, 16, 10),
      place("positions", 0, 12, 16, 12),
      place("account", 16, 0, 8, 10),
      place("orderBook", 16, 10, 8, 14),
    ],
  },
  {
    // Trading the news: the live wire beside the chart, the week's
    // calendar under it, the ticket to hand. No order book.
    name: "Fundamental",
    layout: [
      bar(19),
      place("markets", 0, 2, 11, 15),
      place("wire", 11, 2, 8, 15),
      place("trade", 19, 0, 5, 17),
      place("positions", 0, 17, 11, 7),
      place("calendar", 11, 17, 8, 7),
      place("account", 19, 17, 5, 7),
    ],
  },
  {
    // Trading one coin on several venues: the chart over the multi-venue
    // ticket, every connected account down the right (the Account panel on
    // its All venues view), and the positions in a row of their own below,
    // where the workspace scrolls to them.
    name: "Multi-venue",
    layout: [
      bar(17),
      place("markets", 0, 2, 17, 11),
      place("multi", 0, 13, 17, 11),
      { i: ALL_VENUES_ACCOUNT, x: 17, y: 0, w: 7, h: 24 },
      place("positions", 0, 24, 24, 10),
    ],
  },
  {
    // Order flow, after Bookmap's and Insilico's: the chart (where the
    // Footprint type and the book heatmap draw), the price ladder beside it
    // to trade from, and every venue's book for the coin as one; the
    // positions and the account below them. The top row runs nearly to the
    // foot of the window, the tops of those two showing under it; the
    // workspace scrolls to the rest.
    name: "Order flow",
    layout: [
      bar(GRID.cols),
      place("markets", 0, 2, 11, 20),
      place("ladder", 11, 2, 6, 20),
      place("mergedBook", 17, 2, 7, 20),
      place("positions", 0, 22, 14, 10),
      place("account", 14, 22, 10, 10),
    ],
  },
  {
    // A tablet's (design/screens/111): the chart takes the screen, the
    // ticket keeps a column with the account under it, and the positions
    // sit under the chart. No order book: the chart has a depth tab. The
    // chart's full view (112) is one tap away, with buy and sell over it.
    name: "Tablet",
    // The chart runs nearly to the foot of the window, the top of the
    // positions showing below it; the workspace scrolls to the rest, as
    // panels can't be dragged or resized by touch.
    layout: [
      bar(19),
      place("markets", 0, 2, 19, 20),
      place("positions", 0, 22, 19, 10),
      place("trade", 19, 0, 5, 22),
      place("account", 19, 22, 5, 10),
    ],
  },
];

// biome-ignore lint/style/noNonNullAssertion: PRESETS is a non-empty literal
export const DEFAULT_PRESET = PRESETS[0]!;
// biome-ignore lint/style/noNonNullAssertion: it's in the list above
export const TABLET_PRESET = PRESETS.find((p) => p.name === "Tablet")!;

/** The layout a fresh workspace starts on: the Tablet one on a tablet. */
export const defaultPreset = (tablet: boolean) => (tablet ? TABLET_PRESET : DEFAULT_PRESET);

/**
 * Earlier versions of the Default preset. A stored layout that still matches
 * one exactly was never customised, so it's upgraded to the current Default
 * on load; anything the user changed is left alone.
 */
const PREVIOUS_DEFAULTS: readonly Layout[] = [
  // The first scrolling layout, with an 8-row bottom row.
  [
    bar(19),
    place("markets", 0, 2, 14, 17),
    place("orderBook", 14, 2, 5, 17),
    place("trade", 19, 0, 5, 19),
    place("positions", 0, 19, 19, 8),
    place("account", 19, 19, 5, 8),
  ],
  // The Trade layout with a short, unscrolled bottom row.
  [
    bar(19),
    place("markets", 0, 2, 14, 17),
    place("orderBook", 14, 2, 5, 17),
    place("trade", 19, 0, 5, 19),
    place("positions", 0, 19, 19, 5),
    place("account", 19, 19, 5, 5),
  ],
  // The first Trade layout, with a taller bottom row.
  [
    bar(19),
    place("markets", 0, 2, 14, 14),
    place("orderBook", 14, 2, 5, 14),
    place("trade", 19, 0, 5, 16),
    place("positions", 0, 16, 19, 8),
    place("account", 19, 16, 5, 8),
  ],
  // Before the Trade panel.
  [
    bar(19),
    place("markets", 0, 2, 14, 18),
    place("orderBook", 14, 2, 5, 18),
    place("account", 19, 0, 5, 20),
    place("positions", 0, 20, 24, 4),
  ],
  [
    bar(19),
    place("markets", 0, 2, 14, 14),
    place("orderBook", 14, 2, 5, 14),
    place("account", 19, 0, 5, 16),
    place("positions", 0, 16, 24, 8),
  ],
  [
    bar(19),
    place("markets", 0, 2, 14, 16),
    place("orderBook", 14, 2, 5, 16),
    place("account", 19, 0, 5, 18),
    place("positions", 0, 18, 24, 6),
  ],
];

const sameLayout = (a: Layout, b: Layout) => {
  const key = (l: Layout) =>
    l
      .map((p) => `${p.i}@${p.x},${p.y},${p.w},${p.h}`)
      .sort()
      .join("|");
  return key(a) === key(b);
};

/** Swaps an untouched old Default for the current one. */
export function upgradeDefault(layout: Layout): Layout {
  return PREVIOUS_DEFAULTS.some((old) => sameLayout(old, layout)) ? DEFAULT_PRESET.layout : layout;
}

export function initialWorkspace(tablet = false): WorkspaceState {
  const preset = defaultPreset(tablet);
  return { layout: preset.layout, active: preset.name, saved: [] };
}

/** Earlier versions of the Tablet preset, upgraded the same way as Default's. */
const PREVIOUS_TABLETS: readonly Layout[] = [
  [
    bar(19),
    place("markets", 0, 2, 19, 16),
    place("positions", 0, 18, 19, 6),
    place("trade", 19, 0, 5, 16),
    place("account", 19, 16, 5, 8),
  ],
];

/**
 * On a tablet, a workspace still on an untouched Default (or an earlier
 * Tablet layout) moves to the current Tablet one; a changed or other
 * layout is left as it is.
 */
function toTablet(state: WorkspaceState): WorkspaceState {
  const untouched =
    state.active === DEFAULT_PRESET.name &&
    sameLayout(state.layout, fillGaps(DEFAULT_PRESET.layout));
  const oldTablet =
    state.active === TABLET_PRESET.name &&
    PREVIOUS_TABLETS.some((old) => sameLayout(state.layout, fillGaps(old)));
  return untouched || oldTablet
    ? { ...state, layout: TABLET_PRESET.layout, active: TABLET_PRESET.name }
    : state;
}

/** Whether a panel of `kind` is in `layout`. */
export const hasPanel = (layout: Layout, kind: PanelKind) =>
  layout.some((p) => panelKindOf(p.i) === kind);

/**
 * Adds a panel at `at`, or at the bottom of the grid when no spot is given.
 * A kind goes in once: every copy would show the same market and account,
 * so one that's already there leaves the layout as it is. (Layouts saved
 * with more than one keep them.)
 */
export function addPanel(layout: Layout, kind: PanelKind, at?: { x: number; y: number }): Layout {
  if (hasPanel(layout, kind)) return layout;
  const { w, h } = PANELS[kind];
  const bottom = layout.reduce((max, p) => Math.max(max, p.y + p.h), 0);
  const x = Math.min(at?.x ?? 0, GRID.cols - w);
  return [...layout, { i: newPanelId(kind), x: Math.max(x, 0), y: at?.y ?? bottom, w, h }];
}

/** Removes a panel; the stats bar can't be removed. */
export function removePanel(layout: Layout, id: string): Layout {
  return isStatsBar(id) ? layout : layout.filter((p) => p.i !== id);
}

/**
 * Makes sure a layout has the stats bar (layouts saved before it existed
 * don't). It goes across the top, left of Account when Account sits in the
 * top-right corner, and whatever it lands on moves down to make room.
 */
export function withStatsBar(layout: Layout): Layout {
  if (layout.some((p) => isStatsBar(p.i))) return layout;
  const topRight = layout.find(
    (p) => panelKindOf(p.i) === "account" && p.y === 0 && p.x + p.w === GRID.cols,
  );
  const width = topRight ? topRight.x : GRID.cols;
  const moved = layout.map((p) => {
    if (p === topRight || p.y >= STATS_BAR_ROWS || p.x >= width) return p;
    const kind = panelKindOf(p.i);
    const minH = kind ? PANELS[kind].minH : 1;
    const y = p.y + STATS_BAR_ROWS;
    return { ...p, y, h: Math.max(p.h - STATS_BAR_ROWS, minH) };
  });
  return [bar(width), ...moved];
}

type Direction = "left" | "right" | "up" | "down";

/**
 * Grows panels into empty grid space so no section is left blank: sideways
 * first (left, then right), then vertically (up, then down), each panel one
 * step at a time for as long as the strip next to it is free. Panels are
 * visited top-left first, which decides who takes a gap two panels border.
 * Bounded by the grid, or by the lowest panel if the layout already runs past
 * the bottom.
 */
export function fillGaps(layout: Layout): Layout {
  const rows = layout.reduce((max, p) => Math.max(max, p.y + p.h), GRID.rows as number);
  const taken: boolean[][] = Array.from({ length: rows }, () => Array(GRID.cols).fill(false));
  const panels = layout.map((p) => ({ ...p }));
  const mark = (p: Placement, value: boolean) => {
    for (let y = p.y; y < p.y + p.h; y++) {
      for (let x = p.x; x < p.x + p.w; x++) {
        const row = taken[y];
        if (row && x < GRID.cols) row[x] = value;
      }
    }
  };
  for (const p of panels) mark(p, true);

  /** The strip of cells `p` would take by growing one step in `dir`, if it's all free. */
  const canGrow = (p: Placement, dir: Direction): boolean => {
    const free = (x: number, y: number) =>
      x >= 0 && x < GRID.cols && y >= 0 && y < rows && taken[y]?.[x] === false;
    const cells: [number, number][] = [];
    if (dir === "left" || dir === "right") {
      const x = dir === "left" ? p.x - 1 : p.x + p.w;
      for (let y = p.y; y < p.y + p.h; y++) cells.push([x, y]);
    } else {
      const y = dir === "up" ? p.y - 1 : p.y + p.h;
      for (let x = p.x; x < p.x + p.w; x++) cells.push([x, y]);
    }
    return cells.every(([x, y]) => free(x, y));
  };

  const grow = (p: Placement, dir: Direction) => {
    while (canGrow(p, dir)) {
      mark(p, false);
      if (dir === "left") p.x--;
      if (dir === "up") p.y--;
      if (dir === "left" || dir === "right") p.w++;
      else p.h++;
      mark(p, true);
    }
  };

  const order = [...panels].sort((a, b) => a.y - b.y || a.x - b.x);
  for (const dir of ["left", "right", "up", "down"] as const) {
    for (const p of order) {
      // The stats bar has a fixed height: it may widen, never grow taller.
      if (isStatsBar(p.i) && (dir === "up" || dir === "down")) continue;
      grow(p, dir);
    }
  }
  return panels;
}

const isGridInt = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0;

/**
 * Rebuilds a layout from untrusted storage: drops anything that isn't a
 * placement of a known panel kind, and clamps sizes to the grid and the
 * panel's minimums.
 */
export function sanitizeLayout(raw: unknown): Layout {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const layout: Layout = [];
  for (const item of raw) {
    if (typeof item !== "object" || item === null) continue;
    const { i, x, y, w, h } = item as Record<string, unknown>;
    if (typeof i !== "string" || seen.has(i)) continue;
    if (isStatsBar(i)) {
      if (!isGridInt(x) || !isGridInt(y) || !isGridInt(w) || w < 1) continue;
      const width = Math.min(w, GRID.cols);
      seen.add(i);
      layout.push({ i, x: Math.min(x, GRID.cols - width), y, w: width, h: STATS_BAR_ROWS });
      continue;
    }
    const kind = panelKindOf(i);
    if (!kind || !isGridInt(x) || !isGridInt(y) || !isGridInt(w) || !isGridInt(h)) continue;
    const spec = PANELS[kind];
    const width = Math.min(Math.max(w, spec.minW), GRID.cols);
    seen.add(i);
    layout.push({ i, x: Math.min(x, GRID.cols - width), y, w: width, h: Math.max(h, spec.minH) });
  }
  return layout;
}

export function sanitizeWorkspace(raw: unknown, tablet = false): WorkspaceState {
  const fallback = initialWorkspace(tablet);
  if (typeof raw !== "object" || raw === null) return fallback;
  const { layout, active, saved } = raw as Record<string, unknown>;
  const savedLayouts: SavedLayout[] = Array.isArray(saved)
    ? saved.flatMap((s) =>
        typeof s === "object" && s !== null && typeof s.name === "string"
          ? [{ name: s.name, layout: withStatsBar(sanitizeLayout(s.layout)) }]
          : [],
      )
    : [];
  const current = sanitizeLayout(layout);
  const state = {
    layout: current.length > 0 ? upgradeDefault(fillGaps(withStatsBar(current))) : fallback.layout,
    active: typeof active === "string" ? active : fallback.active,
    saved: savedLayouts,
  };
  return tablet ? toTablet(state) : state;
}

/** Whether `name` is one of the user's own layouts (not a built-in one). */
export const isCustom = (state: WorkspaceState, name: string) =>
  state.saved.some((s) => s.name === name);

/**
 * `state` showing `layout`. A layout of the user's own is kept as it's
 * changed, so there's no separate step to save it; a built-in one stays as
 * it shipped, and the change lives only on screen until it's saved as one.
 */
export function withLayout(state: WorkspaceState, layout: Layout): WorkspaceState {
  if (layout === state.layout) return state;
  return {
    ...state,
    layout,
    saved: state.saved.map((s) => (s.name === state.active ? { ...s, layout } : s)),
  };
}

/** Whether a built-in layout on screen has been changed from how it ships. */
export function isChanged(state: WorkspaceState): boolean {
  const preset = PRESETS.find((p) => p.name === state.active);
  return (
    preset !== undefined && JSON.stringify(fillGaps(preset.layout)) !== JSON.stringify(state.layout)
  );
}

/**
 * A new, empty layout of the user's own under `name` (only the stats bar),
 * to build up from the palette. Nothing changes for a blank or taken name.
 */
export function newLayout(state: WorkspaceState, name: string): WorkspaceState {
  const trimmed = name.trim();
  const taken =
    PRESETS.some((p) => p.name === trimmed) || state.saved.some((s) => s.name === trimmed);
  if (!trimmed || taken) return state;
  const layout = withStatsBar([]);
  return { ...state, layout, active: trimmed, saved: [...state.saved, { name: trimmed, layout }] };
}

/** Saves (or overwrites) the current layout under `name`; presets can't be overwritten. */
export function saveAs(state: WorkspaceState, name: string): WorkspaceState {
  const trimmed = name.trim();
  if (!trimmed || PRESETS.some((p) => p.name === trimmed)) return state;
  const saved = state.saved.filter((s) => s.name !== trimmed);
  return { ...state, active: trimmed, saved: [...saved, { name: trimmed, layout: state.layout }] };
}

/**
 * How a panel can be temporarily expanded: `wide` covers it and the order
 * book beside it; `full` covers the whole workspace. A view only - the layout
 * itself doesn't change.
 */
export type ExpandMode = "wide" | "full";

export interface ExpandedArea {
  x: number;
  y: number;
  w: number;
  h: number;
  /** Panels the expanded one covers, hidden while it's expanded. */
  hidden: string[];
}

const overlaps = (a: Placement, b: { x: number; y: number; w: number; h: number }) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/**
 * The area an expanded panel takes, in grid units. `wide` is the bounding box
 * of the panel and the nearest order book (or just the panel, without one);
 * `full` is the whole grid. Whatever else falls inside is hidden.
 */
export function expandedArea(
  layout: Layout,
  id: string,
  mode: ExpandMode,
): ExpandedArea | undefined {
  const panel = layout.find((p) => p.i === id);
  if (!panel) return undefined;
  let box = { x: panel.x, y: panel.y, w: panel.w, h: panel.h };
  if (mode === "full") {
    // The window's worth of rows, even when the layout scrolls past it.
    box = { x: 0, y: 0, w: GRID.cols, h: GRID.rows };
  } else {
    const center = (p: Placement) => [p.x + p.w / 2, p.y + p.h / 2] as const;
    const [cx, cy] = center(panel);
    const book = layout
      .filter((p) => panelKindOf(p.i) === "orderBook")
      .sort((a, b) => {
        const [ax, ay] = center(a);
        const [bx, by] = center(b);
        return Math.hypot(ax - cx, ay - cy) - Math.hypot(bx - cx, by - cy);
      })[0];
    if (book) {
      const x = Math.min(panel.x, book.x);
      const y = Math.min(panel.y, book.y);
      box = {
        x,
        y,
        w: Math.max(panel.x + panel.w, book.x + book.w) - x,
        h: Math.max(panel.y + panel.h, book.y + book.h) - y,
      };
    }
  }
  return { ...box, hidden: layout.filter((p) => p.i !== id && overlaps(p, box)).map((p) => p.i) };
}

/**
 * Below this width the workspace shows `narrowLayout` instead of the layout
 * itself: a tablet held upright, where 24 columns side by side don't fit.
 */
export const NARROW_WIDTH = 960;

/** Panels that read well at half an upright tablet's width: two to a row. */
const HALF_WIDTH: ReadonlySet<PanelKind> = new Set([
  "orderBook",
  "trade",
  "account",
  "calendar",
  "wire",
]);

/** Heights on a narrow screen, in rows; the rest keep their palette size. */
const NARROW_ROWS: Partial<Record<PanelKind, number>> = {
  markets: 12,
  orderBook: 17,
  trade: 17,
  positions: 10,
  account: 10,
};

/**
 * `layout` stacked for a narrow screen: the stats bar, then each panel in
 * the order it sits (top to bottom, left to right; the chart first), the
 * wide ones across the screen and the narrow ones two to a row, each paired
 * with the next narrow one, keeping their left-to-right order. A narrow
 * panel with no partner takes the row. For showing only: it's never saved,
 * so turning the tablet back gives the layout as it was.
 */
export function narrowLayout(layout: Layout): Layout {
  const { cols } = GRID;
  const half = cols / 2;
  const out: Layout = [];
  let y = 0;
  const bar = layout.find((p) => isStatsBar(p.i));
  if (bar) {
    out.push({ i: bar.i, x: 0, y: 0, w: cols, h: STATS_BAR_ROWS });
    y = STATS_BAR_ROWS;
  }
  const rows = (kind: PanelKind) =>
    NARROW_ROWS[kind] ?? Math.max(PANELS[kind].h, PANELS[kind].minH);
  const queue = layout
    .filter((p) => !isStatsBar(p.i) && panelKindOf(p.i) !== undefined)
    .sort((a, b) => {
      const chart = Number(panelKindOf(b.i) === "markets") - Number(panelKindOf(a.i) === "markets");
      return chart || a.y - b.y || a.x - b.x;
    });
  while (queue.length > 0) {
    // biome-ignore lint/style/noNonNullAssertion: the queue isn't empty
    const p = queue.shift()!;
    // biome-ignore lint/style/noNonNullAssertion: filtered to known kinds above
    const kind = panelKindOf(p.i)!;
    const at = HALF_WIDTH.has(kind)
      ? queue.findIndex((q) => HALF_WIDTH.has(panelKindOf(q.i) as PanelKind))
      : -1;
    if (at < 0) {
      out.push({ i: p.i, x: 0, y, w: cols, h: rows(kind) });
      y += rows(kind);
      continue;
    }
    // biome-ignore lint/style/noNonNullAssertion: `at` is an index in the queue
    const partner = queue.splice(at, 1)[0]!;
    const [left, right] = p.x <= partner.x ? [p, partner] : [partner, p];
    // biome-ignore lint/style/noNonNullAssertion: both are known kinds
    const h = Math.max(rows(panelKindOf(left.i)!), rows(panelKindOf(right.i)!));
    out.push({ i: left.i, x: 0, y, w: half, h }, { i: right.i, x: half, y, w: half, h });
    y += h;
  }
  return out;
}
