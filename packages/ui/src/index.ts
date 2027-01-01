// Shared React components: presentational only, fed through props. Import
// venue-agnostic types from @pewterdesk/core only - never from an exchange
// package, and never call Tauri from here; the app owns data fetching.
// Styles: import "@pewterdesk/ui/src/styles/styles.css" once at the app root.

export {
  type BacktestBar,
  BacktestChart,
  type BacktestChartTrade,
  type ChartLine,
  EquityChart,
  type EquityLine,
  EquityStrip,
  MonthlyChart,
  PeriodChart,
  type PeriodSeries,
  SparkChart,
} from "./components/backtest/BacktestCharts";
export {
  type Column,
  ColumnHeader,
  Hint,
} from "./components/common/ColumnHeader";
export {
  CommandPalette,
  type PaletteItem,
  type PalettePreview,
  type PaletteSection,
} from "./components/common/CommandPalette";
export {
  DateRangePicker,
  type Day,
  fromDay,
  monthGrid,
  pickDay,
  toDay,
} from "./components/common/DateRangePicker";
export { installDateMenus } from "./components/common/dateMenus";
export { IconButton } from "./components/common/IconButton";
export { MarketSearch } from "./components/common/MarketSearch";
export { NewTag } from "./components/common/NewTag";
export {
  type CentreNote,
  NotificationCentre,
} from "./components/common/NotificationCentre";
export { type MenuOption, OptionsMenu } from "./components/common/OptionsMenu";
export { Select, type SelectOption } from "./components/common/Select";
export { StarButton } from "./components/common/StarButton";
export { EmptyState } from "./components/common/Status";
export { Switch } from "./components/common/Switch";
export { installSelectMenus } from "./components/common/selectMenus";
export { type Tab, Tabs } from "./components/common/Tabs";
export { Toasts } from "./components/common/Toasts";
export { FloatingTip, Tooltip } from "./components/common/Tooltip";
export { BOOK_SPANS, BookHeatmap, type BookSpan } from "./components/maps/BookHeatmap";
export {
  CORR_HOURS,
  CORR_SIZES,
  CORR_WINDOWS,
  CorrelationMap,
  type CorrSize,
  type CorrWindow,
  SPREAD_SORTS,
  SpreadMap,
  type SpreadSort,
} from "./components/maps/CrossMaps";
export {
  CvdMap,
  FUNDING_HISTORY_PICKS,
  FUNDING_HISTORY_SIZES,
  FundingHistoryMap,
  type FundingHistoryPick,
  type FundingHistoryRow,
  type FundingHistorySize,
  LargeTradesMap,
  type LiqBoardRow,
  LiqLeaderboard,
} from "./components/maps/FlowMaps";
export {
  SaveList,
  type ScanActions,
  ScanActionsContext,
  Seg as MapSeg,
  signedPct,
} from "./components/maps/kit";
export { LiqHeatmap } from "./components/maps/LiqHeatmap";
export {
  LIQ_WINDOW_MS,
  LIQ_WINDOWS,
  Liquidations,
  type LiqWindow,
} from "./components/maps/Liquidations";
export {
  HEAT_INDEXES,
  HEAT_PERIODS,
  HEAT_SECTORS,
  HEAT_TOPS,
  type HeatCoin,
  type HeatGroup,
  type HeatSector,
  MarketHeatmap,
} from "./components/maps/MarketHeatmap";
export {
  MAP_TOPS,
  type MapTop,
  PerformanceMap,
  type PerfTile,
  VOL_FILTERS,
  VOL_ROW_COUNTS,
  VolatilityMap,
  type VolFilter,
  type VolRow,
  type VolRows,
} from "./components/maps/MomentumMaps";
export {
  FUNDING_SORTS,
  FundingMap,
  type FundingSort,
  LONG_SHORT_SORTS,
  LongShortMap,
  type LongShortRow,
  type LongShortSort,
  type MapVenue,
  type OiPoint,
  OpenInterestMap,
} from "./components/maps/PositioningMaps";
export {
  RSI_SCOPES,
  RSI_VIEWS,
  RsiHeatmap,
  type RsiQuote,
  type RsiScope,
  type RsiView,
} from "./components/maps/RsiHeatmap";
export {
  CarryMap,
  CrowdedMap,
  type CrowdRow,
  DivergenceMap,
  type DivergenceRow,
  EdgeMap,
  ExposureMap,
  KeyLevelsMap,
  type LagRow,
  LeadLagMap,
  type LevelRow,
  PairsMap,
  PumpWatchMap,
  RegimeMap,
  type RegimeRow,
  type ScanAlertsPanel,
  ScannerMap,
  type ScannerRow,
  SectorRotationMap,
  StretchMap,
  type StretchRow,
  VolRankMap,
  type VolRankRow,
  WATCH_ALERT_CHOICES,
  WATCH_FILTERS,
  type WatchAlertChoice,
  type WatchCatalyst,
  type WatchFilter,
  type WatchRow,
} from "./components/maps/ScanMaps";
export {
  BETA_HOURS,
  BETA_WINDOWS,
  BetaMap,
  type BetaPoint,
  type BetaWindow,
  BreadthMap,
  BreakoutMap,
  type BreakoutRow,
  RelativeStrengthMap,
  RotationMap,
  type RotationPoint,
  type SpikeRow,
  type StrengthRow,
  VolumeSpikeMap,
} from "./components/maps/StrengthMaps";
export { SeasonalityMap, SessionsMap } from "./components/maps/TimeMaps";
export {
  type BandRow,
  BollingerMap,
  ConfluenceMap,
  type ConfluenceRow,
  type CrossRow,
  EmaCrossMap,
  type FlowRow,
  MATRIX_SIDES,
  type MatrixRow,
  MomentumMatrix,
  MoneyFlowMap,
  ObvMap,
  type ObvRow,
  PROFILE_HOURS,
  PROFILE_SPANS,
  ProfileMap,
  type ShareTile,
  SqueezeMap,
  type SqueezeRow,
  ValueAreaMap,
  type ValueRow,
  VolumeRotationMap,
} from "./components/maps/VolumeMaps";
export {
  AccountSummary,
  type AccountTotals,
  accountTotals,
  ratioLevel,
} from "./components/trading/AccountSummary";
export {
  type AlertDraft,
  type AlertPreset,
  AlertsPopover,
  firedAlertText,
} from "./components/trading/AlertsPopover";
export { ChartCurrency } from "./components/trading/ChartCurrency";
export type { ReplayProgress, ReplayTrades } from "./components/trading/ChartReplay";
export { barEnd, lastClosedAt } from "./components/trading/ChartReplay";
export { ChartToolbar } from "./components/trading/ChartToolbar";
export {
  BAND,
  DEFAULT_DEPTH_DISPLAY,
  DepthChart,
  type DepthDisplay,
} from "./components/trading/DepthChart";
export { DepthView } from "./components/trading/DepthView";
export type { FlowAlertsControl } from "./components/trading/FlowAlertsView";
export type { FlowHistory } from "./components/trading/FlowMenu";
export { FundingChart } from "./components/trading/FundingChart";
export {
  FundingHeatmap,
  type HeatmapRow,
} from "./components/trading/FundingHeatmap";
export {
  type ChartLevel,
  type ChartPin,
  LevelsChart,
} from "./components/trading/LevelsChart";
export { ListedBy } from "./components/trading/ListedBy";
export { MarketMovement, type MovementVenue } from "./components/trading/MarketMovement";
export { MarketPicker } from "./components/trading/MarketPicker";
export { MarketStatsBar } from "./components/trading/MarketStatsBar";
export { MiniChart } from "./components/trading/MiniChart";
export {
  type ChartLink,
  createChartLink,
  type DrawnChartsNav,
  OpenAlgoChart,
  type OrderFlowInput,
} from "./components/trading/OpenAlgoChart";
export { OpenOrdersPanel } from "./components/trading/OpenOrdersPanel";
export {
  BOOK_GROUPS,
  BOOK_SIDES,
  BOOK_UNITS,
  type BookGroup,
  type BookLadder,
  type BookRow,
  type BookSides,
  BookSidesPicker,
  type BookUnit,
  bookLadder,
  changedLevels,
  groupStep,
  levelSizes,
  OrderBookView,
  type PriceTrend,
  ROW_HEIGHT,
  type RowMode,
  usePriceTrend,
} from "./components/trading/OrderBookView";
export {
  OrderTicket,
  type TicketPreset,
  type TicketRuleNote,
} from "./components/trading/OrderTicket";
export { type CardPosition, PnlCard } from "./components/trading/PnlCard";
export {
  PnlShareDialog,
  SHARE_SITES,
  SHARE_TARGETS,
  type ShareTarget,
} from "./components/trading/PnlShareDialog";
export { PositionDrawer } from "./components/trading/PositionDrawer";
export {
  ClosedTradesTable,
  closedMargin,
  closedRoi,
  FundingHistoryTable,
  OpenOrdersTable,
  PositionsTable,
  type SymbolFor,
  TradeHistoryTable,
} from "./components/trading/PositionsTable";
export { PreMarketTag } from "./components/trading/PreMarketTag";
export {
  QuickTrade,
  type QuickTradePosition,
} from "./components/trading/QuickTrade";
export {
  DEFAULT_SCREENER_DISPLAY,
  Screener,
  type ScreenerDisplay,
} from "./components/trading/Screener";
export { SignalsFeed } from "./components/trading/SignalsFeed";
export { SizeCalculator } from "./components/trading/SizeCalculator";
export {
  ChartSkeleton,
  OrderBookSkeleton,
  SummarySkeleton,
  TableSkeleton,
  TradesSkeleton,
} from "./components/trading/Skeletons";
export { Sparkline } from "./components/trading/Sparkline";
export { TICKER_RANGES, TickerCard, type TickerRange } from "./components/trading/TickerCard";
export {
  type IconLoader,
  type IconPeek,
  TokenIcon,
  TokenIconProvider,
} from "./components/trading/TokenIcon";
export { TradesView } from "./components/trading/TradesView";
export {
  currentLocale,
  dateFormat,
  isLocale,
  LOCALES,
  type Locale,
  languageName,
  loadLocale,
  type MessageKey,
  t,
} from "./i18n";
export {
  ACCOUNT_KINDS,
  ALERT_COOLDOWN_MS,
  ALERT_KINDS,
  type AlertChannel,
  type AlertCondition,
  type AlertContext,
  type AlertKind,
  type AlertRepeat,
  canFire,
  crossed,
  distanceToFire,
  type FiredAlert,
  isToday,
  type MarketAlert,
  watchedValue,
} from "./lib/alerts";
export { roundToStep } from "./lib/calculator";
export { formatCountdown, INTERVAL_MS } from "./lib/chart";
export { keyLevels, nakedLevels, openGaps } from "./lib/chartLevels";
export { CHART_TYPE_GROUPS, favoriteChartTypes, groupedChartTypes } from "./lib/chartTypes";
export {
  avgFillTo,
  type DepthLevel,
  depthLevels,
  depthWithin,
  type Imbalance,
  imbalance,
  largestWalls,
  WALL_FACTOR,
  type Wall,
} from "./lib/depth";
export {
  type DisplayCurrency,
  formatDollars,
  formatMoney,
  formatSignedMoney,
  setDisplayCurrency,
  useDisplayCurrency,
} from "./lib/displayCurrency";
export * from "./lib/flowAlerts";
export * from "./lib/flowTools";
export {
  decimalsOf,
  formatCompact,
  formatNumber,
  formatPercent,
  formatSigned,
  onTick,
  shortAddress,
  trendClass,
} from "./lib/format";
export {
  FUNDING_RESOLUTIONS,
  type FundingPoint,
  type FundingResolution,
  fundingSeries,
} from "./lib/funding";
export {
  ALL_INTERVALS,
  CHART_TYPES,
  type ChartType,
  INDICATORS,
  type IndicatorId,
} from "./lib/indicators";
export { type LiqMap, liquidationMap, openInterestFromVolume } from "./lib/liqModel";
export {
  LIQ_SOURCES,
  type LiqEvent,
  type LiqSource,
  liqByMarket,
  mergeLiquidations,
} from "./lib/liquidations";
export { LOGO_BARS, LOGO_DESK, LOGO_PEWTER, logoImage } from "./lib/logo";
export * from "./lib/mapScans";
export * from "./lib/mapStats";
export { RSI_CANDLES, RSI_FRAMES, type RsiFrame, rsiNowAndBefore } from "./lib/marketMaps";
export * from "./lib/newFeatures";
export type {
  AnalysisKind,
  AnalysisLevel,
  AnalysisSpan,
  AnalysisZone,
  BarSource,
  ChartAnalysis,
} from "./lib/openAlgoChart";
export { analysisDrawings, type ChartNewsEvent, type FxSource, toBar } from "./lib/openAlgoChart";
export * from "./lib/orderFlow";
export {
  closeOrder,
  intervalFor,
  type PnlPoint,
  type PositionFills,
  pnlSeries,
  positionFills,
  positionFunding,
} from "./lib/positionDetail";
export * from "./lib/pumpWatch";
export {
  changeOver,
  FILTERS,
  fundingApr,
  HL_ECOSYSTEM,
  type MarketState,
  marketState,
  matchesFilter,
  matchesSearch,
  OI_WINDOW_MS,
  type OiSamples,
  rsi,
  type ScreenerFilter,
  type ScreenerRow,
  type ScreenerSort,
  SIGNAL_RULES,
  type Signal,
  type SignalEvent,
  type SignalEventKind,
  screenerRows,
  signalEvents,
  signalFor,
  sortRows,
  trackOpenInterest,
} from "./lib/screener";
export * from "./lib/screens";
export {
  formatCardDollars,
  formatCardPercent,
  formatCardPrice,
  loadImage,
  type ShareCard,
  type SharePalette,
  sharePalette,
} from "./lib/shareCard";
export {
  type MaIndicator,
  type OscIndicator,
  type TechBreakdown,
  techBreakdown,
  techScores,
} from "./lib/technicals";
export { sizeFromPercent, ticketOrder } from "./lib/ticket";
export {
  clearToasts,
  dismissToast,
  orderText,
  type Toast,
  type ToastTone,
  toast,
  toastError,
} from "./lib/toasts";
export { type ExitKind, exitMove } from "./lib/tradeMarks";
export { onWidthChange, touchFirst } from "./lib/viewport";
