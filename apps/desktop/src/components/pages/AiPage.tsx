import type { CandleInterval, Market, MarketSummary, VenueId } from "@pewterdesk/core";
import {
  ALL_INTERVALS,
  type ChartAnalysis,
  dateFormat,
  decimalsOf,
  flowToolsOn,
  formatCompact,
  formatNumber,
  formatSigned,
  isNewFeature,
  type MessageKey,
  NewTag,
  OpenAlgoChart,
  Select,
  Switch,
  TokenIcon,
  t,
} from "@pewterdesk/ui";
import {
  type CSSProperties,
  createContext,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { IconType } from "react-icons";
import {
  LuActivity,
  LuArrowDownToLine,
  LuArrowLeftRight,
  LuArrowUp,
  LuBrain,
  LuCalendarClock,
  LuChartCandlestick,
  LuChartNoAxesColumnIncreasing,
  LuCircleAlert,
  LuClock,
  LuCrosshair,
  LuFlame,
  LuGauge,
  LuHistory,
  LuKeyRound,
  LuLayers,
  LuLockKeyhole,
  LuMessageCircle,
  LuMessageSquare,
  LuMessagesSquare,
  LuNewspaper,
  LuPanelLeftClose,
  LuPanelLeftOpen,
  LuPencil,
  LuPercent,
  LuPlus,
  LuRocket,
  LuShieldAlert,
  LuShuffle,
  LuSparkles,
  LuTelescope,
  LuTrash2,
  LuTriangleAlert,
  LuWaves,
  LuX,
} from "react-icons/lu";
import {
  type AiCatalystSource,
  type AiChartMarks,
  type AiContext,
  type AiFailure,
  type AiModel,
  type AiProvider,
  aiClient,
  type CryptoOverview,
} from "../../api/venueClient";
import { aiChatsStore, type ChatCloud, useAiChats } from "../../hooks/useAiChats";
import { useBigHistory } from "../../hooks/useBigHistory";
import { useFlowAlertsControl } from "../../hooks/useFlowAlerts";
import { useRecordedFlow } from "../../hooks/useFlowRecorder";
import { useFlowTools } from "../../hooks/useFlowTools";
import { useCloudAuth } from "../../hooks/useJournal";
import { useMarketHistories } from "../../hooks/useMapData";
import { useReplayFlow } from "../../hooks/useReplayFlow";
import { useStoredChoice } from "../../hooks/useStoredChoice";
import {
  type Feed,
  useChartNews,
  useCryptoOverview,
  useFearGreed,
} from "../../hooks/useVenueFeeds";
import {
  type AiChat,
  type ChatMessage,
  type ChatMode,
  marketPulse,
  marksFor,
  snapshotOf,
  TITLE_MAX,
  volumeLine,
} from "../../lib/aiChats";
import { venueBarSource } from "../../lib/barSource";
import { bandOf, sideOf } from "../../lib/fearGreed";
import { chartFx } from "../../lib/fxRates";
import { spansWith, withReplay } from "../../lib/replayFlow";
import { AiAnswer, Thinking } from "../ai/AiAnswer";
import { CloudGate } from "../plan/CloudGate";
import { LoadingMark } from "../Splash";
import { Gauge } from "../screener/MarketSentiment";

const MODES: readonly ChatMode[] = ["chat", "chart"];
const SIDES = ["open", "closed"] as const;
const BANNER = ["shown", "hidden"] as const;
/** The ones with a free tier first. */
const PROVIDERS: readonly AiProvider[] = ["gemini", "openrouter", "claude", "openai", "mistral"];

/** Each provider's name, and where its keys are made. Names, not words to translate. */
const PROVIDER_INFO: Record<AiProvider, { name: string; site: string; placeholder: string }> = {
  claude: { name: "Claude", site: "console.anthropic.com", placeholder: "sk-ant-…" },
  gemini: { name: "Gemini", site: "aistudio.google.com/apikey", placeholder: "AIza…" },
  openai: { name: "ChatGPT", site: "platform.openai.com/api-keys", placeholder: "sk-…" },
  mistral: { name: "Mistral", site: "console.mistral.ai", placeholder: "mstrl_…" },
  openrouter: {
    name: "OpenRouter",
    site: "openrouter.ai/settings/keys",
    placeholder: "sk-or-v1-…",
  },
};

/** Who runs each provider, for "Google refused the key". Names, not words to translate. */
const PROVIDER_COMPANY: Record<AiProvider, string> = {
  claude: "Anthropic",
  gemini: "Google",
  openai: "OpenAI",
  mistral: "Mistral AI",
  openrouter: "OpenRouter",
};

/** What a failure card can do beyond trying again: the page's own actions. */
const FailureActions = createContext<{
  replaceKey: (provider: AiProvider) => void;
  newChat: () => void;
}>({ replaceKey: () => {}, newChat: () => {} });

const HELP_KEYS = {
  claude: "ai.key.help.claude",
  gemini: "ai.key.help.gemini",
  openai: "ai.key.help.openai",
  mistral: "ai.key.help.mistral",
  openrouter: "ai.key.help.openrouter",
} as const satisfies Record<AiProvider, MessageKey>;

/** The model picked for new chats, as "provider:model", kept on this machine. */
const CHOICE_KEY = "pd.ai.model";

function readChoice(): string {
  try {
    return localStorage.getItem(CHOICE_KEY) ?? "";
  } catch {
    return "";
  }
}

const choiceOf = (m: { provider: AiProvider; id: string }) => `${m.provider}:${m.id}`;

const TOOL_KEYS: Record<string, MessageKey> = {
  get_candles: "ai.tool.candles",
  get_order_book: "ai.tool.book",
  get_funding_history: "ai.tool.funding",
  find_markets: "ai.tool.markets",
  mark_chart: "ai.tool.mark",
  web_search: "ai.tool.web",
  get_open_interest: "ai.tool.oi",
  get_long_short_ratio: "ai.tool.longShort",
  search_x_posts: "ai.tool.x",
  search_headlines: "ai.tool.headlines",
  get_economic_calendar: "ai.tool.calendar",
  get_recent_trades: "ai.tool.trades",
  get_liquidations: "ai.tool.liquidations",
  get_account: "ai.tool.account",
  get_fills: "ai.tool.fills",
  get_closed_trades: "ai.tool.closedTrades",
};

const SOURCE_KEYS = {
  x: "ai.source.x",
  news: "ai.source.news",
  calendar: "ai.source.calendar",
  data: "ai.source.data",
  web: "ai.source.web",
} as const satisfies Record<AiCatalystSource, MessageKey>;

/** The home screen's starter questions, by tab. */
type SuggestionTab = "market" | "tokens" | "account";

/** A starter question and its icon. */
interface Suggestion {
  key: MessageKey;
  icon: IconType;
}

const SUGGESTION_TABS: Record<SuggestionTab, readonly Suggestion[]> = {
  market: [
    { key: "ai.suggest.today", icon: LuActivity },
    { key: "ai.suggest.altSeason", icon: LuShuffle },
    { key: "ai.suggest.narratives", icon: LuMessagesSquare },
    { key: "ai.suggest.momentum", icon: LuChartNoAxesColumnIncreasing },
    { key: "ai.suggest.events", icon: LuCalendarClock },
    { key: "ai.suggest.sentiment", icon: LuGauge },
    { key: "ai.suggest.kols", icon: LuMessageCircle },
    { key: "ai.suggest.liquidations", icon: LuFlame },
    { key: "ai.suggest.openInterest", icon: LuLayers },
  ],
  tokens: [
    { key: "ai.suggest.rise", icon: LuRocket },
    { key: "ai.suggest.technicals", icon: LuChartCandlestick },
    { key: "ai.suggest.levels", icon: LuCrosshair },
    { key: "ai.suggest.whales", icon: LuWaves },
    { key: "ai.suggest.coinNews", icon: LuNewspaper },
    { key: "ai.suggest.outlook", icon: LuTelescope },
    { key: "ai.suggest.funding", icon: LuPercent },
    { key: "ai.suggest.oversold", icon: LuArrowDownToLine },
    { key: "ai.suggest.compare", icon: LuArrowLeftRight },
  ],
  account: [
    { key: "ai.suggest.risk", icon: LuShieldAlert },
    { key: "ai.suggest.review", icon: LuHistory },
    { key: "ai.suggest.liquidation", icon: LuTriangleAlert },
  ],
};

/**
 * The questions' icon hues, in turn: the tag palette (BRAND.md), which leaves
 * out green, red and the warning orange, so an icon never reads as P&L.
 * Labels only.
 */
const SUGGESTION_HUES = [235, 295, 205, 325, 265, 185, 355, 95] as const;

const TAB_KEYS = {
  market: "ai.tab.market",
  tokens: "ai.tab.tokens",
  account: "ai.tab.account",
} as const satisfies Record<SuggestionTab, MessageKey>;

const DEEP = ["off", "on"] as const;
/** Coin chips under the question box: the day's biggest movers. */
const COIN_CHIPS = 3;

/** What the question box offers besides the question: Deep Think and coin chips. */
interface ComposerControls {
  deep: boolean;
  onDeep: (on: boolean) => void;
  /** Markets to ask about in one click, with how they moved. */
  coins: readonly { market: Market; change: number }[];
  onCoin: (market: Market) => void;
}

interface AiPageProps {
  venue: VenueId;
  /** The venue's display name, e.g. "Hyperliquid". */
  venueLabel: string;
  markets: Market[];
  /** The market on screen. */
  market?: Market;
  /** Every market's price and funding; unset until they arrive. */
  summaries?: MarketSummary[];
  /** The connected account on each venue, for the analyst's account tools. */
  accounts: { venue: VenueId; account: string }[];
  /** Puts a market on screen (the app's own market, as the header's picker does). */
  onShowMarket: (venue: VenueId, marketId: string) => void;
  /** Opens a market on the Trade page. */
  onTrade: (marketId: string) => void;
}

/**
 * PewterDesk AI: a chat with a market analyst (Claude, through Rust with the
 * trader's own Anthropic key), and Agentic Charts, where the analyst reads
 * the chart on screen and marks its levels on it. It reads market data and
 * draws; it can't place an order.
 */
export function AiPage({
  venue,
  venueLabel,
  markets,
  market,
  summaries,
  accounts,
  onShowMarket,
  onTrade,
}: AiPageProps) {
  const ai = useAiChats();
  // The chats are kept in PewterDesk Cloud, behind the Plan page's sign-in
  // (one session in Rust, so signing in on either page covers both).
  const cloud = useCloudAuth(true);
  const [signingIn, setSigningIn] = useState(false);
  const authState = cloud.auth.state;
  useEffect(() => {
    const where: ChatCloud =
      authState === "signedIn"
        ? "signedIn"
        : authState === "signedOut"
          ? "signedOut"
          : authState === "loading"
            ? "unknown"
            : "off";
    ai.setCloud(where);
    if (where === "signedIn") setSigningIn(false);
  }, [authState, ai.setCloud]);
  const { lost } = cloud;
  useEffect(() => {
    if (!ai.signedOut) return;
    lost();
    ai.clearSignedOut();
  }, [ai.signedOut, lost, ai.clearSignedOut]);
  const [mode, setMode] = useStoredChoice("pd.ai.mode", MODES, "chat");
  // The side panel folds to a rail of icons, for more room to chat and chart.
  const [side, setSide] = useStoredChoice("pd.ai.side", SIDES, "open");
  const [interval, setChartInterval] = useStoredChoice<CandleInterval>(
    "pd.ai.interval",
    ALL_INTERVALS,
    "1h",
  );
  // The chat open in each view, kept with the chats.
  const chatIds = ai.open;
  const [shown, setShown] = useState<AiChartMarks>();
  const [models, setModels] = useState<AiModel[]>([]);
  // Which providers have a key; unset until read.
  const [keys, setKeys] = useState<Partial<Record<AiProvider, boolean>>>();
  const [choice, setChoice] = useState(readChoice);
  const [deep, setDeep] = useStoredChoice("pd.ai.deep", DEEP, "off");
  // Whether the analyst may read the account; Rust keeps and enforces it.
  const [accountAccess, setAccountAccess] = useState(false);
  const [accessError, setAccessError] = useState<string>();
  useEffect(() => {
    let live = true;
    aiClient.accountAccess().then(
      (on) => live && setAccountAccess(on),
      () => {},
    );
    return () => {
      live = false;
    };
  }, []);
  // Whether the Gemini key is on Google's paid plan; Rust keeps it, free by default.
  const [geminiPaid, setGeminiPaid] = useState(false);
  const [planError, setPlanError] = useState<string>();
  useEffect(() => {
    let live = true;
    aiClient.geminiPaid().then(
      (paid) => live && setGeminiPaid(paid),
      () => {},
    );
    return () => {
      live = false;
    };
  }, []);
  const changePlan = (paid: boolean) => {
    setPlanError(undefined);
    aiClient.setGeminiPaid(paid).then(
      () => setGeminiPaid(paid),
      (e: unknown) => setPlanError(e instanceof Error ? e.message : String(e)),
    );
  };
  const changeAccess = (on: boolean) => {
    setAccessError(undefined);
    aiClient.setAccountAccess(on).then(
      () => setAccountAccess(on),
      (e: unknown) => setAccessError(e instanceof Error ? e.message : String(e)),
    );
  };

  const readKeys = () =>
    aiClient.keys().then(
      (k) => setKeys(k),
      () => setKeys({}),
    );
  useEffect(() => {
    let live = true;
    aiClient.models().then(
      (list) => live && setModels(list),
      () => {},
    );
    aiClient.keys().then(
      (k) => live && setKeys(k),
      () => live && setKeys({}),
    );
    return () => {
      live = false;
    };
  }, []);

  // The model for new chats: the one picked, or one there's a key for (a free
  // one first), or a free one.
  const picked =
    models.find((m) => choiceOf(m) === choice) ??
    models.find((m) => m.default && m.free && keys?.[m.provider]) ??
    models.find((m) => m.default && keys?.[m.provider]) ??
    models.find((m) => m.default && m.free) ??
    models[0];
  const pickModel = (value: string) => {
    setChoice(value);
    try {
      localStorage.setItem(CHOICE_KEY, value);
    } catch {
      // Storage is off: the pick lasts as long as the page.
    }
  };
  const modelLabel = (provider: AiProvider, id: string) =>
    models.find((m) => m.provider === provider && m.id === id)?.label ?? id;

  const pick = (m: ChatMode, id: string | undefined) => {
    ai.setOpen(m, id);
  };

  const chatOf = (id: string | undefined) => ai.chats.find((c) => c.id === id);
  const chat = chatOf(chatIds.chat);
  const chartChat = chatOf(chatIds.chart);
  const active = mode === "chat" ? chat : chartChat;

  const symbolOf = (id: string) => markets.find((m) => m.id === id)?.symbol ?? id;
  const context = (m: ChatMode): AiContext => ({
    venue,
    market: market?.id ?? null,
    interval: m === "chart" ? interval : null,
    snapshot: snapshotOf(summaries ?? [], symbolOf, market?.id),
    accounts,
    deep: deep === "on",
  });

  const ask = (question: string, m: ChatMode = mode) => {
    if (!picked) return;
    const id = ai.ask(chatIds[m], question, context(m), m, {
      provider: picked.provider,
      model: picked.id,
    });
    if (id) pick(m, id);
    if (m === "chart") setShown(undefined);
  };

  /** Asks in a new chat on the chat view, whatever is open. */
  const askNew = (question: string) => {
    if (!picked) return;
    const id = ai.ask(undefined, question, context("chat"), "chat", {
      provider: picked.provider,
      model: picked.id,
    });
    if (id) pick("chat", id);
    setMode("chat");
  };

  // The day's biggest movers, either way, as chips to ask about.
  const movers = useMemo(() => {
    const pulse = marketPulse(summaries ?? [], COIN_CHIPS);
    return [...pulse.gainers, ...pulse.losers]
      .sort((a, b) => Math.abs(b.change) - Math.abs(a.change))
      .flatMap((m) => {
        const found = markets.find((x) => x.id === m.market);
        return found ? [{ market: found, change: m.change }] : [];
      })
      .slice(0, COIN_CHIPS);
  }, [summaries, markets]);
  const controls = (m: ChatMode): ComposerControls => ({
    deep: deep === "on",
    onDeep: (on) => setDeep(on ? "on" : "off"),
    coins: m === "chat" ? movers : [],
    onCoin: (coin) => ask(t("ai.coin.ask", { coin: coin.base }), m),
  });

  const openChat = (c: AiChat) => {
    setMode(c.mode);
    pick(c.mode, c.id);
    if (c.mode === "chart" && c.market && (c.venue !== venue || c.market !== market?.id)) {
      onShowMarket(c.venue, c.market);
    }
    if (c.mode === "chart" && c.interval) setChartInterval(c.interval);
    setShown(undefined);
  };

  // The market on screen's latest analysis, from whichever chat drew it, so
  // it's still on the chart when the trader comes back to that market. A
  // chat only listed so far, whose summary says it marked this market, is
  // read to look.
  const saved = useMemo(
    () => marksFor(ai.chats, venue, market?.id, chartChat?.id),
    [ai.chats, venue, market?.id, chartChat?.id],
  );
  const toRead = mode === "chart" ? saved.toRead : undefined;
  const readChat = ai.ensure;
  useEffect(() => {
    if (toRead) readChat(toRead).catch(() => {});
  }, [toRead, readChat]);
  const savedChat =
    saved.chatId && saved.chatId !== chartChat?.id ? chatOf(saved.chatId) : undefined;

  const showOnChart = (marks: AiChartMarks) => {
    setShown(marks);
    setChartInterval(marks.interval);
    setMode("chart");
    if (marks.venue !== venue || marks.market !== market?.id) {
      onShowMarket(marks.venue, marks.market);
    }
  };

  // A new answer in the chart chat that marked another market (or another
  // interval) takes the chart there, to draw it. Opening an older chat
  // doesn't: only an answer arriving while Agentic Charts is on screen.
  const lastChart = useRef<{ id?: string; count: number }>({ count: 0 });
  const chartId = chartChat?.id;
  const chartCount = chartChat?.messages.length ?? 0;
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the chart chat gains a message, not on every render
  useEffect(() => {
    const before = lastChart.current;
    lastChart.current = { id: chartId, count: chartCount };
    if (mode !== "chart" || !chartChat || before.id !== chartId || chartCount <= before.count) {
      return;
    }
    const marks = chartChat.messages[chartCount - 1]?.marks;
    if (!marks) return;
    setShown(undefined);
    if (marks.interval !== interval) setChartInterval(marks.interval);
    if (marks.venue !== venue || marks.market !== market?.id) {
      onShowMarket(marks.venue, marks.market);
    }
  }, [chartId, chartCount]);

  // A chat from the cloud's list is read whole once it's open.
  const ensure = ai.ensure;
  const activeId = active?.partial ? active.id : undefined;
  useEffect(() => {
    if (activeId) ensure(activeId).catch(() => {});
  }, [activeId, ensure]);

  // Who answers a view: its open chat's provider, or the pick for a new chat.
  const answerer = (c: AiChat | undefined) =>
    c
      ? { provider: c.provider, model: c.model }
      : picked && { provider: picked.provider, model: picked.id };
  const viewOf = (c: AiChat | undefined) => {
    const who = answerer(c);
    const ready = who !== undefined && keys?.[who.provider] === true;
    return {
      ready,
      label: who ? modelLabel(who.provider, who.model) : "",
      keyCard:
        who && keys && !ready ? (
          <KeySetup key={who.provider} provider={who.provider} onSaved={() => void readKeys()} />
        ) : null,
    };
  };
  const chatView = viewOf(chat);
  const chartView = viewOf(chartChat);

  return (
    <div className="page ai">
      {side === "closed" ? (
        <aside className="ai-side" data-collapsed aria-label={t("ai.title")}>
          <button
            type="button"
            className="pd-icon-button"
            title={t("ai.side.expand")}
            aria-label={t("ai.side.expand")}
            aria-expanded={false}
            onClick={() => setSide("open")}
          >
            <LuPanelLeftOpen size={18} aria-hidden />
          </button>
          <button
            type="button"
            className="pd-icon-button"
            title={t("ai.newChat")}
            aria-label={t("ai.newChat")}
            onClick={() => pick(mode, undefined)}
          >
            <LuPlus size={18} aria-hidden />
          </button>
          <button
            type="button"
            className="pd-icon-button ai-rail-mode"
            title={t("ai.mode.chat")}
            aria-label={t("ai.mode.chat")}
            aria-current={mode === "chat" ? "page" : undefined}
            onClick={() => setMode("chat")}
          >
            <LuMessageSquare size={18} aria-hidden />
          </button>
          <button
            type="button"
            className="pd-icon-button ai-rail-mode"
            title={t("ai.mode.chart")}
            aria-label={t("ai.mode.chart")}
            aria-current={mode === "chart" ? "page" : undefined}
            onClick={() => setMode("chart")}
          >
            <LuChartCandlestick size={18} aria-hidden />
          </button>
        </aside>
      ) : (
        <aside className="ai-side" aria-label={t("ai.title")}>
          <div className="ai-brand">
            <LuSparkles size={18} aria-hidden />
            <strong>{t("ai.title")}</strong>
            <button
              type="button"
              className="pd-icon-button ai-side-toggle"
              title={t("ai.side.collapse")}
              aria-label={t("ai.side.collapse")}
              aria-expanded
              onClick={() => setSide("closed")}
            >
              <LuPanelLeftClose size={18} aria-hidden />
            </button>
          </div>
          <button type="button" className="ai-new" onClick={() => pick(mode, undefined)}>
            <LuPlus size={16} aria-hidden />
            {t("ai.newChat")}
          </button>
          <nav className="ai-modes">
            <button
              type="button"
              aria-current={mode === "chat" ? "page" : undefined}
              onClick={() => setMode("chat")}
            >
              <LuMessageSquare size={16} aria-hidden />
              {t("ai.mode.chat")}
            </button>
            <button
              type="button"
              aria-current={mode === "chart" ? "page" : undefined}
              onClick={() => setMode("chart")}
            >
              <LuChartCandlestick size={16} aria-hidden />
              {t("ai.mode.chart")}
            </button>
          </nav>
          <button
            type="button"
            className="ai-pulse"
            disabled={!chatView.ready}
            title={t("ai.pulse.help")}
            onClick={() => askNew(t("ai.pulse.prompt"))}
          >
            <LuNewspaper size={16} aria-hidden />
            {t("ai.pulse.title")}
          </button>
          <h2 className="ai-side-head">{t("ai.chats")}</h2>
          {cloud.auth.state === "signedOut" && (
            <div className="ai-cloud-card">
              <p>{t("ai.cloud.signedOut")}</p>
              <button
                type="button"
                className="settings-button"
                data-primary
                onClick={() => setSigningIn(true)}
              >
                {t("ai.cloud.signIn")}
              </button>
            </div>
          )}
          {(cloud.auth.state === "notConfigured" || cloud.auth.state === "unavailable") && (
            <p className="ai-side-empty">{t("ai.cloud.off")}</p>
          )}
          {cloud.auth.state === "signedIn" && !ai.loaded ? (
            <p className="ai-side-empty">{t("ai.cloud.loading")}</p>
          ) : ai.chats.length === 0 ? (
            <p className="ai-side-empty">{t("ai.chatsEmpty")}</p>
          ) : (
            <ul className="ai-chats">
              {ai.chats.map((c) => (
                <ChatRow
                  key={c.id}
                  chat={c}
                  active={c.id === active?.id}
                  onOpen={() => openChat(c)}
                  onRename={(title) => ai.rename(c.id, title)}
                  onDelete={() => ai.remove(c.id)}
                />
              ))}
            </ul>
          )}
          {(ai.loadError || ai.saveError) && (
            <p className="ai-save-error" role="alert">
              {ai.loadError
                ? t("ai.store.loadFailed", { error: ai.loadError })
                : t("ai.store.saveFailed", { error: ai.saveError ?? "" })}
            </p>
          )}
          {models.length > 0 && picked && (
            <div className="ai-pick">
              <h2 className="ai-side-head">{t("ai.modelPick")}</h2>
              <Select
                value={choiceOf(picked)}
                label={t("ai.modelPick")}
                options={models.map((m) => ({
                  value: choiceOf(m),
                  label:
                    m.provider === "gemini" && !m.free && !geminiPaid
                      ? t("ai.gemini.paidOnly", { model: m.label })
                      : m.free
                        ? t("ai.model.free", { model: m.label })
                        : m.label,
                }))}
                onChange={pickModel}
              />
              <p className="ai-pick-note">{t("ai.modelNote")}</p>
              {picked.provider === "gemini" && (
                <>
                  <h2 className="ai-side-head">{t("ai.gemini.plan")}</h2>
                  <Select
                    value={geminiPaid ? "paid" : "free"}
                    label={t("ai.gemini.plan")}
                    options={[
                      { value: "free", label: t("ai.gemini.free") },
                      { value: "paid", label: t("ai.gemini.paid") },
                    ]}
                    onChange={(v) => changePlan(v === "paid")}
                  />
                  {!geminiPaid && <p className="ai-pick-note">{t("ai.gemini.freeNote")}</p>}
                  {planError && (
                    <p className="ai-error" role="alert">
                      {planError}
                    </p>
                  )}
                </>
              )}
              {picked.provider === "mistral" && (
                <p className="ai-pick-note">{t("ai.mistral.note")}</p>
              )}
              {picked.provider === "openrouter" && (
                <p className="ai-pick-note">{t("ai.openrouter.note")}</p>
              )}
            </div>
          )}
          <div className="ai-access" data-on={accountAccess || undefined}>
            <div className="ai-access-row">
              <LuLockKeyhole size={14} aria-hidden />
              <span>{t("ai.access.title")}</span>
              <Switch
                label={t("ai.access.title")}
                checked={accountAccess}
                onChange={changeAccess}
              />
            </div>
            <p>
              {accountAccess
                ? t("ai.access.on", {
                    provider: picked ? PROVIDER_INFO[picked.provider].name : "",
                  })
                : t("ai.access.off")}
            </p>
            {accessError && (
              <p className="ai-error" role="alert">
                {accessError}
              </p>
            )}
          </div>
          {keys && (
            <ul className="ai-key-list" aria-label={t("ai.keys")}>
              {PROVIDERS.map((p) => (
                <li key={p} data-on={keys[p] || undefined}>
                  <LuKeyRound size={13} aria-hidden />
                  <span>
                    {PROVIDER_INFO[p].name}{" "}
                    {p === "openrouter" && isNewFeature("ai.openrouter") && <NewTag />}
                  </span>
                  {keys[p] ? (
                    <button
                      type="button"
                      className="ai-link-button"
                      onClick={() => void aiClient.clearKey(p).then(readKeys, () => {})}
                    >
                      {t("ai.key.remove")}
                    </button>
                  ) : (
                    <span className="ai-key-off">{t("ai.key.none")}</span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </aside>
      )}

      {signingIn && <SignInDialog cloud={cloud} onClose={() => setSigningIn(false)} />}

      <FailureActions.Provider
        value={{
          replaceKey: (p) => void aiClient.clearKey(p).then(readKeys, () => {}),
          newChat: () => pick(mode, undefined),
        }}
      >
        {(mode === "chat" ? chat : chartChat)?.partial ? (
          <main className="ai-main ai-opening" aria-busy>
            <LoadingMark size={48} />
          </main>
        ) : mode === "chat" ? (
          <ChatView
            chat={chat}
            pending={chat !== undefined && ai.pending.has(chat.id)}
            failure={chat ? ai.failed[chat.id] : undefined}
            onDismissFailure={() => chat && ai.dismissFailure(chat.id)}
            ready={chatView.ready}
            keyCard={chatView.keyCard}
            modelLabel={chatView.label}
            controls={controls("chat")}
            accountAccess={accountAccess}
            summaries={summaries}
            venue={venue}
            symbolOf={symbolOf}
            market={market}
            venueLabel={venueLabel}
            onAsk={(q) => ask(q, "chat")}
            onShowOnChart={showOnChart}
            onTryCharts={() => setMode("chart")}
          />
        ) : (
          <ChartView
            chat={chartChat}
            pending={chartChat !== undefined && ai.pending.has(chartChat.id)}
            failure={chartChat ? ai.failed[chartChat.id] : undefined}
            onDismissFailure={() => chartChat && ai.dismissFailure(chartChat.id)}
            ready={chartView.ready}
            keyCard={chartView.keyCard}
            modelLabel={chartView.label}
            controls={controls("chart")}
            venue={venue}
            venueLabel={venueLabel}
            markets={markets}
            market={market}
            interval={interval}
            onInterval={setChartInterval}
            shown={shown}
            saved={saved.marks}
            savedFrom={
              savedChat && saved.time !== undefined
                ? { title: savedChat.title, time: saved.time, onOpen: () => openChat(savedChat) }
                : undefined
            }
            onAsk={(q) => ask(q, "chart")}
            onShowOnChart={showOnChart}
            onTrade={onTrade}
          />
        )}
      </FailureActions.Provider>
    </div>
  );
}

/**
 * A chat in the side panel: opens it, and renames it in place (the pencil,
 * or a double click on its title; Enter or leaving the field keeps the new
 * name, Escape drops it) or deletes it.
 */
function ChatRow({
  chat,
  active,
  onOpen,
  onRename,
  onDelete,
}: {
  chat: AiChat;
  active: boolean;
  onOpen: () => void;
  onRename: (title: string) => void;
  onDelete: () => void;
}) {
  const [draft, setDraft] = useState<string>();
  const title = chat.title || t("ai.untitled");
  const finish = (keep: boolean) => {
    if (keep && draft !== undefined) onRename(draft);
    setDraft(undefined);
  };
  if (draft !== undefined) {
    return (
      <li data-active={active || undefined} data-editing>
        <input
          className="pd-input ai-chat-rename"
          value={draft}
          maxLength={TITLE_MAX}
          aria-label={t("ai.renameLabel")}
          // biome-ignore lint/a11y/noAutofocus: the field appears because the trader asked to rename
          autoFocus
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") finish(true);
            if (e.key === "Escape") finish(false);
          }}
          onBlur={() => finish(true)}
        />
      </li>
    );
  }
  return (
    <li data-active={active || undefined}>
      <button
        type="button"
        className="ai-chat-open"
        onClick={onOpen}
        onDoubleClick={() => setDraft(chat.title)}
      >
        {chat.mode === "chart" ? (
          <LuChartCandlestick size={14} aria-hidden />
        ) : (
          <LuMessageSquare size={14} aria-hidden />
        )}
        <span className="ai-chat-title" title={title}>
          {title}
        </span>
        <span className="ai-chat-when">{when(chat.updated)}</span>
      </button>
      <span className="ai-chat-actions">
        <button
          type="button"
          className="pd-icon-button ai-chat-action"
          title={t("ai.renameChat")}
          aria-label={t("ai.renameChat")}
          onClick={() => setDraft(chat.title)}
        >
          <LuPencil size={13} aria-hidden />
        </button>
        <button
          type="button"
          className="pd-icon-button ai-chat-action"
          title={t("ai.deleteChat")}
          aria-label={t("ai.deleteChat")}
          onClick={onDelete}
        >
          <LuTrash2 size={14} aria-hidden />
        </button>
      </span>
    </li>
  );
}

/** When a chat last changed: the time today, the date before. */
function when(time: number): string {
  const d = new Date(time);
  const today = new Date().toDateString() === d.toDateString();
  return dateFormat(
    today ? { hour: "2-digit", minute: "2-digit" } : { month: "short", day: "numeric" },
  ).format(d);
}

function KeySetup({ provider, onSaved }: { provider: AiProvider; onSaved: () => void }) {
  const info = PROVIDER_INFO[provider];
  const [key, setKey] = useState("");
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(undefined);
    aiClient.setKey(provider, key).then(
      () => {
        setKey("");
        setSaving(false);
        onSaved();
      },
      (err: unknown) => {
        setSaving(false);
        setError(err instanceof Error ? err.message : String(err));
      },
    );
  };
  return (
    <form className="ai-key-card" onSubmit={submit}>
      <div className="ai-key-card-head">
        <LuKeyRound size={18} aria-hidden />
        <strong>{t("ai.key.title", { provider: info.name })}</strong>
      </div>
      <p>{t(HELP_KEYS[provider])}</p>
      <div className="ai-key-row">
        <input
          className="pd-input"
          type="password"
          autoComplete="off"
          spellCheck={false}
          value={key}
          placeholder={info.placeholder}
          aria-label={t("ai.key.label", { provider: info.name })}
          onChange={(e) => setKey(e.target.value)}
        />
        <button
          type="submit"
          className="settings-button"
          data-primary
          disabled={saving || key.trim() === ""}
        >
          {t("ai.key.save")}
        </button>
      </div>
      {error && (
        <p className="ai-error" role="alert">
          {error}
        </p>
      )}
      <p className="ai-key-note">{t("ai.key.note", { site: info.site })}</p>
    </form>
  );
}

interface Failure {
  question: string;
  error: string;
  ai?: AiFailure;
  at: number;
}

interface ChatViewProps {
  /** The venue on screen, for the 24h volume card's hourly line. */
  venue: VenueId;
  chat?: AiChat;
  pending: boolean;
  failure?: Failure;
  onDismissFailure: () => void;
  ready: boolean;
  keyCard: ReactNode;
  /** The model that answers, by name. */
  modelLabel: string;
  controls: ComposerControls;
  /** The analyst may read the account: its suggestions are offered too. */
  accountAccess: boolean;
  summaries?: MarketSummary[];
  symbolOf: (id: string) => string;
  market?: Market;
  venueLabel: string;
  onAsk: (question: string) => void;
  onShowOnChart: (marks: AiChartMarks) => void;
  onTryCharts: () => void;
}

function ChatView({
  chat,
  pending,
  failure,
  onDismissFailure,
  ready,
  keyCard,
  modelLabel,
  controls,
  accountAccess,
  summaries,
  symbolOf,
  market,
  venue,
  venueLabel,
  onAsk,
  onShowOnChart,
  onTryCharts,
}: ChatViewProps) {
  const started = chat !== undefined && (chat.messages.length > 0 || pending);
  // Closed once, the Agentic Charts banner stays closed on this machine.
  const [banner, setBanner] = useStoredChoice("pd.ai.banner", BANNER, "shown");
  const pulse = useMemo(() => marketPulse(summaries ?? []), [summaries]);
  const { data: overview, failed: overviewFailed } = useKept("pd.ai.overview", useCryptoOverview());
  // The venue's own prices; none yet while they load.
  const venueLoading = summaries === undefined;
  // Every market's hourly candles (shared with the Screener and Maps), read
  // only while the home screen shows, for the volume card's line.
  const histories = useMarketHistories(venue, !started);
  const volumeHours = useMemo(() => volumeLine(histories, summaries ?? []), [histories, summaries]);
  const coin = market?.base ?? "BTC";

  if (!started) {
    return (
      <main className="ai-main ai-home">
        <div className="ai-home-inner">
          {banner === "shown" && (
            <div className="ai-banner">
              <button type="button" className="ai-banner-main" onClick={onTryCharts}>
                <LuChartCandlestick size={22} aria-hidden />
                <span className="ai-banner-text">
                  <strong>
                    {t("ai.banner.title")} <span className="ai-badge">{t("ai.banner.new")}</span>
                  </strong>
                  <span>{t("ai.banner.body")}</span>
                </span>
                <span className="ai-banner-cta">{t("ai.banner.cta")}</span>
              </button>
              <button
                type="button"
                className="pd-icon-button ai-banner-close"
                title={t("ai.banner.dismiss")}
                aria-label={t("ai.banner.dismiss")}
                onClick={() => setBanner("hidden")}
              >
                <LuX size={16} aria-hidden />
              </button>
            </div>
          )}
          <h1 className="ai-hero">{t("ai.hero")}</h1>
          {keyCard ?? (
            <Composer
              model={modelLabel}
              controls={controls}
              big
              disabled={!ready}
              busy={pending}
              placeholder={t("ai.placeholder", { venue: venueLabel })}
              onSend={onAsk}
            />
          )}
          {failure && <FailureRow failure={failure} onRetry={onAsk} onDismiss={onDismissFailure} />}
          <section className="ai-insights" aria-labelledby="ai-insights-head">
            <h2 id="ai-insights-head">{t("ai.insights", { venue: venueLabel })}</h2>
            <div className="ai-cards">
              <MarketCapCard overview={overview} failed={overviewFailed} />
              <InsightCard
                loading={venueLoading}
                label={t("ai.card.volume")}
                value={pulse.volume === undefined ? "-" : `$${formatCompact(pulse.volume)}`}
                note={t("ai.card.volumeNote")}
                line={volumeHours}
                lineTone={volumeTrend(volumeHours)}
                lineLabel={t("ai.card.volumeLine")}
              />
              <AltcoinCard overview={overview} failed={overviewFailed} />
              <FearGreedCard />
              <InsightCard
                loading={venueLoading}
                label={t("ai.card.breadth")}
                value={
                  pulse.breadth === undefined ? "-" : `${formatNumber(pulse.breadth * 100, 0)}%`
                }
                note={t("ai.card.breadthNote")}
                meter={pulse.breadth}
              />
              <InsightCard
                loading={venueLoading}
                label={t("ai.card.funding")}
                value={
                  pulse.funding === undefined ? "-" : `${formatSigned(pulse.funding * 100, 4)}%`
                }
                note={t("ai.card.fundingNote")}
                tone={pulse.funding === undefined ? undefined : pulse.funding >= 0 ? "up" : "down"}
              />
              <InsightCard
                loading={venueLoading}
                label={t("ai.card.mover")}
                value={pulse.gainers[0] ? symbolOf(pulse.gainers[0].market) : "-"}
                note={
                  pulse.gainers[0]
                    ? `${formatSigned(pulse.gainers[0].change, 2)}%`
                    : t("ai.card.moverNote")
                }
                tone={pulse.gainers[0] ? "up" : undefined}
              />
            </div>
            <Suggestions
              accountAccess={accountAccess}
              coin={coin}
              disabled={!ready || pending}
              onAsk={onAsk}
            />
          </section>
          <p className="ai-disclaimer">{t("ai.disclaimer")}</p>
        </div>
      </main>
    );
  }

  return (
    <main className="ai-main ai-thread-view">
      <header className="ai-thread-head">
        <h1>{chat.title || t("ai.untitled")}</h1>
      </header>
      <Thread
        messages={chat.messages}
        pending={pending}
        failure={failure}
        onRetry={onAsk}
        onDismissFailure={onDismissFailure}
        onShowOnChart={onShowOnChart}
        symbolOf={symbolOf}
        chatId={chat.id}
        model={modelLabel}
      />
      <div className="ai-thread-foot">
        {keyCard ?? (
          <Composer
            model={modelLabel}
            controls={controls}
            disabled={!ready}
            busy={pending}
            placeholder={t("ai.placeholderMore")}
            onSend={onAsk}
          />
        )}
        <p className="ai-disclaimer">{t("ai.disclaimer")}</p>
      </div>
    </main>
  );
}

/** Where the altcoin index turns into a season, as blockchaincenter.net reads it. */
const BTC_SEASON = 25;
const ALT_SEASON = 75;

/** A line through `values`, in a `w` by `h` box, for a card's sparkline. */
function linePath(values: readonly number[], w: number, h: number): string {
  if (values.length < 2) return "";
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const span = hi - lo || 1;
  return values
    .map((v, i) => {
      const x = (i / (values.length - 1)) * w;
      const y = h - 2 - ((v - lo) / span) * (h - 4);
      return `${i === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(" ");
}

/**
 * A feed's data, or the last data it had on this machine while it loads or
 * fails, so a card shows figures at once rather than waiting on the source.
 * `failed`: the feed failed and there's nothing kept to show.
 */
function useKept<T>(key: string, feed: Feed<T>): { data?: T; failed: boolean } {
  const live = feed.status === "live" || feed.status === "closed" ? feed.data : undefined;
  const [kept] = useState<T | undefined>(() => {
    try {
      const raw = localStorage.getItem(key);
      return raw ? (JSON.parse(raw) as T) : undefined;
    } catch {
      return undefined;
    }
  });
  useEffect(() => {
    if (live === undefined) return;
    try {
      localStorage.setItem(key, JSON.stringify(live));
    } catch {
      // Shown this session only.
    }
  }, [key, live]);
  const data = live ?? kept;
  return { data, failed: data === undefined && feed.status === "error" };
}

/** A card with no figures yet: placeholders while they load, or a note that they couldn't be read. */
function CardEmpty({ failed }: { failed: boolean }) {
  return failed ? (
    <span className="ai-card-failed">{t("ai.card.unavailable")}</span>
  ) : (
    <span className="ai-card-skel" aria-hidden>
      <span />
      <span />
    </span>
  );
}

/** Green when the last 24 hours traded more than the 24 before them, red when less. */
function volumeTrend(hours?: readonly number[]): "up" | "down" | undefined {
  if (!hours || hours.length < 48) return undefined;
  const sum = (from: number, to: number) => hours.slice(from, to).reduce((a, b) => a + b, 0);
  const n = hours.length;
  return sum(n - 24, n) >= sum(n - 48, n - 24) ? "up" : "down";
}

/** A card's small line chart; nothing for fewer than two points. */
function Spark({
  values,
  tone,
  label,
}: {
  values: readonly number[];
  tone?: "up" | "down";
  label: string;
}) {
  if (values.length < 2) return null;
  return (
    <svg
      className="ai-spark"
      viewBox="0 0 120 44"
      preserveAspectRatio="none"
      data-tone={tone}
      role="img"
      aria-label={label}
    >
      <path d={linePath(values, 120, 44)} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/** The total crypto market cap, its 24h change, and its week as a line. */
function MarketCapCard({ overview, failed }: { overview?: CryptoOverview; failed: boolean }) {
  const cap = overview?.marketCap ?? undefined;
  const change = overview?.marketCapChange24h ?? undefined;
  const curve = overview?.marketCapCurve ?? [];
  const first = curve[0];
  const last = curve[curve.length - 1];
  const lineTone =
    first === undefined || last === undefined ? undefined : last >= first ? "up" : "down";
  const tone = change === undefined ? undefined : change >= 0 ? "up" : "down";
  if (cap === undefined)
    return (
      <div className="ai-card ai-card-cap">
        <span className="ai-card-label">{t("ai.card.marketCap")}</span>
        <CardEmpty failed={failed} />
      </div>
    );
  return (
    <div className="ai-card ai-card-cap">
      <span className="ai-card-label">{t("ai.card.marketCap")}</span>
      <div className="ai-card-split">
        <div className="ai-card-figures">
          <span className="ai-card-value">{`$${formatCompact(cap)}`}</span>
          {change !== undefined && (
            <span className="ai-card-change" data-tone={tone}>
              <span aria-hidden>{tone === "up" ? "▲" : "▼"}</span>
              {`${formatNumber(Math.abs(change) * 100, 2)}%`}
            </span>
          )}
        </div>
        <Spark values={curve} tone={lineTone} label={t("ai.card.marketCapLine")} />
      </div>
    </div>
  );
}

/** The altcoin index: 0 is Bitcoin's season, 100 the altcoins'. */
function AltcoinCard({ overview, failed }: { overview?: CryptoOverview; failed: boolean }) {
  const value = overview?.altcoinIndex ?? undefined;
  if (value === undefined)
    return (
      <div className="ai-card ai-card-alt">
        <span className="ai-card-label">{t("ai.card.altcoin")}</span>
        {/* Read, but too few altcoins to count: a dash, not a failure. */}
        {overview ? <span className="ai-card-value">-</span> : <CardEmpty failed={failed} />}
      </div>
    );
  return (
    <div className="ai-card ai-card-alt">
      <span className="ai-card-label">{t("ai.card.altcoin")}</span>
      <span className="ai-card-value">
        {value}
        <span className="ai-card-of"> / 100</span>
      </span>
      <span className="ai-alt-bar" role="img" aria-label={t("ai.card.altcoinLabel", { value })}>
        <span className="ai-alt-seg" data-on={value <= BTC_SEASON || undefined} />
        <span className="ai-alt-seg" data-on={(value > BTC_SEASON && value <= 50) || undefined} />
        <span className="ai-alt-seg" data-on={(value > 50 && value < ALT_SEASON) || undefined} />
        <span className="ai-alt-seg" data-on={value >= ALT_SEASON || undefined} />
        <span className="ai-alt-knob" style={{ left: `${value}%` }} />
      </span>
      <span className="ai-alt-ends">
        <span>{t("ai.card.altBitcoin")}</span>
        <span>{t("ai.card.altAlts")}</span>
      </span>
    </div>
  );
}

/** Today's crypto Fear & Greed Index on the Screener's gauge. */
function FearGreedCard() {
  const { data: days, failed } = useKept("pd.ai.fearGreed", useFearGreed());
  const today = days?.[0];
  const band = today ? bandOf(today.value) : undefined;
  return (
    <div className="ai-card ai-card-fg" data-side={band ? sideOf(band) : undefined}>
      <span className="ai-card-label">{t("ai.card.fearGreed")}</span>
      {today && band ? (
        <div className="ai-fg">
          <Gauge value={today.value} />
          <span className="ai-fg-value pd-num">{today.value}</span>
        </div>
      ) : (
        <CardEmpty failed={failed} />
      )}
      {band && <span className="ai-fg-band">{t(`screens.fg.${band}`)}</span>}
    </div>
  );
}

function InsightCard({
  label,
  value,
  note,
  tone,
  meter,
  loading,
  line,
  lineTone,
  lineLabel = "",
}: {
  label: string;
  value: string;
  note: string;
  tone?: "up" | "down";
  meter?: number;
  /** A line beside the figures, e.g. the hourly volume. */
  line?: readonly number[];
  lineTone?: "up" | "down";
  lineLabel?: string;
  /** Nothing to show yet: placeholders in place of the figures. */
  loading?: boolean;
}) {
  if (loading)
    return (
      <div className="ai-card">
        <span className="ai-card-label">{label}</span>
        <CardEmpty failed={false} />
      </div>
    );
  if (line && line.length > 1)
    return (
      <div className="ai-card">
        <span className="ai-card-label">{label}</span>
        <div className="ai-card-split">
          <div className="ai-card-figures">
            <span className="ai-card-value" data-tone={tone}>
              {value}
            </span>
          </div>
          <Spark values={line} tone={lineTone} label={lineLabel} />
        </div>
        <span className="ai-card-note">{note}</span>
      </div>
    );
  return (
    <div className="ai-card">
      <span className="ai-card-label">{label}</span>
      <span className="ai-card-value" data-tone={tone}>
        {value}
      </span>
      {meter !== undefined ? (
        <span className="ai-meter" aria-hidden>
          <span style={{ width: `${Math.round(meter * 100)}%` }} />
        </span>
      ) : (
        <span className="ai-card-note">{note}</span>
      )}
    </div>
  );
}

interface ChartViewProps {
  chat?: AiChat;
  pending: boolean;
  failure?: Failure;
  onDismissFailure: () => void;
  ready: boolean;
  keyCard: ReactNode;
  modelLabel: string;
  controls: ComposerControls;
  venue: VenueId;
  venueLabel: string;
  markets: Market[];
  market?: Market;
  interval: CandleInterval;
  onInterval: (interval: CandleInterval) => void;
  /** Marks picked from a chat, shown over the chart chat's own. */
  shown?: AiChartMarks;
  /** The market on screen's latest analysis, from whichever chat drew it. */
  saved?: AiChartMarks;
  /** The chat it came from, when it isn't the one open. */
  savedFrom?: { title: string; time: number; onOpen: () => void };
  onAsk: (question: string) => void;
  /** Draws an answer's marks again, on their own market and interval. */
  onShowOnChart: (marks: AiChartMarks) => void;
  onTrade: (marketId: string) => void;
}

function ChartView({
  chat,
  pending,
  failure,
  onDismissFailure,
  ready,
  keyCard,
  modelLabel,
  controls,
  venue,
  venueLabel,
  markets,
  market,
  interval,
  onInterval,
  shown,
  saved,
  savedFrom,
  onAsk,
  onShowOnChart,
  onTrade,
}: ChartViewProps) {
  const source = useMemo(() => venueBarSource(venue), [venue]);
  const chartNews = useChartNews();
  // The market's trades, recorded while the chart has a CVD study.
  const [cvd, setCvd] = useState(false);
  const [flowTools, setFlowTools] = useFlowTools("pd.ai.flowTools");
  const toolsOn = flowToolsOn(flowTools);
  const flow = useRecordedFlow(venue, market?.id, cvd || toolsOn, cvd || toolsOn);
  const big = useBigHistory(venue, market, flowTools.big, flowTools.bigDays, flow.minutes);
  const replayFlow = useReplayFlow(venue, market, cvd || toolsOn);
  const flowMinutes = useMemo(
    () => withReplay(flow.minutes, replayFlow.minutes),
    [flow.minutes, replayFlow.minutes],
  );
  const bigPast = useMemo(
    () => spansWith(big.past, replayFlow.spans),
    [big.past, replayFlow.spans],
  );
  const flowAlerts = useFlowAlertsControl(venue, market);
  // Drawn only on the market they were made for: an answer picked to show,
  // else the market's own latest analysis, whichever chat drew it.
  const onScreen = (m: AiChartMarks | undefined) =>
    m && market && m.venue === venue && m.market === market.id ? m : undefined;
  const marks = onScreen(shown) ?? onScreen(saved);
  const fromElsewhere = marks === saved && !onScreen(shown) ? savedFrom : undefined;
  const analysis = useMemo<ChartAnalysis | undefined>(
    () =>
      marks && {
        levels: marks.levels,
        zones: marks.zones,
        fibs: marks.fibs,
        trendLines: marks.trendLines,
      },
    [marks],
  );
  const decimals = market ? decimalsOf(market.tickSize) : 2;
  const symbol = market?.symbol ?? "";

  return (
    <main className="ai-main ai-charts">
      <section className="ai-chart-panel">
        {market ? (
          <OpenAlgoChart
            key={venue}
            source={source}
            venue={venue}
            markets={markets}
            market={market}
            title={`${symbol} · ${interval} · ${venueLabel}`}
            interval={interval}
            onInterval={onInterval}
            analysis={analysis}
            news={chartNews}
            fx={chartFx}
            orderFlow={{
              trades: cvd ? flowMinutes : undefined,
              recorded: toolsOn ? flowMinutes : undefined,
              history: big.history,
              past: bigPast,
              replay: replayFlow.status,
            }}
            onReplay={replayFlow.onReplay}
            flowAlerts={flowAlerts}
            flowTools={flowTools}
            onFlowTools={setFlowTools}
            onCvd={setCvd}
            loading={
              <div className="chart-loader" role="status" aria-label={t("chart.loading")}>
                <LoadingMark size={56} />
              </div>
            }
          />
        ) : (
          <div className="chart-loader" role="status" aria-label={t("chart.loading")}>
            <LoadingMark size={56} />
          </div>
        )}
      </section>
      <section className="ai-analyst" aria-labelledby="ai-analyst-head">
        <header className="ai-analyst-head">
          <LuSparkles size={16} aria-hidden />
          <h1 id="ai-analyst-head">{t("ai.analyst")}</h1>
          {market && (
            <button type="button" className="ai-link-button" onClick={() => onTrade(market.id)}>
              {t("ai.trade", { market: symbol })}
            </button>
          )}
        </header>
        {keyCard ?? (
          <button
            type="button"
            className="settings-button ai-analyze"
            data-primary
            disabled={!ready || pending || !market}
            onClick={() =>
              onAsk(t("ai.chart.prompt", { market: symbol, interval, venue: venueLabel }))
            }
          >
            <LuSparkles size={15} aria-hidden />
            {pending ? t("ai.thinking") : t("ai.chart.analyze", { market: symbol, interval })}
          </button>
        )}
        {fromElsewhere && (
          <p className="ai-marks-from">
            <LuClock size={13} aria-hidden />
            <span>
              {t("ai.chart.from", {
                when: dateFormat({ dateStyle: "medium", timeStyle: "short" }).format(
                  fromElsewhere.time,
                ),
              })}
            </span>
            <button type="button" className="ai-link-button" onClick={fromElsewhere.onOpen}>
              {t("ai.chart.openChat")}
            </button>
          </p>
        )}
        {marks ? (
          <MarksCard marks={marks} decimals={decimals} symbol={symbol} />
        ) : (
          !pending && <p className="ai-analyst-empty">{t("ai.chart.empty")}</p>
        )}
        {chat && (chat.messages.length > 0 || pending) && (
          <Thread
            compact
            messages={chat.messages}
            pending={pending}
            failure={failure}
            onRetry={onAsk}
            onDismissFailure={onDismissFailure}
            onShowOnChart={onShowOnChart}
            drawn={marks}
            symbolOf={(id) => markets.find((m) => m.id === id)?.symbol ?? id}
            chatId={chat.id}
            model={modelLabel}
          />
        )}
        {!chat && failure && (
          <FailureRow failure={failure} onRetry={onAsk} onDismiss={onDismissFailure} />
        )}
        {!keyCard && (
          <Composer
            model={modelLabel}
            controls={controls}
            disabled={!ready || !market}
            busy={pending}
            placeholder={t("ai.chart.placeholder", { market: symbol })}
            onSend={onAsk}
          />
        )}
      </section>
    </main>
  );
}

const BIAS_KEYS = {
  bullish: "ai.bias.bullish",
  bearish: "ai.bias.bearish",
  neutral: "ai.bias.neutral",
} as const satisfies Record<AiChartMarks["bias"], MessageKey>;

const KIND_KEYS = {
  support: "ai.level.support",
  resistance: "ai.level.resistance",
  entry: "ai.level.entry",
  target: "ai.level.target",
  invalidation: "ai.level.invalidation",
} as const satisfies Record<AiChartMarks["levels"][number]["kind"], MessageKey>;

function MarksCard({
  marks,
  decimals,
  symbol,
}: {
  marks: AiChartMarks;
  decimals: number;
  symbol: string;
}) {
  const levels = [...marks.levels].sort((a, b) => b.price - a.price);
  const zones = [...(marks.zones ?? [])].sort((a, b) => b.top - a.top);
  const fibs = marks.fibs?.length ?? 0;
  const lines = marks.trendLines?.length ?? 0;
  const drawnMore = [
    fibs > 0 ? t("ai.drawn.fibs", { count: fibs }) : "",
    lines > 0 ? t("ai.drawn.trendLines", { count: lines }) : "",
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <div className="ai-marks">
      <div className="ai-marks-head">
        <span className="ai-bias" data-bias={marks.bias}>
          {t(BIAS_KEYS[marks.bias])}
        </span>
        <span className="ai-marks-what">
          {symbol} · {marks.interval}
        </span>
      </div>
      {marks.summary && <p className="ai-marks-summary">{marks.summary}</p>}
      {marks.catalysts && marks.catalysts.length > 0 && (
        <div className="ai-catalysts">
          <h2>{t("ai.catalysts")}</h2>
          <ul>
            {marks.catalysts.map((c) => (
              <li key={`${c.source}:${c.text}`}>
                <span className="ai-source" data-source={c.source}>
                  {t(SOURCE_KEYS[c.source] ?? "ai.source.data")}
                </span>
                <span>{c.text}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {zones.length > 0 && (
        <ul className="ai-levels">
          {zones.map((z) => (
            <li key={`${z.kind}:${z.top}:${z.bottom}`} data-kind={z.kind}>
              <span className="ai-level-kind">
                {t(z.kind === "demand" ? "ai.zone.demand" : "ai.zone.supply")}
              </span>
              <span className="ai-level-label">{z.label}</span>
              <span className="ai-level-price">
                {formatNumber(z.bottom, decimals)} – {formatNumber(z.top, decimals)}
              </span>
            </li>
          ))}
        </ul>
      )}
      {drawnMore && <p className="ai-marks-more">{drawnMore}</p>}
      {levels.length > 0 && (
        <ul className="ai-levels">
          {levels.map((l) => (
            <li key={`${l.kind}:${l.price}:${l.label}`} data-kind={l.kind}>
              <span className="ai-level-kind">{t(KIND_KEYS[l.kind])}</span>
              <span className="ai-level-label">{l.label}</span>
              <span className="ai-level-price">{formatNumber(l.price, decimals)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

interface ThreadProps {
  messages: readonly ChatMessage[];
  pending: boolean;
  failure?: Failure;
  onRetry: (question: string) => void;
  onDismissFailure: () => void;
  /** With it, an answer that marked a chart offers to show it there. */
  onShowOnChart?: (marks: AiChartMarks) => void;
  /** The marks on the chart now: their answer says so, instead of offering them. */
  drawn?: AiChartMarks;
  symbolOf: (id: string) => string;
  compact?: boolean;
  /** The chat, for an answer's thumbs. */
  chatId?: string;
  /** The model's name, for an answer's share card. */
  model: string;
}

function toolName(name: string): string {
  const key = TOOL_KEYS[name];
  return key ? t(key) : name;
}

function Thread({
  messages,
  pending,
  failure,
  onRetry,
  onDismissFailure,
  onShowOnChart,
  drawn,
  symbolOf,
  compact = false,
  chatId,
  model,
}: ThreadProps) {
  const end = useRef<HTMLDivElement>(null);
  const count = messages.length;
  // What the pending answer has thought and read so far.
  const live = useAiChats().live[chatId ?? ""];
  const liveCount = live?.length ?? 0;
  // biome-ignore lint/correctness/useExhaustiveDependencies: scrolls when a message, a step or the pending mark arrives
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [count, pending, failure, liveCount]);
  return (
    <div className="ai-thread" data-compact={compact || undefined} aria-live="polite">
      {messages.map((m, i) =>
        m.role === "user" ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: messages are only ever appended
          <div key={i} className="ai-msg" data-role="user">
            <p>{m.text}</p>
          </div>
        ) : (
          // biome-ignore lint/suspicious/noArrayIndexKey: messages are only ever appended
          <div key={i} className="ai-msg" data-role="assistant">
            {m.note === "refused" ? (
              <p className="ai-note">{t("ai.refused")}</p>
            ) : (
              <AiAnswer
                message={m}
                question={
                  [...messages.slice(0, i)].reverse().find((x) => x.role === "user")?.text ?? ""
                }
                model={model}
                toolLabel={toolName}
                onRate={chatId ? (r) => aiChatsStore.rate(chatId, m.time, r) : undefined}
                compact={compact}
              />
            )}
            {m.note === "cutShort" && <p className="ai-note">{t("ai.cutShort")}</p>}
            {m.marks && onShowOnChart && m.marks === drawn && (
              <p className="ai-on-chart">
                <LuChartCandlestick size={14} aria-hidden />
                {t("ai.onChart", { count: m.marks.levels.length })}
              </p>
            )}
            {m.marks && onShowOnChart && m.marks !== drawn && (
              <button
                type="button"
                className="ai-show-chart"
                onClick={() => m.marks && onShowOnChart(m.marks)}
              >
                <LuChartCandlestick size={14} aria-hidden />
                {t("ai.showOnChart", {
                  market: symbolOf(m.marks.market),
                  count: m.marks.levels.length,
                })}
              </button>
            )}
          </div>
        ),
      )}
      {pending && (
        <div className="ai-msg" data-role="assistant" role="status">
          <Thinking steps={live ?? []} live toolLabel={toolName} />
        </div>
      )}
      {failure && <FailureRow failure={failure} onRetry={onRetry} onDismiss={onDismissFailure} />}
      <div ref={end} />
    </div>
  );
}

/** Seconds left of a wait the provider asked for, counting down; 0 once it's over. */
function useWaitLeft(failure: Failure): number {
  const until = failure.at + (failure.ai?.waitSecs ?? 0) * 1000;
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (Date.now() >= until) return;
    const id = window.setInterval(() => {
      setNow(Date.now());
      if (Date.now() >= until) window.clearInterval(id);
    }, 1000);
    return () => window.clearInterval(id);
  }, [until]);
  return Math.max(0, Math.ceil((until - now) / 1000));
}

/** When Google's free daily allowance comes back: midnight Pacific, in this machine's time. */
function pacificMidnight(): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
    hourCycle: "h23",
  }).formatToParts(new Date());
  const part = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  const left = 86_400 - (part("hour") * 3600 + part("minute") * 60 + part("second"));
  return dateFormat({ hour: "2-digit", minute: "2-digit" }).format(
    new Date(Date.now() + left * 1000),
  );
}

/** A failed question: what went wrong in words, what to do, and the provider's own text if wanted. */
function FailureRow({
  failure,
  onRetry,
  onDismiss,
}: {
  failure: Failure;
  onRetry: (question: string) => void;
  onDismiss: () => void;
}) {
  const actions = useContext(FailureActions);
  const waitLeft = useWaitLeft(failure);
  const ai = failure.ai;
  const company = ai ? PROVIDER_COMPANY[ai.provider] : "";
  const name = ai ? PROVIDER_INFO[ai.provider].name : "";
  const free = ai?.provider === "gemini";

  let title: string;
  let body: string;
  switch (ai?.kind) {
    case "rate":
      title = t("ai.fail.rate.title", { company });
      body = t(free ? "ai.fail.rate.free" : "ai.fail.rate.body");
      break;
    case "quota":
      title = t("ai.fail.quota.title", { company });
      body = free
        ? t("ai.fail.quota.free", { time: pacificMidnight() })
        : ai.provider === "openrouter"
          ? t("ai.fail.quota.openrouter")
          : t("ai.fail.quota.body", { company });
      break;
    case "billing":
      title = t("ai.fail.billing.title", { company });
      body = t(ai.provider === "mistral" ? "ai.fail.billing.mistral" : "ai.fail.billing.body", {
        company,
      });
      break;
    case "key":
      title = t("ai.fail.key.title", { company });
      body = t("ai.fail.key.body", { name });
      break;
    case "noKey":
      title = t("ai.fail.noKey.title", { name });
      body = t("ai.fail.noKey.body");
      break;
    case "paidModel":
      title = t("ai.fail.paidModel.title");
      body = t("ai.fail.paidModel.body");
      break;
    case "unavailable":
      title = t("ai.fail.unavailable.title", { company });
      body = t("ai.fail.unavailable.body");
      break;
    case "other":
      title = t("ai.fail.other.title", { company });
      body = t("ai.fail.other.body");
      break;
    default:
      title = t("ai.fail.app.title");
      body = failure.error;
  }
  // The provider's words, behind a toggle: useful to report, not to read first.
  const detail = ai?.detail ?? undefined;

  return (
    <div className="ai-failure" role="alert" data-kind={ai?.kind ?? "app"}>
      <LuCircleAlert className="ai-failure-icon" size={18} aria-hidden />
      <div className="ai-failure-main">
        <strong>{title}</strong>
        <p>{body}</p>
        {detail && (
          <details className="ai-failure-detail">
            <summary>{t("ai.fail.detail", { company })}</summary>
            <p>{detail}</p>
          </details>
        )}
        <div className="ai-failure-actions">
          {ai?.kind === "key" && (
            <button
              type="button"
              className="settings-button"
              data-primary
              onClick={() => actions.replaceKey(ai.provider)}
            >
              {t("ai.fail.replaceKey")}
            </button>
          )}
          {(ai?.kind === "paidModel" || ai?.kind === "billing") && (
            <button
              type="button"
              className="settings-button"
              data-primary
              onClick={actions.newChat}
            >
              {t("ai.newChat")}
            </button>
          )}
          {ai?.kind !== "key" && ai?.kind !== "noKey" && ai?.kind !== "paidModel" && (
            <button
              type="button"
              className="settings-button"
              data-primary
              disabled={waitLeft > 0}
              onClick={() => onRetry(failure.question)}
            >
              {waitLeft > 0 ? (
                <>
                  <LuClock size={13} aria-hidden /> {t("ai.fail.retryIn", { secs: waitLeft })}
                </>
              ) : (
                t("ai.retry")
              )}
            </button>
          )}
        </div>
      </div>
      <button
        type="button"
        className="pd-icon-button"
        title={t("ai.dismiss")}
        aria-label={t("ai.dismiss")}
        onClick={onDismiss}
      >
        <LuX size={14} aria-hidden />
      </button>
    </div>
  );
}

/** The starter questions, in tabs, as chips with an icon each (after CMC AI's Quick Insights). */
function Suggestions({
  accountAccess,
  coin,
  disabled,
  onAsk,
}: {
  accountAccess: boolean;
  coin: string;
  disabled: boolean;
  onAsk: (question: string) => void;
}) {
  const tabs: SuggestionTab[] = accountAccess
    ? ["market", "tokens", "account"]
    : ["market", "tokens"];
  const [tab, setTab] = useState<SuggestionTab>("market");
  const shown = tabs.includes(tab) ? tab : "market";
  return (
    <div className="ai-suggest">
      <div className="ai-suggest-tabs" role="tablist" aria-label={t("ai.suggestions")}>
        {tabs.map((id) => (
          <button
            type="button"
            role="tab"
            key={id}
            aria-selected={id === shown}
            onClick={() => setTab(id)}
          >
            {t(TAB_KEYS[id])}
          </button>
        ))}
      </div>
      <ul className="ai-suggest-list" role="tabpanel">
        {SUGGESTION_TABS[shown].map(({ key, icon: Icon }, i) => {
          const text = t(key, { coin });
          const hue = SUGGESTION_HUES[i % SUGGESTION_HUES.length];
          return (
            <li key={key}>
              <button
                type="button"
                disabled={disabled}
                onClick={() => onAsk(text)}
                style={{ "--ai-chip-h": hue } as CSSProperties}
              >
                <Icon size={17} className="ai-suggest-icon" aria-hidden />
                <span>{text}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Composer({
  model,
  controls,
  disabled,
  busy,
  placeholder,
  onSend,
  big = false,
}: {
  /** The model that answers, by name. */
  model: string;
  controls: ComposerControls;
  disabled: boolean;
  busy: boolean;
  placeholder: string;
  onSend: (text: string) => void;
  big?: boolean;
}) {
  const [text, setText] = useState("");
  const send = () => {
    if (disabled || busy || !text.trim()) return;
    onSend(text);
    setText("");
  };
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      send();
    }
  };
  return (
    <form
      className="ai-composer"
      data-big={big || undefined}
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
    >
      <textarea
        value={text}
        rows={big ? 3 : 2}
        maxLength={4000}
        placeholder={placeholder}
        aria-label={placeholder}
        disabled={disabled}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={onKey}
      />
      <div className="ai-composer-foot">
        <span className="ai-deep" title={t("ai.deep.help")}>
          <LuBrain size={14} aria-hidden />
          <span>{t("ai.deep.title")}</span>
          <Switch label={t("ai.deep.title")} checked={controls.deep} onChange={controls.onDeep} />
        </span>
        {controls.coins.length > 0 && (
          <span className="ai-coins">
            {controls.coins.map(({ market, change }) => (
              <button
                type="button"
                key={market.id}
                className="ai-coin"
                disabled={disabled || busy}
                title={t("ai.coin.ask", { coin: market.base })}
                onClick={() => controls.onCoin(market)}
              >
                <TokenIcon market={market} size={16} />
                <span>{market.base}</span>
                <span className="ai-coin-change" data-tone={change >= 0 ? "up" : "down"}>
                  {formatSigned(change, 1)}%
                </span>
              </button>
            ))}
          </span>
        )}
        <span className="ai-composer-gap" />
        <span className="ai-model">{model}</span>
        <button
          type="submit"
          className="ai-send"
          disabled={disabled || busy || !text.trim()}
          title={t("ai.send")}
          aria-label={t("ai.send")}
        >
          <LuArrowUp size={18} aria-hidden />
        </button>
      </div>
    </form>
  );
}

/** Signing in to PewterDesk Cloud from the AI page: the Plan page's own form, in a dialog. */
function SignInDialog({
  cloud,
  onClose,
}: {
  cloud: ReturnType<typeof useCloudAuth>;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      className="ai-signin"
      aria-label={t("ai.cloud.signIn")}
      onClose={onClose}
      onClick={(e) => e.target === e.currentTarget && onClose()}
      onKeyDown={(e) => e.key === "Escape" && onClose()}
    >
      <button
        type="button"
        className="pd-icon-button ai-signin-close"
        aria-label={t("wallet.close")}
        onClick={onClose}
      >
        <LuX size={18} aria-hidden />
      </button>
      <CloudGate cloud={cloud} />
    </dialog>
  );
}
