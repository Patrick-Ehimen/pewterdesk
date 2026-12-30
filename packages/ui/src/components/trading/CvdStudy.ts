import {
  type IndicatorAttachContext,
  type IndicatorInput,
  type IndicatorPlot,
  type IndicatorStore,
  registerIndicator,
} from "openalgo-charts";
import { t as tr } from "../../i18n";
import {
  type DeltaBars,
  type DeltaFeed,
  deltaBars,
  type FlowMinute,
  type MinuteDelta,
  minuteDelta,
} from "../../lib/orderFlow";

// The delta studies, each in a pane of its own: delta bars (market buys less
// market sells in each candle), and that added up from candle to candle
// (cumulative volume delta, CVD) as a line or as candles.
//
// The chart's own bars don't say who bought. Where a venue's candles do, a
// `DeltaFeed` reads them back as far as the chart goes; elsewhere it reads
// the same coin on a venue that has them, unless the study is set to this
// venue only. Failing both, they're worked out from the trades the app
// records (`FlowMinute`), and bars with nothing recorded are left blank. One
// study never mixes the two: their sizes don't compare.

export const CVD_ID = "cvd";
export const DELTA_ID = "delta";
export const CVD_CANDLES_ID = "cvdCandles";
export const DELTA_STUDIES = [DELTA_ID, CVD_CANDLES_ID, CVD_ID] as const;
export type DeltaStudyId = (typeof DELTA_STUDIES)[number];

export const isDeltaStudy = (id: string): id is DeltaStudyId =>
  (DELTA_STUDIES as readonly string[]).includes(id);

type Settings = Readonly<Record<string, unknown>>;
/** The study's "Trades from" setting on this venue's own trades only. */
const OWN_ONLY = "venue";

const NONE: readonly MinuteDelta[] = [];
const recorded = new Map<string, readonly MinuteDelta[]>();
const feeds = new Map<string, DeltaFeed>();
const studies = new Map<IndicatorAttachContext, { market?: string; feed?: string }>();
/** A finished minute never changes, so each is added up once. */
const sums = new WeakMap<FlowMinute, MinuteDelta>();

/** A market as this store keys it; a chart in another currency ("BTC@NGN") is the same market. */
export const cvdKey = (venue: string, symbol: string) => `${venue}:${symbol.split("@")[0]}`;
const feedKey = (market: string, interval: string) => `${market}|${interval}`;

/** The trades recorded of one market, for every delta study on it. */
export function setCvdMinutes(key: string, minutes: readonly FlowMinute[]) {
  recorded.set(
    key,
    minutes.map((m) => {
      let d = sums.get(m);
      if (!d) {
        d = minuteDelta(m);
        sums.set(m, d);
      }
      return d;
    }),
  );
  for (const [ctx, at] of studies) if (at.market === key) ctx.requestRecompute();
}

/** Draws a market's delta studies at one interval (the chart's code) from `feed`, until called back. */
export function followDeltas(
  market: string,
  interval: string,
  feed: DeltaFeed,
  onChange: () => void,
): () => void {
  const key = feedKey(market, interval);
  feeds.set(key, feed);
  const changed = () => {
    for (const [ctx, at] of studies) if (at.feed === key) ctx.requestRecompute();
    onChange();
  };
  const off = feed.subscribe(changed);
  changed();
  return off;
}

/** The feed a study draws from; none where it goes by the recorded trades. */
function feedOf(market: string, interval: string, settings: Settings): DeltaFeed | undefined {
  const feed = feeds.get(feedKey(market, interval));
  if (!feed || feed.state() === "none") return undefined;
  return settings.from === OWN_ONLY && feed.elsewhere() ? undefined : feed;
}

/** What a study's readout says beside its figures: whose trades they are, or what it waits for. */
export function deltaNote(
  market: string,
  interval: string,
  settings: Settings,
): { from?: string; waiting: string } {
  const feed = feedOf(market, interval, settings);
  return {
    from: feed?.elsewhere(),
    waiting: tr(feed ? "indicator.delta.loading" : "indicator.cvd.wait"),
  };
}

let up = "";
let down = "";
/** The theme's candle colours, for the bars and candles; every study on screen follows. */
export function setDeltaColors(colors: { up: string; down: string }) {
  if (colors.up === up && colors.down === down) return;
  up = colors.up;
  down = colors.down;
  for (const ctx of studies.keys()) ctx.requestRecompute();
}

function register(
  id: DeltaStudyId,
  name: string,
  inputs: readonly IndicatorInput[],
  plots: readonly IndicatorPlot[],
  columns: (bars: DeltaBars) => Record<string, (number | null)[]>,
) {
  registerIndicator({
    id,
    name,
    category: "Volume",
    placement: "pane",
    inputs: [
      ...inputs,
      {
        key: "from",
        type: "select",
        label: tr("indicator.delta.from"),
        default: "best",
        options: [
          { value: "best", label: tr("indicator.delta.from.best") },
          { value: OWN_ONLY, label: tr("indicator.delta.from.venue") },
        ],
      },
    ],
    plots,
    attach(ctx) {
      const follow = () => {
        const on = ctx.dataContext?.();
        const market = on?.symbol && on.exchange ? cvdKey(on.exchange, on.symbol) : undefined;
        ctx.store.market = market;
        ctx.store.interval = on?.interval;
        studies.set(ctx, {
          market,
          feed: market && on?.interval ? feedKey(market, on.interval) : undefined,
        });
      };
      follow();
      const off = ctx.subscribeDataChanges?.(() => {
        follow();
        ctx.requestRecompute();
      });
      ctx.requestRecompute();
      return () => {
        off?.();
        studies.delete(ctx);
      };
    },
    calc: (bars, settings, store: IndicatorStore) => {
      const market = String(store.market);
      const times = bars.map((b) => b.time);
      const feed = feedOf(market, String(store.interval), settings);
      const first = times[0];
      if (feed && first !== undefined) feed.reach(first * 1000);
      return columns(deltaBars(feed ? feed.deltas() : (recorded.get(market) ?? NONE), times));
    },
  });
}

let registered = false;

/** Puts the studies in the picker, the CVD's line in `color`, the delta's price tag in `quiet`. Called when a chart is made, as VPVR's is. */
export function registerDeltaStudies(color: string, quiet: string) {
  if (registered) return;
  registered = true;
  const priceFormat = { type: "volume" } as const;
  register(
    CVD_ID,
    tr("indicator.cvd"),
    [{ key: "color", type: "color", label: tr("indicator.cvd.color"), default: color }],
    [
      {
        key: "cvd",
        type: "line",
        title: "CVD",
        colorKey: "color",
        style: { lineWidth: 1.5 },
        priceFormat,
      },
    ],
    (b) => ({ cvd: b.close }),
  );
  register(
    DELTA_ID,
    tr("indicator.delta"),
    [],
    [
      {
        key: "delta",
        type: "histogram",
        title: tr("indicator.delta"),
        colorBy: ({ value }) => (value >= 0 ? up : down),
        style: { color: quiet },
        priceFormat,
      },
    ],
    (b) => ({ delta: b.delta }),
  );
  register(
    CVD_CANDLES_ID,
    tr("indicator.cvdCandles"),
    [],
    [
      {
        key: "close",
        type: "candlestick",
        title: tr("indicator.cvdCandles"),
        ohlc: { open: "open", high: "high", low: "low", close: "close" },
        colorBy: ({ index, values }) =>
          (values.close?.[index] ?? 0) >= (values.open?.[index] ?? 0) ? up : down,
        priceFormat,
      },
    ],
    ({ open, high, low, close }) => ({ open, high, low, close }),
  );
}
