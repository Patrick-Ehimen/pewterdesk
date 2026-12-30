import type { Bar, IPrimitive, PrimitiveHost, PrimitiveRenderContext } from "openalgo-charts";
import { INTERVAL_MS } from "../../lib/chart";
import { readColor } from "../../lib/chartColors";
import {
  chartNow,
  closesAt,
  type KeyLevel,
  type KeyLevelId,
  keyLevels,
  LONGER,
  type LongerCandle,
  type LongerInterval,
  longerCandles,
  longerFor,
  NAKED,
  type NakedLevel,
  nakedLevels,
  nearestLevels,
  type OpenGap,
  type OpeningRange,
  openGaps,
  openingRanges,
  placeOf,
  SESSION_FINE,
  type SessionBox,
  type SessionId,
  type SwingProfile,
  sessionBoxes,
  sessionsByFine,
  swingProfiles,
} from "../../lib/chartLevels";
import type { FlowTools, KeyPart, LevelPart } from "../../lib/flowTools";
import { type Tokens, tagColor, withAlpha } from "./chartTheme";
import { barWidth } from "./SessionProfiles";

// The levels and structure the chart marks by itself, behind the candles,
// and other markets drawn over them. Worked out in `lib/chartLevels.ts` from
// candles alone, and only from what the chart has on screen, so a bar replay
// shows them as they stood then. These only draw.

/** What each needs of the Order flow menu's settings. */
export type LevelSettings = Pick<
  FlowTools,
  | "keyLevels"
  | "sessions"
  | "sessionColors"
  | "opening"
  | "naked"
  | "nakedBack"
  | "nakedValue"
  | "gaps"
  | "swings"
  | "longer"
  | "longerBy"
  | "levelColors"
>;

/** The levels' words, put in by the chart, which has the language. */
export interface LevelWords {
  key: (id: KeyLevelId) => string;
  session: (id: SessionId) => string;
  openingHigh: string;
  openingLow: string;
  naked: (level: NakedLevel) => string;
}

const GAPS_SHOWN = 20;
const NAKED_SHOWN = 10;
const SWINGS_SHOWN = 8;
/** The hues sessions are told apart by until the trader picks others, clear of buy, sell and brass. */
export const SESSION_HUE: Record<SessionId, number> = { asia: 250, europe: 310, us: 200 };
/** How solid a session's box is until the trader sets it, and its outline at the least. */
export const SESSION_FILL = 0.07;
const SESSION_EDGE = 0.45;
/**
 * Each part's colour until the trader picks one, by its token, and how solid:
 * an area's fill, or a line. What goes with it follows (a gap's middle line,
 * a longer candle's outline), and its name is always solid.
 */
export const PART_LOOK: Record<LevelPart, { token: keyof Tokens; css: string; alpha: number }> = {
  day: { token: "line", css: "var(--pd-text)", alpha: 0.85 },
  week: { token: "info", css: "var(--pd-info)", alpha: 0.85 },
  month: { token: "brass", css: "var(--pd-brass)", alpha: 0.85 },
  opening: { token: "warning", css: "var(--pd-warning)", alpha: 0.9 },
  nakedPoc: { token: "muted", css: "var(--pd-pewter)", alpha: 0.95 },
  nakedValue: { token: "muted", css: "var(--pd-pewter)", alpha: 0.5 },
  gapUp: { token: "up", css: "var(--pd-candle-up, var(--pd-buy))", alpha: 0.14 },
  gapDown: { token: "down", css: "var(--pd-candle-down, var(--pd-sell))", alpha: 0.14 },
  swing: { token: "muted", css: "var(--pd-pewter)", alpha: 0.38 },
  swingPoc: { token: "brass", css: "var(--pd-brass)", alpha: 0.9 },
  longerUp: { token: "up", css: "var(--pd-candle-up, var(--pd-buy))", alpha: 0.1 },
  longerDown: { token: "down", css: "var(--pd-candle-down, var(--pd-sell))", alpha: 0.1 },
};
/** The hues of the markets compared, in turn. */
export const COMPARE_HUES = [250, 330, 195] as const;
/** Bars, and the longest profile row, of a swing's width. */
const PROFILE_WIDTH = 0.45;

interface Label {
  text: string;
  color: string;
  y: number;
}

/** The first of `times` at or after `time`. */
function firstAt(times: readonly number[], time: number): number {
  let lo = 0;
  let hi = times.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((times[mid] as number) < time) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Changes when a candle opens, or the newest makes a high or low: all the levels go by. */
const keyPart = (id: KeyLevelId): KeyPart =>
  id.startsWith("day") ? "day" : id.startsWith("week") ? "week" : "month";

const barsKey = (bars: readonly Bar[]) => {
  const last = bars.at(-1);
  return last ? `${bars[0]?.time}|${bars.length}|${last.time}|${last.high}|${last.low}` : "";
};

export class ChartLevelsLayer implements IPrimitive {
  private host: PrimitiveHost | null = null;
  private t: Tokens | undefined;
  private on: LevelSettings | undefined;
  private hidden: readonly KeyPart[] = [];
  private days: readonly Bar[] = [];
  private halves: readonly Bar[] = [];
  private fine: readonly Bar[] = [];
  private key = "";
  private found: {
    key: KeyLevel[];
    sessions: SessionBox[];
    opening: OpeningRange[];
    naked: NakedLevel[];
    gaps: OpenGap[];
    swings: SwingProfile[];
    longer: LongerCandle[];
  } = { key: [], sessions: [], opening: [], naked: [], gaps: [], swings: [], longer: [] };

  constructor(private readonly words: LevelWords) {}

  attached(host: PrimitiveHost) {
    this.host = host;
  }
  detached() {
    this.host = null;
  }
  zOrder() {
    return "bottom" as const;
  }
  setColors(t: Tokens) {
    this.t = t;
    this.host?.requestUpdate();
  }
  /** Which to draw, nothing without it; and the key levels hidden on this timeframe. */
  set(on: LevelSettings | undefined, hidden: readonly KeyPart[] = []) {
    if (!on && !this.on) return;
    this.hidden = hidden;
    this.on = on;
    this.key = "";
    this.host?.requestUpdate();
  }
  /** Daily candles, for the key levels, and those of `NAKED` for the naked ones. */
  setCandles(days: readonly Bar[], fine: readonly Bar[]) {
    this.days = days;
    this.fine = fine;
    this.key = "";
    if (this.on) this.host?.requestUpdate();
  }

  /** Half-hour candles, for the sessions on a chart whose own are too long. */
  setSessionCandles(bars: readonly Bar[]) {
    this.halves = bars;
    if (this.on?.sessions) this.host?.requestUpdate();
  }

  private work(on: LevelSettings, bars: readonly Bar[], seconds: number) {
    const key = `${barsKey(bars)}|${seconds}|${barsKey(this.halves)}`;
    if (key === this.key) return;
    this.key = key;
    const last = bars.at(-1) as Bar;
    const longer: LongerInterval | undefined =
      on.longerBy === "auto" ? longerFor(seconds) : on.longerBy;
    // What price did since a level was left, on this chart's own candles too:
    // the shorter ones are read only now and then.
    const untouched = (l: NakedLevel) =>
      !bars.some((b) => b.time >= l.from && b.low <= l.price && b.high >= l.price);
    const back = NAKED[on.nakedBack];
    // Its last second: a candle just closed doesn't close the day with it.
    const now = chartNow(last.time, seconds) - 1;
    const naked = () =>
      nakedLevels(this.fine, INTERVAL_MS[back.interval] / 1000, now, back).filter(
        (l) => (on.nakedValue || l.kind === "poc") && untouched(l),
      );
    this.found = {
      key: on.keyLevels
        ? keyLevels(this.days, last.time).filter((l) => !this.hidden.includes(keyPart(l.id)))
        : [],
      sessions: on.sessions ? this.sessions(bars, seconds, now) : [],
      opening: on.opening ? openingRanges(bars, seconds) : [],
      naked: on.naked ? nearestLevels(naked(), last.close, NAKED_SHOWN) : [],
      gaps: on.gaps ? openGaps(bars, GAPS_SHOWN) : [],
      swings: on.swings ? swingProfiles(bars, SWINGS_SHOWN) : [],
      longer:
        on.longer && longer && LONGER[longer] > seconds ? longerCandles(bars, LONGER[longer]) : [],
    };
  }

  private sessions(bars: readonly Bar[], seconds: number, now: number): SessionBox[] {
    if (!sessionsByFine(seconds)) return sessionBoxes(bars, seconds);
    // Nothing past the newest candle on screen: a replay's future.
    return sessionBoxes(
      this.halves.filter((b) => b.time <= now),
      SESSION_FINE,
    );
  }

  draw(ctx: CanvasRenderingContext2D, rc: PrimitiveRenderContext) {
    const { t, on } = this;
    const bars = rc.bars?.() ?? [];
    if (!on || !t || bars.length === 0) return;
    const seconds = barWidth(bars);
    this.work(on, bars, seconds);
    const times = bars.map((b) => b.time);
    const { dpr, plotWidth } = rc;
    const x = (i: number) => rc.timeScale.indexToX(i);
    const y = (price: number) => rc.priceScale.priceToY(price);
    /** Where a time's first candle begins. */
    const at = (time: number) => x(firstAt(times, time) - 0.5);
    /** Where a session begins or ends: on long candles, part way through one. */
    const edge = (time: number) =>
      sessionsByFine(seconds) ? x(placeOf(times, seconds, time) - 0.5) : at(time);
    const right = Math.min(plotWidth, x(bars.length - 0.5));
    const rect = (l: number, top: number, r: number, bottom: number) =>
      [l * dpr, top * dpr, (r - l) * dpr, Math.max(1, (bottom - top) * dpr)] as const;
    const line = (l: number, r: number, atY: number) => {
      ctx.beginPath();
      ctx.moveTo(l * dpr, atY * dpr);
      ctx.lineTo(r * dpr, atY * dpr);
      ctx.stroke();
    };
    const seen = (l: number, r: number) => r > 0 && l < plotWidth;
    const f = this.found;
    const labels: Label[] = [];
    /** A part's colour at `times` its opacity, or solid. */
    const part = (id: LevelPart, times?: number) => {
      const picked = on.levelColors[id];
      const own = picked ? readColor(picked) : undefined;
      const look = PART_LOOK[id];
      const alpha = times === undefined ? 1 : Math.min(1, (own?.alpha ?? look.alpha) * times);
      return withAlpha(own?.hex ?? t[look.token], alpha);
    };
    ctx.save();
    ctx.lineWidth = Math.max(1, dpr);
    ctx.font = `${Math.round(10 * dpr)}px ${t.font || "monospace"}`;
    ctx.textBaseline = "middle";

    for (const c of f.longer) {
      const l = x(c.from - 0.5);
      const r = x(c.to + 0.5);
      if (!seen(l, r)) continue;
      const id = c.close >= c.open ? "longerUp" : "longerDown";
      const inset = Math.min(2, (r - l) * 0.1);
      ctx.fillStyle = part(id, 1);
      ctx.fillRect(
        ...rect(l + inset, y(Math.max(c.open, c.close)), r - inset, y(Math.min(c.open, c.close))),
      );
      ctx.strokeStyle = part(id, 4);
      ctx.strokeRect(...rect(l + inset, y(c.high), r - inset, y(c.low)));
    }

    for (const s of f.sessions) {
      const l = edge(s.start);
      const r = Math.min(edge(s.end), right);
      if (!seen(l, r) || r <= l) continue;
      const picked = on.sessionColors[s.id];
      const own = picked ? readColor(picked) : undefined;
      const fill = own?.alpha ?? SESSION_FILL;
      const color = (alpha: number) =>
        own ? withAlpha(own.hex, alpha) : tagColor(t, SESSION_HUE[s.id], alpha);
      ctx.fillStyle = color(fill);
      ctx.fillRect(...rect(l, y(s.high), r, y(s.low)));
      ctx.strokeStyle = color(Math.max(SESSION_EDGE, fill));
      ctx.strokeRect(...rect(l, y(s.high), r, y(s.low)));
      const name = this.words.session(s.id);
      if (ctx.measureText(name).width / dpr + 8 < r - l) {
        ctx.fillStyle = color(1);
        ctx.fillText(name, (l + 4) * dpr, (y(s.high) - 7) * dpr);
      }
    }

    for (const g of f.gaps) {
      const l = x(g.index - 0.5);
      if (!seen(l, right)) continue;
      const id = g.side === "bull" ? "gapUp" : "gapDown";
      ctx.fillStyle = part(id, 1);
      ctx.fillRect(...rect(l, y(g.top), right, y(g.bottom)));
      ctx.strokeStyle = part(id, 3.5);
      ctx.setLineDash([2 * dpr, 3 * dpr]);
      line(l, right, y((g.top + g.bottom) / 2));
      ctx.setLineDash([]);
    }

    for (const s of f.swings) {
      const l = x(s.from);
      const r = x(s.to + 0.5);
      if (!seen(l, r)) continue;
      const room = (r - l) * PROFILE_WIDTH;
      const { rows, max, poc, valueLow, valueHigh } = s.profile;
      rows.forEach((row, i) => {
        const volume = row.up + row.down;
        if (!(volume > 0) || !(max > 0)) return;
        const top = y(row.high);
        const height = Math.max(1, y(row.low) - top - 0.5);
        ctx.fillStyle = part("swing", i >= valueLow && i <= valueHigh ? 1 : 0.5);
        ctx.fillRect(...rect(l, top, l + (volume / max) * room, top + height));
      });
      const most = rows[poc];
      if (most) {
        ctx.strokeStyle = part("swingPoc", 1);
        line(l, r, y((most.low + most.high) / 2));
      }
    }

    for (const o of f.opening) {
      const l = at(o.start);
      const r = Math.min(at(o.end), right);
      if (!seen(l, r) || r <= l) continue;
      const today = o === f.opening.at(-1);
      ctx.fillStyle = part("opening", 0.09);
      ctx.fillRect(...rect(l, y(o.high), Math.min(at(o.start + 3600), r), y(o.low)));
      ctx.strokeStyle = part("opening", today ? 1 : 0.5);
      line(l, r, y(o.high));
      line(l, r, y(o.low));
      if (today) {
        labels.push({ text: this.words.openingHigh, color: part("opening"), y: y(o.high) });
        labels.push({ text: this.words.openingLow, color: part("opening"), y: y(o.low) });
      }
    }

    ctx.setLineDash([4 * dpr, 4 * dpr]);
    for (const n of f.naked) {
      const l = Math.max(0, at(n.from));
      if (l >= right) continue;
      const id = n.kind === "poc" ? "nakedPoc" : "nakedValue";
      ctx.strokeStyle = part(id, 1);
      line(l, plotWidth, y(n.price));
      labels.push({ text: this.words.naked(n), color: part(id), y: y(n.price) });
    }
    ctx.setLineDash([]);

    for (const k of f.key) {
      const l = Math.max(0, at(k.from));
      const id = keyPart(k.id);
      ctx.strokeStyle = part(id, 1);
      line(l, plotWidth, y(k.price));
      labels.push({ text: this.words.key(k.id), color: part(id), y: y(k.price) });
    }

    this.label(ctx, labels, t, rc);
    ctx.restore();
  }

  /** Each level's name on its line at the right edge; those too close to part sit side by side. */
  private label(
    ctx: CanvasRenderingContext2D,
    labels: readonly Label[],
    t: Tokens,
    rc: PrimitiveRenderContext,
  ) {
    const { dpr, plotWidth, plotHeight } = rc;
    const placed: { left: number; right: number; y: number }[] = [];
    ctx.textAlign = "left";
    for (const l of labels) {
      if (l.y < 0 || l.y > plotHeight) continue;
      const width = ctx.measureText(l.text).width / dpr + 8;
      let right = plotWidth - 6;
      for (;;) {
        const hit = placed.find(
          (p) => Math.abs(p.y - l.y) < 14 && right > p.left && right - width < p.right,
        );
        if (!hit) break;
        right = hit.left - 4;
      }
      if (right - width < 0) continue;
      placed.push({ left: right - width, right, y: l.y });
      ctx.fillStyle = withAlpha(t.bg, 0.85);
      ctx.fillRect((right - width) * dpr, (l.y - 7) * dpr, width * dpr, 14 * dpr);
      ctx.fillStyle = l.color;
      ctx.fillText(l.text, (right - width + 4) * dpr, l.y * dpr);
    }
  }
}

/** Another market drawn over the chart's. */
export interface Compared {
  id: string;
  name: string;
  bars: readonly Bar[];
}

/**
 * Other markets as lines over the candles, each starting on this market's
 * price at the left edge and moving by its own percentages from there: how
 * they did against each other over what's on screen.
 */
export class CompareLayer implements IPrimitive {
  private host: PrimitiveHost | null = null;
  private t: Tokens | undefined;
  private markets: readonly Compared[] = [];
  private closes: (number | undefined)[][] = [];
  private key = "";
  /** The prices last drawn between, so the scale makes room for them. */
  private span: { min: number; max: number } | null = null;

  attached(host: PrimitiveHost) {
    this.host = host;
  }
  detached() {
    this.host = null;
  }
  zOrder() {
    return "normal" as const;
  }
  setColors(t: Tokens) {
    this.t = t;
    this.host?.requestUpdate();
  }
  set(markets: readonly Compared[]) {
    if (markets.length === 0 && this.markets.length === 0) return;
    this.markets = markets;
    this.key = "";
    if (markets.length === 0) this.span = null;
    this.host?.requestUpdate();
  }
  autoscaleInfo() {
    return this.span;
  }

  draw(ctx: CanvasRenderingContext2D, rc: PrimitiveRenderContext) {
    const t = this.t;
    const bars = rc.bars?.() ?? [];
    if (!t || this.markets.length === 0 || bars.length < 2) return;
    const last = bars.at(-1) as Bar;
    const key = `${bars[0]?.time}|${bars.length}|${last.time}`;
    if (key !== this.key) {
      this.key = key;
      const times = bars.map((b) => b.time);
      this.closes = this.markets.map((m) => closesAt(m.bars, times));
    }
    const { dpr, plotWidth } = rc;
    const x0 = rc.timeScale.indexToX(0);
    const spacing = rc.timeScale.indexToX(1) - x0;
    if (!(spacing > 0)) return;
    const first = Math.max(0, Math.ceil(-x0 / spacing));
    const end = Math.min(bars.length - 1, Math.floor((plotWidth - x0) / spacing));
    if (end <= first) return;
    let low = Number.POSITIVE_INFINITY;
    let high = Number.NEGATIVE_INFINITY;
    for (let i = first; i <= end; i++) {
      low = Math.min(low, (bars[i] as Bar).low);
      high = Math.max(high, (bars[i] as Bar).high);
    }
    let min = low;
    let max = high;
    const ends: { text: string; color: string; y: number }[] = [];
    ctx.save();
    ctx.lineWidth = Math.max(1, 1.5 * dpr);
    ctx.lineJoin = "round";
    this.markets.forEach((m, n) => {
      const closes = this.closes[n] ?? [];
      let from = first;
      while (from <= end && !closes[from]) from++;
      const base = closes[from];
      if (!base || from >= end) return;
      const scale = (bars[from] as Bar).close / base;
      const color = tagColor(t, COMPARE_HUES[n % COMPARE_HUES.length] as number);
      ctx.strokeStyle = color;
      ctx.beginPath();
      let to = base;
      for (let i = from; i <= end; i++) {
        const close = closes[i];
        if (!close) continue;
        to = close;
        min = Math.min(min, close * scale);
        max = Math.max(max, close * scale);
        const px = rc.timeScale.indexToX(i) * dpr;
        const py = rc.priceScale.priceToY(close * scale) * dpr;
        if (i === from) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
      const change = (to / base - 1) * 100;
      ends.push({
        text: `${m.name} ${change >= 0 ? "+" : "−"}${Math.abs(change).toFixed(2)}%`,
        color,
        y: rc.priceScale.priceToY(to * scale),
      });
    });
    ctx.font = `${Math.round(11 * dpr)}px ${t.font || "monospace"}`;
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    const right = plotWidth - 6;
    let above = Number.NEGATIVE_INFINITY;
    for (const e of ends.sort((a, b) => a.y - b.y)) {
      const at = Math.max(e.y, above + 16);
      above = at;
      const width = ctx.measureText(e.text).width / dpr + 8;
      ctx.fillStyle = withAlpha(t.bg, 0.85);
      ctx.fillRect((right - width) * dpr, (at - 8) * dpr, width * dpr, 16 * dpr);
      ctx.fillStyle = e.color;
      ctx.fillText(e.text, (right - 4) * dpr, at * dpr);
    }
    ctx.restore();
    // Room for them, but never so much that the candles go flat.
    const room = (high - low) * 1.5;
    min = Math.max(min, low - room);
    max = Math.min(max, high + room);
    const was = this.span;
    const near = (a: number, b: number) => Math.abs(a - b) <= (high - low) * 0.01;
    if (!was || !near(was.min, min) || !near(was.max, max)) {
      this.span = { min, max };
      this.host?.requestUpdate();
    }
  }
}
