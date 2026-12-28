import {
  type Bar,
  getChartType,
  type IPrimitive,
  type PrimitiveHost,
  type PrimitiveRenderContext,
  registerChartType,
} from "openalgo-charts";
import {
  type BookSample,
  barIndexAt,
  type FlowBar,
  type FlowMinute,
  type FootprintBar,
  flowBarsFromMinutes,
  footprintBar,
  heatScale,
  rowTicksFor,
  shortVolume,
} from "../../lib/orderFlow";
import { type Tokens, withAlpha } from "./chartTheme";
import { barWidth } from "./SessionProfiles";

// Order flow on the price chart, after Bookmap's and the footprint charts
// of Sierra Chart and Quantower: a Footprint chart type (each candle's
// volume at price, sellers against buyers, from trades added up by the
// minute) and the order book's history drawn behind the candles as a
// heatmap (samples of the book). The app records both and hands them over;
// these layers only draw.

export const FOOTPRINT_TYPE = "footprint";

let registered = false;

/** Puts the Footprint type in the library's list. Before a chart restores a layout that uses it. */
export function registerFootprintType() {
  if (registered) return;
  registered = true;
  // No candles of the library's: the layer draws each bar, its cells or a candle.
  registerChartType(FOOTPRINT_TYPE, {
    defaultStyle: getChartType("candlestick").defaultStyle,
    isPriceSeries: true,
    draw: () => {},
    extents: (bar) => ({ min: bar.low, max: bar.high }),
  });
}

interface Colors {
  up: string;
  down: string;
  text: string;
  line: string;
  font: string;
}

const colorsOf = (t: Tokens): Colors => ({
  up: t.up,
  down: t.down,
  text: t.text,
  line: t.line,
  font: t.font || "monospace",
});

/** The bars on screen: their first and last index. */
function onScreen(rc: PrimitiveRenderContext, bars: readonly Bar[]) {
  const { from, to } = rc.timeScale.visibleRange();
  return {
    first: Math.max(0, Math.floor(from)),
    last: Math.min(bars.length - 1, Math.ceil(to)),
  };
}

/** Cells get their numbers once a bar is this wide, in media px. */
const NUMBERS_FROM_PX = 46;

/** Draws a footprint for each bar it has trades for, a plain candle for the rest. */
export class FootprintLayer implements IPrimitive {
  private host: PrimitiveHost | null = null;
  private colors: Colors | undefined;
  private tick = 0;
  private minutes: readonly FlowMinute[] = [];
  /** Counts each new set of minutes, so the bars are worked out again. */
  private version = 0;
  /** What the bars were last worked out from. */
  private key = "";
  private bars = new Map<number, FlowBar>();
  private built = new Map<number, FootprintBar>();
  private builtKey = "";
  private wanted: boolean | undefined;

  /**
   * `type` reads the chart type now picked; `onWanted` hears whether the
   * footprint is on screen, so the trades are collected only then.
   */
  constructor(
    private readonly type: () => string,
    private readonly onWanted: (on: boolean) => void,
  ) {}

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
    this.colors = colorsOf(t);
    this.host?.requestUpdate();
  }
  setTick(tick: number) {
    if (tick === this.tick) return;
    this.tick = tick;
    this.host?.requestUpdate();
  }
  /** The market's trades, a minute at a time. */
  setMinutes(minutes: readonly FlowMinute[]) {
    if (minutes === this.minutes) return;
    this.minutes = minutes;
    this.version++;
    this.host?.requestUpdate();
  }

  private report(on: boolean) {
    if (on === this.wanted) return;
    this.wanted = on;
    queueMicrotask(() => this.onWanted(on));
  }

  draw(ctx: CanvasRenderingContext2D, rc: PrimitiveRenderContext) {
    const on = this.type() === FOOTPRINT_TYPE;
    this.report(on);
    const colors = this.colors;
    if (!on || !colors) return;
    const bars = rc.bars?.() ?? [];
    if (bars.length === 0) return;
    const tick = this.tick > 0 ? this.tick : 0.01;
    const seconds = barWidth(bars);
    const key = `${seconds}|${tick}|${this.version}`;
    if (key !== this.key) {
      this.key = key;
      this.bars = flowBarsFromMinutes(this.minutes, seconds, tick);
      this.built.clear();
    }

    const { dpr } = rc;
    const y = (price: number) => rc.priceScale.priceToY(price);
    const { first, last: end } = onScreen(rc, bars);
    // A row about 14px tall at this zoom, on a round number of ticks.
    let high = -Infinity;
    let low = Infinity;
    for (let i = first; i <= end; i++) {
      const b = bars[i] as Bar;
      high = Math.max(high, b.high);
      low = Math.min(low, b.low);
    }
    const span = Math.abs(y(low) - y(high));
    const perPx = span > 0 ? (high - low) / span : 0;
    const rowTicks = rowTicksFor(perPx, tick);
    if (`${rowTicks}` !== this.builtKey) {
      this.builtKey = `${rowTicks}`;
      this.built.clear();
    }
    const spacing = rc.timeScale.barSpacing;
    const half = Math.max(1, spacing * 0.45);
    const fontPx = Math.max(8, Math.min(11, spacing / 6));
    ctx.save();
    ctx.font = `${Math.round(fontPx * dpr)}px ${colors.font}`;
    ctx.textBaseline = "middle";
    for (let i = first; i <= end; i++) {
      const b = bars[i] as Bar;
      const x = rc.timeScale.indexToX(i);
      const up = b.close >= b.open;
      const flow = this.bars.get(b.time);
      if (!flow) {
        this.candle(ctx, b, x, half, up, colors, dpr, y);
        continue;
      }
      let fp = this.built.get(b.time);
      if (!fp) {
        fp = footprintBar(flow, tick, rowTicks);
        this.built.set(b.time, fp);
      }
      this.footprint(ctx, b, fp, x, half, tick * rowTicks, colors, dpr, y, fontPx);
    }
    ctx.restore();
  }

  private candle(
    ctx: CanvasRenderingContext2D,
    b: Bar,
    x: number,
    half: number,
    up: boolean,
    colors: Colors,
    dpr: number,
    y: (p: number) => number,
  ) {
    const color = up ? colors.up : colors.down;
    const w = Math.max(1, half * 0.7);
    ctx.fillStyle = color;
    ctx.fillRect(
      Math.round((x - 0.5) * dpr),
      y(b.high) * dpr,
      Math.max(1, dpr),
      (y(b.low) - y(b.high)) * dpr,
    );
    const top = y(Math.max(b.open, b.close));
    const height = Math.max(1, y(Math.min(b.open, b.close)) - top);
    ctx.fillRect((x - w) * dpr, top * dpr, w * 2 * dpr, height * dpr);
  }

  private footprint(
    ctx: CanvasRenderingContext2D,
    b: Bar,
    fp: FootprintBar,
    x: number,
    half: number,
    row: number,
    colors: Colors,
    dpr: number,
    y: (p: number) => number,
    fontPx: number,
  ) {
    const up = b.close >= b.open;
    // The candle as a thin line down the left: its range and its body.
    const left = x - half;
    ctx.fillStyle = up ? colors.up : colors.down;
    ctx.fillRect(left * dpr, y(b.high) * dpr, Math.max(1, dpr), (y(b.low) - y(b.high)) * dpr);
    const bodyTop = y(Math.max(b.open, b.close));
    ctx.fillRect(
      left * dpr,
      bodyTop * dpr,
      3 * dpr,
      Math.max(1, y(Math.min(b.open, b.close)) - bodyTop) * dpr,
    );
    const cellsLeft = left + 5;
    const width = x + half - cellsLeft;
    if (width <= 1) return;
    const numbers = half * 2 >= NUMBERS_FROM_PX;
    let most = 0;
    let mostDelta = 0;
    for (const c of fp.cells) {
      most = Math.max(most, c.buy, c.sell);
      mostDelta = Math.max(mostDelta, Math.abs(c.buy - c.sell));
    }
    fp.cells.forEach((c, i) => {
      const top = y(c.price + row);
      const bottom = y(c.price);
      const h = Math.max(1, bottom - top - 0.5);
      const delta = c.buy - c.sell;
      if (numbers) {
        // Shaded by its delta, numbers on top: sellers x buyers.
        if (mostDelta > 0 && delta !== 0) {
          const alpha = 0.08 + 0.42 * (Math.abs(delta) / mostDelta);
          ctx.fillStyle = withAlpha(delta > 0 ? colors.up : colors.down, alpha);
          ctx.fillRect(cellsLeft * dpr, top * dpr, width * dpr, h * dpr);
        }
        if (h >= fontPx * 0.8) {
          const mid = (top + h / 2) * dpr;
          const centre = cellsLeft + width / 2;
          ctx.textAlign = "right";
          ctx.fillStyle = c.sellImbalance ? colors.down : colors.text;
          ctx.fillText(shortVolume(c.sell), (centre - 3) * dpr, mid);
          ctx.textAlign = "left";
          ctx.fillStyle = c.buyImbalance ? colors.up : colors.text;
          ctx.fillText(shortVolume(c.buy), (centre + 3) * dpr, mid);
        }
      } else if (most > 0) {
        // Too narrow for numbers: sellers out to the left of the middle, buyers to the right.
        const centre = cellsLeft + width / 2;
        const sellW = (c.sell / most) * (width / 2);
        const buyW = (c.buy / most) * (width / 2);
        ctx.fillStyle = withAlpha(colors.down, c.sellImbalance ? 0.9 : 0.55);
        ctx.fillRect((centre - sellW) * dpr, top * dpr, sellW * dpr, h * dpr);
        ctx.fillStyle = withAlpha(colors.up, c.buyImbalance ? 0.9 : 0.55);
        ctx.fillRect(centre * dpr, top * dpr, buyW * dpr, h * dpr);
      }
      if (i === fp.poc) {
        ctx.strokeStyle = colors.line;
        ctx.lineWidth = Math.max(1, dpr);
        ctx.strokeRect(cellsLeft * dpr, top * dpr, width * dpr, h * dpr);
      }
    });
    // The bar's delta under it, where there's room.
    if (half * 2 >= 30) {
      const delta = fp.buy - fp.sell;
      ctx.textAlign = "center";
      ctx.fillStyle = delta >= 0 ? colors.up : colors.down;
      const at = (y(b.low) + fontPx + 2) * dpr;
      ctx.fillText(`${delta >= 0 ? "+" : ""}${shortVolume(delta)}`, x * dpr, at);
    }
  }
}

type Rgb = readonly [number, number, number];

/** Any colour the browser draws, by drawing a pixel of it. */
function rgbOf(pen: CanvasRenderingContext2D, color: string): Rgb {
  pen.fillStyle = color;
  pen.fillRect(0, 0, 1, 1);
  const [red = 0, green = 0, blue = 0] = pen.getImageData(0, 0, 1, 1).data;
  return [red, green, blue];
}

/** Samples further apart than this have a gap between them: the app was closed. */
const BOOK_GAP_MS = 150_000;
/** How long a sample stands where nothing follows it. */
const BOOK_STANDS_MS = 60_000;

/** When a sample stops standing: at the next one, or soon after where the recording broke off. */
export function sampleEnd(time: number, next: number | undefined, now: number): number | undefined {
  if (next !== undefined) return next - time > BOOK_GAP_MS ? time + BOOK_STANDS_MS : next;
  // The newest reaches the chart's edge while it's live.
  return now - time > BOOK_GAP_MS ? time + BOOK_STANDS_MS : undefined;
}

/** Draws the book's history behind the candles, while on. */
export class HeatmapLayer implements IPrimitive {
  private host: PrimitiveHost | null = null;
  private colors: Colors | undefined;
  private tick = 0;
  private on = false;
  private samples: readonly BookSample[] = [];
  private scale = 0;
  /** The cells are put together here, a pixel each, and drawn as one picture. */
  private canvas: HTMLCanvasElement | undefined;
  private picture: ImageData | undefined;
  /** Buyers' and sellers' colours as red, green, blue. */
  private inks: { up: Rgb; down: Rgb } | undefined;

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
    this.colors = colorsOf(t);
    this.inks = undefined;
    this.host?.requestUpdate();
  }
  setTick(tick: number) {
    this.tick = tick;
  }
  setOn(on: boolean) {
    if (on === this.on) return;
    this.on = on;
    this.host?.requestUpdate();
  }
  /** The market's book over time, oldest first. */
  setSamples(samples: readonly BookSample[]) {
    if (samples === this.samples) return;
    this.samples = samples;
    this.scale = 0;
    if (this.on) this.host?.requestUpdate();
  }

  draw(ctx: CanvasRenderingContext2D, rc: PrimitiveRenderContext) {
    const colors = this.colors;
    const samples = this.samples;
    if (!this.on || !colors || samples.length === 0) return;
    const bars = rc.bars?.() ?? [];
    if (bars.length === 0) return;
    const times = bars.map((b) => b.time);
    const seconds = barWidth(bars);
    if (!this.scale) this.scale = heatScale(samples);
    const { scale } = this;
    if (!(scale > 0)) return;
    const { dpr } = rc;
    const xOf = (ms: number) => {
      const at = barIndexAt(times, ms / 1000, seconds);
      return at === undefined ? undefined : rc.timeScale.indexToX(at);
    };
    const y = (price: number) => rc.priceScale.priceToY(price);
    const tickPx = this.tick > 0 ? Math.abs(y(0) - y(this.tick)) : 1;
    const cell = Math.max(1, tickPx);
    const width = rc.plotWidth;
    const cols = Math.ceil(width);
    const rows = Math.ceil(rc.plotHeight);
    const sheet = this.sheet(cols, rows);
    if (!sheet) return;
    const { pen, picture, inks } = sheet;
    const px = picture.data;
    ctx.save();
    const now = Date.now();
    let prevBid: [number, number] | undefined;
    let prevAsk: [number, number] | undefined;
    const bids = new Path2D();
    const asks = new Path2D();
    const line = (from: [number, number] | undefined, to: [number, number], path: Path2D) => {
      if (!from) return;
      path.moveTo(from[0] * dpr, from[1] * dpr);
      path.lineTo(to[0] * dpr, from[1] * dpr);
      path.lineTo(to[0] * dpr, to[1] * dpr);
    };
    for (let i = 0; i < samples.length; i++) {
      const s = samples[i] as (typeof samples)[number];
      const x = xOf(s.time);
      if (x === undefined) continue;
      const next = samples[i + 1];
      const end = sampleEnd(s.time, next?.time, now);
      const broken = end !== undefined && end !== next?.time;
      const nextX =
        end === undefined ? rc.timeScale.indexToX(bars.length - 0.5) : (xOf(end) ?? x + 1);
      // Each pixel column shows the last look within it.
      if (next && !broken && Math.floor(nextX) === Math.floor(x)) continue;
      if (nextX < 0 || x > width) {
        prevBid = undefined;
        prevAsk = undefined;
        continue;
      }
      const left = Math.max(0, Math.floor(x));
      const right = Math.min(cols, Math.max(left + 1, Math.floor(nextX)));
      for (let j = 0; j < s.prices.length; j++) {
        const price = s.prices[j] as number;
        const intensity = Math.min(1, (s.sizes[j] as number) / scale);
        if (intensity < 0.02) continue;
        const middle = y(price);
        const top = Math.max(0, Math.round(middle - cell / 2));
        const bottom = Math.min(rows, Math.max(top + 1, Math.round(middle + cell / 2)));
        const ink = price >= s.ask ? inks.down : inks.up;
        const alpha = Math.round(255 * (0.06 + 0.64 * intensity));
        for (let row = top; row < bottom; row++) {
          for (let at = (row * cols + left) * 4, k = left; k < right; k++, at += 4) {
            // Prices that share a pixel show the largest.
            if ((px[at + 3] as number) >= alpha) continue;
            px[at] = ink[0];
            px[at + 1] = ink[1];
            px[at + 2] = ink[2];
            px[at + 3] = alpha;
          }
        }
      }
      // The best bid and ask, traced as steps.
      if (Number.isFinite(s.bid)) {
        const at: [number, number] = [x, y(s.bid)];
        line(prevBid, at, bids);
        prevBid = at;
      }
      if (Number.isFinite(s.ask)) {
        const at: [number, number] = [x, y(s.ask)];
        line(prevAsk, at, asks);
        prevAsk = at;
      }
      // No line across the hours nothing was recorded.
      if (broken) {
        prevBid = undefined;
        prevAsk = undefined;
      }
    }
    pen.putImageData(picture, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(pen.canvas, 0, 0, cols * dpr, rows * dpr);
    ctx.lineWidth = Math.max(1, dpr);
    ctx.strokeStyle = colors.up;
    ctx.stroke(bids);
    ctx.strokeStyle = colors.down;
    ctx.stroke(asks);
    ctx.restore();
  }

  /** A clear picture `cols` by `rows`, what puts it on a canvas, and the colours to fill it with. */
  private sheet(cols: number, rows: number) {
    if (cols < 1 || rows < 1 || !this.colors) return undefined;
    this.canvas ??= document.createElement("canvas");
    const { canvas } = this;
    if (canvas.width !== cols || canvas.height !== rows) {
      canvas.width = cols;
      canvas.height = rows;
      this.picture = undefined;
    }
    const pen = canvas.getContext("2d", { willReadFrequently: true });
    if (!pen) return undefined;
    this.inks ??= { up: rgbOf(pen, this.colors.up), down: rgbOf(pen, this.colors.down) };
    if (this.picture) this.picture.data.fill(0);
    else this.picture = pen.createImageData(cols, rows);
    return { pen, picture: this.picture, inks: this.inks };
  }
}
