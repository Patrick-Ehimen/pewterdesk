import type { IPrimitive, PrimitiveHost, PrimitiveRenderContext } from "openalgo-charts";
import {
  auctionOpen,
  BIG_A_CANDLE,
  type BigSize,
  candleRowTicks,
  type FlowZone,
  fitsCandle,
  flowLevels,
  type OpenAuction,
  orderValue,
  wholeCandles,
  zoneHolds,
} from "../../lib/flowTools";
import {
  type BigOrder,
  barIndexAt,
  type FlowMinute,
  flowBarsFromMinutes,
  shortVolume,
} from "../../lib/orderFlow";
import { type Tokens, withAlpha } from "./chartTheme";
import { barWidth } from "./SessionProfiles";

// The order flow tools on the price chart: big trades as bubbles where they
// hit, the prices one side dominated as bands, and the highs and lows left
// unfinished as dashed lines. Worked out in `lib/flowTools.ts` from the
// trades the app records; these only draw, and only what the chart's candles
// have reached, so a replay shows nothing of its future.

/** Smallest and largest bubble, radius in media px. */
const BUBBLE_MIN = 4;
const BUBBLE_MAX = 22;
/** A bubble gets its value written in it from this radius. */
const BUBBLE_TEXT = 15;
/** Candles share their bubbles until they're this wide together, media px. */
const SLOT_WIDTH = 28;
/** The most zones, and the most unfinished highs and lows, drawn: the newest. */
const LEVELS_SHOWN = 40;

interface PlacedBar {
  time: number;
  high: number;
  low: number;
}

interface Bubble {
  order: BigOrder;
  x: number;
  y: number;
  r: number;
}

/** Draws the big trades, and says what one was while the pointer is on it. */
export class BigTradesLayer implements IPrimitive {
  private host: PrimitiveHost | null = null;
  private t: Tokens | undefined;
  private on = false;
  private orders: BigOrder[] = [];
  /** The most drawn on one candle, or on a few thin ones together. */
  private aCandle = 1;
  /** What the candles take of `orders`, largest first, and what it was worked out from. */
  private placed: BigOrder[] = [];
  private key = "";
  /** The value drawn at the largest size. */
  private top = 1;
  private drawn: Bubble[] = [];
  private over: BigOrder | undefined;

  /** `describe` puts a trade into words, a line each. */
  constructor(private readonly describe: (order: BigOrder) => string[]) {}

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
  /** `orders`: those big enough for `size`, from the past days and what's recorded. */
  set(on: boolean, orders: readonly BigOrder[], size: BigSize) {
    if (!on && !this.on) return;
    this.on = on;
    // The largest first, so a small one over it is still seen.
    this.orders = on ? [...orders].sort((a, b) => orderValue(b) - orderValue(a)) : [];
    this.aCandle = BIG_A_CANDLE[size];
    this.key = "";
    // One giant trade doesn't shrink the rest to dots.
    const top = this.orders[Math.floor(this.orders.length * 0.05)];
    this.top = top ? orderValue(top) : 1;
    this.host?.requestUpdate();
  }
  /** The pointer has left the chart. */
  leave() {
    this.point(undefined);
  }
  private point(order: BigOrder | undefined) {
    if (order?.time === this.over?.time && order?.side === this.over?.side) return;
    this.over = order;
    this.host?.requestUpdate();
  }

  /** Only listens: a bubble takes no clicks from the chart under it. */
  hitTest(x: number, y: number) {
    let best: Bubble | undefined;
    let nearest = Number.POSITIVE_INFINITY;
    for (const b of this.drawn) {
      const d = Math.hypot(b.x - x, b.y - y);
      if (d <= b.r + 2 && d < nearest) {
        best = b;
        nearest = d;
      }
    }
    this.point(best?.order);
    return null;
  }

  /**
   * The orders the candles take, at a price each traded near: the largest few
   * on each candle, or on each few candles where they're thin, so zooming
   * out leaves the largest and zooming in brings back the rest.
   */
  private place(
    bars: readonly PlacedBar[],
    times: readonly number[],
    seconds: number,
    spacing: number,
  ) {
    // By doubling, so a small zoom doesn't reshuffle them.
    const wide = 2 ** Math.max(0, Math.ceil(Math.log2(SLOT_WIDTH / Math.max(0.1, spacing))));
    const last = bars.at(-1) as PlacedBar;
    const key = `${times[0]}|${last.time}|${bars.length}|${last.high}|${last.low}|${seconds}|${wide}`;
    if (key === this.key) return;
    this.key = key;
    const end = (last.time + seconds) * 1000;
    const taken = new Map<number, number>();
    this.placed = this.orders.filter((order) => {
      if (order.time >= end) return false;
      const at = barIndexAt(times, order.time / 1000, seconds);
      if (at === undefined) return false;
      const i = Math.min(bars.length - 1, Math.floor(at + 0.5));
      const bar = bars[i] as PlacedBar;
      // By time, not place in the list, which older candles loading would shift.
      const slot = Math.floor(bar.time / (seconds * wide));
      const n = taken.get(slot) ?? 0;
      if (n >= this.aCandle || !fitsCandle(order, bar)) return false;
      taken.set(slot, n + 1);
      return true;
    });
  }

  draw(ctx: CanvasRenderingContext2D, rc: PrimitiveRenderContext) {
    this.drawn = [];
    const t = this.t;
    const bars = rc.bars?.() ?? [];
    const last = bars.at(-1);
    if (!this.on || !t || !last || this.orders.length === 0) return;
    const times = bars.map((b) => b.time);
    const seconds = barWidth(bars);
    this.place(bars, times, seconds, rc.timeScale.indexToX(1) - rc.timeScale.indexToX(0));
    const { dpr } = rc;
    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const font = t.font || "monospace";
    for (const order of this.placed) {
      const at = barIndexAt(times, order.time / 1000, seconds);
      if (at === undefined) continue;
      const x = rc.timeScale.indexToX(at);
      if (x < -BUBBLE_MAX || x > rc.plotWidth + BUBBLE_MAX) continue;
      const y = rc.priceScale.priceToY(order.price);
      const share = Math.min(1, orderValue(order) / this.top);
      const r = BUBBLE_MIN + (BUBBLE_MAX - BUBBLE_MIN) * Math.sqrt(share) * share;
      const color = order.side === "buy" ? t.up : t.down;
      const active = this.over?.time === order.time && this.over.side === order.side;
      ctx.beginPath();
      ctx.arc(x * dpr, y * dpr, r * dpr, 0, Math.PI * 2);
      ctx.fillStyle = withAlpha(color, active ? 0.55 : 0.28);
      ctx.fill();
      ctx.strokeStyle = active ? t.line : withAlpha(color, 0.95);
      ctx.lineWidth = Math.max(1, dpr);
      ctx.stroke();
      this.drawn.push({ order, x, y, r });
    }
    // Over every bubble, the largest first; one that would cover another goes without.
    ctx.font = `${Math.round(10 * dpr)}px ${font}`;
    ctx.fillStyle = t.line;
    const named: Bubble[] = [];
    for (const b of this.drawn) {
      if (b.r < BUBBLE_TEXT) continue;
      if (named.some((n) => Math.abs(n.x - b.x) < 34 && Math.abs(n.y - b.y) < 13)) continue;
      named.push(b);
      ctx.fillText(shortVolume(orderValue(b.order)), b.x * dpr, b.y * dpr);
    }
    const shown = this.drawn.find(
      (b) => b.order.time === this.over?.time && b.order.side === this.over.side,
    );
    if (shown) this.card(ctx, shown, t, dpr, rc.plotWidth, font);
    ctx.restore();
  }

  private card(
    ctx: CanvasRenderingContext2D,
    b: Bubble,
    t: Tokens,
    dpr: number,
    plotWidth: number,
    font: string,
  ) {
    const lines = this.describe(b.order);
    ctx.font = `${Math.round(11 * dpr)}px ${font}`;
    ctx.textAlign = "left";
    const pad = 8;
    const step = 16;
    const width = Math.max(...lines.map((l) => ctx.measureText(l).width / dpr)) + pad * 2;
    const height = lines.length * step + pad;
    // Beside the bubble, on whichever side has the room, and never off the top.
    const left = b.x + b.r + 8 + width > plotWidth ? b.x - b.r - 8 - width : b.x + b.r + 8;
    const top = Math.max(4, b.y - height / 2);
    ctx.fillStyle = t.bg;
    ctx.strokeStyle = t.border;
    ctx.lineWidth = Math.max(1, dpr);
    ctx.beginPath();
    ctx.roundRect(left * dpr, top * dpr, width * dpr, height * dpr, 6 * dpr);
    ctx.fill();
    ctx.stroke();
    lines.forEach((line, i) => {
      ctx.fillStyle = i === 0 ? (b.order.side === "buy" ? t.up : t.down) : t.line;
      ctx.fillText(line, (left + pad) * dpr, (top + pad / 2 + step * (i + 0.5)) * dpr);
    });
  }
}

/** Draws the zones and unfinished highs and lows price hasn't been back through. */
export class FlowLevelsLayer implements IPrimitive {
  private host: PrimitiveHost | null = null;
  private t: Tokens | undefined;
  private zonesOn = false;
  private auctionsOn = false;
  private tick = 0;
  private minutes: readonly FlowMinute[] = [];
  /** The whole minutes the levels were last worked out from: they only change with those. */
  private whole = "";
  private key = "";
  private zones: FlowZone[] = [];
  private auctions: OpenAuction[] = [];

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
  setTick(tick: number) {
    this.tick = tick;
    this.host?.requestUpdate();
  }
  set(zones: boolean, auctions: boolean, minutes: readonly FlowMinute[]) {
    const was = this.zonesOn || this.auctionsOn;
    this.zonesOn = zones;
    this.auctionsOn = auctions;
    this.minutes = zones || auctions ? minutes : [];
    let count = 0;
    let sum = 0;
    for (const m of this.minutes) {
      if (!m.complete) continue;
      count++;
      sum += m.start / 60_000;
    }
    this.whole = `${count}|${sum}`;
    if (count === 0) this.key = "";
    if (was || zones || auctions) this.host?.requestUpdate();
  }

  draw(ctx: CanvasRenderingContext2D, rc: PrimitiveRenderContext) {
    const t = this.t;
    const bars = rc.bars?.() ?? [];
    const last = bars.at(-1);
    if ((!this.zonesOn && !this.auctionsOn) || !t || !last || this.minutes.length === 0) return;
    const tick = this.tick > 0 ? this.tick : 0.01;
    const seconds = barWidth(bars);
    const key = `${this.whole}|${seconds}|${tick}|${last.time}`;
    if (key !== this.key) {
      this.key = key;
      const whole = wholeCandles(this.minutes, seconds);
      const candles = bars.filter((b) => whole.has(b.time));
      const levels = flowLevels(
        candles,
        flowBarsFromMinutes(this.minutes, seconds, tick),
        tick,
        candleRowTicks(candles, tick),
      );
      this.zones = levels.zones;
      this.auctions = levels.auctions;
    }
    const index = new Map(bars.map((b, i) => [b.time, i]));
    const y = (price: number) => rc.priceScale.priceToY(price);
    const x = (i: number) => rc.timeScale.indexToX(i);
    const right = Math.min(rc.plotWidth, x(bars.length - 0.5));
    const { dpr } = rc;
    ctx.save();
    ctx.lineWidth = Math.max(1, dpr);
    if (this.zonesOn) {
      const open = this.zones.filter((z) => {
        const i = index.get(z.time);
        return i !== undefined && zoneHolds(z, bars, i);
      });
      for (const z of open.slice(-LEVELS_SHOWN)) {
        const left = x(index.get(z.time) as number);
        if (left >= right) continue;
        const top = y(z.top);
        const height = Math.max(1, y(z.bottom) - top);
        const color = z.side === "buy" ? t.up : t.down;
        ctx.fillStyle = withAlpha(color, 0.16);
        ctx.fillRect(left * dpr, top * dpr, (right - left) * dpr, height * dpr);
        // The far edge: past it, the zone is gone.
        const edge = (z.side === "buy" ? top + height : top) * dpr;
        ctx.strokeStyle = withAlpha(color, 0.7);
        ctx.beginPath();
        ctx.moveTo(left * dpr, edge);
        ctx.lineTo(right * dpr, edge);
        ctx.stroke();
      }
    }
    if (this.auctionsOn) {
      const open = this.auctions.filter((a) => {
        const i = index.get(a.time);
        return i !== undefined && auctionOpen(a, bars, i);
      });
      ctx.setLineDash([5 * dpr, 4 * dpr]);
      ctx.strokeStyle = t.info;
      ctx.fillStyle = t.info;
      for (const a of open.slice(-LEVELS_SHOWN)) {
        const left = x(index.get(a.time) as number);
        if (left >= right) continue;
        const at = y(a.price) * dpr;
        ctx.beginPath();
        ctx.moveTo(left * dpr, at);
        ctx.lineTo(right * dpr, at);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(left * dpr, at, 2.5 * dpr, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }
}
