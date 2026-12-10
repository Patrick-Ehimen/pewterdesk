import { loadLocale, type MessageKey, t } from "@pewterdesk/ui";
import { describe, expect, it } from "vitest";
import { panelKindOf } from "../src/lib/panels";
import {
  addPanel,
  DEFAULT_PRESET,
  expandedArea,
  fillGaps,
  GRID,
  initialWorkspace,
  isChanged,
  newLayout,
  PRESETS,
  removePanel,
  STATS_BAR_ID,
  STATS_BAR_ROWS,
  sanitizeLayout,
  sanitizeWorkspace,
  saveAs,
  TABLET_PRESET,
  upgradeDefault,
  withLayout,
  withStatsBar,
} from "../src/lib/workspace";

describe("presets", () => {
  it.each(PRESETS.map((p) => [p.name, p.layout] as const))(
    "%s fits the grid's width without overlaps",
    (_name, layout) => {
      // A layout may run past the window's rows (the workspace scrolls), not its width.
      for (const p of layout) {
        expect(p.x + p.w).toBeLessThanOrEqual(GRID.cols);
        expect(p.y).toBeGreaterThanOrEqual(0);
      }
      for (const a of layout) {
        for (const b of layout) {
          if (a === b) continue;
          const overlap = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
          expect(overlap, `${a.i} overlaps ${b.i}`).toBe(false);
        }
      }
    },
  );

  it("keeps Default's chart, book and ticket in the window, scrolling only the bottom row", () => {
    const at = (kind: string) => DEFAULT_PRESET.layout.find((p) => panelKindOf(p.i) === kind);
    for (const kind of ["markets", "orderBook", "trade"]) {
      const p = at(kind);
      expect(p && p.y + p.h, kind).toBeLessThanOrEqual(GRID.rows);
    }
    for (const kind of ["positions", "account"]) expect(at(kind)?.h, kind).toBe(12);
  });

  it("each have a name to show in the layout bar", async () => {
    // The bar looks the name up by key, which the typecheck can't see.
    await loadLocale("en");
    for (const preset of PRESETS) {
      expect(t(`preset.${preset.name}` as MessageKey), preset.name).toBe(preset.name);
    }
  });

  it("each say what they're for in the gallery", async () => {
    await loadLocale("en");
    for (const preset of PRESETS) {
      const key = `preset.${preset.name}.desc`;
      expect(t(key as MessageKey), preset.name).not.toBe(key);
    }
  });

  it("puts the news wire beside the chart in Fundamental, the calendar under it", () => {
    const layout = PRESETS.find((p) => p.name === "Fundamental")?.layout ?? [];
    const at = (kind: string) => layout.find((p) => panelKindOf(p.i) === kind);
    const chart = at("markets");
    const wire = at("wire");
    const calendar = at("calendar");
    expect(wire && chart && wire.x).toBe(chart && chart.x + chart.w);
    expect(wire?.y).toBe(chart?.y);
    expect(calendar?.x).toBe(wire?.x);
    expect(calendar?.y).toBe(wire && wire.y + wire.h);
    for (const p of layout) expect(p.y + p.h, p.i).toBeLessThanOrEqual(GRID.rows);
  });

  it("survive sanitising unchanged", () => {
    for (const preset of PRESETS) expect(sanitizeLayout(preset.layout)).toEqual(preset.layout);
  });
});

describe("addPanel / removePanel", () => {
  it("adds a panel once, with an id of its own", () => {
    // Default has no CLI panel.
    const layout = addPanel(DEFAULT_PRESET.layout, "cli");
    expect(layout.filter((p) => panelKindOf(p.i) === "cli")).toHaveLength(1);
    expect(new Set(layout.map((p) => p.i)).size).toBe(layout.length);
    // A kind that's already there isn't added again: the same layout comes back.
    expect(addPanel(layout, "cli")).toBe(layout);
    expect(addPanel(DEFAULT_PRESET.layout, "orderBook")).toBe(DEFAULT_PRESET.layout);
  });

  it("keeps the copies a layout was saved with", () => {
    const twice = [...DEFAULT_PRESET.layout, { i: "orderBook:second", x: 0, y: 40, w: 5, h: 8 }];
    expect(sanitizeLayout(twice).filter((p) => panelKindOf(p.i) === "orderBook")).toHaveLength(2);
  });

  it("appends below everything when no spot is given", () => {
    const added = addPanel(DEFAULT_PRESET.layout, "cli").at(-1);
    const bottom = Math.max(...DEFAULT_PRESET.layout.map((p) => p.y + p.h));
    expect(added?.y).toBe(bottom);
  });

  it("keeps a dropped panel inside the grid's width", () => {
    const added = addPanel([], "markets", { x: 20, y: 3 }).at(-1);
    expect(added).toMatchObject({ x: GRID.cols - 12, y: 3, w: 12 });
  });

  it("removes only the given panel", () => {
    const layout = removePanel(DEFAULT_PRESET.layout, "account:account");
    expect(layout.map((p) => p.i)).not.toContain("account:account");
    expect(layout).toHaveLength(DEFAULT_PRESET.layout.length - 1);
  });
});

describe("fillGaps", () => {
  const byId = (layout: ReturnType<typeof fillGaps>) =>
    Object.fromEntries(layout.map(({ i, x, y, w, h }) => [i, { x, y, w, h }]));

  it("leaves a full layout alone", () => {
    for (const preset of PRESETS) expect(fillGaps(preset.layout)).toEqual(preset.layout);
  });

  it("widens the neighbours, stats bar included, when a side panel is removed", () => {
    // Default: stats bar over markets | orderBook, trade on the right, positions | account below.
    const layout = byId(fillGaps(removePanel(DEFAULT_PRESET.layout, "trade:trade")));
    expect(layout[STATS_BAR_ID]).toEqual({ x: 0, y: 0, w: 24, h: STATS_BAR_ROWS });
    expect(layout["orderBook:orderBook"]).toEqual({ x: 14, y: 2, w: 10, h: 17 });
    expect(layout["markets:markets"]).toEqual({ x: 0, y: 2, w: 14, h: 17 });
    // The row below is untouched.
    expect(layout["account:account"]).toEqual({ x: 19, y: 19, w: 5, h: 12 });
  });

  it("widens rightwards into a gap on the left", () => {
    const layout = byId(fillGaps(removePanel(DEFAULT_PRESET.layout, "markets:markets")));
    expect(layout["orderBook:orderBook"]).toEqual({ x: 0, y: 2, w: 19, h: 17 });
  });

  it("widens a neighbour across a row that's lost a panel", () => {
    // Positions gone: the account beside it takes the whole bottom row.
    const layout = byId(fillGaps(removePanel(DEFAULT_PRESET.layout, "positions:positions")));
    expect(layout["account:account"]).toEqual({ x: 0, y: 19, w: GRID.cols, h: 12 });
    expect(layout["markets:markets"]).toEqual({ x: 0, y: 2, w: 14, h: 17 });
  });

  it("grows panels down to the bottom of the grid", () => {
    // Nothing beside the gap can widen into it (the book is full height), so markets grows down.
    const layout = byId(
      fillGaps([
        { i: "markets:a", x: 0, y: 0, w: 12, h: 10 },
        { i: "orderBook:a", x: 12, y: 0, w: 12, h: GRID.rows },
      ]),
    );
    expect(layout["markets:a"]).toEqual({ x: 0, y: 0, w: 12, h: GRID.rows });
  });

  it("stretches a lone panel over the whole grid", () => {
    expect(fillGaps([{ i: "markets:a", x: 3, y: 2, w: 6, h: 5 }])).toEqual([
      { i: "markets:a", x: 0, y: 0, w: GRID.cols, h: GRID.rows },
    ]);
  });

  it("never overlaps panels or leaves an empty cell", () => {
    const layout = fillGaps([
      { i: "markets:a", x: 0, y: 0, w: 6, h: 6 },
      { i: "orderBook:a", x: 10, y: 3, w: 5, h: 9 },
      { i: "positions:a", x: 2, y: 15, w: 8, h: 4 },
    ]);
    const cells = new Map<string, string>();
    for (const p of layout) {
      for (let y = p.y; y < p.y + p.h; y++) {
        for (let x = p.x; x < p.x + p.w; x++) {
          expect(cells.get(`${x},${y}`), `${p.i} overlaps at ${x},${y}`).toBeUndefined();
          cells.set(`${x},${y}`, p.i);
        }
      }
    }
    expect(cells.size).toBe(GRID.cols * GRID.rows);
  });

  it("doesn't grow past panels that already run below the grid", () => {
    const layout = fillGaps([{ i: "markets:a", x: 0, y: 20, w: 24, h: 10 }]);
    expect(layout[0]).toMatchObject({ y: 0, h: 30 });
  });
});

describe("sanitizeLayout", () => {
  it("drops unknown kinds, duplicates and malformed entries", () => {
    const layout = sanitizeLayout([
      { i: "markets:a", x: 0, y: 0, w: 12, h: 12 },
      { i: "markets:a", x: 0, y: 12, w: 12, h: 12 },
      { i: "chart:a", x: 0, y: 0, w: 4, h: 4 },
      { i: "account:a", x: -1, y: 0, w: 4, h: 6 },
      { i: "account:b", x: 0, y: 0, w: "4", h: 6 },
      null,
      "positions:a",
    ]);
    expect(layout.map((p) => p.i)).toEqual(["markets:a"]);
  });

  it("clamps sizes to the panel's minimum and the grid", () => {
    expect(sanitizeLayout([{ i: "orderBook:a", x: 22, y: 0, w: 1, h: 1 }])).toEqual([
      { i: "orderBook:a", x: 20, y: 0, w: 4, h: 8 },
    ]);
    expect(sanitizeLayout([{ i: "markets:a", x: 0, y: 0, w: 99, h: 12 }])[0]?.w).toBe(GRID.cols);
  });

  it("returns an empty layout for non-arrays", () => {
    expect(sanitizeLayout({})).toEqual([]);
  });
});

describe("sanitizeWorkspace", () => {
  it("falls back to the default preset for garbage", () => {
    expect(sanitizeWorkspace("nope")).toEqual(initialWorkspace());
    expect(sanitizeWorkspace({ layout: [] }).layout).toEqual(DEFAULT_PRESET.layout);
  });

  it("keeps valid saved layouts", () => {
    const state = sanitizeWorkspace({
      layout: DEFAULT_PRESET.layout,
      active: "Mine",
      saved: [{ name: "Mine", layout: DEFAULT_PRESET.layout }, { layout: [] }],
    });
    expect(state.active).toBe("Mine");
    expect(state.saved.map((s) => s.name)).toEqual(["Mine"]);
  });
});

describe("saveAs", () => {
  it("saves the current layout and makes it active", () => {
    const state = saveAs(initialWorkspace(), "  Mine ");
    expect(state.active).toBe("Mine");
    expect(state.saved).toEqual([{ name: "Mine", layout: DEFAULT_PRESET.layout }]);
  });

  it("overwrites a saved layout of the same name", () => {
    const once = saveAs(initialWorkspace(), "Mine");
    const twice = saveAs({ ...once, layout: [] }, "Mine");
    expect(twice.saved).toEqual([{ name: "Mine", layout: [] }]);
  });

  it("refuses blank names and preset names", () => {
    const state = initialWorkspace();
    expect(saveAs(state, "  ")).toBe(state);
    expect(saveAs(state, "Scalping")).toBe(state);
  });
});

describe("layouts of the user's own", () => {
  it("keeps a custom layout as it's changed, and leaves a built-in one as it ships", () => {
    const mine = saveAs(initialWorkspace(), "Mine");
    const moved = addPanel(mine.layout, "cli");
    const kept = withLayout(mine, moved);
    expect(kept.layout).toBe(moved);
    expect(kept.saved).toEqual([{ name: "Mine", layout: moved }]);
    // On a built-in layout the change is on screen only.
    const preset = withLayout(initialWorkspace(), moved);
    expect(preset.layout).toBe(moved);
    expect(preset.saved).toEqual([]);
    expect(isChanged(preset)).toBe(true);
    expect(isChanged(initialWorkspace())).toBe(false);
    // One of the user's own is never "changed from a built-in".
    expect(isChanged(kept)).toBe(false);
    // The same layout again changes nothing.
    expect(withLayout(kept, moved)).toBe(kept);
  });

  it("starts a new layout empty but for the stats bar", () => {
    const state = newLayout(initialWorkspace(), "  Scalp 2 ");
    expect(state.active).toBe("Scalp 2");
    expect(state.layout.map((p) => p.i)).toEqual([STATS_BAR_ID]);
    expect(state.saved).toEqual([{ name: "Scalp 2", layout: state.layout }]);
    // A blank name, a built-in's or one already used starts nothing.
    expect(newLayout(state, " ")).toBe(state);
    expect(newLayout(state, "Default")).toBe(state);
    expect(newLayout(state, "Scalp 2")).toBe(state);
    // Panels added to it are kept with it.
    const built = withLayout(state, addPanel(state.layout, "markets"));
    expect(built.saved[0]?.layout).toHaveLength(2);
  });
});

describe("stats bar", () => {
  const bar = (layout: ReturnType<typeof withStatsBar>) =>
    layout.filter((p) => p.i === STATS_BAR_ID);

  it.each(PRESETS.map((p) => [p.name, p.layout] as const))(
    "%s has one bar across the top, up to the top-right panel where there is one",
    (_name, layout) => {
      const [b, ...extra] = bar(layout);
      // Account in the older presets, Trade in Default.
      const topRight = layout.find(
        (p) => p.y === 0 && (panelKindOf(p.i) === "account" || panelKindOf(p.i) === "trade"),
      );
      expect(extra).toEqual([]);
      expect(b).toMatchObject({ x: 0, y: 0, h: STATS_BAR_ROWS });
      // Without an account or ticket in the corner (Developer), it spans the window.
      expect(b && b.x + b.w).toBe(topRight?.x ?? GRID.cols);
    },
  );

  it("can't be removed", () => {
    expect(removePanel(DEFAULT_PRESET.layout, STATS_BAR_ID)).toBe(DEFAULT_PRESET.layout);
  });

  it("never grows taller when gaps are filled", () => {
    const [b] = bar(fillGaps([{ i: STATS_BAR_ID, x: 0, y: 0, w: 10, h: STATS_BAR_ROWS }]));
    expect(b).toEqual({ i: STATS_BAR_ID, x: 0, y: 0, w: GRID.cols, h: STATS_BAR_ROWS });
  });

  it("is added to a layout saved before it existed, moving what it lands on", () => {
    const old = [
      { i: "markets:a", x: 0, y: 0, w: 14, h: 16 },
      { i: "orderBook:a", x: 14, y: 0, w: 5, h: 16 },
      { i: "account:a", x: 19, y: 0, w: 5, h: 16 },
      { i: "positions:a", x: 0, y: 16, w: 24, h: 8 },
    ];
    const layout = withStatsBar(old);
    expect(bar(layout)).toEqual([{ i: STATS_BAR_ID, x: 0, y: 0, w: 19, h: STATS_BAR_ROWS }]);
    expect(layout).toContainEqual({ i: "markets:a", x: 0, y: 2, w: 14, h: 14 });
    expect(layout).toContainEqual({ i: "account:a", x: 19, y: 0, w: 5, h: 16 });
    expect(layout).toContainEqual({ i: "positions:a", x: 0, y: 16, w: 24, h: 8 });
    expect(withStatsBar(layout)).toBe(layout);
  });

  it("spans the full width when Account isn't in the top-right corner", () => {
    const [b] = bar(withStatsBar([{ i: "markets:a", x: 0, y: 4, w: 24, h: 10 }]));
    expect(b?.w).toBe(GRID.cols);
  });

  it("keeps a stored bar but pins its height", () => {
    expect(sanitizeLayout([{ i: STATS_BAR_ID, x: 0, y: 0, w: 19, h: 9 }])).toEqual([
      { i: STATS_BAR_ID, x: 0, y: 0, w: 19, h: STATS_BAR_ROWS },
    ]);
  });

  it("is restored on load", () => {
    const state = sanitizeWorkspace({ layout: [{ i: "markets:a", x: 0, y: 0, w: 24, h: 24 }] });
    expect(bar(state.layout)).toHaveLength(1);
  });
});

describe("upgradeDefault", () => {
  const oldDefault = [
    { i: STATS_BAR_ID, x: 0, y: 0, w: 19, h: STATS_BAR_ROWS },
    { i: "markets:markets", x: 0, y: 2, w: 14, h: 14 },
    { i: "orderBook:orderBook", x: 14, y: 2, w: 5, h: 14 },
    { i: "account:account", x: 19, y: 0, w: 5, h: 16 },
    { i: "positions:positions", x: 0, y: 16, w: 24, h: 8 },
  ];

  it("replaces an untouched old Default with the current one", () => {
    expect(upgradeDefault(oldDefault)).toEqual(DEFAULT_PRESET.layout);
    expect(sanitizeWorkspace({ layout: oldDefault }).layout).toEqual(DEFAULT_PRESET.layout);
  });

  it("leaves a customised layout alone", () => {
    const moved = oldDefault.map((p) =>
      p.i === "positions:positions" ? { ...p, h: 7, y: 17 } : p,
    );
    expect(upgradeDefault(moved)).toBe(moved);
  });
});

describe("expandedArea", () => {
  it("covers the panel and the order book beside it, hiding the book", () => {
    const area = expandedArea(DEFAULT_PRESET.layout, "markets:markets", "wide");
    expect(area).toEqual({ x: 0, y: 2, w: 19, h: 17, hidden: ["orderBook:orderBook"] });
  });

  it("hides anything else the box takes in", () => {
    // Scalping: book on the far left, markets top middle, positions under markets.
    const scalping = PRESETS.find((p) => p.name === "Scalping")?.layout ?? [];
    const area = expandedArea(scalping, "markets:markets", "wide");
    expect(area?.hidden.sort()).toEqual(["orderBook:orderBook", "positions:positions"]);
  });

  it("fills the whole grid in full mode", () => {
    const area = expandedArea(DEFAULT_PRESET.layout, "markets:markets", "full");
    expect(area).toMatchObject({ x: 0, y: 0, w: GRID.cols, h: GRID.rows });
    expect(area?.hidden).toHaveLength(DEFAULT_PRESET.layout.length - 1);
  });

  it("stays put without an order book, and is undefined for an unknown panel", () => {
    const alone = [{ i: "markets:a", x: 0, y: 0, w: 10, h: 10 }];
    expect(expandedArea(alone, "markets:a", "wide")).toEqual({
      x: 0,
      y: 0,
      w: 10,
      h: 10,
      hidden: [],
    });
    expect(expandedArea(alone, "nope", "wide")).toBeUndefined();
  });
});

describe("the tablet's default", () => {
  const stored = (layout: typeof DEFAULT_PRESET.layout, active: string) =>
    JSON.parse(JSON.stringify({ layout, active, saved: [] }));

  it("starts a fresh tablet on the Tablet layout, and a desktop on Default", () => {
    expect(initialWorkspace(true).active).toBe("Tablet");
    expect(initialWorkspace(true).layout).toEqual(TABLET_PRESET.layout);
    expect(initialWorkspace().active).toBe(DEFAULT_PRESET.name);
  });

  it("moves an untouched Default to the Tablet layout, on a tablet only", () => {
    const raw = stored(DEFAULT_PRESET.layout, DEFAULT_PRESET.name);
    expect(sanitizeWorkspace(raw, true).active).toBe("Tablet");
    expect(sanitizeWorkspace(raw, true).layout).toEqual(TABLET_PRESET.layout);
    expect(sanitizeWorkspace(raw).active).toBe(DEFAULT_PRESET.name);
  });

  it("moves the first Tablet layout, untouched, to the current one", () => {
    const first = [
      { i: STATS_BAR_ID, x: 0, y: 0, w: 19, h: STATS_BAR_ROWS },
      { i: "markets:markets", x: 0, y: 2, w: 19, h: 16 },
      { i: "positions:positions", x: 0, y: 18, w: 19, h: 6 },
      { i: "trade:trade", x: 19, y: 0, w: 5, h: 16 },
      { i: "account:account", x: 19, y: 16, w: 5, h: 8 },
    ];
    expect(sanitizeWorkspace(stored(first, "Tablet"), true).layout).toEqual(TABLET_PRESET.layout);
  });

  it("gives the chart nearly the whole window, positions just below", () => {
    const chart = TABLET_PRESET.layout.find((p) => panelKindOf(p.i) === "markets");
    const positions = TABLET_PRESET.layout.find((p) => panelKindOf(p.i) === "positions");
    expect((chart?.y ?? 0) + (chart?.h ?? 0)).toBeGreaterThanOrEqual(GRID.rows - 2);
    expect(positions?.y ?? GRID.rows).toBeLessThan(GRID.rows);
  });

  it("leaves a changed Default, or another layout, as it is", () => {
    const changed = DEFAULT_PRESET.layout.filter((p) => panelKindOf(p.i) !== "orderBook");
    expect(sanitizeWorkspace(stored(changed, DEFAULT_PRESET.name), true).active).toBe("Default");
    const scalping = PRESETS.find((p) => p.name === "Scalping")?.layout ?? [];
    expect(sanitizeWorkspace(stored(scalping, "Scalping"), true).active).toBe("Scalping");
  });
});
