import type { ClosedTrade, Market, Position, VenueId } from "@pewterdesk/core";
import {
  alignment,
  atrShare,
  BAND_FRAME_HOURS,
  BAND_FRAMES,
  type BandRow,
  BETA_HOURS,
  BETA_WINDOWS,
  BetaMap,
  type BetaPoint,
  BOOK_SPANS,
  BollingerMap,
  BookHeatmap,
  BreadthMap,
  BreakoutMap,
  type BreakoutRow,
  bandRead,
  betaTo,
  breadthNow,
  breadthSeries,
  type Carry,
  CarryMap,
  type ChartAnalysis,
  CORR_HOURS,
  CORR_SIZES,
  CORR_WINDOWS,
  type CoinRow,
  ConfluenceMap,
  type ConfluenceRow,
  CorrelationMap,
  CROSS_HOURS,
  CROSS_WINDOWS,
  type CrossRow,
  CrowdedMap,
  type CrowdRow,
  CvdMap,
  candleProfile,
  carryOf,
  changeSince,
  confluenceRead,
  correlationMatrix,
  crowding,
  DivergenceMap,
  type DivergenceRow,
  decimalsOf,
  divergence,
  EdgeMap,
  EmaCrossMap,
  ExposureMap,
  edgeMap,
  emaCross,
  exposureGroups,
  FLOW_BUCKETS,
  FLOW_HOURS,
  FLOW_WINDOWS,
  type FlowRow,
  FUNDING_BUCKET_MS,
  FUNDING_BUCKETS,
  FUNDING_HISTORY_PICKS,
  FUNDING_HISTORY_SIZES,
  FUNDING_SORTS,
  FUNDING_UNITS,
  FundingHistoryMap,
  type FundingHistoryRow,
  FundingMap,
  fundingBuckets,
  fundingPerHour,
  HEAT_INDEXES,
  HEAT_PERIODS,
  HEAT_TOPS,
  hourProfile,
  KeyLevelsMap,
  LARGE_SHARES,
  type LagRow,
  LargeTradesMap,
  LeadLagMap,
  type LevelRow,
  LIQ_WINDOW_MS,
  LIQ_WINDOWS,
  type LiqBoardRow,
  LiqHeatmap,
  LiqLeaderboard,
  type LiqMap,
  Liquidations,
  LONG_SHORT_SORTS,
  LongShortMap,
  leadLag,
  levelsRead,
  liqByMarket,
  liquidationMap,
  MAP_TOPS,
  MATRIX_SIDES,
  MapSeg,
  MarketHeatmap,
  type MarketReadings,
  MarketSearch,
  type MatrixRow,
  type MessageKey,
  MomentumMatrix,
  MoneyFlowMap,
  moneyFlow,
  nakedPocs,
  ObvMap,
  type ObvRow,
  OI_HOURS,
  OI_WINDOWS,
  type OiPoint,
  OpenInterestMap,
  obvRead,
  oiChangeOver,
  oiChangeSoFar,
  openInterestFromVolume,
  PairsMap,
  PERF_HOURS,
  PERF_WINDOWS,
  PerformanceMap,
  type PerfTile,
  PROFILE_HOURS,
  PROFILE_SPANS,
  ProfileMap,
  PumpWatchMap,
  pairSpreads,
  RANGE_HOURS,
  RANGE_WINDOWS,
  REGIME_FILTERS,
  RegimeMap,
  type RegimeRow,
  RelativeStrengthMap,
  ROTATION_HOURS,
  ROTATION_LENSES,
  RotationMap,
  type RotationPoint,
  RSI_FRAMES,
  RSI_SCOPES,
  RSI_VIEWS,
  RsiHeatmap,
  type RsiQuote,
  rangePlace,
  readingsOf,
  realisedVol,
  regimeRead,
  SCAN_DIVERGENCE,
  SCAN_FUNDING,
  SCAN_NEAR,
  SCAN_STRETCH,
  SCAN_VOL,
  type ScanActions,
  ScanActionsContext,
  ScannerMap,
  type ScannerRow,
  type ScanRule,
  SECTOR_PERIODS,
  SeasonalityMap,
  SectorRotationMap,
  SessionsMap,
  type ShareTile,
  SPIKE_HOURS,
  SPIKE_WINDOWS,
  SPREAD_SORTS,
  type SpikeRow,
  SpreadMap,
  SqueezeMap,
  type SqueezeRow,
  type StrengthRow,
  StretchMap,
  type StretchRow,
  seasonality,
  sectorRows,
  sessionStats,
  squeezeRead,
  stretchRead,
  Tabs,
  t,
  ValueAreaMap,
  type ValueRow,
  VOL_FILTERS,
  VOL_MEASURES,
  VOL_RANK_SIDES,
  VOL_ROW_COUNTS,
  VolatilityMap,
  VolRankMap,
  type VolRankRow,
  type VolRow,
  VolumeRotationMap,
  VolumeSpikeMap,
  valueRead,
  volRank,
  volumeShares,
  volumeSpike,
  WATCH_FILTERS,
} from "@pewterdesk/ui";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { LuLock } from "react-icons/lu";
import { type NoticeExchange, venueClient } from "../../api/venueClient";
import { useCoinSectors } from "../../hooks/useCoinSectors";
import { liveLiquidationSource, useLiquidations } from "../../hooks/useLiquidations";
import {
  BOOK_COLUMNS,
  BOOK_ROWS,
  longShortSource,
  OI_HISTORY_VENUES,
  SEASON_DAYS,
  useBookHeat,
  useCrossVenue,
  useFundingHistory,
  useLongShort,
  useMarketHistories,
  useOiHistory,
  useSeasonCandles,
  useTradeFlow,
} from "../../hooks/useMapData";
import { usePumpWatch } from "../../hooks/usePumpWatch";
import { useRsiMap } from "../../hooks/useRsiMap";
import type { useScanAlerts } from "../../hooks/useScanAlerts";
import { useStoredChoice } from "../../hooks/useStoredChoice";
import { useMarketSummaries } from "../../hooks/useVenueFeeds";
import { useWatchlist, watchKey } from "../../hooks/useWatchlist";
import { mapViewLocked } from "../../lib/edition";
import { isTyping, plainKey } from "../../lib/hotkeys";
import { BAND_ALERTS, SQUEEZE_ALERTS, setMapAlert, useMapAlerts } from "../../lib/mapAlerts";
import {
  loadSaved,
  type SavedMapView,
  storeSaved,
  withoutSaved,
  withSaved,
} from "../../lib/mapViews";
import { loadOi } from "../../lib/oiStore";
import { loadRsiOrder, saveRsiOrder } from "../../lib/rsiStore";
import { findScanAlert } from "../../lib/scanAlerts";
import { VENUE_IDS, VENUES } from "../../lib/venues";
import { setWatchAlerts, useWatchAlerts } from "../../lib/watchAlerts";
import { useLists } from "../../lib/watchlists";
import { MapHelp } from "../maps/MapHelp";
import { MarketCard } from "../maps/MarketCard";
import { SavedViews } from "../maps/SavedViews";
import { LoadingMark } from "../Splash";

const VIEWS = [
  "rsi",
  "perf",
  "matrix",
  "rs",
  "rotation",
  "breakout",
  "squeeze",
  "bands",
  "rsiBands",
  "emaCross",
  "vol",
  "valueArea",
  "profile",
  "moneyFlow",
  "obv",
  "spikes",
  "volRotation",
  "funding",
  "fundingHist",
  "oi",
  "ls",
  "liquidations",
  "liqBoard",
  "liqmap",
  "book",
  "heatmap",
  "breadth",
  "corr",
  "beta",
  "spread",
  "season",
  "sessions",
  "cvd",
  "bigTrades",
  "scanner",
  "regime",
  "levels",
  "divergence",
  "stretch",
  "volRank",
  "crowded",
  "watch",
  "carry",
  "pairs",
  "leadLag",
  "sectors",
  "edge",
  "exposure",
] as const;
type View = (typeof VIEWS)[number];
const GROUPS = [
  "momentum",
  "setups",
  "volume",
  "positioning",
  "liquidations",
  "market",
  "flow",
  "time",
  "mine",
] as const;
type Group = (typeof GROUPS)[number];
/** Each group's views, in the order its chips show them. */
const GROUP_VIEWS: Record<Group, readonly View[]> = {
  momentum: [
    "rsi",
    "perf",
    "matrix",
    "rs",
    "rotation",
    "breakout",
    "squeeze",
    "bands",
    "rsiBands",
    "emaCross",
    "vol",
  ],
  setups: ["watch", "scanner", "regime", "levels", "divergence", "stretch", "volRank"],
  volume: ["valueArea", "profile", "moneyFlow", "obv", "spikes", "volRotation"],
  positioning: ["funding", "fundingHist", "oi", "ls", "crowded", "carry"],
  liquidations: ["liquidations", "liqBoard", "liqmap", "book"],
  market: ["heatmap", "sectors", "breadth", "corr", "beta", "spread", "pairs", "leadLag"],
  flow: ["cvd", "bigTrades"],
  time: ["season", "sessions"],
  mine: ["edge", "exposure"],
};
/** The views this edition opens (`lib/edition.ts`); the rest show locked. */
const OPEN_VIEWS: readonly View[] = VIEWS.filter((v) => !mapViewLocked(v));
const groupOf = (view: View) => GROUPS.find((g) => GROUP_VIEWS[g].includes(view)) ?? "momentum";
const VIEW_LABEL: Record<View, MessageKey> = {
  rsi: "maps.rsi",
  perf: "maps.perf",
  matrix: "maps.matrix",
  squeeze: "maps.squeeze",
  bands: "maps.bands",
  rsiBands: "maps.rsiBands",
  emaCross: "maps.emaCross",
  valueArea: "maps.valueArea",
  profile: "maps.profile",
  moneyFlow: "maps.moneyFlow",
  obv: "maps.obv",
  volRotation: "maps.volRotation",
  rs: "maps.rs",
  rotation: "maps.rotation",
  breakout: "maps.breakout",
  vol: "maps.vol",
  spikes: "maps.spikes",
  funding: "maps.funding",
  fundingHist: "maps.fundingHist",
  oi: "maps.oi",
  ls: "maps.ls",
  liquidations: "maps.liquidations",
  liqBoard: "maps.liqBoard",
  liqmap: "maps.liqHeatmap",
  book: "maps.book",
  heatmap: "maps.heatmap",
  breadth: "maps.breadth",
  corr: "maps.corr",
  beta: "maps.beta",
  spread: "maps.spread",
  season: "maps.season",
  sessions: "maps.sessions",
  cvd: "maps.cvd",
  bigTrades: "maps.bigTrades",
  scanner: "maps.scanner",
  regime: "maps.regime",
  levels: "maps.levels",
  divergence: "maps.divergence",
  stretch: "maps.stretch",
  volRank: "maps.volRank",
  crowded: "maps.crowded",
  watch: "maps.watch",
  carry: "maps.carry",
  pairs: "maps.pairs",
  leadLag: "maps.leadLag",
  sectors: "maps.sectors",
  edge: "maps.edge",
  exposure: "maps.exposure",
};
/** The views that read every market's hourly history. */
const HISTORY_VIEWS: readonly View[] = [
  "perf",
  "matrix",
  "squeeze",
  "bands",
  "rsiBands",
  "emaCross",
  "valueArea",
  "moneyFlow",
  "obv",
  "volRotation",
  "rs",
  "rotation",
  "breakout",
  "vol",
  "spikes",
  "oi",
  "breadth",
  "corr",
  "beta",
  "scanner",
  "regime",
  "levels",
  "divergence",
  "stretch",
  "volRank",
  "crowded",
  "watch",
  "pairs",
  "leadLag",
  "exposure",
];
/** Dots on the rotation and beta charts: the busiest markets. */
const SCATTER_POINTS = 60;
/** The rankings leave out the thinnest markets, whose moves and volume spikes are noise. */
const RANKED_MARKETS = 300;
/** Dots on the open-interest map: the biggest by open interest. */
const OI_POINTS = 60;
/** Markets paired off on the pair spread view: every pair of them is worked out. */
const PAIR_MARKETS = 30;
/** Rows of pairs shown: the most stretched. */
const PAIR_ROWS = 80;

const GROUP_VIEW_KEY = "pd.maps.groupView";

/** Who posted a notice, as the watch names them. */
const NOTICE_SOURCE: Record<NoticeExchange, string> = {
  binance: "Binance",
  okx: "OKX",
  upbit: "Upbit",
};

/** The Crypto / All filter on the views that rank every market. */
const MAP_SCOPES = ["crypto", "all"] as const;
/** Crypto perps: stocks, ETFs, metals and forex carry a category. */
const isCrypto = (m: Market) => !m.category || m.category === "innovation";

/** The settings a saved view keeps, per view (by the names in `choices`). */
const VIEW_SETTINGS: Record<View, readonly string[]> = {
  rsi: ["frame", "scope", "rsiView"],
  perf: ["perfWindow", "perfTop", "mapScope"],
  matrix: ["matrixSide", "mapScope"],
  squeeze: ["mapScope"],
  bands: ["bandFrame", "mapScope"],
  rsiBands: ["bandFrame", "mapScope"],
  emaCross: ["crossWindow", "mapScope"],
  valueArea: ["valueWindow", "mapScope"],
  profile: ["profileSpan"],
  moneyFlow: ["moneyWindow", "mapScope"],
  obv: ["obvWindow", "mapScope"],
  volRotation: ["shareTop", "mapScope"],
  rs: ["rsWindow", "mapScope"],
  rotation: ["rotationLens", "mapScope"],
  breakout: ["rangeWindow", "mapScope"],
  vol: ["volMeasure", "volFilter", "volRows", "mapScope"],
  spikes: ["spikeWindow", "mapScope"],
  funding: ["fundingUnit", "fundingSort"],
  fundingHist: ["fundingPick", "fundingSize"],
  oi: ["oiWindow"],
  ls: ["lsSort"],
  liquidations: ["liqWindow"],
  liqBoard: ["liqWindow"],
  liqmap: ["span"],
  book: ["bookSpan"],
  heatmap: ["heatIndex", "heatPeriod", "heatTop"],
  breadth: ["mapScope"],
  corr: ["corrWindow", "corrSize", "mapScope"],
  beta: ["betaWindow", "mapScope"],
  spread: ["spreadSort"],
  season: [],
  sessions: [],
  cvd: ["flowBucket"],
  bigTrades: ["largeShare"],
  scanner: [
    "regimeFilter",
    "scanNear",
    "scanStretch",
    "scanVol",
    "scanDivergence",
    "scanFunding",
    "mapScope",
  ],
  regime: ["regimeFilter", "mapScope"],
  levels: ["mapScope"],
  divergence: ["bandFrame", "mapScope"],
  stretch: ["mapScope"],
  volRank: ["volRankSide", "mapScope"],
  crowded: [],
  watch: ["watchFilter", "mapScope"],
  carry: [],
  pairs: ["mapScope"],
  leadLag: ["mapScope"],
  sectors: ["sectorPeriod"],
  edge: [],
  exposure: [],
};
/** The views about one market, whose saved views keep it. */
const MARKET_VIEWS: readonly View[] = [
  "liqmap",
  "book",
  "season",
  "sessions",
  "cvd",
  "bigTrades",
  "profile",
];

/** A stored choice as a saved view sees it: its value, and a setter that checks. */
function choice<T extends string>(value: T, set: (v: T) => void, allowed: readonly T[]) {
  return {
    value: value as string,
    set: (v: string) => {
      const found = allowed.find((a) => a === v);
      if (found !== undefined) set(found);
    },
  };
}

/** The view last open in each group, so a group opens where it was left. */
function loadGroupViews(): Partial<Record<Group, View>> {
  try {
    const saved = JSON.parse(localStorage.getItem(GROUP_VIEW_KEY) ?? "{}") as Record<
      string,
      unknown
    >;
    const out: Partial<Record<Group, View>> = {};
    for (const g of GROUPS) {
      const v = saved[g];
      if (typeof v === "string" && GROUP_VIEWS[g].includes(v as View)) out[g] = v as View;
    }
    return out;
  } catch {
    return {};
  }
}
/** The liquidation heatmap's spans, in hours (Bybit serves 200 hours of open interest). */
const SPANS = ["48", "168"] as const;
type Span = (typeof SPANS)[number];
/** How often the heatmap's history is fetched again. */
const HEATMAP_REFRESH_MS = 5 * 60_000;

const EXCLUDED_KEY = "pd.maps.heatExcluded";

/** The coins left off the market heatmap, as last chosen. */
function loadExcluded(): ReadonlySet<string> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(EXCLUDED_KEY) ?? "[]");
    return new Set(Array.isArray(saved) ? saved.filter((s) => typeof s === "string") : []);
  } catch {
    return new Set();
  }
}

function saveExcluded(excluded: ReadonlySet<string>) {
  try {
    localStorage.setItem(EXCLUDED_KEY, JSON.stringify([...excluded]));
  } catch {
    // Storage unavailable; the choice just won't survive a restart.
  }
}

interface MapsPageProps {
  venue: VenueId;
  venueLabel: string;
  markets: Market[];
  /** The market on screen, which the liquidation heatmap starts on. */
  selected?: string;
  /** The account's open positions, and whether there is an account to read. */
  positions: readonly Position[];
  connected: boolean;
  /** The account's closed trades: read only while the view that needs them is open. */
  closed: { trades: readonly ClosedTrade[]; loading: boolean; error?: string };
  onWantClosed: (want: boolean) => void;
  scanAlerts: ReturnType<typeof useScanAlerts>;
  /** Shows a market's levels on the Trade chart, and goes there. */
  onShowLevels: (market: Market, analysis: ChartAnalysis) => void;
  /** Opens a market on the Trade page. */
  onTrade: (market: Market) => void;
}

/**
 * Whole-market views: the RSI heatmap (every market's RSI from its own
 * candles), the market heatmap (coins by sector, sized by market cap, from
 * CoinGecko), liquidations (treemap, totals and live list, from the venue's
 * public feed) and the estimated liquidation heatmap (from the venue's
 * hourly candles and open interest).
 */
export function MapsPage({
  venue,
  venueLabel,
  markets,
  selected,
  positions,
  connected,
  closed,
  onWantClosed,
  scanAlerts,
  onShowLevels,
  onTrade,
}: MapsPageProps) {
  const [view, setView] = useStoredChoice<View>("pd.maps.view", OPEN_VIEWS, OPEN_VIEWS[0] ?? "rsi");
  const [frame, setFrame] = useStoredChoice("pd.maps.rsiFrame", RSI_FRAMES, "4h");
  const [scope, setScope] = useStoredChoice("pd.maps.rsiScope", RSI_SCOPES, "all");
  const [rsiView, setRsiView] = useStoredChoice("pd.maps.rsiView", RSI_VIEWS, "chart");
  // V flips the RSI heatmap between its chart and its table.
  useEffect(() => {
    if (view !== "rsi") return;
    const onKey = (e: KeyboardEvent) => {
      if (plainKey(e, isTyping(e.target)) !== "v" || e.shiftKey) return;
      e.preventDefault();
      setRsiView(rsiView === "chart" ? "table" : "chart");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [view, rsiView, setRsiView]);
  const [heatIndex, setHeatIndex] = useStoredChoice("pd.maps.heatIndex", HEAT_INDEXES, "marketCap");
  const [heatPeriod, setHeatPeriod] = useStoredChoice("pd.maps.heatPeriod", HEAT_PERIODS, "24h");
  const [heatTop, setHeatTop] = useStoredChoice("pd.maps.heatTop", HEAT_TOPS, "20");
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(loadExcluded);
  const sectors = useCoinSectors(view === "heatmap" || view === "sectors");
  useEffect(() => {
    onWantClosed(view === "edge");
    return () => onWantClosed(false);
  }, [view, onWantClosed]);
  const [liqWindow, setLiqWindow] = useStoredChoice("pd.maps.liqWindow", LIQ_WINDOWS, "4h");
  const [span, setSpan] = useStoredChoice<Span>("pd.maps.liqSpan", SPANS, "48");
  const [heatMarket, setHeatMarket] = useState(selected);
  useEffect(() => setHeatMarket((m) => m ?? selected), [selected]);
  const [perfWindow, setPerfWindow] = useStoredChoice("pd.maps.perfWindow", PERF_WINDOWS, "24h");
  const [perfTop, setPerfTop] = useStoredChoice("pd.maps.perfTop", MAP_TOPS, "60");
  const [volMeasure, setVolMeasure] = useStoredChoice("pd.maps.volMeasure", VOL_MEASURES, "vol24h");
  const [volFilter, setVolFilter] = useStoredChoice("pd.maps.volFilter", VOL_FILTERS, "all");
  const [volRowCount, setVolRowCount] = useStoredChoice("pd.maps.volRows", VOL_ROW_COUNTS, "40");
  const [fundingUnit, setFundingUnit] = useStoredChoice("pd.maps.fundingUnit", FUNDING_UNITS, "8h");
  const [fundingSort, setFundingSort] = useStoredChoice(
    "pd.maps.fundingSort",
    FUNDING_SORTS,
    "volume",
  );
  const [oiWindow, setOiWindow] = useStoredChoice("pd.maps.oiWindow", OI_WINDOWS, "4h");
  const [lsSort, setLsSort] = useStoredChoice("pd.maps.lsSort", LONG_SHORT_SORTS, "long");
  const [corrWindow, setCorrWindow] = useStoredChoice("pd.maps.corrWindow", CORR_WINDOWS, "7d");
  const [corrSize, setCorrSize] = useStoredChoice("pd.maps.corrSize", CORR_SIZES, "20");
  const [spreadSort, setSpreadSort] = useStoredChoice("pd.maps.spreadSort", SPREAD_SORTS, "volume");
  const [bookSpan, setBookSpan] = useStoredChoice("pd.maps.bookSpan", BOOK_SPANS, "1");
  const [mapScope, setMapScope] = useStoredChoice("pd.maps.scope", MAP_SCOPES, "crypto");
  const [rsWindow, setRsWindow] = useStoredChoice("pd.maps.rsWindow", PERF_WINDOWS, "24h");
  const [rotationLens, setRotationLens] = useStoredChoice(
    "pd.maps.rotationLens",
    ROTATION_LENSES,
    "week",
  );
  const [rangeWindow, setRangeWindow] = useStoredChoice("pd.maps.rangeWindow", RANGE_WINDOWS, "7d");
  const [spikeWindow, setSpikeWindow] = useStoredChoice("pd.maps.spikeWindow", SPIKE_WINDOWS, "1h");
  const [betaWindow, setBetaWindow] = useStoredChoice("pd.maps.betaWindow", BETA_WINDOWS, "7d");
  const [fundingPick, setFundingPick] = useStoredChoice(
    "pd.maps.fundingPick",
    FUNDING_HISTORY_PICKS,
    "volume",
  );
  const [fundingSize, setFundingSize] = useStoredChoice(
    "pd.maps.fundingSize",
    FUNDING_HISTORY_SIZES,
    "20",
  );
  const [matrixSide, setMatrixSide] = useStoredChoice("pd.maps.matrixSide", MATRIX_SIDES, "up");
  const [bandFrame, setBandFrame] = useStoredChoice("pd.maps.bandFrame", BAND_FRAMES, "1h");
  const [crossWindow, setCrossWindow] = useStoredChoice(
    "pd.maps.crossWindow",
    CROSS_WINDOWS,
    "24h",
  );
  const [valueWindow, setValueWindow] = useStoredChoice("pd.maps.valueWindow", RANGE_WINDOWS, "7d");
  const [profileSpan, setProfileSpan] = useStoredChoice("pd.maps.profileSpan", PROFILE_SPANS, "7d");
  const [moneyWindow, setMoneyWindow] = useStoredChoice("pd.maps.moneyWindow", FLOW_WINDOWS, "24h");
  const [obvWindow, setObvWindow] = useStoredChoice("pd.maps.obvWindow", RANGE_WINDOWS, "7d");
  const [shareTop, setShareTop] = useStoredChoice("pd.maps.shareTop", MAP_TOPS, "60");
  const [flowBucket, setFlowBucket] = useStoredChoice("pd.maps.flowBucket", FLOW_BUCKETS, "1m");
  const [largeShare, setLargeShare] = useStoredChoice("pd.maps.largeShare", LARGE_SHARES, "5");
  const [regimeFilter, setRegimeFilter] = useStoredChoice(
    "pd.maps.regimeFilter",
    REGIME_FILTERS,
    "all",
  );
  const [watchFilter, setWatchFilter] = useStoredChoice(
    "pd.maps.watchFilter",
    WATCH_FILTERS,
    "all",
  );
  const [volRankSide, setVolRankSide] = useStoredChoice(
    "pd.maps.volRankSide",
    VOL_RANK_SIDES,
    "quiet",
  );
  const [sectorPeriod, setSectorPeriod] = useStoredChoice(
    "pd.maps.sectorPeriod",
    SECTOR_PERIODS,
    "24h",
  );
  const [scanNear, setScanNear] = useStoredChoice("pd.maps.scanNear", SCAN_NEAR, "any");
  const [scanStretch, setScanStretch] = useStoredChoice("pd.maps.scanStretch", SCAN_STRETCH, "any");
  const [scanVol, setScanVol] = useStoredChoice("pd.maps.scanVol", SCAN_VOL, "any");
  const [scanDivergence, setScanDivergence] = useStoredChoice(
    "pd.maps.scanDivergence",
    SCAN_DIVERGENCE,
    "any",
  );
  const [scanFunding, setScanFunding] = useStoredChoice("pd.maps.scanFunding", SCAN_FUNDING, "any");
  const [groupViews, setGroupViews] = useState(loadGroupViews);
  // A group with no view this edition opens, picked: its chips show locked,
  // and the page says so in place of a view.
  const [lockedGroup, setLockedGroup] = useState<Group>();
  const group = lockedGroup ?? groupOf(view);
  const openView = (next: View) => {
    // Locked in this edition: never opened, whatever asked (a chip, a saved view).
    if (mapViewLocked(next)) return;
    setLockedGroup(undefined);
    setView(next);
    const saved = { ...groupViews, [groupOf(next)]: next };
    setGroupViews(saved);
    try {
      localStorage.setItem(GROUP_VIEW_KEY, JSON.stringify(saved));
    } catch {
      // Storage unavailable: the group opens on its first view next time.
    }
  };
  // A clock for the views that mark the hour now, ticking each minute.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);

  // The status bar streams these anyway, so the page reads them on every view.
  const summaries = useMarketSummaries(venue, true);
  const summaryList =
    summaries.status === "live" || summaries.status === "closed" ? summaries.data : undefined;
  // Each market's column on the RSI heatmap, busiest first. Ranked once from
  // the first volumes to arrive and then kept (also across reloads), with
  // new listings joining at the end, so the chart never reshuffles.
  const [order, setOrder] = useState<string[] | undefined>(() => loadRsiOrder(venue));
  const orderVenue = useRef(venue);
  useEffect(() => {
    if (orderVenue.current === venue) return;
    orderVenue.current = venue;
    setOrder(loadRsiOrder(venue));
  }, [venue]);
  useEffect(() => {
    if (order || !summaryList || orderVenue.current !== venue) return;
    const ranked = [...summaryList]
      .sort((a, b) => Number(b.dayVolume) - Number(a.dayVolume))
      .map((s) => s.market);
    saveRsiOrder(venue, ranked);
    setOrder(ranked);
  }, [order, summaryList, venue]);
  const slots = useMemo(() => {
    if (!order) return [];
    const at = new Map(order.map((id, i) => [id, i]));
    return [...markets].sort(
      (a, b) =>
        (at.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (at.get(b.id) ?? Number.MAX_SAFE_INTEGER) ||
        a.id.localeCompare(b.id),
    );
  }, [markets, order]);
  const quotes = useMemo(
    () =>
      new Map<string, RsiQuote>(
        (summaryList ?? []).map((s) => {
          const price = Number(s.markPrice);
          const prev = Number(s.prevDayPrice);
          return [
            s.market,
            { price, change24h: prev > 0 ? price / prev - 1 : 0, volume: Number(s.dayVolume) },
          ];
        }),
      ),
    [summaryList],
  );
  const slotIds = useMemo(() => slots.map((m) => m.id), [slots]);
  const rsi = useRsiMap(venue, slotIds, frame, view === "rsi");
  const byId = useMemo(() => new Map(markets.map((m) => [m.id, m])), [markets]);
  // The venue's own market for a coin on the heatmap: its crypto perp, the
  // USDT one first. Stocks and the like share tickers with unrelated coins.
  const byBase = useMemo(() => {
    const map = new Map<string, Market>();
    for (const m of markets) {
      if (m.category && m.category !== "innovation") continue;
      const had = map.get(m.base);
      if (!had || (m.quote === "USDT" && had.quote !== "USDT")) map.set(m.base, m);
    }
    return map;
  }, [markets]);
  const histories = useMarketHistories(venue, HISTORY_VIEWS.includes(view));
  const summaryById = useMemo(
    () => new Map((summaryList ?? []).map((s) => [s.market, s])),
    [summaryList],
  );
  const scoped = useMemo(
    () => (mapScope === "all" ? markets : markets.filter(isCrypto)),
    [markets, mapScope],
  );
  const historyProgress = {
    done: scoped.filter((m) => histories.has(m.id)).length,
    total: scoped.length,
  };
  // Each Bollinger view's notify switch, beside its scope: kept on this
  // machine and watched app-wide (`useMapAlertWatch` in App), as the pump /
  // dump watch's is.
  const mapAlertsNow = useMapAlerts();
  const notifySeg = (view: "squeeze" | "bands" | "rsiBands") => (
    <span className="pd-mx-labelled">
      <span className="pd-muted">{t("mapx.watch.alerts")}</span>
      {view === "squeeze" ? (
        <MapSeg
          options={SQUEEZE_ALERTS}
          value={mapAlertsNow.squeeze}
          onChange={(v) => setMapAlert("squeeze", v)}
          label={t("mapx.watch.alerts")}
          text={(v) => t(`mapx.alerts.squeeze.${v}`)}
        />
      ) : (
        <MapSeg
          options={BAND_ALERTS}
          value={mapAlertsNow[view]}
          onChange={(v) => setMapAlert(view, v)}
          label={t("mapx.watch.alerts")}
          text={(v) => t(`mapx.alerts.${view}.${v}`)}
        />
      )}
    </span>
  );
  const scopeSeg = (
    <MapSeg
      options={MAP_SCOPES}
      value={mapScope}
      onChange={setMapScope}
      label={t("mapx.scope")}
      text={(s) => t(`mapx.scope.${s}`)}
    />
  );
  const perfTiles = useMemo<PerfTile[]>(() => {
    if (view !== "perf") return [];
    return scoped.flatMap((m) => {
      const s = summaryById.get(m.id);
      if (!s) return [];
      const price = Number(s.markPrice);
      const prev = Number(s.prevDayPrice);
      const candles = histories.get(m.id)?.candles ?? [];
      const changes: PerfTile["changes"] = {};
      for (const w of PERF_WINDOWS) {
        changes[w] =
          changeSince(candles, PERF_HOURS[w], price) ??
          (w === "24h" && prev > 0 ? price / prev - 1 : undefined);
      }
      return [{ market: m, price, volume: Number(s.dayVolume), changes }];
    });
  }, [view, scoped, summaryById, histories]);
  const volRows = useMemo<VolRow[]>(() => {
    if (view !== "vol") return [];
    return scoped.flatMap((m) => {
      const candles = histories.get(m.id)?.candles;
      if (!candles) return [];
      const s = summaryById.get(m.id);
      const prev = Number(s?.prevDayPrice);
      return [
        {
          market: m,
          vol24h: realisedVol(candles, 24),
          vol7d: realisedVol(candles, 168),
          atr: atrShare(candles),
          change24h: s && prev > 0 ? Number(s.markPrice) / prev - 1 : undefined,
        },
      ];
    });
  }, [view, scoped, summaryById, histories]);

  // The busiest markets in scope, for the rankings and charts that leave out the thinnest.
  const busiest = useMemo(
    () =>
      [...scoped]
        .filter((m) => Number(summaryById.get(m.id)?.dayVolume ?? 0) > 0)
        .sort(
          (a, b) =>
            Number(summaryById.get(b.id)?.dayVolume ?? 0) -
            Number(summaryById.get(a.id)?.dayVolume ?? 0),
        )
        .slice(0, RANKED_MARKETS),
    [scoped, summaryById],
  );
  // BTC is the benchmark the strength views measure against.
  const btc = byBase.get("BTC");
  const btcCandles = btc ? histories.get(btc.id)?.candles : undefined;
  const strengthRows = useMemo<StrengthRow[]>(() => {
    if (view !== "rs") return [];
    const rows = [...busiest, ...(btc && !busiest.includes(btc) ? [btc] : [])];
    return rows.flatMap((m) => {
      const candles = histories.get(m.id)?.candles;
      if (!candles) return [];
      const price = Number(summaryById.get(m.id)?.markPrice ?? 0) || undefined;
      const changes: StrengthRow["changes"] = {};
      for (const w of PERF_WINDOWS) changes[w] = changeSince(candles, PERF_HOURS[w], price);
      return [{ market: m, changes }];
    });
  }, [view, busiest, btc, histories, summaryById]);
  const rotationPoints = useMemo<RotationPoint[]>(() => {
    if (view !== "rotation" || !btc || !btcCandles) return [];
    const { trend, momentum } = ROTATION_HOURS[rotationLens];
    const btcPrice = Number(summaryById.get(btc.id)?.markPrice ?? 0) || undefined;
    const btcTrend = changeSince(btcCandles, trend, btcPrice);
    const btcMomentum = changeSince(btcCandles, momentum, btcPrice);
    if (btcTrend === undefined || btcMomentum === undefined) return [];
    return busiest.slice(0, SCATTER_POINTS).flatMap((m) => {
      const candles = histories.get(m.id)?.candles;
      if (!candles || m.id === btc.id) return [];
      const price = Number(summaryById.get(m.id)?.markPrice ?? 0) || undefined;
      const t1 = changeSince(candles, trend, price);
      const m1 = changeSince(candles, momentum, price);
      if (t1 === undefined || m1 === undefined) return [];
      return [
        {
          market: m,
          trend: t1 - btcTrend,
          momentum: m1 - btcMomentum,
          volume: Number(summaryById.get(m.id)?.dayVolume ?? 0),
        },
      ];
    });
  }, [view, btc, btcCandles, rotationLens, busiest, histories, summaryById]);
  const breakoutRows = useMemo<BreakoutRow[]>(() => {
    if (view !== "breakout") return [];
    return busiest.flatMap((m) => {
      const candles = histories.get(m.id)?.candles;
      const price = Number(summaryById.get(m.id)?.markPrice ?? 0);
      const place = candles && rangePlace(candles, RANGE_HOURS[rangeWindow], price);
      return place ? [{ market: m, price, place }] : [];
    });
  }, [view, busiest, histories, summaryById, rangeWindow]);
  const spikeRows = useMemo<SpikeRow[]>(() => {
    if (view !== "spikes") return [];
    return busiest.flatMap((m) => {
      const candles = histories.get(m.id)?.candles;
      const spike = candles && volumeSpike(candles, SPIKE_HOURS[spikeWindow]);
      return spike ? [{ market: m, spike }] : [];
    });
  }, [view, busiest, histories, spikeWindow]);
  const breadth = useMemo(() => {
    if (view !== "breadth") return undefined;
    const sets = scoped.flatMap((m) => {
      const candles = histories.get(m.id)?.candles;
      return candles ? [candles] : [];
    });
    return { now: breadthNow(sets), series: breadthSeries(sets) };
  }, [view, scoped, histories]);
  const betaPoints = useMemo<BetaPoint[]>(() => {
    if (view !== "beta" || !btc || !btcCandles) return [];
    return busiest.slice(0, SCATTER_POINTS * 1.5).flatMap((m) => {
      const candles = histories.get(m.id)?.candles;
      if (!candles || m.id === btc.id) return [];
      const b = betaTo(candles, btcCandles, BETA_HOURS[betaWindow]);
      return b ? [{ market: m, ...b, volume: Number(summaryById.get(m.id)?.dayVolume ?? 0) }] : [];
    });
  }, [view, btc, btcCandles, busiest, histories, summaryById, betaWindow]);

  const matrixRows = useMemo<MatrixRow[]>(() => {
    if (view !== "matrix") return [];
    return busiest.flatMap((m) => {
      const candles = histories.get(m.id)?.candles;
      if (!candles) return [];
      const price = Number(summaryById.get(m.id)?.markPrice ?? 0) || undefined;
      const changes: MatrixRow["changes"] = {};
      for (const w of PERF_WINDOWS) changes[w] = changeSince(candles, PERF_HOURS[w], price);
      const score = alignment(PERF_WINDOWS.map((w) => changes[w]));
      return score === undefined ? [] : [{ market: m, changes, score }];
    });
  }, [view, busiest, histories, summaryById]);
  const squeezeRows = useMemo<SqueezeRow[]>(() => {
    if (view !== "squeeze") return [];
    return busiest.flatMap((m) => {
      const candles = histories.get(m.id)?.candles;
      const squeeze = candles && squeezeRead(candles);
      if (!squeeze) return [];
      const s = summaryById.get(m.id);
      const prev = Number(s?.prevDayPrice);
      const change24h = s && prev > 0 ? Number(s.markPrice) / prev - 1 : undefined;
      return [{ market: m, squeeze, change24h }];
    });
  }, [view, busiest, histories, summaryById]);
  const bandRows = useMemo<BandRow[]>(() => {
    if (view !== "bands") return [];
    return busiest.flatMap((m) => {
      const candles = histories.get(m.id)?.candles;
      const price = Number(summaryById.get(m.id)?.markPrice ?? 0);
      const read = candles && bandRead(candles, price, BAND_FRAME_HOURS[bandFrame]);
      return read ? [{ market: m, read }] : [];
    });
  }, [view, busiest, histories, summaryById, bandFrame]);
  const confluenceRows = useMemo<ConfluenceRow[]>(() => {
    if (view !== "rsiBands") return [];
    return busiest.flatMap((m) => {
      const candles = histories.get(m.id)?.candles;
      const price = Number(summaryById.get(m.id)?.markPrice ?? 0);
      const read = candles && confluenceRead(candles, price, BAND_FRAME_HOURS[bandFrame]);
      return read ? [{ market: m, read }] : [];
    });
  }, [view, busiest, histories, summaryById, bandFrame]);
  const crossRows = useMemo<CrossRow[]>(() => {
    if (view !== "emaCross") return [];
    return busiest.flatMap((m) => {
      const candles = histories.get(m.id)?.candles;
      const cross = candles && emaCross(candles, CROSS_HOURS[crossWindow]);
      return cross ? [{ market: m, cross }] : [];
    });
  }, [view, busiest, histories, crossWindow]);
  const valueRows = useMemo<ValueRow[]>(() => {
    if (view !== "valueArea") return [];
    return busiest.flatMap((m) => {
      const candles = histories.get(m.id)?.candles;
      const price = Number(summaryById.get(m.id)?.markPrice ?? 0);
      const read = candles && valueRead(candles.slice(-RANGE_HOURS[valueWindow]), price);
      return read ? [{ market: m, price, read }] : [];
    });
  }, [view, busiest, histories, summaryById, valueWindow]);
  const flowRows = useMemo<FlowRow[]>(() => {
    if (view !== "moneyFlow") return [];
    return busiest.flatMap((m) => {
      const candles = histories.get(m.id)?.candles;
      const flow = candles && moneyFlow(candles, FLOW_HOURS[moneyWindow]);
      return flow ? [{ market: m, flow }] : [];
    });
  }, [view, busiest, histories, moneyWindow]);
  const obvRows = useMemo<ObvRow[]>(() => {
    if (view !== "obv") return [];
    return busiest.flatMap((m) => {
      const candles = histories.get(m.id)?.candles;
      const read = candles && obvRead(candles, RANGE_HOURS[obvWindow]);
      return read ? [{ market: m, read }] : [];
    });
  }, [view, busiest, histories, obvWindow]);
  const shareTiles = useMemo<ShareTile[]>(() => {
    if (view !== "volRotation") return [];
    const series = new Map(
      busiest.flatMap((m) => {
        const candles = histories.get(m.id)?.candles;
        return candles ? [[m.id, candles] as const] : [];
      }),
    );
    const shares = volumeShares(series);
    return busiest.flatMap((m) => {
      const share = shares.get(m.id);
      return share ? [{ market: m, share }] : [];
    });
  }, [view, busiest, histories]);

  const dayChange = useCallback(
    (id: string) => {
      const s = summaryById.get(id);
      const prev = Number(s?.prevDayPrice);
      return s && prev > 0 ? Number(s.markPrice) / prev - 1 : undefined;
    },
    [summaryById],
  );
  const regimeRows = useMemo<RegimeRow[]>(() => {
    if (view !== "regime") return [];
    return busiest.flatMap((m) => {
      const candles = histories.get(m.id)?.candles;
      const read = candles && regimeRead(candles);
      return read ? [{ market: m, read, change24h: dayChange(m.id) }] : [];
    });
  }, [view, busiest, histories, dayChange]);
  const levelRows = useMemo<LevelRow[]>(() => {
    if (view !== "levels") return [];
    return busiest.flatMap((m) => {
      const candles = histories.get(m.id)?.candles;
      const price = Number(summaryById.get(m.id)?.markPrice ?? 0);
      const read = candles && levelsRead(candles, price, now);
      return read ? [{ market: m, price, read }] : [];
    });
  }, [view, busiest, histories, summaryById, now]);
  const divergenceRows = useMemo<DivergenceRow[]>(() => {
    if (view !== "divergence") return [];
    return busiest.flatMap((m) => {
      const candles = histories.get(m.id)?.candles;
      const read = candles && divergence(candles, BAND_FRAME_HOURS[bandFrame]);
      return read ? [{ market: m, read }] : [];
    });
  }, [view, busiest, histories, bandFrame]);
  const stretchRows = useMemo<StretchRow[]>(() => {
    if (view !== "stretch") return [];
    return busiest.flatMap((m) => {
      const candles = histories.get(m.id)?.candles;
      const price = Number(summaryById.get(m.id)?.markPrice ?? 0);
      const read = candles && stretchRead(candles, price);
      return read ? [{ market: m, read }] : [];
    });
  }, [view, busiest, histories, summaryById]);
  const volRankRows = useMemo<VolRankRow[]>(() => {
    if (view !== "volRank") return [];
    return busiest.flatMap((m) => {
      const candles = histories.get(m.id)?.candles;
      const read = candles && volRank(candles);
      return read ? [{ market: m, read, change24h: dayChange(m.id) }] : [];
    });
  }, [view, busiest, histories, dayChange]);
  const pairRows = useMemo(() => {
    if (view !== "pairs") return [];
    const inputs = busiest.slice(0, PAIR_MARKETS).flatMap((m) => {
      const candles = histories.get(m.id)?.candles;
      return candles ? [{ market: m, candles }] : [];
    });
    return pairSpreads(inputs).slice(0, PAIR_ROWS);
  }, [view, busiest, histories]);
  const lagRows = useMemo<LagRow[]>(() => {
    if (view !== "leadLag" || !btc || !btcCandles) return [];
    return busiest.flatMap((m) => {
      const candles = histories.get(m.id)?.candles;
      if (!candles || m.id === btc.id) return [];
      const read = leadLag(candles, btcCandles);
      return read ? [{ market: m, read }] : [];
    });
  }, [view, btc, btcCandles, busiest, histories]);
  // The scanner's readings, read again each minute and as candles arrive, not
  // on every price tick: there are hundreds of markets to work through.
  const scanInputs = useRef({ busiest, summaryById, dayChange });
  scanInputs.current = { busiest, summaryById, dayChange };
  // biome-ignore lint/correctness/useExhaustiveDependencies: `busiest` changes on every tick; `scanned` below follows the scope
  const scannerRows = useMemo<ScannerRow[]>(() => {
    if (view !== "scanner") return [];
    const inputs = scanInputs.current;
    return inputs.busiest.flatMap((m) => {
      const candles = histories.get(m.id)?.candles;
      const s = inputs.summaryById.get(m.id);
      const price = Number(s?.markPrice ?? 0);
      if (!candles || !s || !(price > 0)) return [];
      const read = readingsOf(candles, price, now, fundingPerHour(s), inputs.dayChange(m.id));
      return [{ market: m, read }];
    });
  }, [view, histories, now, mapScope]);
  const scanFilters = {
    regime: regimeFilter,
    near: scanNear,
    stretch: scanStretch,
    vol: scanVol,
    divergence: scanDivergence,
    funding: scanFunding,
  };
  const setScanFilters = (change: Partial<typeof scanFilters>) => {
    if (change.regime) setRegimeFilter(change.regime);
    if (change.near) setScanNear(change.near);
    if (change.stretch) setScanStretch(change.stretch);
    if (change.vol) setScanVol(change.vol);
    if (change.divergence) setScanDivergence(change.divergence);
    if (change.funding) setScanFunding(change.funding);
  };

  // A market's card, opened from a scan: its readings, from the candles the
  // scans hold, or its own where the view holds none (Carry, Sector rotation).
  const [cardId, setCardId] = useState<string>();
  const card = cardId ? byId.get(cardId) : undefined;
  const openCard = (m: Market) => setCardId(m.id);
  const cardOwn = useSeasonCandles(venue, cardId, cardId !== undefined && !histories.has(cardId));
  const cardCandles = cardId
    ? (histories.get(cardId)?.candles ?? cardOwn.candles?.slice(-168))
    : undefined;
  const cardSummary = cardId ? summaryById.get(cardId) : undefined;
  const cardPrice = Number(cardSummary?.markPrice ?? 0) || undefined;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `dayChange` follows every tick; the minute's reading will do
  const cardRead = useMemo<MarketReadings | undefined>(() => {
    if (!cardId || !cardCandles || !cardPrice || !cardSummary) return undefined;
    return readingsOf(cardCandles, cardPrice, now, fundingPerHour(cardSummary), dayChange(cardId));
  }, [cardId, cardCandles, now, cardPrice !== undefined]);
  const showLevels = (market: Market, read: MarketReadings) => {
    const levels: ChartAnalysis["levels"] = [
      ...(read.levels?.levels ?? []).map((l) => ({
        price: l.price,
        kind: l.distance >= 0 ? ("resistance" as const) : ("support" as const),
        label: t(`mapx.levels.${l.kind}`),
      })),
      ...(read.poc === undefined
        ? []
        : [{ price: read.poc, kind: "entry" as const, label: t("mapx.card.poc") }]),
    ];
    setCardId(undefined);
    onShowLevels(market, { levels });
  };

  const watch = useWatchlist(venue);
  const lists = useLists();
  const scanActions: ScanActions = {
    starred: (m) => watch.starred.has(m.id),
    onStar: (m) => watch.toggle(m.id),
    onSaveList: (name, found) =>
      lists.createWith(
        name,
        found.map((m) => watchKey(m.venue ?? venue, m.id)),
      ),
  };

  const exposure = useMemo(() => {
    if (view !== "exposure") return [];
    return exposureGroups(
      positions.flatMap((p) => {
        const market = byId.get(p.market);
        if (!market) return [];
        return [
          {
            market,
            side: p.side,
            value: Number(p.size) * Number(p.markPrice),
            candles: histories.get(p.market)?.candles,
          },
        ];
      }),
    );
  }, [view, positions, byId, histories]);
  const edge = useMemo(() => edgeMap(view === "edge" ? closed.trades : []), [view, closed.trades]);

  // Funding over the week, in 8-hour buckets ending with the one now.
  const fundingStart =
    Math.floor(now / FUNDING_BUCKET_MS) * FUNDING_BUCKET_MS -
    (FUNDING_BUCKETS - 1) * FUNDING_BUCKET_MS;
  const fundingPicks = useMemo(() => {
    if (view !== "fundingHist" || !summaryList) return [];
    const liquid = [...summaryList]
      .filter((s) => byId.has(s.market))
      .sort((a, b) => Number(b.dayVolume) - Number(a.dayVolume));
    const picked =
      fundingPick === "volume"
        ? liquid
        : liquid
            .slice(0, 80)
            .sort((a, b) => Math.abs(fundingPerHour(b) ?? 0) - Math.abs(fundingPerHour(a) ?? 0));
    return picked.slice(0, Number(fundingSize)).map((s) => s.market);
  }, [view, summaryList, byId, fundingPick, fundingSize]);
  const fundingHistory = useFundingHistory(
    venue,
    fundingPicks,
    fundingStart,
    view === "fundingHist",
  );
  const fundingRows = useMemo<FundingHistoryRow[]>(
    () =>
      fundingPicks.flatMap((id) => {
        const market = byId.get(id);
        const rates = fundingHistory.rates.get(id);
        return market && rates ? [{ market, buckets: fundingBuckets(rates, fundingStart) }] : [];
      }),
    [fundingPicks, byId, fundingHistory.rates, fundingStart],
  );

  const flow = useTradeFlow(venue, heatMarket, view === "cvd" || view === "bigTrades");

  const oiHistory = useOiHistory(venue, summaryList, view === "oi" || view === "crowded");
  // biome-ignore lint/correctness/useExhaustiveDependencies: read again each minute, for the hour's new samples
  const oiSince = useMemo(
    () =>
      (view === "oi" || view === "crowded") && !OI_HISTORY_VENUES.includes(venue)
        ? loadOi(venue)
        : undefined,
    [view, venue, now],
  );
  // The points over the window chosen; on a venue the app samples itself,
  // until the samples cover that window, the change over what's collected so
  // far instead (price from the samples too, so both cover the same span).
  const oiMap = useMemo<{ points: OiPoint[]; soFarMinutes?: number }>(() => {
    if (view !== "oi" || !summaryList) return { points: [] };
    const hours = OI_HOURS[oiWindow];
    const at = Date.now();
    const rows = [...summaryList]
      .map((s) => ({ s, value: Number(s.openInterest) * Number(s.markPrice) }))
      .filter(({ value }) => value > 0)
      .sort((a, b) => b.value - a.value)
      .slice(0, OI_POINTS)
      .flatMap(({ s, value }) => {
        const market = byId.get(s.market);
        if (!market) return [];
        const stored = oiSince ? oiSince.markets[s.market] : oiHistory.get(s.market);
        const price = Number(s.markPrice);
        const samples = [...(stored ?? []), { time: at, oi: Number(s.openInterest), price }];
        const prev = Number(s.prevDayPrice);
        const priceChange =
          changeSince(histories.get(s.market)?.candles ?? [], hours, price) ??
          (hours === 24 && prev > 0 ? price / prev - 1 : undefined);
        return [
          {
            point: { market, priceChange, oiChange: oiChangeOver(samples, hours), oiValue: value },
            soFar: oiSince ? oiChangeSoFar(samples) : undefined,
          },
        ];
      });
    const covered = rows.filter((r) => r.point.oiChange !== undefined).length;
    if (!oiSince || covered >= rows.length / 2) return { points: rows.map((r) => r.point) };
    return {
      points: rows.map((r) => ({ ...r.point, priceChange: r.soFar?.price, oiChange: r.soFar?.oi })),
      soFarMinutes: Math.max(0, ...rows.map((r) => r.soFar?.minutes ?? 0)) || undefined,
    };
  }, [view, summaryList, oiWindow, byId, oiSince, oiHistory, histories]);

  // The markets with the most open interest: it's what there is to crowd into.
  const crowdRows = useMemo<CrowdRow[]>(() => {
    if (view !== "crowded" || !summaryList) return [];
    const at = Date.now();
    return [...summaryList]
      .map((s) => ({ s, value: Number(s.openInterest) * Number(s.markPrice) }))
      .filter(({ value }) => value > 0)
      .sort((a, b) => b.value - a.value)
      .slice(0, OI_POINTS)
      .flatMap(({ s }) => {
        const market = byId.get(s.market);
        const perHour = fundingPerHour(s);
        if (!market || perHour === undefined) return [];
        const price = Number(s.markPrice);
        const stored = oiSince ? oiSince.markets[s.market] : oiHistory.get(s.market);
        const samples = [...(stored ?? []), { time: at, oi: Number(s.openInterest), price }];
        const oiChange =
          oiChangeOver(samples, 24) ?? (oiSince ? oiChangeSoFar(samples)?.oi : undefined);
        const priceChange = dayChange(s.market);
        return [{ market, read: crowding(perHour, oiChange, priceChange), oiChange, priceChange }];
      });
  }, [view, summaryList, byId, oiSince, oiHistory, dayChange]);

  // Every market in scope screened for the start of a big move, the ones that
  // pass read closer (`usePumpWatch`, which the app's alerts share).
  const pumpWatch = usePumpWatch(venue, view === "watch", { histories, scope: mapScope });
  const watchAlerts = useWatchAlerts();

  const lsSource = longShortSource(venue);
  const longShort = useLongShort(view === "ls", lsSource);
  const lsRows = useMemo(
    () => longShort.rows.map((r) => ({ ...r, market: byBase.get(r.base) })),
    [longShort.rows, byBase],
  );

  const corr = useMemo(() => {
    if (view !== "corr") return { markets: [] as Market[], matrix: [] as (number | undefined)[][] };
    const hours = CORR_HOURS[corrWindow];
    const ranked = scoped
      .filter((m) => (histories.get(m.id)?.candles.length ?? 0) >= Math.min(hours, 48))
      .sort(
        (a, b) =>
          Number(summaryById.get(b.id)?.dayVolume ?? 0) -
          Number(summaryById.get(a.id)?.dayVolume ?? 0),
      )
      .slice(0, Number(corrSize));
    return {
      markets: ranked,
      matrix: correlationMatrix(
        ranked.map((m) => histories.get(m.id)?.candles ?? []),
        hours,
      ),
    };
  }, [view, scoped, histories, summaryById, corrWindow, corrSize]);

  const cross = useCrossVenue(view === "funding" || view === "spread" || view === "carry");
  const carryRows = useMemo<Carry[]>(() => {
    if (view !== "carry") return [];
    const taker = Object.fromEntries(VENUE_IDS.map((v) => [v, VENUES[v].fees.taker])) as Record<
      VenueId,
      number
    >;
    return cross.rows.flatMap((r) => carryOf(r, taker) ?? []);
  }, [view, cross.rows]);
  const crossByBase = useMemo(
    () => new Map<string, CoinRow>(cross.rows.map((r) => [r.base, r])),
    [cross.rows],
  );
  const mapVenues = VENUE_IDS.map((id) => ({ id, label: VENUES[id].label }));
  // A coin's logo: its market here, or on the first venue that lists it.
  const iconFor = (base: string): Market | undefined => {
    const own = byBase.get(base);
    if (own) return own;
    const row = crossByBase.get(base);
    const venueId = row && VENUE_IDS.find((v) => row.venues[v]);
    const quote = venueId && row?.venues[venueId];
    return quote ? ({ id: quote.market, venue: venueId, base, symbol: base } as Market) : undefined;
  };
  const tradeCoin = (base: string) => {
    const m = byBase.get(base);
    if (m) openCard(m);
  };

  const season = useSeasonCandles(
    venue,
    heatMarket,
    view === "season" || view === "sessions" || view === "profile",
  );
  const profileData = useMemo(() => {
    if (view !== "profile" || !season.candles) return undefined;
    const candles = season.candles.slice(-PROFILE_HOURS[profileSpan]);
    return { profile: candleProfile(candles), naked: nakedPocs(candles) };
  }, [view, season.candles, profileSpan]);
  const seasonData = useMemo(() => {
    const candles = season.candles ?? [];
    const profile = hourProfile(candles);
    return { grid: seasonality(candles), profile, stats: sessionStats(profile) };
  }, [season.candles]);
  const book = useBookHeat(venue, heatMarket, Number(bookSpan) / 100, view === "book");
  const heatMarketInfo = heatMarket ? byId.get(heatMarket) : undefined;

  // Saved views: a view with its settings (and market), under a name.
  const choices: Record<string, ReturnType<typeof choice>> = {
    frame: choice(frame, setFrame, RSI_FRAMES),
    scope: choice(scope, setScope, RSI_SCOPES),
    rsiView: choice(rsiView, setRsiView, RSI_VIEWS),
    perfWindow: choice(perfWindow, setPerfWindow, PERF_WINDOWS),
    perfTop: choice(perfTop, setPerfTop, MAP_TOPS),
    mapScope: choice(mapScope, setMapScope, MAP_SCOPES),
    volMeasure: choice(volMeasure, setVolMeasure, VOL_MEASURES),
    volFilter: choice(volFilter, setVolFilter, VOL_FILTERS),
    volRows: choice(volRowCount, setVolRowCount, VOL_ROW_COUNTS),
    fundingUnit: choice(fundingUnit, setFundingUnit, FUNDING_UNITS),
    fundingSort: choice(fundingSort, setFundingSort, FUNDING_SORTS),
    oiWindow: choice(oiWindow, setOiWindow, OI_WINDOWS),
    lsSort: choice(lsSort, setLsSort, LONG_SHORT_SORTS),
    liqWindow: choice(liqWindow, setLiqWindow, LIQ_WINDOWS),
    span: choice(span, setSpan, SPANS),
    bookSpan: choice(bookSpan, setBookSpan, BOOK_SPANS),
    heatIndex: choice(heatIndex, setHeatIndex, HEAT_INDEXES),
    heatPeriod: choice(heatPeriod, setHeatPeriod, HEAT_PERIODS),
    heatTop: choice(heatTop, setHeatTop, HEAT_TOPS),
    corrWindow: choice(corrWindow, setCorrWindow, CORR_WINDOWS),
    corrSize: choice(corrSize, setCorrSize, CORR_SIZES),
    spreadSort: choice(spreadSort, setSpreadSort, SPREAD_SORTS),
    rsWindow: choice(rsWindow, setRsWindow, PERF_WINDOWS),
    rotationLens: choice(rotationLens, setRotationLens, ROTATION_LENSES),
    rangeWindow: choice(rangeWindow, setRangeWindow, RANGE_WINDOWS),
    spikeWindow: choice(spikeWindow, setSpikeWindow, SPIKE_WINDOWS),
    betaWindow: choice(betaWindow, setBetaWindow, BETA_WINDOWS),
    fundingPick: choice(fundingPick, setFundingPick, FUNDING_HISTORY_PICKS),
    fundingSize: choice(fundingSize, setFundingSize, FUNDING_HISTORY_SIZES),
    flowBucket: choice(flowBucket, setFlowBucket, FLOW_BUCKETS),
    largeShare: choice(largeShare, setLargeShare, LARGE_SHARES),
    matrixSide: choice(matrixSide, setMatrixSide, MATRIX_SIDES),
    bandFrame: choice(bandFrame, setBandFrame, BAND_FRAMES),
    crossWindow: choice(crossWindow, setCrossWindow, CROSS_WINDOWS),
    valueWindow: choice(valueWindow, setValueWindow, RANGE_WINDOWS),
    profileSpan: choice(profileSpan, setProfileSpan, PROFILE_SPANS),
    moneyWindow: choice(moneyWindow, setMoneyWindow, FLOW_WINDOWS),
    obvWindow: choice(obvWindow, setObvWindow, RANGE_WINDOWS),
    shareTop: choice(shareTop, setShareTop, MAP_TOPS),
    regimeFilter: choice(regimeFilter, setRegimeFilter, REGIME_FILTERS),
    volRankSide: choice(volRankSide, setVolRankSide, VOL_RANK_SIDES),
    watchFilter: choice(watchFilter, setWatchFilter, WATCH_FILTERS),
    sectorPeriod: choice(sectorPeriod, setSectorPeriod, SECTOR_PERIODS),
    scanNear: choice(scanNear, setScanNear, SCAN_NEAR),
    scanStretch: choice(scanStretch, setScanStretch, SCAN_STRETCH),
    scanVol: choice(scanVol, setScanVol, SCAN_VOL),
    scanDivergence: choice(scanDivergence, setScanDivergence, SCAN_DIVERGENCE),
    scanFunding: choice(scanFunding, setScanFunding, SCAN_FUNDING),
  };
  const [saved, setSaved] = useState(loadSaved);
  const updateSaved = (next: SavedMapView[]) => {
    storeSaved(next);
    setSaved(next);
  };
  const aboutMarket = MARKET_VIEWS.includes(view);
  const saveView = (name: string) =>
    updateSaved(
      withSaved(saved, {
        id: crypto.randomUUID(),
        name,
        view,
        settings: Object.fromEntries(
          VIEW_SETTINGS[view].flatMap((k) => {
            const c = choices[k];
            return c ? [[k, c.value]] : [];
          }),
        ),
        market: aboutMarket ? heatMarket : undefined,
        venue: aboutMarket ? venue : undefined,
      }),
    );
  const applyView = (v: SavedMapView) => {
    const next = VIEWS.find((x) => x === v.view);
    if (!next) return;
    for (const [k, value] of Object.entries(v.settings)) choices[k]?.set(value);
    // A market id belongs to its venue; on another venue it's kept only if listed there.
    if (v.market && byId.has(v.market)) setHeatMarket(v.market);
    openView(next);
  };
  const viewLabel = (id: string) => {
    const known = VIEWS.find((x) => x === id);
    return known ? t(VIEW_LABEL[known]) : id;
  };
  const describeView = (v: SavedMapView) =>
    [viewLabel(v.view), v.market && (byId.get(v.market)?.symbol ?? v.market)]
      .filter(Boolean)
      .join(" · ");
  const suggestion = [t(VIEW_LABEL[view]), aboutMarket && heatMarketInfo?.symbol]
    .filter(Boolean)
    .join(" · ");
  const marketPicker = (
    <MarketSearch
      label={t("col.market")}
      markets={slots.length > 0 ? slots : markets}
      value={heatMarket}
      onChange={setHeatMarket}
    />
  );

  // OKX's liquidations join the venue's own market for the same coin where it
  // lists one, and are read busiest first (by the RSI heatmap's saved order).
  const rankOfId = useMemo(() => new Map((order ?? []).map((id, i) => [id, i])), [order]);
  const liqSource = liveLiquidationSource(venue);
  const liquidations = useLiquidations(
    view === "liquidations" || view === "liqBoard",
    (base) => byBase.get(base)?.id ?? base,
    (base) => rankOfId.get(byBase.get(base)?.id ?? "") ?? Number.MAX_SAFE_INTEGER,
    `${venue}:${markets.length}`,
    liqSource,
  );

  const liqBoardRows = useMemo<LiqBoardRow[]>(() => {
    if (view !== "liqBoard") return [];
    return liqByMarket(liquidations.events, now, LIQ_WINDOW_MS[liqWindow]).map((m) => ({
      market: byId.get(m.market) ?? byBase.get(m.market),
      name: m.market,
      long: m.long,
      short: m.short,
    }));
  }, [view, liquidations.events, now, liqWindow, byId, byBase]);
  const liqWindowSeg = (
    <MapSeg
      options={LIQ_WINDOWS}
      value={liqWindow}
      onChange={setLiqWindow}
      label={t("mapx.window")}
      text={(w) => w.toUpperCase()}
    />
  );

  // The heatmap's history, fetched again every few minutes while it shows.
  // Tagged with what it's for, so a market or span just picked shows as
  // loading rather than the previous one's map.
  const [heat, setHeat] = useState<{
    key?: string;
    map?: LiqMap;
    /** Estimated from volume, for a venue with no open-interest history. */
    fromVolume?: boolean;
    loading: boolean;
    error?: string;
  }>({ loading: false });
  // The market's open interest now (base units), for that estimate; read
  // through a ref so a price tick doesn't refetch the history.
  const heatOi = useRef<number | undefined>(undefined);
  heatOi.current = Number(summaryList?.find((s) => s.market === heatMarket)?.openInterest);
  // Known or not: the volume estimate needs it, so the history is read
  // again once it arrives.
  const oiKnown = (heatOi.current ?? 0) > 0;
  const heatKey = `${venue}:${heatMarket}:${span}`;
  const heatNow = heat.key === heatKey ? heat : { loading: true };
  // biome-ignore lint/correctness/useExhaustiveDependencies: `oiKnown` re-reads once the open interest the estimate needs has arrived
  useEffect(() => {
    if (view !== "liqmap" || !heatMarket) return;
    let live = true;
    const hours = Number(span);
    const key = `${venue}:${heatMarket}:${span}`;
    const load = async () => {
      setHeat((h) =>
        h.key === key ? { ...h, loading: true, error: undefined } : { key, loading: true },
      );
      try {
        const [candles, history] = await Promise.all([
          venueClient.candles(venue, heatMarket, "1h", Date.now() + 1, hours),
          // A venue without an open-interest history (Hyperliquid) is
          // estimated from volume and today's open interest instead.
          venueClient.openInterestHistory(venue, heatMarket, hours).catch(() => undefined),
        ]);
        const fromVolume = history === undefined;
        const openInterest = history ?? openInterestFromVolume(candles, heatOi.current ?? 0);
        if (live) {
          setHeat({
            key,
            map: liquidationMap(candles, openInterest),
            fromVolume,
            loading: false,
          });
        }
      } catch (err) {
        if (live)
          setHeat({
            key,
            loading: false,
            error: err instanceof Error ? err.message : String(err),
          });
      }
    };
    void load();
    const id = setInterval(load, HEATMAP_REFRESH_MS);
    return () => {
      live = false;
      clearInterval(id);
    };
  }, [view, venue, heatMarket, span, oiKnown]);

  return (
    <div className="page maps">
      <header className="maps-head">
        <h1>{t("nav.maps")}</h1>
        <Tabs
          variant="sub"
          label={t("nav.maps")}
          tabs={GROUPS.map((g) => ({ id: g, label: t(`maps.group.${g}`) }))}
          active={group}
          onChange={(g) => {
            const open = GROUP_VIEWS[g].filter((v) => !mapViewLocked(v));
            const last = groupViews[g];
            const next = last && open.includes(last) ? last : open[0];
            if (next) openView(next);
            else setLockedGroup(g);
          }}
        />
        <div className="maps-views" role="radiogroup" aria-label={t(`maps.group.${group}`)}>
          {GROUP_VIEWS[group].map((v) => {
            const locked = mapViewLocked(v);
            return (
              // biome-ignore lint/a11y/useSemanticElements: compact segmented control
              <button
                key={v}
                type="button"
                role="radio"
                aria-checked={!lockedGroup && v === view}
                aria-disabled={locked || undefined}
                title={locked ? t("edition.lockedHint") : undefined}
                className="maps-view"
                onClick={() => openView(v)}
              >
                {locked && <LuLock size={11} aria-label={t("edition.locked")} />}
                {t(VIEW_LABEL[v])}
              </button>
            );
          })}
        </div>
        <SavedViews
          views={saved}
          describe={describeView}
          suggestion={suggestion}
          onApply={applyView}
          onSave={saveView}
          onRemove={(id) => updateSaved(withoutSaved(saved, id))}
        />
      </header>
      <section className="maps-body">
        <ScanActionsContext.Provider value={scanActions}>
          {lockedGroup ? (
            <div className="maps-locked">
              <LuLock size={18} aria-hidden />
              <h2>{t("edition.lockedTitle")}</h2>
              <p>{t("edition.lockedView")}</p>
            </div>
          ) : view === "scanner" ? (
            <ScannerMap
              rows={scannerRows}
              filters={scanFilters}
              onFilters={setScanFilters}
              alerts={{
                starred: (rule) =>
                  findScanAlert(scanAlerts.alerts, rule, venue, null) !== undefined,
                onStarred: (rule: ScanRule) => scanAlerts.toggle(rule, venue, null),
                items: scanAlerts.alerts
                  .filter((a) => a.market !== null)
                  .map((a) => ({
                    id: a.id,
                    label: `${a.symbol ?? a.market}: ${t(`mapx.alert.rule.${a.rule}`)}`,
                    onRemove: () => scanAlerts.remove(a.id),
                  })),
              }}
              progress={historyProgress}
              loader={<LoadingMark size={44} />}
              extra={scopeSeg}
              onTrade={openCard}
            />
          ) : view === "regime" ? (
            <RegimeMap
              rows={regimeRows}
              filter={regimeFilter}
              onFilter={setRegimeFilter}
              progress={historyProgress}
              loader={<LoadingMark size={44} />}
              extra={scopeSeg}
              onTrade={openCard}
            />
          ) : view === "levels" ? (
            <KeyLevelsMap
              rows={levelRows}
              progress={historyProgress}
              loader={<LoadingMark size={44} />}
              extra={scopeSeg}
              onTrade={openCard}
            />
          ) : view === "divergence" ? (
            <DivergenceMap
              rows={divergenceRows}
              frame={bandFrame}
              onFrame={setBandFrame}
              progress={historyProgress}
              loader={<LoadingMark size={44} />}
              extra={scopeSeg}
              onTrade={openCard}
            />
          ) : view === "stretch" ? (
            <StretchMap
              rows={stretchRows}
              progress={historyProgress}
              loader={<LoadingMark size={44} />}
              extra={scopeSeg}
              onTrade={openCard}
            />
          ) : view === "volRank" ? (
            <VolRankMap
              rows={volRankRows}
              side={volRankSide}
              onSide={setVolRankSide}
              progress={historyProgress}
              loader={<LoadingMark size={44} />}
              extra={scopeSeg}
              onTrade={openCard}
            />
          ) : view === "crowded" ? (
            <CrowdedMap
              rows={crowdRows}
              progress={{ done: 0, total: 0 }}
              loader={<LoadingMark size={44} />}
              onTrade={openCard}
            />
          ) : view === "watch" ? (
            <PumpWatchMap
              rows={pumpWatch.rows}
              filter={watchFilter}
              onFilter={setWatchFilter}
              alerts={watchAlerts}
              onAlerts={setWatchAlerts}
              failed={pumpWatch.noticesFailed.map((e) => NOTICE_SOURCE[e])}
              now={now}
              progress={pumpWatch.progress}
              loader={<LoadingMark size={44} />}
              extra={scopeSeg}
              onTrade={openCard}
            />
          ) : view === "carry" ? (
            <CarryMap
              rows={carryRows}
              labelOf={(v) => VENUES[v].label}
              iconFor={iconFor}
              loading={cross.loading}
              loader={<LoadingMark size={44} />}
              onTrade={tradeCoin}
            />
          ) : view === "pairs" ? (
            <PairsMap
              rows={pairRows}
              progress={historyProgress}
              loader={<LoadingMark size={44} />}
              extra={scopeSeg}
              onTrade={openCard}
            />
          ) : view === "leadLag" ? (
            <LeadLagMap
              rows={lagRows}
              progress={historyProgress}
              loader={<LoadingMark size={44} />}
              extra={scopeSeg}
              onTrade={openCard}
            />
          ) : view === "sectors" ? (
            <SectorRotationMap
              rows={sectorRows(sectors.groups, sectorPeriod)}
              period={sectorPeriod}
              onPeriod={setSectorPeriod}
              labelOf={(s) => t(`heat.sector.${s}`)}
              progress={{ done: sectors.done, total: sectors.total }}
              loader={<LoadingMark size={44} />}
              error={sectors.error}
            />
          ) : view === "edge" ? (
            <EdgeMap
              grid={edge.grid}
              markets={edge.markets}
              total={edge.total}
              nameOf={(id) => byId.get(id)?.symbol ?? id}
              connected={connected}
              loading={closed.loading}
              error={closed.error}
              loader={<LoadingMark size={44} />}
            />
          ) : view === "exposure" ? (
            <ExposureMap
              groups={exposure}
              connected={connected}
              progress={historyProgress}
              loader={<LoadingMark size={44} />}
              onTrade={openCard}
            />
          ) : view === "perf" ? (
            <PerformanceMap
              tiles={perfTiles}
              window={perfWindow}
              onWindow={setPerfWindow}
              top={perfTop}
              onTop={setPerfTop}
              progress={historyProgress}
              loader={<LoadingMark size={44} />}
              extra={scopeSeg}
              onTrade={openCard}
            />
          ) : view === "matrix" ? (
            <MomentumMatrix
              rows={matrixRows}
              side={matrixSide}
              onSide={setMatrixSide}
              progress={historyProgress}
              loader={<LoadingMark size={44} />}
              extra={scopeSeg}
              onTrade={openCard}
            />
          ) : view === "squeeze" ? (
            <SqueezeMap
              rows={squeezeRows}
              progress={historyProgress}
              loader={<LoadingMark size={44} />}
              extra={
                <>
                  {notifySeg("squeeze")}
                  {scopeSeg}
                </>
              }
              onTrade={openCard}
            />
          ) : view === "bands" ? (
            <BollingerMap
              rows={bandRows}
              frame={bandFrame}
              onFrame={setBandFrame}
              progress={historyProgress}
              loader={<LoadingMark size={44} />}
              extra={
                <>
                  {notifySeg("bands")}
                  {scopeSeg}
                </>
              }
              onTrade={openCard}
            />
          ) : view === "rsiBands" ? (
            <ConfluenceMap
              rows={confluenceRows}
              frame={bandFrame}
              onFrame={setBandFrame}
              progress={historyProgress}
              loader={<LoadingMark size={44} />}
              extra={
                <>
                  {notifySeg("rsiBands")}
                  {scopeSeg}
                </>
              }
              onTrade={openCard}
            />
          ) : view === "emaCross" ? (
            <EmaCrossMap
              rows={crossRows}
              window={crossWindow}
              onWindow={setCrossWindow}
              progress={historyProgress}
              loader={<LoadingMark size={44} />}
              extra={scopeSeg}
              onTrade={openCard}
            />
          ) : view === "valueArea" ? (
            <ValueAreaMap
              rows={valueRows}
              window={valueWindow}
              onWindow={setValueWindow}
              progress={historyProgress}
              loader={<LoadingMark size={44} />}
              extra={scopeSeg}
              onTrade={openCard}
            />
          ) : view === "profile" ? (
            <ProfileMap
              market={heatMarketInfo}
              profile={profileData?.profile}
              price={
                heatMarket ? Number(summaryById.get(heatMarket)?.markPrice) || undefined : undefined
              }
              naked={profileData?.naked ?? []}
              span={profileSpan}
              onSpan={setProfileSpan}
              controls={marketPicker}
              loader={<LoadingMark size={44} />}
              error={season.error}
            />
          ) : view === "moneyFlow" ? (
            <MoneyFlowMap
              rows={flowRows}
              window={moneyWindow}
              onWindow={setMoneyWindow}
              progress={historyProgress}
              loader={<LoadingMark size={44} />}
              extra={scopeSeg}
              onTrade={openCard}
            />
          ) : view === "obv" ? (
            <ObvMap
              rows={obvRows}
              window={obvWindow}
              onWindow={setObvWindow}
              progress={historyProgress}
              loader={<LoadingMark size={44} />}
              extra={scopeSeg}
              onTrade={openCard}
            />
          ) : view === "volRotation" ? (
            <VolumeRotationMap
              tiles={shareTiles}
              top={shareTop}
              onTop={setShareTop}
              progress={historyProgress}
              loader={<LoadingMark size={44} />}
              extra={scopeSeg}
              onTrade={openCard}
            />
          ) : view === "rs" ? (
            <RelativeStrengthMap
              rows={strengthRows}
              benchmark={strengthRows.find((r) => r.market.id === btc?.id)}
              window={rsWindow}
              onWindow={setRsWindow}
              progress={historyProgress}
              loader={<LoadingMark size={44} />}
              extra={scopeSeg}
              onTrade={openCard}
            />
          ) : view === "rotation" ? (
            <RotationMap
              points={rotationPoints}
              lens={rotationLens}
              onLens={setRotationLens}
              progress={historyProgress}
              loader={<LoadingMark size={44} />}
              extra={scopeSeg}
              onTrade={openCard}
            />
          ) : view === "breakout" ? (
            <BreakoutMap
              rows={breakoutRows}
              window={rangeWindow}
              onWindow={setRangeWindow}
              progress={historyProgress}
              loader={<LoadingMark size={44} />}
              extra={scopeSeg}
              onTrade={openCard}
            />
          ) : view === "spikes" ? (
            <VolumeSpikeMap
              rows={spikeRows}
              window={spikeWindow}
              onWindow={setSpikeWindow}
              progress={historyProgress}
              loader={<LoadingMark size={44} />}
              extra={scopeSeg}
              onTrade={openCard}
            />
          ) : view === "breadth" ? (
            <BreadthMap
              now={
                breadth?.now ?? {
                  total: 0,
                  up24h: 0,
                  aboveEma20: 0,
                  aboveEma50: 0,
                  newHighs: 0,
                  newLows: 0,
                }
              }
              series={breadth?.series ?? []}
              progress={historyProgress}
              loader={<LoadingMark size={44} />}
              extra={scopeSeg}
            />
          ) : view === "beta" ? (
            <BetaMap
              points={betaPoints}
              window={betaWindow}
              onWindow={setBetaWindow}
              progress={historyProgress}
              loader={<LoadingMark size={44} />}
              extra={scopeSeg}
              onTrade={openCard}
            />
          ) : view === "fundingHist" ? (
            <FundingHistoryMap
              rows={fundingRows}
              start={fundingStart}
              pick={fundingPick}
              onPick={setFundingPick}
              size={fundingSize}
              onSize={setFundingSize}
              progress={{ done: fundingHistory.done, total: fundingHistory.total }}
              loader={<LoadingMark size={44} />}
              onTrade={openCard}
            />
          ) : view === "liqBoard" ? (
            <LiqLeaderboard
              rows={liqBoardRows}
              controls={liqWindowSeg}
              loader={<LoadingMark size={44} />}
              error={liquidations.error}
              onTrade={openCard}
            />
          ) : view === "cvd" ? (
            <CvdMap
              market={heatMarketInfo}
              trades={flow.trades}
              bucket={flowBucket}
              onBucket={setFlowBucket}
              controls={marketPicker}
              loader={<LoadingMark size={44} />}
              error={flow.error}
            />
          ) : view === "bigTrades" ? (
            <LargeTradesMap
              market={heatMarketInfo}
              trades={flow.trades}
              share={largeShare}
              onShare={setLargeShare}
              controls={marketPicker}
              loader={<LoadingMark size={44} />}
              error={flow.error}
            />
          ) : view === "vol" ? (
            <VolatilityMap
              rows={volRows}
              measure={volMeasure}
              onMeasure={setVolMeasure}
              rowCount={volRowCount}
              onRowCount={setVolRowCount}
              filter={volFilter}
              onFilter={setVolFilter}
              progress={historyProgress}
              loader={<LoadingMark size={44} />}
              extra={scopeSeg}
              onTrade={openCard}
            />
          ) : view === "funding" ? (
            <FundingMap
              rows={cross.rows}
              venues={mapVenues}
              unit={fundingUnit}
              onUnit={setFundingUnit}
              sort={fundingSort}
              onSort={setFundingSort}
              iconFor={iconFor}
              onTrade={tradeCoin}
              loading={cross.loading}
              loader={<LoadingMark size={44} />}
            />
          ) : view === "oi" ? (
            <OpenInterestMap
              points={oiMap.points}
              soFarMinutes={oiMap.soFarMinutes}
              window={oiWindow}
              onWindow={setOiWindow}
              history={OI_HISTORY_VENUES.includes(venue)}
              since={oiSince?.since}
              loader={<LoadingMark size={44} />}
              onTrade={openCard}
            />
          ) : view === "ls" ? (
            <LongShortMap
              rows={lsRows}
              sort={lsSort}
              onSort={setLsSort}
              progress={{ done: longShort.done, total: longShort.total }}
              loader={<LoadingMark size={44} />}
              error={longShort.error}
              source={VENUES[lsSource].label}
              onTrade={(r) => r.market && openCard(r.market)}
            />
          ) : view === "corr" ? (
            <CorrelationMap
              markets={corr.markets}
              matrix={corr.matrix}
              window={corrWindow}
              onWindow={setCorrWindow}
              size={corrSize}
              onSize={setCorrSize}
              progress={historyProgress}
              loader={<LoadingMark size={44} />}
              extra={scopeSeg}
              onTrade={openCard}
            />
          ) : view === "spread" ? (
            <SpreadMap
              rows={cross.rows}
              venues={mapVenues}
              sort={spreadSort}
              onSort={setSpreadSort}
              iconFor={iconFor}
              onTrade={tradeCoin}
              loading={cross.loading}
              loader={<LoadingMark size={44} />}
            />
          ) : view === "book" ? (
            <BookHeatmap
              columns={book.columns}
              capacity={BOOK_COLUMNS}
              top={book.top}
              step={book.step}
              rows={BOOK_ROWS}
              decimals={heatMarketInfo ? decimalsOf(heatMarketInfo.tickSize) : 2}
              loader={<LoadingMark size={44} />}
              error={book.error}
              controls={
                <>
                  {marketPicker}
                  <MapSeg
                    options={BOOK_SPANS}
                    value={bookSpan}
                    onChange={setBookSpan}
                    label={t("mapx.book.span")}
                    text={(s) => `±${s}%`}
                  />
                </>
              }
            />
          ) : view === "season" ? (
            <SeasonalityMap
              grid={seasonData.grid}
              profile={seasonData.profile}
              days={SEASON_DAYS}
              controls={marketPicker}
              loader={<LoadingMark size={44} />}
              error={season.error}
              now={now}
            />
          ) : view === "sessions" ? (
            <SessionsMap
              profile={seasonData.profile}
              stats={seasonData.stats}
              days={SEASON_DAYS}
              controls={marketPicker}
              loader={<LoadingMark size={44} />}
              error={season.error}
              now={now}
            />
          ) : view === "rsi" ? (
            <RsiHeatmap
              slots={slots}
              values={rsi.values}
              quotes={quotes}
              frame={frame}
              onFrame={setFrame}
              scope={scope}
              onScope={setScope}
              view={rsiView}
              onView={setRsiView}
              loading={rsi.loading}
              progress={{ done: rsi.done, total: rsi.total }}
              onRefresh={rsi.refresh}
              onTrade={openCard}
            />
          ) : view === "heatmap" ? (
            <MarketHeatmap
              groups={sectors.groups}
              index={heatIndex}
              onIndex={setHeatIndex}
              colourBy={heatPeriod}
              onColourBy={setHeatPeriod}
              top={heatTop}
              onTop={setHeatTop}
              excluded={excluded}
              onExcluded={(next) => {
                saveExcluded(next);
                setExcluded(next);
              }}
              progress={{ done: sectors.done, total: sectors.total }}
              loader={<LoadingMark size={44} />}
              error={sectors.error}
              marketFor={(symbol) => byBase.get(symbol)}
              onTrade={openCard}
            />
          ) : view === "liquidations" ? (
            <Liquidations
              events={liquidations.events}
              backfill={liquidations.okx.loading ? liquidations.okx : undefined}
              loader={<LoadingMark size={48} />}
              markets={byId}
              window={liqWindow}
              onWindow={setLiqWindow}
              onTrade={openCard}
              error={liquidations.error}
            />
          ) : (
            <LiqHeatmap
              map={heatNow.map}
              loading={heatNow.loading}
              error={heatNow.error}
              loader={<LoadingMark size={48} />}
              note={t(heat.fromVolume ? "liqmap.noteVolume" : "liqmap.note")}
              controls={
                <>
                  <h2 className="maps-liqmap-title">
                    {t("liqmap.title", {
                      venue: venueLabel,
                      market: (heatMarket && byId.get(heatMarket)?.symbol) ?? "",
                    })}
                  </h2>
                  {marketPicker}
                  <div className="pd-map-seg" role="radiogroup" aria-label={t("liqmap.span")}>
                    {SPANS.map((s) => (
                      // biome-ignore lint/a11y/useSemanticElements: compact segmented control
                      <button
                        key={s}
                        type="button"
                        role="radio"
                        aria-checked={s === span}
                        data-checked={s === span || undefined}
                        onClick={() => setSpan(s)}
                      >
                        {s === "48" ? "48H" : "7D"}
                      </button>
                    ))}
                  </div>
                </>
              }
            />
          )}
        </ScanActionsContext.Provider>
        {card && (
          <MarketCard
            market={card}
            venue={venue}
            price={cardPrice}
            decimals={decimalsOf(card.tickSize)}
            read={cardRead}
            starred={watch.starred.has(card.id)}
            alerts={scanAlerts.alerts}
            onStar={() => watch.toggle(card.id)}
            onAlert={(rule) => scanAlerts.toggle(rule, venue, card.id, card.symbol)}
            onMark={() => cardRead && showLevels(card, cardRead)}
            onTrade={() => {
              setCardId(undefined);
              onTrade(card);
            }}
            onClose={() => setCardId(undefined)}
          />
        )}
        <MapHelp
          view={view}
          title={t(VIEW_LABEL[view])}
          vars={{
            venue: VENUES[view === "ls" ? lsSource : liqSource].label,
          }}
        />
      </section>
    </div>
  );
}
