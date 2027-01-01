import type { CandleInterval, Decimal, Fill, Market, Order, Position } from "@pewterdesk/core";
import {
  type Bar,
  type ChartTheme,
  createLinkGroup,
  getIndicator,
  type IndicatorApi,
  isReplaying,
  type LinkGroup,
  type PriceLine,
  registerIndicator,
  type SeriesMarkers,
} from "openalgo-charts";
import "openalgo-charts/indicators";
import "openalgo-charts/transform";
import {
  type DrawingDocumentStore,
  memoryDrawingStore,
  webStorageDrawingStore,
} from "openalgo-charts/draw";
import {
  applyTokens,
  chartTypeChoices,
  chartTypeLabel,
  createWidget,
  mountIndicatorPicker,
  mountIndicatorSettings,
  stripView,
  toolName,
  unregisterWidgetDialog,
  type Widget,
} from "openalgo-charts/widget";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  LuCamera,
  LuChartNoAxesCombined,
  LuCheck,
  LuChevronDown,
  LuChevronRight,
  LuChevronUp,
  LuEye,
  LuEyeOff,
  LuHistory,
  LuLayers,
  LuLink,
  LuMaximize2,
  LuMinimize2,
  LuPencilRuler,
  LuSettings,
  LuSettings2,
  LuTrash2,
  LuX,
} from "react-icons/lu";
import { dateFormat, type MessageKey, t as tr } from "../../i18n";
import { INTERVAL_MS } from "../../lib/chart";
import { sessionsByFine } from "../../lib/chartLevels";
import { loadChartTools } from "../../lib/chartTools";
import { favoriteChartTypes, groupedChartTypes } from "../../lib/chartTypes";
import { drawingTemplateStore } from "../../lib/drawingTemplates";
import {
  type DrawingEntry,
  type DrawnChart,
  drawingsOf,
  drawnCharts,
  withoutDrawing,
} from "../../lib/drawnCharts";
import {
  type BigSpan,
  beforeRecorded,
  bigInSpan,
  bookShownOn,
  type FlowTools,
  flowToolsOn,
  recordedSpan,
} from "../../lib/flowTools";
import { decimalsOf, formatCompact, formatNumber, formatSigned } from "../../lib/format";
import { lastCandlesRange } from "../../lib/goToDate";
import { ALL_INTERVALS, type ChartType } from "../../lib/indicators";
import { LOGO_HEIGHT, LOGO_WIDTH, logoImage } from "../../lib/logo";
import { isNewFeature } from "../../lib/newFeatures";
import {
  analysisDrawings,
  asInterval,
  type BarSource,
  barFeed,
  barsBefore,
  type ChartAnalysis,
  type ChartNewsEvent,
  chartCode,
  chartSymbol,
  type FxSource,
  keptLayout,
  levelLine,
  levelLineId,
  outOfAutoscale,
  registerMonthIntervals,
} from "../../lib/openAlgoChart";
import type { BigOrder, BookSample, FlowMinute } from "../../lib/orderFlow";
import { toastError } from "../../lib/toasts";
import {
  type ChartLevel,
  type ExitKind,
  fillMarks,
  levelLabel,
  tradeLevels,
} from "../../lib/tradeMarks";
import { touchFirst } from "../../lib/viewport";
import type { ProfileRow } from "../../lib/volumeProfile";
import { installDateMenus } from "../common/dateMenus";
import { NewTag } from "../common/NewTag";
import { installSelectMenus } from "../common/selectMenus";
import { ChartColors } from "./ChartColors";
import { ChartCurrency } from "./ChartCurrency";
import { GoToDate, type LastCandles } from "./ChartGoTo";
import { ChartLevelsLayer, CompareLayer, type LevelWords } from "./ChartLevelsLayer";
import { ChartNewsBadges, ChartNewsCard, newsCardPlace } from "./ChartNews";
import {
  type ChartReplay,
  newLiveGate,
  ReplayControls,
  type ReplayProgress,
  type ReplayTrades,
  useChartReplay,
} from "./ChartReplay";
import {
  FavoriteStar,
  FootprintTypeIcon,
  IntervalPicker,
  ProfileTypeIcon,
  TypeIcon,
  usePopover,
} from "./ChartToolbar";
import { ChartTools, ToolIcon } from "./ChartTools";
import {
  cvdKey,
  DELTA_ID,
  DELTA_STUDIES,
  type DeltaStudyId,
  deltaNote,
  followDeltas,
  isDeltaStudy,
  registerDeltaStudies,
  setCvdMinutes,
  setDeltaColors,
} from "./CvdStudy";
import { attachDragDraw } from "./chartDragDraw";
import { onFontsLoaded, registerChartFonts } from "./chartFonts";
import { attachChartShortcuts, registerToolShortcuts } from "./chartShortcuts";
import { type Tokens, tokens, withAlpha } from "./chartTheme";
import type { FlowAlertsControl } from "./FlowAlertsView";
import { type FlowHistory, FlowMenu, type FlowMenuProps } from "./FlowMenu";
import { BigTradesLayer, FlowLevelsLayer } from "./FlowToolLayers";
import { useFitToolbar } from "./fitToolbar";
import { registerFrameFilter } from "./frameFilter";
import {
  attachHighlighterDot,
  attachHighlighterWidths,
  registerHighlighterDot,
} from "./highlighterDot";
import { useCompared, useLevelCandles, useSessionCandles } from "./levelCandles";
import { registerLineText } from "./lineText";
import {
  FOOTPRINT_TYPE,
  FootprintLayer,
  HeatmapLayer,
  registerFootprintType,
} from "./OrderFlowLayers";
import { attachPriceActionSnap, registerPriceActionTools } from "./priceActionTools";
import { registerRangeProfile } from "./rangeProfile";
import {
  isProfileType,
  registerProfileChartTypes,
  SESSION_PROFILE_TYPE,
  SessionProfile,
  TPO_TYPE,
} from "./SessionProfiles";
import { TokenIcon } from "./TokenIcon";
import { attachTemplateManager } from "./templateManager";
import { attachToolMenu } from "./toolMenu";
import {
  type Profiles,
  registerVisibleRangeProfile,
  syncProfiles,
  VPVR_ID,
} from "./VisibleRangeProfile";

// The price chart: OpenAlgo Charts' engine, drawing rail, indicators and
// dialogs over the app's own candles, under the app's own toolbar and
// readout. The library draws and keeps the trader's layout; it is given no
// way to trade. Dragging a TP or SL line only tells the caller, which sets
// it as the TP / SL editor would.

/** The layout, drawings and indicators are kept under this name, on this machine. */
const STORAGE_NAME = "pewterdesk";
/** The library's `InvalidationLevel.Light`: everything painted again, the scales as they are. */
const REPAINT = 2;
/** Set once the first chart has been given its volume pane, so removing it sticks. */
const SEEDED_KEY = "pd.chart.volumeSeeded";
/** The library's own colour for volume bars, before they follow the candles. */
const STOCK_VOLUME_COLOR = "#3a4666";
/** How solid volume bars are next to the candles they take their colours from. */
const VOLUME_ALPHA = 0.35;
/** The hidden scale volume is drawn on, under the candles. */
const VOLUME_SCALE = "";
/** Volume takes the bottom of the price pane, this much of its height. */
const VOLUME_SHARE = 0.2;

// Volume as TradingView draws it: see-through bars along the bottom of the
// price pane, on a scale of their own, rather than a pane that takes height
// from the candles. Later registrations of an id replace the library's own.
{
  const stock = getIndicator("volume");
  registerIndicator({
    ...stock,
    placement: "onchart",
    inputs: stock.inputs.map((input) =>
      input.key === "colorByDirection" && input.type === "boolean"
        ? { ...input, default: true }
        : input,
    ),
    plots: stock.plots.map((plot) => ({ ...plot, priceScaleId: VOLUME_SCALE })),
  });
}
const NEUTRAL_READING: ReadonlySet<string> = new Set(["volume", DELTA_ID]);
/** A reading this large is shown compact (1.2K), as volume is. */
const COMPACT_FROM = 100_000;
/** A changed layout is handed to the caller this long after the last change. */
const LAYOUT_SAVE_MS = 300;
/** How long a moved TP or SL waits for the account to show it before letting go. */
const SETTLE_MS = 10_000;

/** How long a chart may take to draw its first candles before the loading mark shows. */
const LOADING_DELAY_MS = 120;
/** Bars kept clear right of the latest one when a chart opens on it. */
const LATEST_MARGIN_BARS = 4;
/** Where every chart keeps its drawings, one entry per market. */
const DRAWINGS_PREFIX = "pd.drawings:";
/** Where the Trade chart kept them before every chart shared them. */
const OLD_DRAWINGS_PREFIX = `oac-widget:${STORAGE_NAME}:drawings:`;

/** `document` null: the market has no drawings left. */
type DrawingsListener = (key: string, document: unknown) => void;
const drawingsListeners = new Set<DrawingsListener>();
let sharedStore: DrawingDocumentStore | undefined;

/**
 * One store for every chart's drawings, by market: a line drawn on BTC on
 * the Trade page is on every BTC chart. A chart that changes a market's
 * drawings tells the others showing that market, so none of them keeps (and
 * later saves back) an older copy.
 */
function drawingStore(): DrawingDocumentStore {
  if (sharedStore) return sharedStore;
  const store = storage();
  if (!store) {
    sharedStore = memoryDrawingStore();
    return sharedStore;
  }
  const backing = webStorageDrawingStore(store, DRAWINGS_PREFIX);
  const text = new Map<string, string>();
  sharedStore = {
    get(key) {
      const found = backing.get(key);
      if (found !== null && found !== undefined) return found;
      // Drawn before the store was shared: still there, under the old name.
      try {
        const old = store.getItem(OLD_DRAWINGS_PREFIX + key);
        return old ? JSON.parse(old) : null;
      } catch {
        return null;
      }
    },
    set(key, document) {
      const next = JSON.stringify(document);
      if (text.get(key) === next) return true;
      text.set(key, next);
      const landed = backing.set(key, document);
      for (const listener of drawingsListeners) listener(key, document);
      return landed;
    },
    // The library removes a market's entry, rather than saving an empty
    // one, when its last drawing goes: the other charts are told too, or
    // they'd keep showing it until the next change.
    remove(key) {
      text.delete(key);
      backing.remove(key);
      try {
        // The copy under the old name would otherwise come back on the next start.
        store.removeItem(OLD_DRAWINGS_PREFIX + key);
      } catch {
        // Storage unavailable: nothing more to clear.
      }
      for (const listener of drawingsListeners) listener(key, null);
    },
  };
  return sharedStore;
}

/**
 * Every chart with drawings, on any venue, kept current as any chart's
 * drawings change. Read from storage, so it lists markets no chart shows.
 */
let drawnVersion = 0;
const drawnWatchers = new Set<() => void>();
const drawnListener: DrawingsListener = () => {
  drawnVersion++;
  for (const watcher of drawnWatchers) watcher();
};
function watchDrawn(watcher: () => void) {
  if (drawnWatchers.size === 0) drawingsListeners.add(drawnListener);
  drawnWatchers.add(watcher);
  return () => {
    drawnWatchers.delete(watcher);
    if (drawnWatchers.size === 0) drawingsListeners.delete(drawnListener);
  };
}
function useDrawnCharts(): DrawnChart[] {
  const version = useSyncExternalStore(watchDrawn, () => drawnVersion);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `version` is the store's change count
  return useMemo(() => {
    const store = storage();
    return store ? drawnCharts(store, [DRAWINGS_PREFIX, OLD_DRAWINGS_PREFIX]) : [];
  }, [version]);
}
/** Deletes every drawing on one chart; charts showing it clear too. */
const clearDrawnChart = (key: string) => drawingStore().remove(key);

/** Deletes one drawing from a chart; charts showing it lose it too. */
function deleteDrawing(key: string, id: string) {
  const store = drawingStore();
  const next = withoutDrawing(store.get(key) as Parameters<typeof store.set>[1] | null, id);
  if (!next) return;
  if (next.drawings.length === 0) store.remove(key);
  else store.set(key, next);
}

/** A chart's drawings, as the list shows them; read again as any chart's drawings change. */
const drawingsOn = (key: string): DrawingEntry[] => drawingsOf(drawingStore().get(key));

/** The symbol a drawn chart is kept under, as a chart names what it shows. */
const drawnSymbol = (chart: DrawnChart) =>
  chart.currency ? `${chart.market}@${chart.currency}` : chart.market;

/**
 * A drawing picked in the list, to be shown by the chart that has its market
 * once it does: the pick may change the venue, which builds a new chart. Kept
 * a short while only, so an old pick can't move a chart opened later.
 */
interface DrawingFocus {
  venue: string;
  symbol: string;
  id: string;
  time?: number;
  at: number;
}
let pendingFocus: DrawingFocus | undefined;
const FOCUS_MS = 15_000;

/** The pick waiting for `venue`'s `symbol`, taken: only one chart shows it. */
function takeFocus(venue: string, symbol: string): DrawingFocus | undefined {
  const focus = pendingFocus;
  if (!focus || Date.now() - focus.at > FOCUS_MS) {
    pendingFocus = undefined;
    return undefined;
  }
  if (focus.venue !== venue.toLowerCase() || focus.symbol !== symbol.toUpperCase())
    return undefined;
  pendingFocus = undefined;
  return focus;
}

/** How long a chart may take to load a market before a drawing is shown on what it has. */
const LOAD_WAIT_MS = 10_000;

/** Once the chart has `symbol`'s candles on, loaded and not loading. */
function loadedOn(widget: Widget, symbol: string) {
  return new Promise<void>((done) => {
    const data = widget.dataController;
    const ready = () => {
      if (widget.isDestroyed) return true;
      const state = data?.getState();
      if (!state) return widget.series.getData().length > 0;
      const busy = state.status === "loading" || state.status === "refreshing";
      return (
        !busy &&
        state.bars.length > 0 &&
        state.request?.symbol?.toUpperCase() === symbol.toUpperCase()
      );
    };
    if (ready()) return done();
    const finish = () => {
      clearTimeout(limit);
      off?.();
      done();
    };
    const limit = setTimeout(finish, LOAD_WAIT_MS);
    const off = data?.subscribe(() => {
      if (ready()) finish();
    });
  });
}

/** Where the toolbar's list of charts with drawings sends a pick. */
export interface DrawnChartsNav {
  /** The venue's name, from its id. */
  venueName: (venue: string) => string;
  /** Opens `market` (as the chart named it: upper case) on `venue`. */
  onOpen: (venue: string, market: string) => void;
}

/** Charts whose crosshair and dates can move together (the Multi-chart page's). */
export type ChartLink = LinkGroup;
export const createChartLink = (): ChartLink =>
  createLinkGroup({ crosshair: false, viewport: false });

// The chart has no alerts of its own here: the app's alerts are the alerts.
// Its dialogs are taken out; the stylesheet hides its menu rows for them.
unregisterWidgetDialog("alerts");
unregisterWidgetDialog("alertEditor");

/** The brand's tokens as the library's palette; its dialogs derive from it. */
function chartTheme(t: Tokens): ChartTheme {
  return {
    background: t.bg,
    grid: t.grid,
    axisText: t.text,
    axisLine: t.border,
    paneSeparator: t.border,
    crosshair: t.crosshair,
    // The crosshair's price and date tags write in `lastPriceText` (the chart's
    // background), so they sit on pewter: light behind dark text in a dark
    // theme, mid-grey behind light text in a light one. The border colour
    // they had was dark on dark.
    crosshairLabelBackground: t.text,
    axisFontSize: 11,
    upColor: t.up,
    downColor: t.down,
    wickUpColor: t.up,
    wickDownColor: t.down,
    // Also the chrome's accent (active tool, focus ring): the brand's one accent.
    lineColor: t.brass,
    areaTopColor: withAlpha(t.brass, 0.28),
    areaBottomColor: withAlpha(t.brass, 0),
    baselineTopLine: t.up,
    baselineTopFill: withAlpha(t.up, 0.2),
    baselineBottomLine: t.down,
    baselineBottomFill: withAlpha(t.down, 0.2),
    lastPriceUp: t.up,
    lastPriceDown: t.down,
    lastPriceText: t.bg,
    buy: t.buy,
    sell: t.sell,
    profit: t.buy,
    loss: t.sell,
  };
}

/** The chrome's own type, set again after each theme: the app's fonts. */
const BRAND_FONTS = {
  "--oac-font": "var(--pd-font-sans)",
  "--oac-mono": "var(--pd-font-mono)",
  // Its proportions: a roomier rail, tighter corners, larger text.
  "--oac-rail-w": "52px",
  "--oac-radius": "4px",
  "--oac-fs": "13px",
};

/**
 * Volume studies on the price pane, under the candles: one kept from before
 * (in a pane of its own) is moved there with its settings.
 */
function volumeOnPrice(widget: Widget) {
  const { chart } = widget;
  const price = chart.primaryPaneIndex();
  widget.history.ignore(() => {
    for (const study of chart.indicators()) {
      if (study.indicatorId !== "volume" || study.paneIndex === price) continue;
      const { id } = study;
      const settings = study.settings();
      study.remove();
      chart.addIndicator("volume", settings, {
        paneIndex: price,
        priceScaleId: VOLUME_SCALE,
        instanceId: id,
      });
    }
  });
  if (chart.indicators().some((study) => study.indicatorId === "volume")) {
    chart
      .panes()
      [price]?.scaleFor(VOLUME_SCALE)
      .setOptions({ marginTop: 1 - VOLUME_SHARE, marginBottom: 0 });
  }
}

/**
 * Volume bars take the theme's candle colours, as the candles do: a volume
 * study still on the library's stock look, or already following the candles.
 */
function styleVolume(widget: Widget, t: Tokens) {
  const colors = {
    colorByDirection: true,
    upColor: withAlpha(t.up, VOLUME_ALPHA),
    downColor: withAlpha(t.down, VOLUME_ALPHA),
  };
  widget.history.ignore(() => {
    for (const study of widget.chart.indicators()) {
      if (study.indicatorId !== "volume") continue;
      const now = study.settings();
      const stock = now.colorByDirection !== true && now.color === STOCK_VOLUME_COLOR;
      if (!stock && now.colorByDirection !== true) continue;
      if (now.upColor !== colors.upColor || now.downColor !== colors.downColor || stock) {
        study.setSettings(colors);
      }
    }
  });
}

/** How many bars the chart shows across, if it has any to show. */
function barsOnScreen(widget: Widget): number | undefined {
  if (widget.series.getData().length === 0) return undefined;
  const { from, to } = widget.chart.getVisibleLogicalRange();
  return to > from ? to - from : undefined;
}

const CURRENCY_KEY = "pd.chartCurrency";

/** The Trade chart's currency, if it's still one on offer. */
function savedCurrency(fx: FxSource): string | undefined {
  const code = storage()?.getItem(CURRENCY_KEY) ?? undefined;
  return code && fx.currencies.includes(code) ? code : undefined;
}

function keepCurrency(code: string | undefined) {
  if (code) storage()?.setItem(CURRENCY_KEY, code);
  else storage()?.removeItem(CURRENCY_KEY);
}

function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** The library's chart types that have one of the app's own names and glyphs. */
const OWN_TYPE: Record<string, ChartType> = {
  candlestick: "candles",
  "hollow-candle": "hollow",
  bar: "bars",
  line: "line",
  area: "area",
  baseline: "baseline",
  "heikin-ashi": "heikinAshi",
};
/** The app's own chart types, which the library draws through a primitive of ours. */
const PROFILE_LABEL: Record<string, MessageKey> = {
  [SESSION_PROFILE_TYPE]: "chart.type.sessionProfile",
  [TPO_TYPE]: "chart.type.tpo",
  [FOOTPRINT_TYPE]: "chart.type.footprint",
};
const typeName = (id: string) => {
  const own = OWN_TYPE[id];
  const profile = PROFILE_LABEL[id];
  if (profile) return tr(profile);
  return own ? tr(`chart.type.${own}` as MessageKey) : chartTypeLabel(id);
};
const typeIcon = (id: string) =>
  id === FOOTPRINT_TYPE ? (
    <FootprintTypeIcon />
  ) : isProfileType(id) ? (
    <ProfileTypeIcon tpo={id === TPO_TYPE} />
  ) : (
    <TypeIcon type={OWN_TYPE[id] ?? "line"} />
  );

type ShotResult = "copied" | "saved" | "failed";

/**
 * The bar above the chart, after the standard chart's: intervals, the chart
 * style, indicators, and the chart's settings and a snapshot on the right.
 */
function Toolbar({
  widget,
  interval,
  onInterval,
  favoriteIntervals,
  onToggleFavoriteInterval,
  favoriteTypes = [],
  onToggleFavoriteType,
  replay,
  onScreenshot,
  onShare,
  compact,
  lead,
  tools,
  drawn,
  shown,
  onShowDrawing,
  onViewMoved,
  onViewLatest,
  onShowLast,
  flow,
}: {
  /** The order flow tools' menu; no button without it. */
  flow?: FlowMenuProps;
  widget: Widget | null;
  interval: CandleInterval;
  onInterval: (interval: CandleInterval) => void;
  favoriteIntervals?: readonly CandleInterval[];
  onToggleFavoriteInterval?: (interval: CandleInterval) => void;
  favoriteTypes?: readonly string[];
  onToggleFavoriteType?: (type: string) => void;
  replay?: ChartReplay;
  onScreenshot?: (shot: HTMLCanvasElement | undefined) => Promise<ShotResult>;
  /** Shares the chart's picture by link; no button without it. */
  onShare?: () => void;
  compact?: boolean;
  lead?: ReactNode;
  tools?: ReactNode;
  drawn?: DrawnChartsNav;
  /** The chart on screen, as its drawings are kept: venue and symbol. */
  shown: { venue: string; symbol: string };
  /** Shows one drawing from the list of charts with drawings. */
  onShowDrawing: (chart: DrawnChart, drawing: DrawingEntry) => void;
  /** The view is being moved on purpose: it stops following the newest candle. */
  onViewMoved: () => void;
  /** The view is back on the newest candle: it follows them again. */
  onViewLatest: () => void;
  /** Shows the newest N candles. */
  onShowLast: (n: number) => Promise<LastCandles>;
}) {
  const bar = useRef<HTMLDivElement>(null);
  useFitToolbar(bar);
  const typeRef = useRef<HTMLButtonElement>(null);
  const indicatorRef = useRef<HTMLButtonElement>(null);
  const typeMenu = usePopover(typeRef);
  const [shot, setShot] = useState<ShotResult>();
  useEffect(() => {
    if (!shot) return;
    const id = setTimeout(() => setShot(undefined), 2000);
    return () => clearTimeout(id);
  }, [shot]);

  // The chart keeps its type: a pick redraws the bar to show it.
  const [, picked] = useReducer((n: number) => n + 1, 0);
  const pick = (id: string) => {
    widget?.setChartType(id);
    picked();
  };
  const type = widget?.chartType() ?? "candlestick";
  const choices = chartTypeChoices();
  const quickTypes = favoriteChartTypes(choices, favoriteTypes);
  const count = widget?.chart.indicators().length ?? 0;
  const openIndicators = () => {
    if (widget) mountIndicatorPicker(widget.context, indicatorRef.current ?? undefined);
  };

  return (
    <div
      ref={bar}
      className="pd-chart-toolbar"
      role="toolbar"
      aria-label={tr("chart.toolbar")}
      data-compact={compact || undefined}
    >
      {lead && (
        <>
          {lead}
          <span className="pd-chart-divider" aria-hidden />
        </>
      )}
      <IntervalPicker
        interval={interval}
        onInterval={onInterval}
        favoriteIntervals={favoriteIntervals}
        onToggleFavoriteInterval={onToggleFavoriteInterval}
      />

      <span className="pd-chart-divider" aria-hidden />

      {quickTypes.length > 0 && (
        <div
          className="pd-chart-group pd-chart-quick"
          role="radiogroup"
          aria-label={tr("chart.type")}
        >
          {quickTypes.map((id) => (
            // biome-ignore lint/a11y/useSemanticElements: toolbar-style radio, like the intervals
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={id === type}
              aria-label={typeName(id)}
              title={typeName(id)}
              className="pd-chart-tool pd-chart-icon"
              onClick={() => pick(id)}
            >
              {typeIcon(id)}
            </button>
          ))}
        </div>
      )}
      <button
        ref={typeRef}
        type="button"
        className="pd-chart-tool pd-chart-indicators"
        aria-label={tr("chart.type")}
        title={typeName(type)}
        aria-haspopup="dialog"
        aria-expanded={typeMenu.open}
        onClick={() => typeMenu.setOpen(!typeMenu.open)}
      >
        {typeIcon(type)}
        <LuChevronDown size={14} aria-hidden />
      </button>
      {typeMenu.render(
        tr("chart.type"),
        groupedChartTypes(choices).map((group) => (
          <section key={group[0]} className="pd-chart-menu-group">
            {group.map((id) => (
              <div key={id} className="pd-chart-menu-row" aria-current={id === type || undefined}>
                <button
                  type="button"
                  className="pd-chart-menu-pick"
                  onClick={() => {
                    pick(id);
                    typeMenu.close();
                  }}
                >
                  {typeIcon(id)}
                  {typeName(id)}
                </button>
                {onToggleFavoriteType && (
                  <FavoriteStar
                    on={favoriteTypes.includes(id)}
                    name={typeName(id)}
                    onToggle={() => onToggleFavoriteType(id)}
                  />
                )}
              </div>
            ))}
          </section>
        )),
        "pd-chart-menu-types",
      )}

      <span className="pd-chart-divider" aria-hidden />

      <button
        ref={indicatorRef}
        type="button"
        className="pd-chart-tool pd-chart-indicators"
        aria-label={tr("chart.indicators")}
        title={tr("chart.indicators")}
        aria-haspopup="dialog"
        onClick={openIndicators}
      >
        <LuChartNoAxesCombined size={17} aria-hidden />
        {compact ? (
          <span className="pd-visually-hidden">{tr("chart.indicators")}</span>
        ) : (
          <span className="pd-chart-label">{tr("chart.indicators")}</span>
        )}
        {count > 0 && <span className="pd-chart-count">{count}</span>}
      </button>

      {flow && <FlowMenu {...flow} compact={compact} />}

      {replay && (
        <button
          type="button"
          className="pd-chart-tool"
          aria-pressed={replay.mode !== "off"}
          aria-label={tr("chart.replay")}
          title={tr("chart.replay")}
          onClick={replay.mode === "off" ? replay.pick : replay.exit}
        >
          <LuHistory size={17} aria-hidden />
          {!compact && <span className="pd-chart-label">{tr("chart.replay")}</span>}
          {isNewFeature("flow.replay") && <NewTag dot />}
        </button>
      )}
      <GoToDate
        widget={widget}
        replay={replay}
        compact={compact}
        onMove={onViewMoved}
        onLatest={onViewLatest}
        onShowLast={onShowLast}
        intervalMs={INTERVAL_MS[interval]}
      />

      <div className="pd-chart-spacer" />

      {drawn && <DrawnChartsButton nav={drawn} shown={shown} onShowDrawing={onShowDrawing} />}
      <button
        type="button"
        className="pd-chart-tool pd-chart-icon"
        aria-label={tr("chart.objects")}
        title={tr("chart.objects")}
        onClick={() => widget?.openObjects()}
      >
        <LuLayers size={17} aria-hidden />
      </button>
      <button
        type="button"
        className="pd-chart-tool pd-chart-icon"
        aria-label={tr("chart.settings")}
        title={tr("chart.settings")}
        onClick={() => widget?.openSettings()}
      >
        <LuSettings2 size={17} aria-hidden />
      </button>
      {onScreenshot && (
        <button
          type="button"
          className="pd-chart-tool pd-chart-icon"
          aria-label={tr("chart.screenshot")}
          title={shot ? tr(`chart.shot.${shot}`) : tr("chart.screenshot")}
          data-state={shot}
          onClick={() => void onScreenshot(widget?.chart.takeScreenshot()).then(setShot)}
        >
          {shot && shot !== "failed" ? (
            <LuCheck size={17} aria-hidden />
          ) : (
            <LuCamera size={17} aria-hidden />
          )}
        </button>
      )}
      {onShare && (
        <button
          type="button"
          className="pd-chart-tool pd-chart-icon"
          aria-label={tr("chart.share")}
          title={tr("chart.share")}
          onClick={onShare}
        >
          <LuLink size={17} aria-hidden />
        </button>
      )}
      <span className="pd-visually-hidden" role="status">
        {shot ? tr(`chart.shot.${shot}`) : ""}
      </span>
      {tools}
    </div>
  );
}

const drawnWhen = (time: number) =>
  dateFormat({
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(time * 1000);

/**
 * The charts that hold drawings, on every venue: a line left on a market no
 * chart shows any more is found here, opened, or cleared. Each opens into its
 * drawings, by tool: one deleted on its own, or picked to be shown on the
 * chart (its market opened first, then the view taken to it and it selected).
 */
function DrawnChartsButton({
  nav,
  shown,
  onShowDrawing,
}: {
  nav: DrawnChartsNav;
  shown: { venue: string; symbol: string };
  onShowDrawing: (chart: DrawnChart, drawing: DrawingEntry) => void;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const menu = usePopover(ref);
  const charts = useDrawnCharts();
  // The row whose delete was pressed once: a second press clears it.
  const [confirming, setConfirming] = useState<string>();
  // The charts opened into their drawings; the one on screen, to start.
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const isShown = (chart: DrawnChart) =>
    chart.venue === shown.venue.toLowerCase() && drawnSymbol(chart) === shown.symbol.toUpperCase();
  const shownKey = charts.find(isShown)?.key;
  // Only as it opens: a chart's row stays as the trader leaves it after that.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `shownKey` is read on opening only
  useEffect(() => {
    if (!menu.open) setConfirming(undefined);
    else setOpen(new Set(shownKey ? [shownKey] : []));
  }, [menu.open]);
  const toggle = (key: string) =>
    setOpen((was) => {
      const next = new Set(was);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  const label = tr("chart.drawn");

  /** Two presses: the first asks, the second does it. */
  const confirmThen = (id: string, act: () => void) => {
    if (confirming !== id) {
      setConfirming(id);
      return;
    }
    act();
    setConfirming(undefined);
  };

  return (
    <>
      <button
        ref={ref}
        type="button"
        className="pd-chart-tool pd-chart-icon"
        aria-label={label}
        title={label}
        aria-haspopup="dialog"
        aria-expanded={menu.open}
        onClick={() => menu.setOpen(!menu.open)}
      >
        <LuPencilRuler size={17} aria-hidden />
        {charts.length > 0 && <span className="pd-chart-count">{charts.length}</span>}
      </button>
      {menu.render(
        label,
        <section className="pd-chart-menu-group">
          <h3>{label}</h3>
          {charts.length === 0 ? (
            <p className="pd-drawn-empty">{tr("chart.drawnEmpty")}</p>
          ) : (
            charts.map((chart) => {
              const expanded = open.has(chart.key);
              const drawings = expanded ? drawingsOn(chart.key) : [];
              return (
                <div key={chart.key} className="pd-drawn-chart">
                  <div
                    className="pd-chart-menu-row pd-drawn-row"
                    aria-current={isShown(chart) || undefined}
                  >
                    <button
                      type="button"
                      className="pd-drawn-expand"
                      aria-expanded={expanded}
                      aria-label={tr(expanded ? "chart.drawnHide" : "chart.drawnList", {
                        market: chart.market,
                      })}
                      title={tr(expanded ? "chart.drawnHide" : "chart.drawnList", {
                        market: chart.market,
                      })}
                      onClick={() => toggle(chart.key)}
                    >
                      {expanded ? (
                        <LuChevronDown size={14} aria-hidden />
                      ) : (
                        <LuChevronRight size={14} aria-hidden />
                      )}
                    </button>
                    <button
                      type="button"
                      className="pd-chart-menu-pick"
                      title={tr("chart.drawnOpen")}
                      onClick={() => {
                        nav.onOpen(chart.venue, chart.market);
                        menu.close();
                      }}
                    >
                      <span className="pd-drawn-market">{chart.market}</span>
                      {chart.currency && <span className="pd-drawn-tag">{chart.currency}</span>}
                      <span className="pd-drawn-venue">{nav.venueName(chart.venue)}</span>
                      <span className="pd-chart-count">{chart.count}</span>
                    </button>
                    <button
                      type="button"
                      className="pd-drawn-clear"
                      data-confirm={confirming === chart.key || undefined}
                      aria-label={tr("chart.drawnClear", { market: chart.market })}
                      title={tr("chart.drawnClear", { market: chart.market })}
                      onClick={() => confirmThen(chart.key, () => clearDrawnChart(chart.key))}
                    >
                      {confirming === chart.key ? (
                        tr("chart.drawnClearConfirm")
                      ) : (
                        <LuTrash2 size={14} aria-hidden />
                      )}
                    </button>
                  </div>
                  {expanded && (
                    <ul className="pd-drawn-list">
                      {drawings.map((drawing) => {
                        const confirmKey = `${chart.key}\n${drawing.id}`;
                        const name = toolName(drawing.tool);
                        return (
                          <li
                            key={drawing.id}
                            className="pd-chart-menu-row pd-drawn-row pd-drawn-item"
                            data-hidden={drawing.hidden || undefined}
                          >
                            <button
                              type="button"
                              className="pd-chart-menu-pick pd-drawn-pick"
                              title={tr("chart.drawnShow")}
                              onClick={() => {
                                onShowDrawing(chart, drawing);
                                menu.close();
                              }}
                            >
                              <ToolIcon tool={drawing.tool} />
                              <span className="pd-drawn-name">
                                <span className="pd-drawn-title">{name}</span>
                                {drawing.label && (
                                  <span className="pd-drawn-label">{drawing.label}</span>
                                )}
                              </span>
                              {drawing.time !== undefined && (
                                <span className="pd-drawn-when">{drawnWhen(drawing.time)}</span>
                              )}
                            </button>
                            <button
                              type="button"
                              className="pd-drawn-clear"
                              data-confirm={confirming === confirmKey || undefined}
                              aria-label={tr("chart.drawnDelete", { name })}
                              title={tr("chart.drawnDelete", { name })}
                              onClick={() =>
                                confirmThen(confirmKey, () => deleteDrawing(chart.key, drawing.id))
                              }
                            >
                              {confirming === confirmKey ? (
                                tr("chart.drawnClearConfirm")
                              ) : (
                                <LuTrash2 size={13} aria-hidden />
                              )}
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              );
            })
          )}
        </section>,
        "pd-chart-menu-drawn",
      )}
    </>
  );
}

/** A study's readings at bar `index` (the latest without one), one per plot it draws. */
function readings(study: IndicatorApi, index: number | undefined, decimals: number) {
  const out: string[] = [];
  for (const [key, series] of Object.entries(study.values())) {
    if (!study.series(key)) continue;
    const value = series[index ?? series.length - 1];
    if (value === null || value === undefined || !Number.isFinite(value)) continue;
    out.push(
      Math.abs(value) >= COMPACT_FROM || study.indicatorId === "volume"
        ? formatCompact(value)
        : formatNumber(value, study.paneIndex === 0 ? decimals : 2),
    );
  }
  return out.join("  ");
}

/** A delta study's note beside its figures: whose trades they are, or what it waits for. */
function deltaReading(study: IndicatorApi, market: string, interval: string) {
  const { from, waiting } = deltaNote(market, interval, study.settings());
  const drawn = Object.values(study.values()).some((column) => column.some((v) => v !== null));
  return { from, waiting: drawn ? undefined : waiting };
}

/** A volume profile row's up, down and total volume, as TradingView's readout gives them. */
function ProfileReading({ row }: { row?: ProfileRow }) {
  return (
    <span className="pd-ohlc-indicator-values">
      {row && (
        <>
          <span className="pd-up">{formatCompact(row.up)}</span>{" "}
          <span className="pd-down">{formatCompact(row.down)}</span>{" "}
          {formatCompact(row.up + row.down)}
        </>
      )}
    </span>
  );
}

/**
 * The top-left readout, as on the standard chart: the market, then the
 * candle under the crosshair (or the latest), then each study with its
 * readings and, on hover, its show / hide, settings and remove buttons.
 */
function Legend({
  widget,
  title,
  market,
  bar,
  index,
  decimals,
  problem,
  profileRow,
  deltaKey,
  onChange,
}: {
  widget: Widget;
  /** The market, as the delta studies keep it. */
  deltaKey: string;
  title?: string;
  market: Market;
  bar?: Bar;
  index?: number;
  decimals: number;
  problem?: string;
  /** A volume profile's row under the cursor (its point of control without one). */
  profileRow: (study: IndicatorApi) => ProfileRow | undefined;
  onChange: () => void;
}) {
  const change = bar ? bar.close - bar.open : 0;
  const pct = bar?.open ? (change / bar.open) * 100 : 0;
  const price = (v: number) => formatNumber(v, decimals);
  const item = (label: string, value: string, className = "pd-ohlc-item", hideLabel = false) => (
    <div className={className}>
      <dt className={hideLabel ? "pd-visually-hidden" : "pd-ohlc-label"}>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
  const studies = widget.chart.indicators();
  const pricePane = widget.chart.primaryPaneIndex();
  // Kept with the chart's own layout, as TradingView keeps its legend folded.
  const folded = widget.chart.indicatorLegendCollapsed();
  const fold = (on: boolean) => {
    widget.chart.setIndicatorLegendCollapsed(on);
    onChange();
  };
  const settings = (study: IndicatorApi, anchor: HTMLElement) =>
    mountIndicatorSettings(widget.context, anchor, {
      instanceId: study.id,
      onClose: onChange,
    });
  return (
    <div className="pd-ohlc pd-oachart-legend">
      {title && (
        <p className="pd-ohlc-title">
          <TokenIcon market={market} size={18} />
          <span className="pd-ohlc-name">{title}</span>
        </p>
      )}
      {bar && (
        <dl className="pd-ohlc-values" data-trend={change >= 0 ? "up" : "down"}>
          {item(tr("chart.open"), price(bar.open))}
          {item(tr("chart.high"), price(bar.high))}
          {item(tr("chart.low"), price(bar.low))}
          {item(tr("chart.close"), price(bar.close))}
          {item(
            tr("chart.change"),
            `${formatSigned(change, decimals)} (${formatSigned(pct)}%)`,
            "pd-ohlc-item",
            true,
          )}
          {bar.volume !== undefined &&
            item(tr("chart.volume"), formatCompact(bar.volume), "pd-ohlc-item pd-ohlc-volume")}
        </dl>
      )}
      {problem && (
        <p className="pd-oachart-problem" role="status">
          {problem}
        </p>
      )}
      {studies.length > 0 && folded && (
        <button
          type="button"
          className="pd-oachart-fold"
          aria-expanded={false}
          onClick={() => fold(false)}
        >
          <LuChevronUp size={13} aria-hidden style={{ transform: "rotate(180deg)" }} />
          {tr("chart.studies", { count: studies.length })}
        </button>
      )}
      <ul className="pd-ohlc-indicators pd-oachart-studies" hidden={folded}>
        {studies.map((study) => {
          const row = study.legend()?.options();
          const name = row?.title ?? study.name;
          const shown = study.visible();
          // A study in a pane of its own can fold that pane to a strip.
          const pane = study.paneIndex === pricePane ? undefined : study.paneIndex;
          const small = pane !== undefined && widget.chart.paneCollapsed(pane);
          const delta = isDeltaStudy(study.indicatorId)
            ? deltaReading(study, deltaKey, widget.interval())
            : undefined;
          return (
            <li key={study.id}>
              <button
                type="button"
                className="pd-oachart-study"
                data-hidden={!shown || undefined}
                title={tr("indicator.settings", { name })}
                onDoubleClick={(e) => settings(study, e.currentTarget)}
              >
                <span className="pd-ohlc-indicator-name">{name}</span>
                {delta
                  ? delta.from && <span className="pd-oachart-params">{delta.from}</span>
                  : row?.params && <span className="pd-oachart-params">{row.params}</span>}
              </button>
              {study.indicatorId === VPVR_ID ? (
                <ProfileReading row={shown ? profileRow(study) : undefined} />
              ) : (
                <span
                  className="pd-ohlc-indicator-values"
                  // Bars coloured by direction have no colour of their own to read in.
                  style={{ color: NEUTRAL_READING.has(study.indicatorId) ? undefined : row?.color }}
                >
                  {shown ? readings(study, index, decimals) || delta?.waiting : ""}
                </span>
              )}
              <button
                type="button"
                className="pd-ohlc-remove"
                aria-label={tr(shown ? "indicator.hide" : "indicator.show", { name })}
                title={tr(shown ? "indicator.hide" : "indicator.show", { name })}
                aria-pressed={!shown}
                onClick={() => {
                  study.setVisible(!shown);
                  // A pane with nothing left showing folds away, giving the
                  // candles its room; showing a study opens it again.
                  if (pane !== undefined) {
                    const open = studies.some((s) => s.paneIndex === pane && s.visible());
                    widget.chart.setPaneCollapsed(pane, !open);
                  }
                  onChange();
                }}
              >
                {shown ? <LuEye size={13} aria-hidden /> : <LuEyeOff size={13} aria-hidden />}
              </button>
              {pane !== undefined && (
                <button
                  type="button"
                  className="pd-ohlc-remove"
                  aria-label={tr(small ? "indicator.restorePane" : "indicator.minimizePane", {
                    name,
                  })}
                  title={tr(small ? "indicator.restorePane" : "indicator.minimizePane", { name })}
                  aria-pressed={small}
                  onClick={() => {
                    widget.chart.setPaneCollapsed(pane, !small);
                    onChange();
                  }}
                >
                  {small ? (
                    <LuMaximize2 size={12} aria-hidden />
                  ) : (
                    <LuMinimize2 size={12} aria-hidden />
                  )}
                </button>
              )}
              <button
                type="button"
                className="pd-ohlc-remove"
                aria-label={tr("indicator.settings", { name })}
                title={tr("indicator.settings", { name })}
                onClick={(e) => settings(study, e.currentTarget)}
              >
                <LuSettings size={13} aria-hidden />
              </button>
              <button
                type="button"
                className="pd-ohlc-remove"
                aria-label={tr("indicator.remove", { name })}
                title={tr("indicator.remove", { name })}
                onClick={() => {
                  study.remove();
                  onChange();
                }}
              >
                <LuX size={13} aria-hidden />
              </button>
            </li>
          );
        })}
      </ul>
      {studies.length > 0 && !folded && (
        <button
          type="button"
          className="pd-ohlc-remove pd-oachart-fold-all"
          aria-label={tr("chart.studiesHide")}
          title={tr("chart.studiesHide")}
          aria-expanded
          onClick={() => fold(true)}
        >
          <LuChevronUp size={13} aria-hidden />
        </button>
      )}
    </div>
  );
}

interface OpenAlgoChartProps {
  source: BarSource;
  /** The venue's id: it names the chart's exchange, and whose drawings a market keeps. */
  venue: string;
  markets: readonly Market[];
  /** The market on screen. */
  market: Market;
  /** What the readout calls the chart, e.g. "BTC-USDT · 1d · Bybit"; none without it. */
  title?: string;
  interval: CandleInterval;
  onInterval: (interval: CandleInterval) => void;
  /** Intervals with a button of their own on the toolbar. */
  favoriteIntervals?: readonly CandleInterval[];
  onToggleFavoriteInterval?: (interval: CandleInterval) => void;
  /** Chart types (the library's ids) with a button of their own on the toolbar. */
  favoriteTypes?: readonly string[];
  /** Offered as a star beside each type in the menu; none without it. */
  onToggleFavoriteType?: (type: string) => void;
  /** Takes the chart's picture; resolves to what happened to it. No button without it. */
  onScreenshot?: (shot: HTMLCanvasElement | undefined) => Promise<ShotResult>;
  /**
   * Given the chart's picture to share by link: taken with the account's
   * position, orders and fills left off, so a shared picture never shows
   * them. No button without it.
   */
  onShare?: (shot: HTMLCanvasElement | undefined) => void;
  /** The account's position and open orders in this market, drawn as lines. */
  position?: Position;
  orders?: readonly Order[];
  /** The account's fills in this market, marked on the candles they fell in. */
  fills?: readonly Fill[];
  /**
   * What the AI analyst drew on this market: zones, fibs, trend lines and
   * levels, as the chart's own drawings pinned to the candles. Read-only.
   */
  analysis?: ChartAnalysis;
  /** Sets a price alert from a selected drawing; no button without it. */
  onDrawingAlert?: (price: number, last: number, note: string) => void;
  /** Exchange rates, to show the chart in another currency; no choice without them. */
  fx?: FxSource;
  /** Offers to take `analysis` off the chart again. */
  onClearAnalysis?: () => void;
  /** Told what a bar replay has on screen; `undefined` once it ends. */
  onReplay?: (progress: ReplayProgress | undefined) => void;
  /** Economic releases, as badges along the chart's foot; none without it. */
  news?: readonly ChartNewsEvent[];
  /**
   * Sets the position's TP or SL; with it, the lines of those kept on the
   * position can be dragged. Resolves to the price set (on the tick), or
   * undefined if nothing changed; rejects with the message to show.
   */
  onMoveExit?: (kind: ExitKind, price: number) => Promise<Decimal | undefined>;
  /**
   * For a small chart (one of several): a shorter toolbar, its intervals in
   * the menu.
   */
  compact?: boolean;
  /**
   * The chart's look (style, indicators, settings) as `onLayout` last gave
   * it. With `onLayout` the caller keeps it, per chart; without, it is kept
   * in this machine's browser storage. Drawings are kept by market either
   * way, shared by every chart.
   */
  layout?: string;
  onLayout?: (layout: string) => void;
  /** The charts this one shares its crosshair and dates with. */
  link?: ChartLink;
  /** Shown at the start of the toolbar, before the intervals. */
  lead?: ReactNode;
  /** More buttons at the end of the toolbar. */
  tools?: ReactNode;
  /** Lists every chart with drawings, on any venue, and opens one; no button without it. */
  drawn?: DrawnChartsNav;
  /** Shown over the chart until its first candles arrive. */
  loading?: ReactNode;
  /**
   * Order flow, as the app recorded it: the market's trades by the minute
   * for the Footprint type, and samples of its book for the heatmap behind
   * the candles (drawn while `heatmap` is on). Drawn only; never on a
   * converted chart.
   */
  orderFlow?: OrderFlowInput;
  /** Hears whether the Footprint type is on screen, so trades are collected only then. */
  onFootprint?: (on: boolean) => void;
  /**
   * Hears whether a delta study needs the market's trades, so they are
   * recorded for it: they come back as `orderFlow.trades`.
   */
  onCvd?: (on: boolean) => void;
  /**
   * The order flow tools on this chart, drawn from `orderFlow.recorded`; with
   * `onFlowTools` the toolbar gets the menu that turns them on and off.
   */
  flowTools?: FlowTools;
  onFlowTools?: (tools: FlowTools) => void;
  /** Turns the book heatmap on or off from that menu; not offered without it. */
  onHeatmap?: (on: boolean) => void;
  /** This market's order flow alerts, for that menu; not offered without them. */
  flowAlerts?: FlowAlertsControl;
}

/** The levels' names, in the language in use. */
const levelWords = (): LevelWords => ({
  key: (id) => tr(`flow.key.${id}`),
  session: (id) => tr(`flow.session.${id}`),
  openingHigh: tr("flow.opening.high"),
  openingLow: tr("flow.opening.low"),
  naked: (l) =>
    tr(`flow.naked.${l.kind}`, {
      // A day by its UTC date, a stretch of hours by when it began here.
      day: dateFormat(
        l.from - l.start < 86_400
          ? { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }
          : { month: "short", day: "numeric", timeZone: "UTC" },
      ).format(l.start * 1000),
    }),
});

/** A big trade in words, for the card beside its bubble. */
function describeOrder(order: BigOrder, market: Market): string[] {
  const size = formatNumber(order.size, decimalsOf(market.sizeStep));
  return [
    tr(order.side === "buy" ? "flow.big.bought" : "flow.big.sold", { size, base: market.base }),
    tr("flow.big.worth", {
      value: formatCompact(order.price * order.size),
      quote: market.quote,
      price: formatNumber(order.price, decimalsOf(market.tickSize)),
    }),
    dateFormat({
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    }).format(order.time),
    ...(order.venue ? [tr("flow.big.elsewhere", { venue: order.venue })] : []),
  ];
}

export interface OrderFlowInput {
  /** The trades by the minute, for the order flow tools. */
  recorded?: readonly FlowMinute[];
  /** Past days' largest orders, for big trades, and how their loading stands. */
  past?: readonly BigSpan[];
  history?: FlowHistory;
  /** The trades by the minute, for the delta studies. */
  trades?: readonly FlowMinute[];
  minutes?: readonly FlowMinute[];
  samples?: readonly BookSample[];
  heatmap?: boolean;
  /** While a bar replay runs: how the loading of that day's trades stands. */
  replay?: ReplayTrades;
}

const NO_ORDERS: readonly Order[] = [];
const NO_MINUTES: readonly FlowMinute[] = [];
const NO_SAMPLES: readonly BookSample[] = [];

export function OpenAlgoChart({
  source,
  venue,
  markets,
  market,
  title,
  interval,
  onInterval,
  favoriteIntervals,
  onToggleFavoriteInterval,
  favoriteTypes,
  onToggleFavoriteType,
  onScreenshot,
  onShare,
  position: heldPosition,
  orders: openOrders = NO_ORDERS,
  fills: ownFills,
  analysis: ownAnalysis,
  onClearAnalysis,
  fx,
  onDrawingAlert,
  onReplay,
  news,
  onMoveExit,
  compact = false,
  layout,
  onLayout,
  link,
  lead,
  tools,
  drawn,
  loading,
  orderFlow,
  onFootprint,
  onCvd,
  flowTools,
  onFlowTools,
  onHeatmap,
  flowAlerts,
}: OpenAlgoChartProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [widget, setWidget] = useState<Widget | null>(null);
  // Another currency, where one is picked. Everything of the account's is in
  // the market's own, so while it's on none of it is drawn and nothing can
  // be dragged: a price on this chart must never reach an order.
  const [currency, setCurrency] = useState<string | undefined>(() =>
    onLayout || !fx ? undefined : savedCurrency(fx),
  );
  const converted = currency !== undefined;
  // Set for the frame a picture to share is taken in: the account's lines
  // and fills are off it, as on a converted chart.
  const [sharing, setSharing] = useState(false);
  const hidden = converted || sharing;
  const position = hidden ? undefined : heldPosition;
  const orders = hidden ? NO_ORDERS : openOrders;
  const fills = hidden ? undefined : ownFills;
  const shareTo = useRef(onShare);
  shareTo.current = onShare;
  useEffect(() => {
    if (!sharing) return;
    // Two frames: the effects below take the lines off, then the chart
    // paints without them; the picture is taken after that.
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => {
        const shot = widget && !widget.isDestroyed ? widget.chart.takeScreenshot() : undefined;
        setSharing(false);
        shareTo.current?.(shot);
      });
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
  }, [sharing, widget]);
  const analysis = converted ? undefined : ownAnalysis;
  // The studies, chart style and their settings live in the widget: this
  // redraws the toolbar and readout when they change.
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const [themed, restyled] = useReducer((n: number) => n + 1, 0);
  // Counts the times the candles loaded changed (not each live tick).
  const [loaded, reloaded] = useReducer((n: number) => n + 1, 0);
  const [settled, settle] = useReducer((n: number) => n + 1, 0);
  const [hover, setHover] = useState<{ bar?: Bar; index?: number; price?: number }>();
  const [latest, setLatest] = useState<Bar>();
  const [problem, setProblem] = useState<string>();
  // The loading mark waits a moment: a chart drawn from candles already held
  // shows them before it would have appeared.
  const [slow, setSlow] = useState(false);
  // Read by the widget's callbacks, which outlive a render.
  // Bar replay: live candles wait in the gate while it has the chart, and
  // nothing can be dragged into an order on a chart showing the past.
  const liveGate = useRef(newLiveGate());
  /** Whether the view follows the newest candle: off once it's moved on purpose. */
  const view = useRef<{ unpin: () => void; repin: () => void }>(undefined);
  const replay = useChartReplay(
    widget,
    liveGate.current,
    market.id,
    interval,
    useCallback(
      (at: CandleInterval, before: number, count: number) =>
        barsBefore(source, market.id, at, before, count),
      [source, market.id],
    ),
    onInterval,
    onReplay,
  );
  const replaying = replay.mode !== "off";
  const movable = replaying || converted ? undefined : onMoveExit;
  const latestProps = useRef({ markets, interval, onInterval, onMoveExit: movable, onLayout });
  latestProps.current = { markets, interval, onInterval, onMoveExit: movable, onLayout };
  const firstMarket = useRef(market.id);
  const firstCurrency = useRef(currency);
  const feedFx = useRef(fx);
  /** The layout as last given to, or taken from, the caller. */
  const keptRef = useRef<string | undefined>(undefined);
  /** The trade levels' lines, by line id. */
  const lines = useRef(new Map<string, { line: PriceLine; level: ChartLevel; look: string }>());
  /** A TP or SL being dragged, or moved and awaiting the account. */
  const held = useRef<{ id: string; price?: number }>(undefined);
  /**
   * How many bars were on screen when the timeframe or market changed: the
   * new one opens at that zoom, not the chart's default, until the trader
   * zooms or scrolls it themselves.
   */
  const zoom = useRef<number>(undefined);
  const kept = onLayout !== undefined;
  /** The visible range volume profiles drawn, by study. */
  const profiles = useRef<Profiles>(new Map());
  /** The session volume profile or TPO, drawn while one is the chart type. */
  const sessionProfiles = useRef<SessionProfile>(undefined);
  /** The footprint (while it's the chart type) and the book heatmap (while on). */
  const footprintLayer = useRef<FootprintLayer>(undefined);
  const heatmapLayer = useRef<HeatmapLayer>(undefined);
  /** The order flow tools: big trades over the candles, zones and unfinished auctions behind. */
  const bigLayer = useRef<BigTradesLayer>(undefined);
  const levelsLayer = useRef<FlowLevelsLayer>(undefined);
  /** The levels marked by themselves behind the candles, and the markets compared over them. */
  const marksLayer = useRef<ChartLevelsLayer>(undefined);
  const compareLayer = useRef<CompareLayer>(undefined);
  const marketRef = useRef(market);
  marketRef.current = market;
  const footprintTo = useRef(onFootprint);
  footprintTo.current = onFootprint;

  // Create once per venue; restyle whenever the theme or market colors change.
  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const store = kept ? null : storage();
    registerVisibleRangeProfile();
    registerDeltaStudies(tokens(host).brass, tokens(host).muted);
    setDeltaColors(tokens(host));
    registerMonthIntervals();
    registerProfileChartTypes();
    registerFootprintType();
    registerChartFonts();
    installSelectMenus();
    installDateMenus();
    registerLineText();
    registerRangeProfile();
    registerPriceActionTools();
    registerHighlighterDot();
    registerToolShortcuts();
    registerFrameFilter();
    let theme = chartTheme(tokens(host));
    const made = createWidget(host, {
      feed: barFeed(source, () => latestProps.current.markets, liveGate.current, feedFx.current),
      symbol: chartSymbol(firstMarket.current, firstCurrency.current),
      exchange: venue,
      interval: chartCode(latestProps.current.interval),
      intervals: ALL_INTERVALS.map(chartCode),
      theme,
      // The app's own bar and readout stand in for the library's.
      topbar: false,
      statusline: false,
      panels: false,
      // The readout lists the studies; above the plot, the library's own
      // list (and its "Indicators" fold) isn't drawn.
      legendOffset: { top: -1 },
      drawingTemplates: drawingTemplateStore(),
      // A chart with no pins of its own starts with the ones starred on any other.
      rail: { favorites: loadChartTools().favorites },
      // Drawings are kept with the chart's own storage: a chart whose look
      // the caller keeps has nowhere to keep them, so it has no drawing rail.
      persist: kept ? false : STORAGE_NAME,
      storage: store,
      drawingStore: drawingStore(),
      // Numbers stay en-US in every language.
      locale: "en-US",
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      axisChrome: { barCountdown: true },
      // The library's phone controls (a Draw row under the chart, no rail)
      // also switch on for a short chart on a touch screen: a tablet on its
      // side, which has room for the desktop's.
      mobile: touchFirst() ? "never" : "auto",
      branding: false,
      // Bare letters stay the app's own hotkeys, not the chart's symbol entry.
      typingNavigation: false,
      loading: { refreshOnGap: true },
    });
    setWidget(made);
    setSlow(false);
    const loadingLate = setTimeout(() => setSlow(true), LOADING_DELAY_MS);

    applyTokens(made.root, BRAND_FONTS);

    const { chart } = made;
    // Draws a session volume profile or TPO when one is the chart type.
    const sessionProfile = new SessionProfile(() => made.chartType());
    sessionProfile.setColors(tokens(host));
    sessionProfiles.current = sessionProfile;
    const footprint = new FootprintLayer(
      () => made.chartType(),
      (on) => footprintTo.current?.(on),
    );
    const heatmap = new HeatmapLayer();
    footprint.setColors(tokens(host));
    heatmap.setColors(tokens(host));
    footprintLayer.current = footprint;
    heatmapLayer.current = heatmap;
    const big = new BigTradesLayer((order) => describeOrder(order, marketRef.current));
    const flowLevels = new FlowLevelsLayer();
    big.setColors(tokens(host));
    flowLevels.setColors(tokens(host));
    bigLayer.current = big;
    levelsLayer.current = flowLevels;
    const marks = new ChartLevelsLayer(levelWords());
    const compared = new CompareLayer();
    marks.setColors(tokens(host));
    compared.setColors(tokens(host));
    marksLayer.current = marks;
    compareLayer.current = compared;
    const leftChart = () => big.leave();
    host.addEventListener("pointerleave", leftChart);
    /** On the price pane, once: again after a layout put back replaces the panes. */
    const putProfile = () => {
      for (const layer of [marks, sessionProfile, heatmap, flowLevels, footprint, compared, big]) {
        chart.removePrimitive(layer);
        chart.addPrimitive(layer, 0);
      }
    };
    let saving: ReturnType<typeof setTimeout> | undefined;
    /** Hands the caller the layout, once it has stopped changing. */
    const layoutChanged = () => {
      if (!latestProps.current.onLayout) return;
      clearTimeout(saving);
      saving = setTimeout(() => {
        if (made.isDestroyed) return;
        const now = made.getState();
        // Drawings are kept by market, not with the look.
        const { drawings: _, ...look } = stripView(now.chart) as unknown as Record<string, unknown>;
        const next = JSON.stringify({ chartType: now.chartType, chart: look });
        if (next === keptRef.current) return;
        keptRef.current = next;
        latestProps.current.onLayout?.(next);
      }, LAYOUT_SAVE_MS);
    };
    /** The readout draws each study's row, so the chart's own are put away. */
    const studiesChanged = () => {
      // A study just added takes the theme's colours at once.
      volumeOnPrice(made);
      styleVolume(made, tokens(host));
      for (const study of chart.indicators()) {
        study.legend()?.setOptions({ visible: false });
      }
      syncProfiles(chart, profiles.current);
      redraw();
      layoutChanged();
    };
    const lineOf = (id: string) => lines.current.get(id);
    const letGo = (id: string) => {
      if (held.current?.id !== id) return;
      held.current = undefined;
      settle();
    };
    // The chart opens on the latest candle, and again on each new market or
    // interval, until the trader moves it themselves.
    let pinned = true;
    let shownCount = 0;
    const unpin = () => {
      pinned = false;
      zoom.current = undefined;
    };
    const repin = () => {
      pinned = true;
    };
    view.current = { unpin, repin };
    const toLatest = () => {
      const count = made.series.getData().length;
      // A replay keeps the view where the trader cut it.
      if (!pinned || count === 0 || isReplaying(chart)) return;
      const { from, to } = chart.getVisibleLogicalRange();
      const span = zoom.current ?? Math.max(10, to - from);
      const end = count - 1 + LATEST_MARGIN_BARS;
      chart.setVisibleLogicalRange({ from: end - span, to: end });
    };
    /** The candles changed: the readout follows, and a pinned view keeps the newest in sight. */
    const candlesChanged = () => {
      if (made.isDestroyed) return;
      const bars = made.series.getData();
      setLatest(bars.at(-1));
      if (bars.length === shownCount) return;
      shownCount = bars.length;
      reloaded();
      toLatest();
      // The chart puts back its own view once it has taken new candles in;
      // the newest are brought into sight again after that.
      requestAnimationFrame(() => requestAnimationFrame(toLatest));
    };
    host.addEventListener("pointerdown", unpin, true);
    host.addEventListener("wheel", unpin, { capture: true, passive: true });
    // Another chart changed the drawings of the market this one shows.
    const otherDrawings: DrawingsListener = (key, document) => {
      const drawings = made.instrumentDrawings;
      if (!drawings || drawings.key() !== key) return;
      const instrument = { symbol: made.symbol(), exchange: made.exchange() };
      const shown = drawings.document(instrument);
      if (document === null) {
        // Every drawing on that market was deleted: clear them here too.
        if (shown) drawings.setDocument(instrument, { ...shown, drawings: [], groups: [] });
        return;
      }
      if (JSON.stringify(shown) === JSON.stringify(document)) return;
      drawings.setDocument(instrument, document);
    };
    drawingsListeners.add(otherDrawings);
    const offs = [
      made.on("symbol", repin),
      made.on("interval", repin),
      made.on("theme", ({ chartTheme: shown }) => {
        // Only the app's theme: never the library's stock light or dark.
        if (shown !== theme) made.setTheme(theme);
        else applyTokens(made.root, BRAND_FONTS);
      }),
      made.on("interval", ({ interval: code }) => {
        const picked = asInterval(code);
        if (picked && picked !== latestProps.current.interval) {
          latestProps.current.onInterval(picked);
        }
      }),
      made.on("layout", () => {
        redraw();
        layoutChanged();
      }),
      made.on("status", ({ text, kind }) => setProblem(kind === "error" ? text : undefined)),
      chart.on("objects:change", studiesChanged),
      chart.on("indicatorSettings", studiesChanged),
      chart.on("indicatorRemoved", studiesChanged),
      chart.on("paneCollapsed", redraw),
      chart.on("state:restore:end", studiesChanged),
      chart.on("state:restore:end", putProfile),
      chart.on("layout:change", layoutChanged),
      chart.on("crosshair:move", (e) => {
        // A price only on the price pane: a volume profile's row is read there,
        // past the latest candle too.
        const price = e.paneIndex === chart.primaryPaneIndex() ? (e.price ?? undefined) : undefined;
        setHover(
          e.bar || price !== undefined
            ? { bar: e.bar ?? undefined, index: e.bar ? (e.index ?? undefined) : undefined, price }
            : undefined,
        );
      }),
      chart.on("data:update", candlesChanged),
      chart.on("data:range", candlesChanged),
      // The venue's history replacing the cached candles comes this way.
      made.dataController?.subscribe(() => requestAnimationFrame(candlesChanged)) ?? (() => {}),
      // A TP or SL line follows the pointer, and is set where it's let go.
      // (Registering here is also what lets the chart grab such a line.)
      chart.subscribeDrag(
        (id, price) => {
          const hit = lineOf(id);
          if (!hit?.level.movable || !latestProps.current.onMoveExit) return;
          held.current = { id };
          hit.line.setPrice(price);
        },
        (id, price) => {
          const hit = lineOf(id);
          const move = latestProps.current.onMoveExit;
          if (!hit || held.current?.id !== id) return;
          const { kind } = hit.level;
          if (!move || (kind !== "takeProfit" && kind !== "stopLoss")) return letGo(id);
          move(kind, price).then(
            (set) => {
              if (set === undefined) return letGo(id);
              // Where it was set, until the account shows it there.
              held.current = { id, price: Number(set) };
              if (!made.isDestroyed) hit.line.setPrice(Number(set));
              setTimeout(() => letGo(id), SETTLE_MS);
            },
            (err: unknown) => {
              letGo(id);
              toastError(tr("toast.exitNotMoved"), err);
            },
          );
        },
      ),
      chart.on("drag:cancel", () => held.current && letGo(held.current.id)),
    ];

    void made.ready.then(() => {
      if (made.isDestroyed) return;
      // A first chart opens with volume under the price, as a trader expects.
      if (store && !store.getItem(SEEDED_KEY)) {
        if (chart.indicators().length === 0) chart.addIndicator("volume");
        store.setItem(SEEDED_KEY, "1");
      }
      styleVolume(made, tokens(host));
      studiesChanged();
      putProfile();
    });

    const observer = new MutationObserver(() => {
      const t = tokens(host);
      theme = chartTheme(t);
      made.setTheme(theme);
      styleVolume(made, t);
      setDeltaColors(t);
      sessionProfile.setColors(t);
      footprint.setColors(t);
      heatmap.setColors(t);
      big.setColors(t);
      flowLevels.setColors(t);
      marks.setColors(t);
      compared.setColors(t);
      restyled();
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme", "data-market"],
    });
    // Words in a typeface still on its way are painted again once it's here.
    const offFonts = onFontsLoaded(() =>
      made.chart.invalidate((mask) => mask.invalidateGlobal(REPAINT)),
    );
    const drawn = lines.current;
    const drawnProfiles = profiles.current;
    return () => {
      observer.disconnect();
      offFonts();
      clearTimeout(saving);
      clearTimeout(loadingLate);
      host.removeEventListener("pointerdown", unpin, true);
      host.removeEventListener("wheel", unpin, true);
      host.removeEventListener("pointerleave", leftChart);
      drawingsListeners.delete(otherDrawings);
      for (const off of offs) off();
      drawn.clear();
      drawnProfiles.clear();
      held.current = undefined;
      keptRef.current = undefined;
      setWidget(null);
      setHover(undefined);
      setLatest(undefined);
      made.destroy();
    };
  }, [source, venue, kept]);

  // Follow the market and interval chosen elsewhere in the app.
  const marketId = market.id;
  const tick = Number(market.tickSize);
  useEffect(() => {
    if (!widget) return;
    const shown = chartSymbol(marketId, currency);
    if (widget.symbol().toUpperCase() !== shown.toUpperCase()) {
      zoom.current = barsOnScreen(widget) ?? zoom.current;
      widget.setSymbol(shown, venue);
    }
    if (tick > 0) widget.chart.applyOptions({ priceScale: { minMove: tick } });
    sessionProfiles.current?.setTick(tick);
    footprintLayer.current?.setTick(tick);
    heatmapLayer.current?.setTick(tick);
    levelsLayer.current?.setTick(tick);
  }, [widget, marketId, currency, tick, venue]);

  /** Takes the view to a drawing once this market's candles are on, and selects it. */
  const showDrawing = useCallback(
    async (focus: { id: string; time?: number }, symbol: string) => {
      if (!widget || widget.isDestroyed) return;
      await loadedOn(widget, symbol);
      if (widget.isDestroyed || widget.symbol().toUpperCase() !== symbol.toUpperCase()) return;
      view.current?.unpin();
      // A replay keeps its own view: the drawing is only selected there.
      if (focus.time !== undefined && !replaying) await widget.goTo({ from: focus.time });
      if (!widget.isDestroyed && widget.draw.get(focus.id)) widget.draw.select(focus.id);
    },
    [widget, replaying],
  );
  // A drawing picked in the list for this market, perhaps on another chart before this one.
  useEffect(() => {
    if (!widget) return;
    const symbol = chartSymbol(marketId, currency);
    const focus = takeFocus(venue, symbol);
    if (focus) void showDrawing(focus, symbol);
  }, [widget, marketId, currency, venue, showDrawing]);
  /**
   * Shows the newest `n` candles of the interval on screen: older history
   * loaded first when fewer are on the chart, then the view set to them and
   * kept at that many as new candles come (and on another interval).
   */
  const showLast = useCallback(
    async (n: number): Promise<LastCandles> => {
      if (!widget || widget.isDestroyed) return "failed";
      const data = widget.series.getData();
      const last = data.at(-1);
      if (!last) return "failed";
      view.current?.unpin();
      // A replay has the candles it has: none are loaded for it here.
      if (data.length < n && !replaying) {
        const seconds = INTERVAL_MS[interval] / 1000;
        try {
          await widget.goTo({ from: last.time - (n - 1) * seconds, to: last.time });
        } catch {
          // Shown on what is loaded.
        }
      }
      if (widget.isDestroyed) return "failed";
      const count = widget.series.getData().length;
      const range = lastCandlesRange(count, n, LATEST_MARGIN_BARS);
      // Zoomed in or out, the candles take the width: the chart widens or
      // narrows each one so just these fit, and the price axis fits them too
      // (a dragged axis would leave some above or below).
      widget.chart.setVisibleLogicalRange(range);
      widget.chart.setAutoScale(true);
      zoom.current = range.to - range.from;
      if (!replaying) view.current?.repin();
      if (count < n) return "short";
      const across = barsOnScreen(widget);
      const span = range.to - range.from;
      if (across === undefined) return "done";
      // The chart's narrowest candles can't fit that many: as many as fit, newest first.
      if (across + 1 < span) return "clipped";
      // Nor its widest so few: they're shown with more beside them.
      if (across > span + 1) return "wide";
      return "done";
    },
    [widget, interval, replaying],
  );

  /** A drawing picked in the list: shown here, or its chart opened first. */
  const pickDrawing = (chart: DrawnChart, drawing: DrawingEntry) => {
    const symbol = drawnSymbol(chart);
    if (
      chart.venue === venue.toLowerCase() &&
      symbol === chartSymbol(marketId, currency).toUpperCase()
    ) {
      void showDrawing(drawing, symbol);
      return;
    }
    pendingFocus = {
      venue: chart.venue,
      symbol,
      id: drawing.id,
      time: drawing.time,
      at: Date.now(),
    };
    drawn?.onOpen(chart.venue, chart.market);
  };

  // Order flow: off on a chart in another currency, whose prices aren't the book's.
  const flowMinutes = converted ? undefined : orderFlow?.minutes;
  const flowSamples = converted ? undefined : orderFlow?.samples;
  const heatOn = !converted && Boolean(orderFlow?.heatmap) && bookShownOn(flowTools, interval);
  // biome-ignore lint/correctness/useExhaustiveDependencies: again for a new chart, whose layers are new
  useEffect(() => {
    footprintLayer.current?.setMinutes(flowMinutes ?? NO_MINUTES);
  }, [widget, flowMinutes]);
  // The delta studies': sizes only, so a chart in another currency has them too.
  const deltasOn = Boolean(
    widget?.chart.indicators().some((study) => isDeltaStudy(study.indicatorId)),
  );
  // The feed goes by the market, not by its figures, which change as it trades.
  const deltaMarket = useRef(market);
  deltaMarket.current = market;
  const feed = useMemo(
    () =>
      deltasOn && deltaMarket.current.id === market.id
        ? source.deltas?.(deltaMarket.current, interval)
        : undefined,
    [deltasOn, source, market.id, interval],
  );
  useEffect(() => {
    if (feed) return followDeltas(cvdKey(venue, market.id), chartCode(interval), feed, redraw);
  }, [feed, venue, market.id, interval]);
  // Trades are recorded for them only where the candles of this market don't say.
  const recordDeltas = deltasOn && (!feed || feed.state() === "none" || Boolean(feed.elsewhere()));
  const cvdTo = useRef(onCvd);
  cvdTo.current = onCvd;
  useEffect(() => {
    cvdTo.current?.(recordDeltas);
  }, [recordDeltas]);
  const flowTrades = orderFlow?.trades;
  useEffect(() => {
    if (flowTrades) setCvdMinutes(cvdKey(venue, market.id), flowTrades);
  }, [venue, market.id, flowTrades]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: again for a new chart, whose layers are new
  useEffect(() => {
    heatmapLayer.current?.setOn(heatOn);
  }, [widget, heatOn]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: again for a new chart, whose layers are new
  useEffect(() => {
    heatmapLayer.current?.setSamples(flowSamples ?? NO_SAMPLES);
  }, [widget, flowSamples]);
  const recorded = converted ? undefined : orderFlow?.recorded;
  const past = converted ? undefined : orderFlow?.past;
  const bigOn = Boolean(flowTools?.big);
  const bigSize = flowTools?.bigSize ?? "some";
  const bigMin = flowTools?.bigMin ?? 0;
  // Apart from what's recorded, which changes every second.
  const pastBig = useMemo(
    () => (bigOn && past ? past.flatMap((span) => bigInSpan(span, bigSize, bigMin)) : []),
    [bigOn, past, bigSize, bigMin],
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: again for a new chart, whose layers are new
  useEffect(() => {
    const minutes = recorded ?? NO_MINUTES;
    const orders = bigOn
      ? [...beforeRecorded(pastBig, minutes), ...bigInSpan(recordedSpan(minutes), bigSize, bigMin)]
      : [];
    bigLayer.current?.set(bigOn, orders, bigSize);
  }, [widget, recorded, pastBig, bigOn, bigSize, bigMin]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: again for a new chart, whose layers are new
  useEffect(() => {
    const minutes = recorded ?? NO_MINUTES;
    levelsLayer.current?.set(Boolean(flowTools?.zones), Boolean(flowTools?.auctions), minutes);
  }, [widget, recorded, flowTools]);
  // The levels go by candles alone, but in the market's own currency: another
  // market's, or a day's, wouldn't be converted.
  const marked = converted ? undefined : flowTools;
  const levelCandles = useLevelCandles(
    widget,
    source,
    market.id,
    Boolean(marked?.keyLevels),
    marked?.naked ? marked.nakedBack : undefined,
  );
  const halves = useSessionCandles(
    widget,
    source,
    market.id,
    Boolean(marked?.sessions) && sessionsByFine(INTERVAL_MS[interval] / 1000),
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: again for a new chart, whose layers are new
  useEffect(() => {
    marksLayer.current?.setSessionCandles(halves);
  }, [widget, halves]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: again for a new chart, whose layers are new
  useEffect(() => {
    marksLayer.current?.set(marked, marked?.keyHidden[interval]);
  }, [widget, marked, interval]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: again for a new chart, whose layers are new
  useEffect(() => {
    marksLayer.current?.setCandles(levelCandles.days, levelCandles.fine);
  }, [widget, levelCandles]);
  const compareWith = useMemo(
    () => (marked?.compare ?? []).filter((id) => id !== market.id),
    [marked?.compare, market.id],
  );
  const compared = useCompared(widget, source, interval, compareWith, markets);
  // biome-ignore lint/correctness/useExhaustiveDependencies: again for a new chart, whose layers are new
  useEffect(() => {
    compareLayer.current?.set(compared);
  }, [widget, compared]);
  const turnStudy = (id: DeltaStudyId, on: boolean) => {
    if (!widget) return;
    if (on) widget.chart.addIndicator(id);
    else for (const s of widget.chart.indicators()) if (s.indicatorId === id) s.remove();
  };
  const flowMenu: FlowMenuProps | undefined = flowTools &&
    onFlowTools && {
      tools: flowTools,
      history: converted ? undefined : orderFlow?.history,
      onTools: onFlowTools,
      heatmap: orderFlow?.heatmap,
      onHeatmap,
      quote: market.quote,
      since: flowToolsOn(flowTools) ? orderFlow?.recorded?.[0]?.start : undefined,
      converted,
      tooLong: INTERVAL_MS[interval] > INTERVAL_MS["1h"],
      studies: DELTA_STUDIES.filter((id) =>
        widget?.chart.indicators().some((study) => study.indicatorId === id),
      ),
      onStudy: turnStudy,
      market,
      markets,
      interval,
      alerts: flowAlerts,
    };
  useEffect(() => {
    if (!widget || widget.interval() === chartCode(interval)) return;
    zoom.current = barsOnScreen(widget) ?? zoom.current;
    widget.setInterval(chartCode(interval));
  }, [widget, interval]);

  // The look the caller keeps for this chart: put on when it isn't the one
  // just handed over (another chart moved into this place, or a saved set).
  useEffect(() => {
    if (!widget || !kept || layout === keptRef.current) return;
    keptRef.current = layout;
    const saved = keptLayout(layout);
    void widget.ready.then(() => {
      if (widget.isDestroyed || keptRef.current !== layout) return;
      const now = widget.getState();
      const { drawings } = now.chart as { drawings?: unknown };
      widget.restoreState(
        saved
          ? {
              ...now,
              chartType: saved.chartType,
              chart: {
                ...(saved.chart as object),
                ...(drawings === undefined ? {} : { drawings }),
              },
            }
          : // A chart with nothing kept starts plain: candles, no studies.
            { ...now, chartType: "candlestick", chart: { ...now.chart, indicators: [] } },
      );
      styleVolume(widget, tokens(widget.root));
    });
  }, [widget, kept, layout]);

  // Its crosshair and dates move with the others'.
  useEffect(() => {
    if (!widget || !link) return;
    const { chart } = widget;
    link.add(chart);
    return () => link.remove(chart);
  }, [widget, link]);

  // The account's trading in this market: its levels as lines, kept in step
  // one by one, so a line being dragged isn't redrawn under the pointer.
  const decimals = decimalsOf(market.tickSize);
  const levels = useMemo(
    () => (position || orders.length ? tradeLevels(position, orders) : []),
    [position, orders],
  );
  const canMove = movable !== undefined;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `themed` recolours the lines, `settled` lets a moved one go
  useEffect(() => {
    const host = hostRef.current;
    if (!widget || !host || widget.isDestroyed) return;
    const t = tokens(host);
    const colors = { buy: t.buy, sell: t.sell, warning: t.warning, order: t.brass };
    const drawn = lines.current;
    const wanted = new Set<string>();
    for (const level of levels) {
      const id = levelLineId(level);
      wanted.add(id);
      const label = levelLabel(level, decimals);
      const options = levelLine(level, label, colors, canMove && level.movable);
      const look = `${options.color}|${options.lineStyle}|${options.cursor}`;
      const had = drawn.get(id);
      if (had && had.look !== look) widget.chart.removePrimitive(had.line);
      if (!had || had.look !== look) {
        drawn.set(id, {
          line: outOfAutoscale(widget.chart.addPriceLine(options)),
          level,
          look,
        });
        continue;
      }
      had.level = level;
      had.line.setLeftLabel(label);
      const mine = held.current?.id === id ? held.current : undefined;
      // The account now shows a moved line where it was set.
      if (mine?.price === level.price) held.current = undefined;
      if (!mine && had.line.price !== level.price) had.line.setPrice(level.price);
    }
    for (const [id, had] of drawn) {
      if (wanted.has(id)) continue;
      widget.chart.removePrimitive(had.line);
      drawn.delete(id);
    }
  }, [widget, levels, decimals, canMove, themed, settled]);

  // The analyst's drawings (zones, fibs, trend lines, levels), pinned to the
  // candles: drawn afresh when they change, when candles load (a new market
  // swaps the drawings out) and with the theme. Read-only, and never saved.
  const analysed = useRef<{
    of: Widget;
    ids: string[];
    analysis?: ChartAnalysis;
    interval?: CandleInterval;
    themed?: unknown;
  }>(undefined);
  // An analysis the trader deleted every drawing of (Remove all drawings, or
  // one by one): it stays off on every interval, not only the one it was
  // deleted on, rather than coming back with the next interval's redraw.
  const dismissed = useRef<ChartAnalysis>(undefined);
  // Set while this chart takes its own analysis drawings off.
  const clearing = useRef(false);
  const clearAnalysis = useRef(onClearAnalysis);
  clearAnalysis.current = onClearAnalysis;
  useEffect(() => {
    if (!widget || widget.isDestroyed) return;
    return widget.chart.on("drawing:change", (payload) => {
      if ((payload as { kind?: string } | undefined)?.kind !== "remove" || clearing.current) return;
      const was = analysed.current;
      if (was?.of !== widget || !was.analysis || was.ids.length === 0) return;
      if (was.ids.some((id) => widget.draw.get(id) !== undefined)) return;
      dismissed.current = was.analysis;
      was.ids = [];
      // Taken off where it came from too (the Maps card's levels, an
      // idea's), so it isn't handed back to this chart or another.
      clearAnalysis.current?.();
    });
  }, [widget]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `loaded` draws once a new market's candles are in, `themed` recolours them
  useEffect(() => {
    const host = hostRef.current;
    if (!widget || !host || widget.isDestroyed) return;
    const draw = widget.draw;
    const was = analysed.current;
    // The trader may have moved or deleted them: a new candle alone leaves
    // them as they are. A new analysis, interval or theme draws them afresh.
    if (
      was?.of === widget &&
      was.ids.length > 0 &&
      was.analysis === analysis &&
      was.interval === interval &&
      was.themed === themed
    ) {
      return;
    }
    if (was?.of === widget) {
      clearing.current = true;
      for (const id of was.ids) {
        try {
          draw.remove(id, { force: true });
        } catch {
          // Deleted by the trader already.
        }
      }
      clearing.current = false;
    }
    analysed.current = { of: widget, ids: [], analysis, interval, themed };
    const last = widget.series.getData().at(-1)?.time;
    if (!analysis || analysis === dismissed.current || last === undefined) return;
    const t = tokens(host);
    const colors = {
      buy: t.buy,
      sell: t.sell,
      warning: t.warning,
      muted: t.muted,
      background: t.bg,
    };
    const bar = INTERVAL_MS[interval] / 1000;
    // A line of label text (11px and its plate), as price on this chart now.
    const top = widget.chart.coordinateToPrice(100);
    const below = widget.chart.coordinateToPrice(118);
    const labelGap =
      top !== null && below !== null && Number.isFinite(top - below) ? Math.abs(top - below) : 0;
    analysed.current.ids = analysisDrawings(analysis, colors, { last, bar, labelGap }).map(
      (d) => draw.add(d).id,
    );
  }, [widget, analysis, interval, loaded, themed]);

  // The account's fills, as arrows at their prices on the candles loaded.
  const markers = useRef<{ of: Widget; layer: SeriesMarkers }>(undefined);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `loaded` re-places them on the candles now loaded, `themed` recolours them
  useEffect(() => {
    const host = hostRef.current;
    if (!widget || !host || widget.isDestroyed) return;
    if (!fills?.length && markers.current?.of !== widget) return;
    if (markers.current?.of !== widget) {
      markers.current = { of: widget, layer: widget.series.createMarkers() };
    }
    const t = tokens(host);
    const bars = widget.series.getData().map((b) => ({ openTime: b.time * 1000 }));
    markers.current.layer.setMarkers(
      fillMarks(fills ?? [], bars, INTERVAL_MS[interval]).map((m) => ({
        time: Math.floor(m.time / 1000),
        position: "atPrice",
        price: m.price,
        shape: m.side === "buy" ? "arrowUp" : "arrowDown",
        size: "small",
        color: m.side === "buy" ? t.buy : t.sell,
      })),
    );
  }, [widget, fills, interval, loaded, themed]);

  // Our mark in the chart's corner, in the theme's colours, with the wordmark
  // beside it while it's pointed at, as TradingView's does. The library can
  // unroll a label itself, but then paints the mark in one ink; so the mark
  // is swapped for the whole logo here instead, both in their own colours.
  // The library's own words and link are its; ours opens nothing.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `themed` recolours it
  useEffect(() => {
    const host = hostRef.current;
    if (!widget || !host || widget.isDestroyed) return;
    const { chart } = widget;
    const height = compact ? 28 : 34;
    const margin = 10;
    let shown = false;
    const put = () => {
      const t = tokens(host);
      chart.setBranding({
        src: logoImage({ pewter: t.text, accent: t.brass, text: t.line }, !shown),
        position: "bottom-left",
        height,
        margin,
        opacity: 0.85,
        padding: 0,
        background: "none",
        borderColor: "none",
        label: undefined,
        href: undefined,
      });
    };
    put();
    const offRestore = chart.on("state:restore:end", put);

    // Whether the pointer is on it: the mark at rest, the whole logo once shown.
    const area = widget.root.querySelector("canvas")?.parentElement;
    const over = (e: PointerEvent) => {
      const plot = chart.plotRect(chart.primaryPaneIndex());
      if (!area || !plot) return false;
      const at = area.getBoundingClientRect();
      const x = e.clientX - at.left - plot.left - margin;
      const y = e.clientY - at.top - plot.top - (plot.height - margin - height);
      const width = shown ? (height * LOGO_WIDTH) / LOGO_HEIGHT : height;
      return x >= -4 && x <= width + 4 && y >= -4 && y <= height + 4;
    };
    const set = (on: boolean) => {
      if (on === shown) return;
      shown = on;
      put();
    };
    const onMove = (e: PointerEvent) => set(over(e));
    const onLeave = () => set(false);
    area?.addEventListener("pointermove", onMove);
    area?.addEventListener("pointerleave", onLeave);
    return () => {
      offRestore();
      area?.removeEventListener("pointermove", onMove);
      area?.removeEventListener("pointerleave", onLeave);
    };
  }, [widget, themed, compact]);

  useEffect(() => (widget ? attachDragDraw(widget) : undefined), [widget]);
  useEffect(() => (widget ? attachHighlighterDot(widget) : undefined), [widget]);
  useEffect(() => (widget ? attachHighlighterWidths(widget) : undefined), [widget]);
  useEffect(() => (widget ? attachChartShortcuts(widget) : undefined), [widget]);
  useEffect(() => (widget ? attachTemplateManager(widget) : undefined), [widget]);
  useEffect(() => (widget ? attachToolMenu(widget) : undefined), [widget]);
  useEffect(() => (widget ? attachPriceActionSnap(widget) : undefined), [widget]);

  const stageRef = useRef<HTMLDivElement>(null);
  const [newsCard, setNewsCard] = useState<{
    ids: readonly string[];
    place: ReturnType<typeof newsCardPlace>;
  }>();
  const closeNews = useCallback(() => setNewsCard(undefined), []);
  useEffect(() => {
    if (!widget || widget.isDestroyed) return;
    const { chart } = widget;
    const off = [
      // It points at a badge: once the chart moves, that's somewhere else.
      chart.on("pan", closeNews),
      chart.on("zoom", closeNews),
    ];
    return () => {
      for (const stop of off) stop();
    };
  }, [widget, closeNews]);
  const pickNews = useCallback((ids: readonly string[], badge: HTMLElement) => {
    const stage = stageRef.current;
    if (!stage) return;
    const from = stage.getBoundingClientRect();
    const at = badge.getBoundingClientRect();
    const place = newsCardPlace(
      at.left - from.left + at.width / 2,
      at.top - from.top,
      from.width,
      from.height,
    );
    // The same badge again closes its card.
    setNewsCard((open) => (open?.ids[0] === ids[0] ? undefined : { ids, place }));
  }, []);
  const opened = newsCard && news?.filter((e) => newsCard.ids.includes(e.id));

  // The axis is one width: long converted prices go short there, in full in the readout.
  useEffect(() => {
    if (!widget || widget.isDestroyed) return;
    widget.chart.applyOptions({
      priceFormatter: converted
        ? (price) => (Math.abs(price) >= 1000 ? formatCompact(price) : formatNumber(price, 2))
        : null,
    });
  }, [widget, converted]);

  const pickCurrency = (next: string | undefined) => {
    if (next === undefined || !fx) {
      setCurrency(undefined);
      keepCurrency(undefined);
      return;
    }
    // Only once there's a rate: without one the chart stays as it is, and says so.
    const now = Math.floor(Date.now() / 1000);
    fx.rates(next, now, now).then(
      () => {
        setProblem(undefined);
        setCurrency(next);
        if (!onLayout) keepCurrency(next);
      },
      () => setProblem(tr("chart.currencyFailed")),
    );
  };

  return (
    <div className="pd-oachart">
      <Toolbar
        widget={widget}
        interval={interval}
        onInterval={onInterval}
        favoriteIntervals={favoriteIntervals}
        onToggleFavoriteInterval={onToggleFavoriteInterval}
        favoriteTypes={favoriteTypes}
        onToggleFavoriteType={onToggleFavoriteType}
        replay={converted ? undefined : replay}
        onScreenshot={onScreenshot}
        onShare={onShare && (() => setSharing(true))}
        compact={compact}
        lead={lead}
        tools={tools}
        drawn={drawn}
        shown={{ venue, symbol: chartSymbol(market.id, currency) }}
        onShowDrawing={pickDrawing}
        onViewMoved={() => view.current?.unpin()}
        onViewLatest={() => view.current?.repin()}
        onShowLast={showLast}
        flow={flowMenu}
      />
      <div ref={stageRef} className="pd-oachart-stage">
        <div ref={hostRef} className="pd-oachart-chart" />
        {!latest && slow && loading && <div className="pd-oachart-loading">{loading}</div>}
        {replay.switching && <div className="pd-replay-cover">{loading}</div>}
        {analysis && onClearAnalysis && (
          <button type="button" className="pd-chart-marks" onClick={onClearAnalysis}>
            {tr("chart.clearMarks")}
          </button>
        )}
        <ReplayControls replay={replay} trades={replaying ? orderFlow?.replay : undefined} />
        {widget && <ChartTools widget={widget} />}
        {widget && (
          <ChartColors
            widget={widget}
            intervals={ALL_INTERVALS.map(chartCode)}
            // A converted chart's drawings are in its own prices, not the market's.
            onAlert={converted ? undefined : onDrawingAlert}
          />
        )}
        {fx && !replaying && (
          <ChartCurrency
            quote={market.quote}
            currencies={fx.currencies}
            value={currency}
            onChange={pickCurrency}
          />
        )}
        {widget && news && <ChartNewsBadges widget={widget} news={news} onPick={pickNews} />}
        {newsCard && opened && opened.length > 0 && (
          <ChartNewsCard events={opened} place={newsCard.place} onClose={closeNews} />
        )}
        {widget && (
          <Legend
            widget={widget}
            deltaKey={cvdKey(venue, market.id)}
            title={title}
            market={market}
            bar={hover?.bar ?? latest}
            index={hover?.index}
            decimals={decimals}
            problem={problem}
            profileRow={(study) => profiles.current.get(study.id)?.rowAt(hover?.price)}
            onChange={() => {
              // A profile hidden or shown draws again; the library doesn't tell it.
              syncProfiles(widget.chart, profiles.current);
              redraw();
            }}
          />
        )}
      </div>
    </div>
  );
}
