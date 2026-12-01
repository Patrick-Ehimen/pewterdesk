import type { PrimitiveRenderContext } from "openalgo-charts";
import {
  DRAWING_TOOL_ICONS,
  type DrawContext,
  type Drawing,
  type DrawingPoint,
  type DrawingTool,
  type ExpandContext,
  INTERVAL_FIELDS,
  iconSprite,
  LINE_FIELDS,
  registerDrawingTool,
  type SettingsField,
} from "openalgo-charts/draw";
import { RAIL_GROUPS, type RailGroup, type Widget } from "openalgo-charts/widget";
import { t } from "../../i18n";
import { formatLabelFont } from "../../lib/chartColors";
import {
  barAt,
  blockAt,
  blockBreak,
  blockNear,
  blockOf,
  blockReturn,
  breakerOf,
  type Candle,
  findGap,
  gapAt,
  gapFill,
  gapNear,
  levelAt,
  levelNear,
  levelOf,
  levelSweep,
  type Side,
} from "../../lib/priceAction";
import { tokens } from "./chartTheme";

// Three tools that read the candles rather than draw what's clicked: a Fair
// Value Gap (the range a three-candle move left untraded), an Order Block (the
// last candle before a move) and Liquidity (a level over a swing high or under
// a swing low). Each is placed by one click on a candle and
// snaps its handles to what it found (`attachPriceActionSnap`); each marks
// when price comes back for it. They sit in the Fibonacci menu under "Price
// action". They draw and read only: nothing here reaches an order.

export const FVG = "fair-value-gap";
export const ORDER_BLOCK = "order-block";
export const LIQUIDITY = "liquidity";
const TOOLS = [FVG, ORDER_BLOCK, LIQUIDITY] as const;
const isPriceAction = (tool: string) => (TOOLS as readonly string[]).includes(tool);

/** Icons on the library's 24-unit grid, stroked as its own are. */
const ICONS: Record<(typeof TOOLS)[number], string> = {
  // Two candles' wicks either side of a gap, the move's candle through it.
  [FVG]: "M6 14v7M18 3v7M3 10h7.5M13.5 10H21M3 14h7.5M13.5 14H21M10.5 7h3v10h-3zM12 4v3M12 17v3",
  // A zone off one candle, running right.
  [ORDER_BLOCK]: "M3 9h13v7H3zM9.5 5v4M9.5 16v4M16 12.5h5",
  // Stops resting over a high, and the move that takes them.
  [LIQUIDITY]: "M3 7h3M8 7h3M13 7h3M3 20l5-6 4 3 6-9M18.5 3.5l3 3M21.5 3.5l-3 3",
};

const OPACITY = 0.32;
/** How much fainter a zone is once price has filled or broken it. */
const SPENT = 0.6;
/** Below this height, in media px, a zone's label goes over it rather than in it. */
const LABEL_ROOM = 16;
const LABEL_SIZE = 11;

type Props = {
  bullColor?: string;
  bearColor?: string;
  opacity?: number;
  extend?: boolean;
  stop?: boolean;
  showMid?: boolean;
  showLabel?: boolean;
  zone?: "wicks" | "body";
  /** Where an order block ends: price back in it, a close through it, or never. */
  end?: "touch" | "break" | "never";
  /** A broken order block carried on as a breaker. */
  breaker?: boolean;
  /**
   * What was found when it was placed: a zone's direction, a level's high or
   * low. Kept, so the drawing reads the same on every interval.
   */
  side?: Side | "high" | "low";
};

const propsOf = (d: Drawing) => (d.props ?? {}) as Props;
const clamp01 = (v: unknown, fallback: number) =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : fallback;

/** How far right a new drawing's end goes, in bars, for when Extend right is off. */
const END_BARS = 20;

/** One click places it: the candle, and an end some bars to its right. */
function expand(clicked: readonly DrawingPoint[], ctx: ExpandContext): DrawingPoint[] {
  const [at] = clicked;
  if (!at) return [...clicked];
  return [{ ...at }, { time: at.time + ctx.barSeconds * END_BARS, price: at.price }];
}

// ─── What each tool found ────────────────────────────────────────────────

interface Zone {
  side?: Side;
  top: number;
  bottom: number;
  /** Where it starts, and where it ends (undefined: the chart's right edge). */
  from: number;
  to?: number;
  /** Price came back through it: filled, or broken. */
  spent: boolean;
  label: string;
  /** Drawn with dashed edges and a lighter fill: a breaker. */
  dashed?: boolean;
}

/** The last candle a drawing reads to: its end, or the newest with Extend right. */
function lastIndex(bars: readonly Candle[], d: Drawing, end: DrawingPoint) {
  return propsOf(d).extend === false ? barAt(bars, end.time) : bars.length - 1;
}

const zoneSide = (side: Props["side"]): Side | undefined =>
  side === "bull" || side === "bear" ? side : undefined;

/** The zone between the anchors, which the snap put on what the candles showed. */
function anchoredZone(d: Drawing) {
  const [a, b] = d.points;
  if (!a || !b) return undefined;
  return { a, b, top: Math.max(a.price, b.price), bottom: Math.min(a.price, b.price) };
}

function fvgZone(d: Drawing, bars: readonly Candle[]): Zone | undefined {
  const at = anchoredZone(d);
  if (!at) return undefined;
  const { a, b, top, bottom } = at;
  const props = propsOf(d);
  const middle = barAt(bars, a.time);
  const side = zoneSide(props.side) ?? gapAt(bars, middle)?.side;
  const label = t("chart.pa.fvgLabel");
  const fill = side ? gapFill(bars, { side, top, bottom, middle }, lastIndex(bars, d, b)) : {};
  const filledAt = fill.filled === undefined ? undefined : bars[fill.filled]?.time;
  return {
    side,
    top,
    bottom,
    from: a.time,
    to:
      (props.stop !== false ? filledAt : undefined) ??
      (props.extend === false ? b.time : undefined),
    spent: filledAt !== undefined,
    label: filledAt === undefined ? label : `${label} · ${t("chart.pa.filled")}`,
  };
}

/** Where an order block ends, by its setting (or the older Stop switch). */
const endOf = (props: Props): NonNullable<Props["end"]> =>
  props.end ?? (props.stop === false ? "never" : "touch");

/**
 * An order block's zone, and the breaker it turned into if a candle closed
 * through it: the same range, the other way, from that candle on.
 */
function blockZones(d: Drawing, bars: readonly Candle[]): Zone[] {
  const at = anchoredZone(d);
  if (!at) return [];
  const { a, b, top, bottom } = at;
  const props = propsOf(d);
  const index = barAt(bars, a.time);
  const side = zoneSide(props.side) ?? blockAt(bars, index)?.side ?? "bull";
  const block = { side, top, bottom, index };
  const last = lastIndex(bars, d, b);
  const back = blockReturn(bars, block, last);
  const broke = blockBreak(bars, block, last);
  const mode = endOf(props);
  // A block that breaks, with its breaker shown, runs on to the break, so
  // the breaker carries straight on from it; one that doesn't ends where
  // price came back.
  const joined = broke !== undefined && props.breaker !== false;
  const ends = mode === "never" ? undefined : mode === "break" || joined ? broke : back;
  const endTime = ends === undefined ? undefined : bars[ends]?.time;
  const name = t(side === "bull" ? "chart.pa.bullOb" : "chart.pa.bearOb");
  const how =
    ends === undefined ? undefined : ends === broke ? "chart.pa.broken" : "chart.pa.mitigated";
  const zones: Zone[] = [
    {
      side,
      top,
      bottom,
      from: a.time,
      to: endTime ?? (props.extend === false ? b.time : undefined),
      spent: ends !== undefined,
      label: how ? `${name} · ${t(how)}` : name,
    },
  ];
  const brokeTime = broke === undefined ? undefined : bars[broke]?.time;
  if (broke !== undefined && brokeTime !== undefined && props.breaker !== false) {
    if (props.extend === false && b.time <= brokeTime) return zones;
    const breaker = breakerOf(block, broke);
    const undone = blockBreak(bars, breaker, last);
    const undoneTime = undone === undefined ? undefined : bars[undone]?.time;
    zones.push({
      side: breaker.side,
      top,
      bottom,
      from: brokeTime,
      to: undoneTime ?? (props.extend === false ? b.time : undefined),
      spent: undoneTime !== undefined,
      label: t("chart.pa.breaker"),
      dashed: true,
    });
  }
  return zones;
}

interface Line {
  high: boolean;
  price: number;
  from: number;
  to?: number;
  sweptAt?: number;
}

function liquidityLine(d: Drawing, bars: readonly Candle[]): Line | undefined {
  const [a, b] = d.points;
  if (!a || !b) return undefined;
  const props = propsOf(d);
  const index = barAt(bars, a.time);
  const side =
    props.side === "high" || props.side === "low"
      ? props.side
      : (levelAt(bars, index, a.price)?.side ?? "high");
  const at = levelSweep(bars, { side, price: a.price, index }, lastIndex(bars, d, b));
  const sweptAt = at === undefined ? undefined : bars[at]?.time;
  return {
    high: side === "high",
    price: a.price,
    from: a.time,
    to:
      (props.stop !== false ? sweptAt : undefined) ?? (props.extend === false ? b.time : undefined),
    sweptAt,
  };
}

/** What the snap does to a drawing: move it onto what was found, or nothing to find. */
export type Snap = { points: DrawingPoint[]; side: NonNullable<Props["side"]> } | "none";

/**
 * Where a drawing's anchors belong, from the candles: on the zone's corners,
 * or on the level, with what was found. "none" when a Fair Value Gap's candle
 * has no gap; undefined when it's in place already, or there are no candles.
 * A drawing just placed (`fresh`) looks for the swing near the click; one
 * moved keeps its side and takes the candle it was moved to.
 */
export function snapOf(d: Drawing, bars: readonly Candle[], fresh = false): Snap | undefined {
  const [a, b] = d.points;
  if (!a || !b || bars.length === 0) return undefined;
  const i = barAt(bars, a.time);
  let next: Exclude<Snap, "none"> | undefined;
  if (d.tool === FVG) {
    // Placed: the gap near the click. Moved: the gap at the candle it went to.
    const gap = fresh ? gapNear(bars, i, a.price) : findGap(bars, i);
    const middle = gap && bars[gap.middle];
    const third = gap && bars[gap.middle + 1];
    if (!gap || !middle || !third) return "none";
    next = {
      side: gap.side,
      points: [
        { time: middle.time, price: gap.top },
        { time: Math.max(b.time, third.time), price: gap.bottom },
      ],
    };
  } else if (d.tool === ORDER_BLOCK) {
    const body = propsOf(d).zone === "body";
    const kept = zoneSide(propsOf(d).side);
    const block = fresh || !kept ? blockNear(bars, i, a.price, body) : blockOf(bars, i, kept, body);
    const bar = block && bars[block.index];
    if (block && bar) {
      next = {
        side: block.side,
        points: [
          { time: bar.time, price: block.top },
          { time: Math.max(b.time, bar.time), price: block.bottom },
        ],
      };
    }
  } else if (d.tool === LIQUIDITY) {
    const kept = propsOf(d).side;
    const level =
      fresh || (kept !== "high" && kept !== "low")
        ? levelNear(bars, i, a.price)
        : levelOf(bars, i, kept);
    const bar = level && bars[level.index];
    if (level && bar) {
      next = {
        side: level.side,
        points: [
          { time: bar.time, price: level.price },
          { time: Math.max(b.time, bar.time), price: level.price },
        ],
      };
    }
  }
  if (!next) return undefined;
  const placed = next.points.every((p, k) => {
    const was = d.points[k];
    return was !== undefined && was.time === p.time && was.price === p.price;
  });
  return placed && propsOf(d).side === next.side ? undefined : next;
}

// ─── Drawing ─────────────────────────────────────────────────────────────

const xOf = (rc: PrimitiveRenderContext, time: number) =>
  rc.timeScale.indexToX(rc.dataLayer.timeToIndexFloat(time));

/** The zone's box in media px, kept to the plot. */
function boxOf(rc: PrimitiveRenderContext, zone: Zone) {
  const x0 = xOf(rc, zone.from);
  const x1 = zone.to === undefined ? rc.plotWidth : xOf(rc, zone.to);
  const y0 = rc.priceScale.priceToY(zone.top);
  const y1 = rc.priceScale.priceToY(zone.bottom);
  if (![x0, x1, y0, y1].every(Number.isFinite)) return undefined;
  return {
    left: Math.min(x0, x1),
    right: Math.max(x0, x1),
    top: Math.min(y0, y1),
    bottom: Math.max(y0, y1),
  };
}

function colorOf(c: DrawContext, side: Side | undefined) {
  const props = propsOf(c.drawing);
  if (side === "bull") return props.bullColor ?? c.rc.theme.upColor;
  if (side === "bear") return props.bearColor ?? c.rc.theme.downColor;
  return c.style.color;
}

function label(
  c: DrawContext,
  text: string,
  x: number,
  y: number,
  color: string,
  align: CanvasTextAlign,
) {
  const { ctx, rc } = c;
  const dpr = rc.dpr;
  ctx.font = `600 ${formatLabelFont(LABEL_SIZE * dpr)}`;
  ctx.textAlign = align;
  ctx.textBaseline = "middle";
  // A plate in the chart's own colour, so the words read over candles.
  const width = ctx.measureText(text).width;
  const padX = 4 * dpr;
  const height = (LABEL_SIZE + 6) * dpr;
  const left = align === "right" ? x * dpr - width - padX : x * dpr - padX;
  const alpha = ctx.globalAlpha;
  ctx.globalAlpha = alpha * 0.8;
  ctx.fillStyle = rc.theme.background;
  ctx.beginPath();
  ctx.roundRect(left, y * dpr - height / 2, width + padX * 2, height, 3 * dpr);
  ctx.fill();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.fillText(text, x * dpr, y * dpr);
}

function drawZone(c: DrawContext, zone: Zone | undefined) {
  if (!zone) return;
  const { ctx, rc, drawing } = c;
  const box = boxOf(rc, zone);
  if (!box) return;
  const props = propsOf(drawing);
  const dpr = rc.dpr;
  const color = colorOf(c, zone.side);
  const base = ctx.globalAlpha;
  const fade = zone.spent ? SPENT : 1;
  const { left, right, top, bottom } = box;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, rc.plotWidth * dpr, rc.plotHeight * dpr);
  ctx.clip();

  ctx.globalAlpha = base * clamp01(props.opacity, OPACITY) * fade * (zone.dashed ? 0.7 : 1);
  ctx.fillStyle = color;
  ctx.fillRect(left * dpr, top * dpr, (right - left) * dpr, Math.max(1, (bottom - top) * dpr));

  // Its edges, and the midline (a gap's consequent encroachment, a block's mean threshold).
  ctx.globalAlpha = base * fade;
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(1, 1.5 * dpr);
  ctx.setLineDash(zone.dashed ? [6 * dpr, 4 * dpr] : []);
  ctx.beginPath();
  for (const y of [top, bottom]) {
    const at = Math.round(y * dpr) + 0.5;
    ctx.moveTo(left * dpr, at);
    ctx.lineTo(right * dpr, at);
  }
  // Its ends, as a box: where it starts (a breaker starts where its block
  // ends, which draws that edge) and where it ends, if it has.
  const sides = [zone.dashed ? undefined : left, zone.to === undefined ? undefined : right];
  for (const x of sides) {
    if (x === undefined) continue;
    const at = Math.round(x * dpr) + 0.5;
    ctx.moveTo(at, top * dpr);
    ctx.lineTo(at, bottom * dpr);
  }
  ctx.stroke();
  ctx.setLineDash([]);
  if (props.showMid !== false && !zone.dashed && bottom - top > 6) {
    const at = Math.round(((top + bottom) / 2) * dpr) + 0.5;
    ctx.setLineDash([4 * dpr, 3 * dpr]);
    ctx.beginPath();
    ctx.moveTo(left * dpr, at);
    ctx.lineTo(right * dpr, at);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  if (props.showLabel !== false) {
    ctx.globalAlpha = base * (zone.spent ? 0.75 : 1);
    const inside = bottom - top >= LABEL_ROOM;
    label(c, zone.label, left + 6, inside ? top + 9 : top - 8, color, "left");
  }
  ctx.restore();
}

function zoneDistance(rc: PrimitiveRenderContext, zone: Zone | undefined, x: number, y: number) {
  if (!zone) return null;
  const box = boxOf(rc, zone);
  if (!box) return null;
  // A thin zone is still easy to take hold of.
  const pad = Math.max(0, (6 - (box.bottom - box.top)) / 2);
  return x >= box.left && x <= box.right && y >= box.top - pad && y <= box.bottom + pad ? 0 : null;
}

let brass: { theme: string | undefined; color: string } | undefined;

/** The theme's brass, read again only when the theme changes. */
function themeBrass(): string {
  const theme = document.documentElement.dataset.theme;
  const kept = brass;
  if (kept && kept.theme === theme) return kept.color;
  const color = tokens(document.documentElement).brass;
  brass = { theme, color };
  return color;
}

function drawLiquidity(c: DrawContext) {
  const { ctx, rc, drawing, style } = c;
  // The theme's accent, so it stands apart from the candles, unless one was picked.
  const color = drawing.style.color ?? (themeBrass() || style.color);
  const line = liquidityLine(drawing, rc.bars?.() ?? []);
  if (!line) return;
  const y = rc.priceScale.priceToY(line.price);
  const x0 = xOf(rc, line.from);
  const x1 = line.to === undefined ? rc.plotWidth : xOf(rc, line.to);
  if (![y, x0, x1].every(Number.isFinite)) return;
  const dpr = rc.dpr;
  const props = propsOf(drawing);
  const base = ctx.globalAlpha;
  const swept = line.sweptAt !== undefined;
  const width = Math.max(1, (style.lineWidth ?? 1) * dpr);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, rc.plotWidth * dpr, rc.plotHeight * dpr);
  ctx.clip();
  ctx.globalAlpha = base * (swept ? 0.75 : 1);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = style.lineStyle === "dotted" ? "round" : "butt";
  ctx.setLineDash(
    style.lineStyle === "dotted"
      ? [0.1, 2.5 * width]
      : style.lineStyle === "solid"
        ? []
        : [6 * dpr, 4 * dpr],
  );
  const at = Math.round(y * dpr) + (width % 2 ? 0.5 : 0);
  ctx.beginPath();
  ctx.moveTo(Math.min(x0, x1) * dpr, at);
  ctx.lineTo(Math.max(x0, x1) * dpr, at);
  ctx.stroke();
  ctx.setLineDash([]);

  // Where it was taken: a cross on the level at that candle.
  if (line.sweptAt !== undefined) {
    const sx = xOf(rc, line.sweptAt) * dpr;
    const r = 3.5 * dpr;
    ctx.globalAlpha = base;
    ctx.lineWidth = Math.max(1, 1.5 * dpr);
    ctx.beginPath();
    ctx.moveTo(sx - r, at - r);
    ctx.lineTo(sx + r, at + r);
    ctx.moveTo(sx + r, at - r);
    ctx.lineTo(sx - r, at + r);
    ctx.stroke();
  }

  if (props.showLabel !== false) {
    const name = t(line.high ? "chart.pa.bsl" : "chart.pa.ssl");
    const text = `${name} ${c.formatPrice(line.price)}${swept ? ` · ${t("chart.pa.swept")}` : ""}`;
    const left = Math.min(x0, x1);
    ctx.globalAlpha = base * (swept ? 0.85 : 1);
    // At its start, clear of the line: over a buy-side line, under a sell-side
    // one, on the side the stops rest.
    label(c, text, left + 2, y + (line.high ? -12 : 12), color, "left");
  }
  ctx.restore();
}

function liquidityDistance(x: number, y: number, rc: PrimitiveRenderContext, d: Drawing) {
  const line = liquidityLine(d, rc.bars?.() ?? []);
  if (!line) return null;
  const ly = rc.priceScale.priceToY(line.price);
  const x0 = xOf(rc, line.from);
  const x1 = line.to === undefined ? rc.plotWidth : xOf(rc, line.to);
  if (x < Math.min(x0, x1) - 4 || x > Math.max(x0, x1) + 4) return null;
  return Math.abs(y - ly);
}

// ─── Settings ────────────────────────────────────────────────────────────

function zoneFields(rules: SettingsField[]): SettingsField[] {
  const colors = tokens(document.documentElement);
  return [
    {
      path: "props.bullColor",
      label: t("chart.pa.bullColor"),
      kind: "color",
      group: "fill",
      defaultValue: colors.up,
    },
    {
      path: "props.bearColor",
      label: t("chart.pa.bearColor"),
      kind: "color",
      group: "fill",
      defaultValue: colors.down,
    },
    {
      path: "props.opacity",
      label: t("chart.pa.opacity"),
      kind: "opacity",
      min: 0,
      max: 1,
      step: 0.02,
      group: "fill",
      defaultValue: OPACITY,
    },
    ...rules,
    {
      path: "props.showMid",
      label: t("chart.pa.showMid"),
      kind: "boolean",
      group: "line",
      defaultValue: true,
    },
  ];
}

function behaviour(stop: "chart.pa.stopOnFill" | "chart.pa.stopOnSweep"): SettingsField[] {
  return [
    {
      path: "props.extend",
      label: t("chart.pa.extend"),
      kind: "boolean",
      group: "behavior",
      defaultValue: true,
    },
    { path: "props.stop", label: t(stop), kind: "boolean", group: "behavior", defaultValue: true },
    {
      path: "props.showLabel",
      label: t("chart.pa.showLabel"),
      kind: "boolean",
      group: "text",
      defaultValue: true,
    },
  ];
}

// ─── Registration ────────────────────────────────────────────────────────

function tools(): DrawingTool[] {
  return [
    {
      id: FVG,
      name: t("chart.pa.fvg"),
      points: 1,
      expand,
      settings: { fields: [...zoneFields(behaviour("chart.pa.stopOnFill")), ...INTERVAL_FIELDS] },
      draw: (c) => drawZone(c, fvgZone(c.drawing, c.rc.bars?.() ?? [])),
      distance: (x, y, c) => zoneDistance(c.rc, fvgZone(c.drawing, c.rc.bars?.() ?? []), x, y),
    },
    {
      id: ORDER_BLOCK,
      name: t("chart.pa.ob"),
      points: 1,
      expand,
      settings: {
        fields: [
          ...zoneFields([
            {
              path: "props.extend",
              label: t("chart.pa.extend"),
              kind: "boolean",
              group: "behavior",
              defaultValue: true,
            },
            {
              path: "props.end",
              label: t("chart.pa.end"),
              kind: "select",
              group: "behavior",
              defaultValue: "touch",
              options: [
                { value: "touch", label: t("chart.pa.endTouch") },
                { value: "break", label: t("chart.pa.endBreak") },
                { value: "never", label: t("chart.pa.endNever") },
              ],
            },
            {
              path: "props.breaker",
              label: t("chart.pa.showBreaker"),
              kind: "boolean",
              group: "behavior",
              defaultValue: true,
            },
            {
              path: "props.showLabel",
              label: t("chart.pa.showLabel"),
              kind: "boolean",
              group: "text",
              defaultValue: true,
            },
          ]),
          {
            path: "props.zone",
            label: t("chart.pa.zone"),
            kind: "select",
            group: "behavior",
            defaultValue: "wicks",
            options: [
              { value: "wicks", label: t("chart.pa.zoneWicks") },
              { value: "body", label: t("chart.pa.zoneBody") },
            ],
          },
          ...INTERVAL_FIELDS,
        ],
      },
      draw: (c) => {
        for (const zone of blockZones(c.drawing, c.rc.bars?.() ?? [])) drawZone(c, zone);
      },
      distance: (x, y, c) => {
        const hits = blockZones(c.drawing, c.rc.bars?.() ?? []).map((zone) =>
          zoneDistance(c.rc, zone, x, y),
        );
        return hits.some((hit) => hit === 0) ? 0 : null;
      },
    },
    {
      id: LIQUIDITY,
      name: t("chart.pa.liquidity"),
      points: 1,
      expand,
      // No colour of its own: it draws in the theme's brass until one is picked.
      defaultStyle: {
        lineWidth: 2,
        lineStyle: "dotted",
      },
      settings: {
        fields: [...LINE_FIELDS, ...behaviour("chart.pa.stopOnSweep"), ...INTERVAL_FIELDS],
      },
      draw: drawLiquidity,
      distance: (x, y, c) => liquidityDistance(x, y, c.rc, c.drawing),
    },
  ];
}

/** The rail's Fibonacci menu, with "Price action" between Fibonacci and Gann. */
function addToRail() {
  const groups = RAIL_GROUPS as RailGroup[];
  const fib = groups.find((g) => g.id === "fib");
  const items = fib?.items;
  if (!items || items.some((item) => item.tool === FVG)) return;
  const gann = items.findIndex((item) => item.head === "Gann");
  const at = gann < 0 ? items.length : gann;
  items.splice(
    at,
    0,
    { head: t("chart.toolMenu.priceAction") },
    ...TOOLS.map((tool) => ({ tool })),
  );
}

/** Their icons, in the library's set and in the rail's sprite if it's already on the page. */
function addIcons() {
  Object.assign(DRAWING_TOOL_ICONS as Record<string, string>, ICONS);
  const sprite = document.getElementById("oac-rail-sprite");
  if (!sprite || sprite.querySelector(`#oac-icon-${FVG}`)) return;
  const holder = document.createElement("div");
  holder.innerHTML = iconSprite([...TOOLS]);
  const into = sprite.querySelector("svg");
  for (const symbol of holder.querySelectorAll("symbol")) into?.append(symbol);
}

let registered = false;

/** Before the first chart: the tools, their icons and their place on the rail. */
export function registerPriceActionTools() {
  if (registered) return;
  registered = true;
  addIcons();
  for (const tool of tools()) registerDrawingTool(tool);
  addToRail();
}

/** Snaps each placed or moved price action drawing's handles to what its candles show. */
export function attachPriceActionSnap(widget: Widget): () => void {
  return widget.chart.on("drawing:change", ({ ids, kind, linked }) => {
    if (linked || (kind !== "add" && kind !== "update")) return;
    const bars = widget.series.getData();
    for (const id of ids) {
      const drawing = widget.draw.get(id);
      if (!drawing || !isPriceAction(drawing.tool) || drawing.locked) continue;
      const snap = snapOf(drawing, bars, kind === "add");
      if (snap === "none") {
        // A gap placed where there is none: taken back, with no undo step left
        // behind, and said why. One moved there keeps where it was put.
        if (kind === "add") {
          widget.draw.remove(id, { force: true });
          widget.context.toast(t("chart.pa.noGap"));
        }
        continue;
      }
      if (snap) {
        widget.draw.update(
          id,
          { points: snap.points, props: { ...drawing.props, side: snap.side } },
          { force: true },
        );
      }
    }
  });
}
