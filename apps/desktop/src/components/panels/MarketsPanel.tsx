import type {
  AccountSnapshot,
  CandleInterval,
  Fill,
  Market,
  OrderBook,
  Position,
  PositionProtection,
  VenueId,
} from "@pewterdesk/core";
import {
  ALL_INTERVALS,
  bookShownOn,
  type ChartAnalysis,
  ChartSkeleton,
  DepthChart,
  DepthView,
  type DrawnChartsNav,
  type ExitKind,
  exitMove,
  FUNDING_RESOLUTIONS,
  FundingChart,
  type FundingResolution,
  flowToolsOn,
  fundingSeries,
  IconButton,
  isNewFeature,
  NewTag,
  OpenAlgoChart,
  type ReplayProgress,
  Tabs,
  t,
  touchFirst,
} from "@pewterdesk/ui";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { LuFullscreen, LuMaximize2, LuMinimize2, LuPercent, LuShrink } from "react-icons/lu";
import { useBigHistory } from "../../hooks/useBigHistory";
import { useFlowAlertsControl } from "../../hooks/useFlowAlerts";
import { useRecordedFlow } from "../../hooks/useFlowRecorder";
import { useFlowTools } from "../../hooks/useFlowTools";
import { useReplayFlow } from "../../hooks/useReplayFlow";
import { useStoredChoice } from "../../hooks/useStoredChoice";
import {
  type Feed,
  useAccountFills,
  useChartNews,
  useFundingHistory,
} from "../../hooks/useVenueFeeds";
import { venueBarSource } from "../../lib/barSource";
import {
  type ChartPrefs,
  exportChartImage,
  inOrder,
  loadChartPrefs,
  saveChartPrefs,
  toggled,
} from "../../lib/chartPrefs";
import { chartFx } from "../../lib/fxRates";
import { spansWith, withReplay } from "../../lib/replayFlow";
import { loadViewPrefs, saveViewPrefs, spanFraction, type ViewPrefs } from "../../lib/viewPrefs";
import type { ExpandMode } from "../../lib/workspace";
import { FeedView } from "../FeedView";
import { LoadingMark } from "../Splash";
import { type ChartToShare, ShareChartDialog } from "../share/ShareChartDialog";
import { type BoardAlerts, WatchlistBoard } from "../watchlist/WatchlistBoard";
import { CoinOverview } from "./CoinOverview";
import { HaltedChart } from "./HaltedChart";
import { ScreenerPanel } from "./ScreenerPanel";
import { ViewSettings } from "./ViewSettings";

const NO_POSITIONS: readonly Position[] = [];
const MARKETS_TABS = ["chart", "overview", "depth", "screener", "watchlist"] as const;
type MarketsTab = (typeof MARKETS_TABS)[number];
const TAB_LABEL = {
  chart: "tab.chart",
  overview: "tab.overview",
  depth: "tab.depth",
  screener: "tab.screener",
  watchlist: "tab.watchlist",
} as const satisfies Record<MarketsTab, string>;

/** Which chart the Charts tab shows: the price chart, or the funding history. */
type ChartKind = "standard" | "funding";
const CHART_KINDS: readonly ChartKind[] = ["standard", "funding"];

interface MarketsPanelProps {
  /** Sets a price alert from a drawing on the chart. */
  onDrawingAlert?: (market: Market, price: number, last: number, note: string) => void;
  /** Levels the Maps page asked to see, on their market. */
  levels?: { market: string; analysis: ChartAnalysis };
  onClearLevels?: () => void;
  /** Told what a bar replay on the Trade chart has on screen, for the replay account. */
  onReplay?: (market: string, progress: ReplayProgress | undefined) => void;
  venue: VenueId;
  /** The venue's display name, labelling the depth curves and the chart. */
  venueName: string;
  markets: Feed<Market[]>;
  /** The market on screen. */
  market?: Market;
  onSelect: (market: Market) => void;
  /** Shared with the order book panel, so the depth chart needs no feed of its own. */
  book: Feed<OrderBook>;
  starred: ReadonlySet<string>;
  onToggleStar: (market: Market) => void;
  /** How this panel is expanded right now, if it is. */
  expanded?: ExpandMode;
  /** Expand in a mode, or collapse with `undefined`. */
  onExpand: (mode: ExpandMode | undefined) => void;
  /** The connected account on this venue, whose trading the chart shows. */
  address?: string;
  account?: AccountSnapshot;
  /**
   * In paper mode, the paper account's fills: the chart marks those, and
   * the venue account's own aren't read.
   */
  paperFills?: readonly Fill[];
  /** The account's open positions on this venue, for the watchlist's cards. */
  positions?: readonly Position[];
  /** The app's market alerts, which the watchlist lists and adds to. */
  alerts?: BoardAlerts;
  /** Sets a position's TP / SL; with it, they can be dragged on the chart. */
  onProtect?: (position: Position, protection: PositionProtection) => Promise<void>;
  /** Each new value brings the panel to the chart (e.g. a position was clicked). */
  showChart?: number;
  /** Drawn over the price chart: the algos running on the market on screen. */
  chartOverlay?: ReactNode;
  /**
   * The venue has stopped trading the market on screen: the price chart
   * gives way to a notice saying so.
   */
  halted?: boolean;
  /** Opens the venue's announcements, from that notice. */
  onAnnouncements?: () => void;
  /** The chart's list of every chart with drawings, and where a pick goes. */
  drawn?: DrawnChartsNav;
}

/**
 * Chart, overview (what the coin is), depth, screener and watchlist for the
 * market on screen, tabbed as in the design. Each tab only subscribes to what it shows: candles while the
 * chart is open, the screener's poll while a list is open.
 */
export function MarketsPanel({
  onDrawingAlert,
  onReplay,
  levels,
  onClearLevels,
  venue,
  venueName,
  markets,
  market,
  onSelect,
  book,
  starred,
  onToggleStar,
  expanded,
  onExpand,
  address,
  account,
  paperFills,
  positions = NO_POSITIONS,
  alerts,
  onProtect,
  showChart,
  chartOverlay,
  halted,
  onAnnouncements,
  drawn,
}: MarketsPanelProps) {
  // Kept, so coming back to the Trade page finds the tab where it was left.
  const [tab, setTab] = useStoredChoice<MarketsTab>("pd.markets.tab", MARKETS_TABS, "chart");
  const [interval, setInterval] = useStoredChoice<CandleInterval>(
    "pd.chart.interval",
    ALL_INTERVALS,
    "1h",
  );
  const [chartKind, setChartKind] = useStoredChoice<ChartKind>(
    "pd.chart.kind",
    CHART_KINDS,
    "standard",
  );
  // A position clicked elsewhere: show its market's chart, whatever tab is up.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs on each new request only
  useEffect(() => {
    if (!showChart) return;
    setTab("chart");
    setChartKind("standard");
  }, [showChart]);
  // The toolbar's favorite intervals, remembered between sessions.
  const [prefs, setPrefs] = useState(loadChartPrefs);
  const updatePrefs = (change: (p: ChartPrefs) => ChartPrefs) =>
    setPrefs((p) => {
      const next = change(p);
      saveChartPrefs(next);
      return next;
    });
  // Each tab's own settings (the settings button), remembered the same way.
  const [views, setViews] = useState(loadViewPrefs);
  const [sharing, setSharing] = useState<ChartToShare>();
  const updateViews = (change: (v: ViewPrefs) => ViewPrefs) =>
    setViews((v) => {
      const next = change(v);
      saveViewPrefs(next);
      return next;
    });
  const toggleFavoriteInterval = (i: CandleInterval) =>
    updatePrefs((p) => ({
      ...p,
      favoriteIntervals: inOrder(toggled(p.favoriteIntervals, i), ALL_INTERVALS),
    }));
  const toggleFavoriteType = (type: string) =>
    updatePrefs((p) => ({ ...p, favoriteChartTypes: toggled(p.favoriteChartTypes, type) }));
  const chartTitle = [market?.symbol, interval, venueName, market?.listedBy]
    .filter(Boolean)
    .join(" · ");
  const shotName = `pewterdesk-${market?.symbol ?? "chart"}-${interval}.png`;
  const standardChart = tab === "chart" && chartKind === "standard";
  // Order flow on the chart, as the app has recorded it (`useFlowRecorder`):
  // the trades by the minute while the Footprint type is up (with the
  // missing minutes fetched where the venue allows), the book's samples
  // while the heatmap is on.
  const [footprint, setFootprint] = useState(false);
  // CVD, where the study is on, is added up from the same trades.
  const [cvd, setCvd] = useState(false);
  const [flowTools, setFlowTools] = useFlowTools("pd.flowTools");
  const toolsOn = flowToolsOn(flowTools);
  const tradesOn = standardChart && (footprint || cvd || toolsOn);
  const bookOn = views.chart.heatmap && bookShownOn(flowTools, interval);
  const flowOn = tradesOn || (standardChart && bookOn);
  const flow = useRecordedFlow(venue, market?.id, flowOn, tradesOn);
  const replayFlow = useReplayFlow(venue, market, tradesOn);
  const flowMinutes = useMemo(
    () => withReplay(flow.minutes, replayFlow.minutes),
    [flow.minutes, replayFlow.minutes],
  );
  const flowAlerts = useFlowAlertsControl(venue, market);
  const big = useBigHistory(
    venue,
    market,
    standardChart && flowTools.big,
    flowTools.bigDays,
    flow.minutes,
  );
  const bigPast = useMemo(
    () => spansWith(big.past, replayFlow.spans),
    [big.past, replayFlow.spans],
  );
  // The chart asks for its own candles, as it is scrolled back.
  const barSource = useMemo(() => venueBarSource(venue), [venue]);
  const chartNews = useChartNews();
  const fundingChart = tab === "chart" && chartKind === "funding";
  // The account's trading in this market, over the candles.
  const fills = useAccountFills(
    venue,
    paperFills ? undefined : address,
    standardChart && views.chart.fills,
  );
  const allFills = paperFills ?? (fills.status === "live" ? fills.data : undefined);
  const marketId = market?.id;
  const position = account?.positions.find((p) => p.market === marketId);
  const allOrders = account?.openOrders;
  const orders = useMemo(
    () => allOrders?.filter((o) => o.market === marketId),
    [allOrders, marketId],
  );
  const marketFills = useMemo(
    () => allFills?.filter((f) => f.market === marketId),
    [allFills, marketId],
  );
  // Dragging a TP or SL line sets it, as the TP / SL editor would.
  const moveExit =
    onProtect && position && market
      ? async (kind: ExitKind, price: number) => {
          const move = exitMove(position, kind, price, market.tickSize);
          if (move.result === "invalid") throw new Error(t(move.error));
          if (move.result === "unchanged") return undefined;
          await onProtect(position, move.protection);
          return move.price;
        }
      : undefined;
  const funding = useFundingHistory(venue, fundingChart ? market?.id : undefined);
  const [resolution, setResolution] = useStoredChoice<FundingResolution>(
    "pd.funding.resolution",
    FUNDING_RESOLUTIONS,
    "8h",
  );
  const marketList = markets.status === "live" || markets.status === "closed" ? markets.data : [];
  // No market is chosen until the list arrives: that's still loading (or
  // failed), not a prompt to pick one, so the charts say which.
  const orLoading = <T,>(feed: Feed<T>): Feed<T> => {
    if (market !== undefined) return feed;
    if (markets.status === "loading") return { status: "loading" };
    if (markets.status === "error") return { status: "error", message: markets.message };
    return feed;
  };

  const resolutionPicker = (
    <div
      className="pd-segmented pd-intervals"
      role="radiogroup"
      aria-label={t("funding.resolution")}
    >
      {FUNDING_RESOLUTIONS.map((r) => (
        // biome-ignore lint/a11y/useSemanticElements: compact segmented control, like the interval picker
        <button
          key={r}
          type="button"
          role="radio"
          aria-checked={r === resolution}
          data-checked={r === resolution || undefined}
          onClick={() => setResolution(r)}
        >
          {r === "1d" ? t("funding.day") : r}
        </button>
      ))}
    </div>
  );

  // Filling the workspace, the price chart takes all of it: the tab rows
  // (and the panel's title) give way, the tabs and their buttons going to
  // its toolbar. A halted market has no chart, so no toolbar to hold them.
  const filling = expanded === "full" && standardChart && market !== undefined && !halted;
  // The full view leaves the overview out, unless that's what it opened on.
  const tabs = MARKETS_TABS.filter(
    (id) => id !== "overview" || expanded !== "full" || tab === "overview",
  ).map((id) => ({ id, label: t(TAB_LABEL[id]) }));
  // On a touch screen the chart keeps its height: the Standard / Funding
  // row folds into one button among the tools.
  const [compact] = useState(touchFirst);
  const panelTools = (
    <div className="pd-panel-tools">
      {fundingChart && resolutionPicker}
      {compact && tab === "chart" && (
        <IconButton
          className="pd-kebab"
          label={t("chart.funding")}
          pressed={chartKind === "funding"}
          onClick={() => setChartKind(chartKind === "funding" ? "standard" : "funding")}
        >
          <LuPercent size={15} aria-hidden />
        </IconButton>
      )}
      <ViewSettings view={tab} prefs={views} onChange={updateViews} />
      <IconButton
        className="pd-kebab"
        label={t(expanded === "wide" ? "panel.collapse" : "panel.expand")}
        pressed={expanded === "wide"}
        onClick={() => onExpand(expanded === "wide" ? undefined : "wide")}
      >
        {expanded === "wide" ? (
          <LuMinimize2 size={15} aria-hidden />
        ) : (
          <LuMaximize2 size={15} aria-hidden />
        )}
      </IconButton>
      <IconButton
        className="pd-kebab"
        label={t(expanded === "full" ? "panel.exitFull" : "panel.fullView")}
        pressed={expanded === "full"}
        onClick={() => onExpand(expanded === "full" ? undefined : "full")}
      >
        {expanded === "full" ? (
          <LuShrink size={15} aria-hidden />
        ) : (
          <LuFullscreen size={15} aria-hidden />
        )}
      </IconButton>
    </div>
  );

  return (
    <>
      {!filling && <Tabs tabs={tabs} active={tab} onChange={setTab} aside={panelTools} />}
      {tab === "chart" ? (
        // The quick trade bar is kept inside this (see App).
        <div className="app-fill" data-quick-trade-area data-chart-fill={filling || undefined}>
          {!filling && !compact && (
            <Tabs
              variant="sub"
              label={t("chart.kind")}
              tabs={[
                { id: "standard", label: t("chart.standard") },
                { id: "funding", label: t("chart.funding") },
              ]}
              active={chartKind}
              onChange={setChartKind}
            />
          )}
          {chartKind === "standard" && halted && market ? (
            <HaltedChart market={market} venueName={venueName} onAnnouncements={onAnnouncements} />
          ) : chartKind === "standard" ? (
            <div className="app-fill markets-chart">
              {chartOverlay}
              <FeedView
                feed={orLoading<Market>(
                  market ? { status: "live", data: market } : { status: "idle" },
                )}
                idle={t("feed.pickMarket")}
                loading={
                  <div className="chart-loader" role="status" aria-label={t("chart.loading")}>
                    <LoadingMark size={48} />
                  </div>
                }
                live={(shown) => (
                  <OpenAlgoChart
                    key={venue}
                    source={barSource}
                    venue={venue}
                    markets={marketList}
                    market={shown}
                    title={chartTitle}
                    interval={interval}
                    onInterval={setInterval}
                    favoriteIntervals={prefs.favoriteIntervals}
                    onToggleFavoriteInterval={toggleFavoriteInterval}
                    favoriteTypes={prefs.favoriteChartTypes}
                    onToggleFavoriteType={toggleFavoriteType}
                    onScreenshot={(shot) => exportChartImage(shot, shotName)}
                    onShare={(shot) =>
                      setSharing({
                        shot,
                        venue,
                        market: shown.id,
                        symbol: shown.symbol,
                        interval,
                      })
                    }
                    position={views.chart.levels ? position : undefined}
                    orders={views.chart.levels ? orders : undefined}
                    fills={views.chart.fills ? marketFills : undefined}
                    news={views.chart.news ? chartNews : undefined}
                    orderFlow={{
                      minutes: footprint ? flowMinutes : undefined,
                      trades: cvd ? flowMinutes : undefined,
                      recorded: toolsOn ? flowMinutes : undefined,
                      history: big.history,
                      past: bigPast,
                      replay: replayFlow.status,
                      samples: bookOn ? flow.samples : undefined,
                      heatmap: views.chart.heatmap,
                    }}
                    onFootprint={setFootprint}
                    onCvd={setCvd}
                    flowTools={flowTools}
                    onFlowTools={setFlowTools}
                    onHeatmap={(heatmap) =>
                      updateViews((v) => ({ ...v, chart: { ...v.chart, heatmap } }))
                    }
                    onReplay={(progress) => {
                      replayFlow.onReplay(progress);
                      onReplay?.(shown.id, progress);
                    }}
                    flowAlerts={flowAlerts}
                    analysis={levels?.market === shown.id ? levels.analysis : undefined}
                    onClearAnalysis={onClearLevels}
                    fx={chartFx}
                    onDrawingAlert={
                      onDrawingAlert &&
                      ((price, last, note) => onDrawingAlert(shown, price, last, note))
                    }
                    onMoveExit={views.chart.levels ? moveExit : undefined}
                    lead={
                      filling && (
                        <>
                          <Tabs variant="inline" tabs={tabs} active={tab} onChange={setTab} />
                          {isNewFeature("markets.fullTabs") && <NewTag />}
                        </>
                      )
                    }
                    tools={filling ? panelTools : undefined}
                    drawn={drawn}
                    loading={
                      <div className="chart-loader" role="status" aria-label={t("chart.loading")}>
                        <LoadingMark size={48} />
                      </div>
                    }
                  />
                )}
              />
            </div>
          ) : (
            <div className="app-fill">
              <FeedView
                feed={orLoading(funding)}
                idle={t("feed.pickMarket")}
                loading={
                  // The app's mark, as on the price chart.
                  <div className="chart-loader" role="status" aria-label={t("chart.loading")}>
                    <LoadingMark size={48} />
                  </div>
                }
                live={(rates) =>
                  rates.length === 0 ? (
                    <p className="pd-empty">{t("funding.empty")}</p>
                  ) : (
                    <FundingChart
                      points={fundingSeries(rates, resolution)}
                      resolution={resolution}
                      seriesKey={`${market?.id}:${resolution}`}
                    />
                  )
                }
              />
            </div>
          )}
        </div>
      ) : tab === "overview" ? (
        <CoinOverview market={market} show={views.overview} />
      ) : tab === "depth" ? (
        <div className="app-fill">
          <FeedView
            feed={orLoading(book)}
            idle={t("depth.empty")}
            loading={<ChartSkeleton />}
            live={(data) =>
              // Expanded, there's room for the design's full depth view.
              expanded ? (
                <DepthView
                  book={data}
                  venue={venueName}
                  base={market?.base}
                  span={spanFraction(views.depth.span)}
                  display={views.depth}
                />
              ) : (
                <DepthChart
                  book={data}
                  venue={venueName}
                  span={spanFraction(views.depth.span)}
                  display={views.depth}
                />
              )
            }
          />
        </div>
      ) : tab === "watchlist" && alerts ? (
        <WatchlistBoard
          venue={venue}
          markets={marketList}
          selected={market?.id}
          onSelect={onSelect}
          starred={starred}
          onToggleStar={onToggleStar}
          positions={positions}
          alerts={alerts}
        />
      ) : (
        <ScreenerPanel
          venue={venue}
          venueName={venueName}
          markets={marketList}
          selected={market?.id}
          onSelect={onSelect}
          starred={starred}
          onToggleStar={onToggleStar}
          watchlistOnly={tab === "watchlist"}
          display={tab === "watchlist" ? views.watchlist : views.screener}
          expanded={expanded !== undefined}
        />
      )}
      {sharing && <ShareChartDialog chart={sharing} onClose={() => setSharing(undefined)} />}
    </>
  );
}
