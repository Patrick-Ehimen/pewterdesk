import type {
  IChartApi,
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesApi,
  ISeriesPrimitive,
  SeriesAttachedParameter,
  Time,
  UTCTimestamp,
} from "lightweight-charts";

/** A trade as its boxes draw it: where it went in, out, and what it aimed for. */
export interface BoxTrade {
  n: number;
  side: "long" | "short";
  /** Bar open times (ms) of the entry and exit candles. */
  from: number;
  to: number;
  entry: number;
  exit: number;
  stop?: number;
  target?: number;
  won: boolean;
  /** Written in the boxes: by the target, by the stop, and on the entry line. */
  text?: { reward?: string; risk?: string; entry: string };
}

export interface BoxColors {
  reward: string;
  risk: string;
  rewardEdge: string;
  riskEdge: string;
  path: string;
  /** The entry label's fill for a long and a short, and its text. */
  long: string;
  short: string;
  onLabel: string;
  /** The entry tag's fill, and the words on it. */
  tag: string;
  text: string;
  font: string;
}

type Target = Parameters<IPrimitivePaneRenderer["draw"]>[0];

const sec = (ms: number) => Math.floor(ms / 1000) as UTCTimestamp;

/** The narrowest a position box is drawn, in pixels. */
const MIN_WIDTH = 56;

/**
 * Each trade drawn as a position box, as TradingView's backtests show it:
 * from its entry candle to its exit candle, the reward (to its target, or to
 * where it got out) in one tint and the risk (to its stop) in the other, the
 * entry as their border, and a dashed line from the entry to the exit. Under
 * the candles; it draws only.
 */
export class TradeBoxes implements ISeriesPrimitive<Time> {
  private chart?: IChartApi;
  private series?: ISeriesApi<"Candlestick">;
  private request?: () => void;
  private trades: readonly BoxTrade[] = [];
  private focus?: number;
  private colors: BoxColors;
  private readonly views: readonly IPrimitivePaneView[];

  constructor(colors: BoxColors) {
    this.colors = colors;
    const boxes: IPrimitivePaneRenderer = { draw: (target) => this.draw(target) };
    const labels: IPrimitivePaneRenderer = { draw: (target) => this.drawLabels(target) };
    // The boxes under the candles; their words over them, so nothing hides them.
    this.views = [
      { zOrder: () => "bottom", renderer: () => boxes },
      { zOrder: () => "top", renderer: () => labels },
    ];
  }

  attached(param: SeriesAttachedParameter<Time>) {
    this.chart = param.chart;
    this.series = param.series as ISeriesApi<"Candlestick">;
    this.request = param.requestUpdate;
  }

  detached() {
    this.chart = undefined;
    this.series = undefined;
    this.request = undefined;
  }

  paneViews() {
    return this.views;
  }

  set(trades: readonly BoxTrade[], focus: number | undefined, colors?: BoxColors) {
    this.trades = trades;
    this.focus = focus;
    if (colors) this.colors = colors;
    this.request?.();
  }

  private draw(target: Target) {
    const chart = this.chart;
    const series = this.series;
    if (!chart || !series || this.trades.length === 0) return;
    const scale = chart.timeScale();
    // Half a candle either side, so a box covers its candles' bodies.
    const half = Math.max(1, scale.options().barSpacing / 2);
    // biome-ignore lint/correctness/useHookAtTopLevel: the chart's canvas method, not a React hook
    target.useBitmapCoordinateSpace(
      ({ context: ctx, horizontalPixelRatio: hr, verticalPixelRatio: vr }) => {
        const y = (p: number | undefined) => {
          if (p === undefined) return undefined;
          const c = series.priceToCoordinate(p);
          return c === null ? undefined : c * vr;
        };
        for (const tr of this.trades) {
          const a = scale.timeToCoordinate(sec(tr.from));
          const b = scale.timeToCoordinate(sec(tr.to));
          if (a === null || b === null) continue;
          const x0 = (a - half) * hr;
          // At least a few candles wide, so a quick trade still reads as a position.
          const x1 = Math.max((b + half) * hr, x0 + MIN_WIDTH * hr);
          if (x1 < 0 || x0 > ctx.canvas.width) continue;
          const dir = tr.side === "long" ? 1 : -1;
          const yEntry = y(tr.entry);
          if (yEntry === undefined) continue;
          // The reward runs to the target; without one, to the exit if it went the trade's way.
          const rewardTo = tr.target ?? ((tr.exit - tr.entry) * dir > 0 ? tr.exit : undefined);
          const yReward = y(rewardTo);
          const yStop = y(tr.stop);
          const box = (y1: number, fill: string, edge: string) => {
            const top = Math.min(yEntry, y1);
            const h = Math.abs(y1 - yEntry);
            ctx.fillStyle = fill;
            ctx.fillRect(x0, top, x1 - x0, h);
            ctx.strokeStyle = edge;
            ctx.lineWidth = Math.max(1, hr);
            ctx.beginPath();
            ctx.moveTo(x0, y1);
            ctx.lineTo(x1, y1);
            ctx.stroke();
          };
          if (yReward !== undefined) box(yReward, this.colors.reward, this.colors.rewardEdge);
          if (yStop !== undefined) box(yStop, this.colors.risk, this.colors.riskEdge);
          // The entry, as the boxes' common edge.
          ctx.strokeStyle = this.colors.path;
          ctx.lineWidth = Math.max(1, hr);
          ctx.beginPath();
          ctx.moveTo(x0, yEntry);
          ctx.lineTo(x1, yEntry);
          ctx.stroke();
          // From the entry to the exit, dashed.
          const yExit = y(tr.exit);
          if (yExit !== undefined) {
            ctx.setLineDash([4 * hr, 4 * hr]);
            ctx.beginPath();
            ctx.moveTo(a * hr, yEntry);
            ctx.lineTo(b * hr, yExit);
            ctx.stroke();
            ctx.setLineDash([]);
          }
        }
      },
    );
  }

  /**
   * The position tool's tags, as TradingView's long and short position
   * tools carry them: the target's beyond the reward box's far edge, the
   * stop's beyond the risk box's, and the side with its reward to risk on
   * the entry line. The picked trade always has them; the others where
   * they fit their box, so a zoomed-out chart doesn't fill with words.
   */
  private drawLabels(target: Target) {
    const chart = this.chart;
    const series = this.series;
    if (!chart || !series || this.trades.length === 0) return;
    const scale = chart.timeScale();
    const half = Math.max(1, scale.options().barSpacing / 2);
    // biome-ignore lint/correctness/useHookAtTopLevel: the chart's canvas method, not a React hook
    target.useBitmapCoordinateSpace(
      ({ context: ctx, horizontalPixelRatio: hr, verticalPixelRatio: vr }) => {
        const y = (p: number | undefined) => {
          if (p === undefined) return undefined;
          const c = series.priceToCoordinate(p);
          return c === null ? undefined : c * vr;
        };
        const px = 11;
        ctx.font = `600 ${px * vr}px ${this.colors.font}`;
        ctx.textBaseline = "middle";
        const padX = 6 * hr;
        const h = (px + 8) * vr;
        const gap = 3 * vr;
        for (const tr of this.trades) {
          if (!tr.text) continue;
          const a = scale.timeToCoordinate(sec(tr.from));
          const b = scale.timeToCoordinate(sec(tr.to));
          const yEntry = y(tr.entry);
          if (a === null || b === null || yEntry === undefined) continue;
          const x0 = (a - half) * hr;
          // At least a few candles wide, so a quick trade still reads as a position.
          const x1 = Math.max((b + half) * hr, x0 + MIN_WIDTH * hr);
          if (x1 < 0 || x0 > ctx.canvas.width) continue;
          const mid = (x0 + x1) / 2;
          const focused = tr.n === this.focus;
          const tag = (
            text: string | undefined,
            yAt: number | undefined,
            fill: string,
            ink: string,
          ) => {
            if (!text || yAt === undefined) return false;
            const w = ctx.measureText(text).width + padX * 2;
            if (!focused && w > x1 - x0 + 24 * hr) return false;
            const left = Math.max(0, Math.min(ctx.canvas.width - w, mid - w / 2));
            ctx.fillStyle = fill;
            roundRect(ctx, left, yAt - h / 2, w, h, 3 * hr);
            ctx.fillStyle = ink;
            ctx.fillText(text, left + padX, yAt);
            return true;
          };
          const dir = tr.side === "long" ? 1 : -1;
          const rewardTo = tr.target ?? ((tr.exit - tr.entry) * dir > 0 ? tr.exit : undefined);
          const yReward = y(rewardTo);
          const yStop = y(tr.stop);
          // Beyond each box's far edge: above a box that goes up, below one that goes down.
          const beyond = (yFar: number | undefined) =>
            yFar === undefined ? undefined : yFar + (yFar < yEntry ? -(h / 2 + gap) : h / 2 + gap);
          tag(tr.text.reward, beyond(yReward), this.colors.long, this.colors.onLabel);
          tag(tr.text.risk, beyond(yStop), this.colors.short, this.colors.onLabel);
          // The side and reward to risk beside the box, on its entry line, so it hides neither box.
          const text = tr.text.entry;
          const w = ctx.measureText(text).width + padX * 2;
          const room = ctx.canvas.width - (x1 + 4 * hr);
          const left = room >= w ? x1 + 4 * hr : Math.max(0, x0 - 4 * hr - w);
          if (focused || room >= w || x0 - 4 * hr >= w) {
            ctx.fillStyle = this.colors.tag;
            roundRect(ctx, left, yEntry - h / 2, w, h, 3 * hr);
            ctx.fillStyle = this.colors.text;
            ctx.fillText(text, left + padX, yEntry);
          }
        }
      },
    );
  }
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
  ctx.fill();
}
