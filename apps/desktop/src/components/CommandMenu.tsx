import type {
  AlgoSpec,
  Market,
  MarketSummary,
  Order,
  OrderRequest,
  Position,
  PositionProtection,
  VenueId,
} from "@pewterdesk/core";
import {
  CommandPalette,
  closeOrder,
  formatNumber,
  formatSigned,
  type MessageKey,
  type PaletteItem,
  type PalettePreview,
  type PaletteSection,
  TokenIcon,
  t,
  trendClass,
} from "@pewterdesk/ui";
import { type ReactNode, useEffect, useState } from "react";
import {
  LuArrowRight,
  LuBell,
  LuChartCandlestick,
  LuChartPie,
  LuFlaskConical,
  LuLayoutDashboard,
  LuLayoutGrid,
  LuLightbulb,
  LuListFilter,
  LuMap,
  LuNewspaper,
  LuNotebookPen,
  LuPalette,
  LuPictureInPicture2,
  LuSettings,
  LuShield,
  LuShieldCheck,
  LuSparkles,
  LuStore,
  LuTrophy,
  LuX,
} from "react-icons/lu";
import { oneWindow } from "../api/appClient";
import type { AlgoTarget } from "../lib/algos";
import { algoLine, algoWhere } from "../lib/algoText";
import { actionFor } from "../lib/cli";
import {
  findMarket,
  type Intent,
  loadRecent,
  orderFor,
  parseCommand,
  protectionFor,
  saveRecent,
  scaledOrders,
  searchMarkets,
  withRecent,
} from "../lib/commands";
import { closeRequest } from "../lib/float";
import { type FunctionCode, matchFunctions } from "../lib/functionCodes";
import { keyLabel, onMac } from "../lib/hotkeys";
import { PAGES, type Page, SHORTCUT_PAGES } from "../lib/pages";

const PAGE_LABEL: Record<Page, MessageKey> = {
  trade: "nav.trade",
  portfolio: "nav.portfolio",
  charts: "nav.charts",
  rules: "nav.rules",
  venues: "nav.venues",
  news: "nav.news",
  maps: "nav.maps",
  screener: "nav.screener",
  ai: "nav.ai",
  plan: "nav.plan",
  traders: "nav.traders",
  ideas: "nav.ideas",
  backtest: "nav.backtest",
  settings: "settings.title",
};

const PAGE_ICON: Record<Page, ReactNode> = {
  trade: <LuChartCandlestick size={16} />,
  charts: <LuLayoutDashboard size={16} />,
  maps: <LuMap size={16} />,
  screener: <LuListFilter size={16} />,
  portfolio: <LuChartPie size={16} />,
  rules: <LuShieldCheck size={16} />,
  venues: <LuStore size={16} />,
  news: <LuNewspaper size={16} />,
  ai: <LuSparkles size={16} />,
  plan: <LuNotebookPen size={16} />,
  traders: <LuTrophy size={16} />,
  ideas: <LuLightbulb size={16} />,
  backtest: <LuFlaskConical size={16} />,
  settings: <LuSettings size={16} />,
};

/**
 * Lines to try, and what each is. `off` prices one that far from the coin's
 * mark, so the buy rests below the market and the target sits above it;
 * `price` stands in while there's no mark.
 */
const EXAMPLES: readonly {
  verb: string;
  coin: string;
  rest?: string;
  off?: number;
  price?: string;
  what: MessageKey;
  tone: "buy" | "sell" | "info" | "brass";
}[] = [
  {
    verb: "buy 0.01",
    coin: "btc",
    rest: "at",
    off: 0.98,
    price: "80000",
    what: "ticket.limit",
    tone: "buy",
  },
  { verb: "sell 50%", coin: "eth", what: "ticket.reduceOnly", tone: "sell" },
  { verb: "tp", coin: "eth", off: 1.05, price: "2600", what: "drawer.tp", tone: "info" },
  { verb: "", coin: "btc", rest: "dom", what: "fn.DOM", tone: "brass" },
];

interface CommandMenuProps {
  open: boolean;
  onClose: () => void;
  markets: Market[];
  /** The market on screen. */
  current?: Market;
  summaries?: MarketSummary[];
  positions: Position[];
  orders: Order[];
  /** The venue's bound on a market order, in basis points. */
  maxSlippageBps: number;
  /** Unset where orders can't be placed (no account that may trade). */
  place?: (request: OrderRequest) => Promise<void>;
  cancel?: (order: Order) => Promise<void>;
  /** Sets a position's exits; unset where they can't be. */
  protect?: (position: Position, protection: PositionProtection) => Promise<void>;
  /** Starts an algo; unset where none can be (no account that may trade, or paper). */
  startAlgo?: (spec: AlgoSpec) => Promise<void>;
  /** Who an algo trades for. */
  algoTarget?: AlgoTarget;
  /** Stops every algo and cancels what they placed. */
  halt?: () => Promise<void>;
  /** The themes and venues that can be switched to, by name. */
  themes: readonly { value: string; label: string }[];
  onTheme: (theme: string) => void;
  venues: readonly { id: VenueId; label: string }[];
  onVenue: (venue: VenueId) => void;
  onMarket: (marketId: string) => void;
  onPage: (page: Page) => void;
  onAlerts: () => void;
  onFloat: () => void;
  onLayout: () => void;
  /** Opens `market` in a function code's view ("BTC DOM"). */
  onFunction: (code: FunctionCode, market: Market) => void;
}

/**
 * The command palette's contents: what the typed line means here (an order,
 * a close, a cancel), the markets and pages it matches, and what was run
 * before. Anything that trades takes two presses of Enter: the first shows
 * what would be sent, the second sends it, through the same `place` and
 * `cancel` as the ticket.
 */
export function CommandMenu({
  open,
  onClose,
  markets,
  current,
  summaries,
  positions,
  orders,
  maxSlippageBps,
  place,
  cancel,
  protect,
  startAlgo,
  algoTarget,
  halt,
  themes,
  onTheme,
  venues,
  onVenue,
  onMarket,
  onPage,
  onAlerts,
  onFloat,
  onLayout,
  onFunction,
}: CommandMenuProps) {
  const [query, setQuery] = useState("");
  // The action waiting on its second Enter.
  const [armed, setArmed] = useState<string>();
  const [recent, setRecent] = useState(loadRecent);
  // Opens empty each time.
  useEffect(() => {
    if (open) {
      setQuery("");
      setArmed(undefined);
    }
  }, [open]);

  if (!open) return null;

  const text = query.trim().toLowerCase();
  const intent = parseCommand(query, { markets, current, positions, orders });
  const markOf = (id: string) => Number(summaries?.find((s) => s.market === id)?.markPrice);
  const remember = () => {
    const next = withRecent(recent, query, Date.now());
    setRecent(next);
    saveRecent(next);
  };
  /** Runs on the second Enter; the first only arms it. */
  const twice = (id: string, act: () => Promise<unknown>) => () => {
    if (armed !== id) {
      setArmed(id);
      return false;
    }
    remember();
    // `place` and `cancel` say how it went themselves.
    act().catch(() => {});
    return undefined;
  };
  const noTrading = place ? undefined : t("cmd.noTrading");
  const sideWord = (side: "buy" | "sell") => t(side === "buy" ? "side.buy" : "side.sell");

  const actions: PaletteItem[] = [];
  /** What a row would do, spelled out while it's picked, with what Enter does next. */
  const describe = (
    id: string,
    shown: Omit<PalettePreview, "hint" | "armed">,
  ): { id: string; preview: PalettePreview } => ({
    id,
    preview: {
      ...shown,
      hint: t(armed === id ? "cmd.confirm" : "cmd.review"),
      armed: armed === id,
    },
  });
  const orderRows = (order: Extract<Intent, { kind: "order" }>) => {
    const { market, side, size, price } = order;
    const mark = markOf(market.id);
    const head = `${sideWord(side)} ${formatNumber(size)} ${market.base}`;
    const row = (atMarket: boolean) => {
      const id = atMarket ? "order:market" : "order:limit";
      const at = atMarket ? mark : Number(price);
      const how = atMarket
        ? Number.isFinite(mark)
          ? t("cmd.atMarket", { price: formatNumber(mark) })
          : t("ticket.market")
        : t("cmd.atLimit", { price: formatNumber(price ?? "") });
      actions.push({
        ...describe(id, {
          badge: `${sideWord(side)} / ${t(side === "buy" ? "side.long" : "side.short")}`,
          tone: side,
          title: `${formatNumber(size)} ${market.base} · ${how}`,
          detail: Number.isFinite(at)
            ? t("cmd.value", { value: formatNumber(Number(size) * at, 2), quote: market.quote })
            : undefined,
        }),
        icon: <LuArrowRight size={16} />,
        label: head,
        detail: how,
        disabled: noTrading,
        onRun: twice(id, () =>
          place ? place(orderFor(order, maxSlippageBps, atMarket)) : Promise.resolve(),
        ),
      });
    };
    const parts = order.to ? scaledOrders(order) : undefined;
    if (parts && order.to) {
      const how = t("cmd.scaled", {
        from: formatNumber(price ?? ""),
        to: formatNumber(order.to),
        count: parts.length,
      });
      // Every part is the same size, so the value is that size times the prices' sum.
      const prices = parts.reduce((sum, o) => sum + (o.type === "limit" ? Number(o.price) : 0), 0);
      actions.push({
        ...describe("order:scaled", {
          badge: `${sideWord(side)} / ${t(side === "buy" ? "side.long" : "side.short")}`,
          tone: side,
          title: `${formatNumber(size)} ${market.base} · ${how}`,
          detail: t("cmd.value", {
            value: formatNumber(Number(parts[0]?.size) * prices, 2),
            quote: market.quote,
          }),
        }),
        icon: <LuArrowRight size={16} />,
        label: head,
        detail: how,
        disabled: noTrading,
        // One after another, so they rest in the order they were priced.
        onRun: twice("order:scaled", async () => {
          for (const part of parts) await place?.(part);
        }),
      });
    }
    if (price) row(false);
    row(true);
  };

  if (intent?.kind === "order") {
    orderRows(intent);
  } else if (intent?.kind === "reduce") {
    const { position, market, fraction, price } = intent;
    const base = closeRequest(position, market, fraction, maxSlippageBps);
    const request: OrderRequest = price
      ? {
          market: base.market,
          side: base.side,
          size: base.size,
          reduceOnly: true,
          type: "limit",
          price,
        }
      : base;
    const mark = markOf(market.id);
    const how = price
      ? t("cmd.atLimit", { price: formatNumber(price) })
      : Number.isFinite(mark)
        ? t("cmd.atMarket", { price: formatNumber(mark) })
        : t("ticket.market");
    const label = `${sideWord(request.side)} ${formatNumber(request.size)} ${market.base}`;
    actions.push({
      ...describe("reduce", {
        badge: t("ticket.reduceOnly"),
        tone: request.side,
        title: `${label} · ${how}`,
        detail: t("cmd.ofPosition", {
          percent: formatNumber((Number(request.size) / Number(position.size)) * 100, 0),
          size: formatNumber(position.size),
          side: t(position.side === "long" ? "side.long" : "side.short").toLowerCase(),
        }),
      }),
      icon: <LuArrowRight size={16} />,
      label,
      detail: how,
      disabled: noTrading,
      onRun: twice("reduce", () => (place ? place(request) : Promise.resolve())),
    });
  } else if (intent?.kind === "protect") {
    const { position, market, exit, price } = intent;
    const name = t(exit === "tp" ? "drawer.tp" : "drawer.sl");
    const label = price
      ? t("cmd.exitAt", { exit: name, base: market.base, price: formatNumber(price) })
      : t("cmd.exitOff", { exit: name, base: market.base });
    actions.push({
      ...describe("protect", {
        badge: t("col.tpsl"),
        tone: "plain",
        title: label,
        detail: t("cmd.onPosition", {
          size: formatNumber(position.size),
          side: t(position.side === "long" ? "side.long" : "side.short").toLowerCase(),
          entry: formatNumber(position.entryPrice),
        }),
      }),
      icon: <LuShield size={16} />,
      label,
      disabled: protect ? undefined : t("cmd.noTrading"),
      onRun: twice("protect", () =>
        protect ? protect(position, protectionFor(intent)) : Promise.resolve(),
      ),
    });
  } else if (intent?.kind === "close") {
    const { position, market } = intent;
    const base = market?.base ?? position.market;
    const label = t("cmd.close", {
      size: formatNumber(position.size),
      base,
      side: t(position.side === "long" ? "side.long" : "side.short").toLowerCase(),
    });
    actions.push({
      ...describe("close", {
        badge: t("cmd.closeBadge"),
        tone: position.side === "long" ? "sell" : "buy",
        title: label,
        detail: `${t("account.upnl")} ${formatSigned(position.unrealizedPnl)}`,
      }),
      icon: <LuX size={16} />,
      label,
      disabled: noTrading,
      onRun: twice("close", () =>
        place ? place(closeOrder(position, { type: "market", maxSlippageBps })) : Promise.resolve(),
      ),
    });
  } else if (intent?.kind === "cancel") {
    const label = intent.market
      ? t("cmd.cancelFor", { count: intent.orders.length, base: intent.market.base })
      : t("cmd.cancelAll", { count: intent.orders.length });
    actions.push({
      ...describe("cancel", { badge: t("cmd.cancelBadge"), tone: "plain", title: label }),
      icon: <LuX size={16} />,
      label,
      disabled: cancel ? undefined : t("cmd.noTrading"),
      onRun: twice("cancel", () =>
        cancel ? Promise.allSettled(intent.orders.map((o) => cancel(o))) : Promise.resolve(),
      ),
    });
  } else if (intent?.kind === "chase" || intent?.kind === "twap") {
    const action = actionFor(intent, maxSlippageBps, algoTarget);
    const spec = action.kind === "algo" ? action.spec : undefined;
    const label = algoLine(intent);
    actions.push({
      ...describe("algo", {
        badge: t("cmd.algoBadge"),
        tone: intent.side,
        title: label,
        detail: spec ? algoWhere(spec) : undefined,
      }),
      icon: <LuArrowRight size={16} />,
      label,
      disabled: spec && startAlgo ? undefined : t("cmd.noAlgos"),
      onRun: twice("algo", () => (spec && startAlgo ? startAlgo(spec) : Promise.resolve())),
    });
  } else if (intent?.kind === "halt") {
    actions.push({
      ...describe("halt", {
        badge: t("cmd.haltBadge"),
        tone: "plain",
        title: t("cmd.halt"),
        detail: t("cmd.haltDetail"),
      }),
      icon: <LuX size={16} />,
      label: t("cmd.halt"),
      disabled: halt ? undefined : t("cmd.noAlgos"),
      onRun: twice("halt", () => (halt ? halt() : Promise.resolve())),
    });
  }

  const found =
    intent && "market" in intent && intent.market ? [intent.market] : searchMarkets(query, markets);
  const marketRows: PaletteItem[] = found.map((m) => {
    const s = summaries?.find((x) => x.market === m.id);
    const change =
      s && Number(s.prevDayPrice) > 0
        ? (Number(s.markPrice) / Number(s.prevDayPrice) - 1) * 100
        : undefined;
    return {
      id: `market:${m.id}`,
      icon: <TokenIcon market={m} size={20} />,
      label: m.symbol,
      meta: s && (
        <>
          <span>{formatNumber(s.markPrice)}</span>
          <span className={`pd-cmd-change ${trendClass(change ?? 0)}`}>
            {change === undefined ? "" : `${formatSigned(change)}%`}
          </span>
        </>
      ),
      onRun: () => {
        onMarket(m.id);
        return undefined;
      },
    };
  });

  // Pages and the app's own actions show once their name is typed.
  const matches = (label: string) => !intent && !!text && label.toLowerCase().includes(text);
  const mac = onMac();
  /** The page's own shortcut, for the first nine. */
  const shortcut = (p: Page) => {
    const n = SHORTCUT_PAGES.indexOf(p);
    return n >= 0 && n < 9 ? `${keyLabel("mod", mac)}${n + 1}` : undefined;
  };
  const pageRows: PaletteItem[] = PAGES.filter((p) => matches(t(PAGE_LABEL[p]))).map((p) => ({
    id: `page:${p}`,
    icon: PAGE_ICON[p],
    label: t(PAGE_LABEL[p]),
    meta: shortcut(p),
    onRun: () => {
      onPage(p);
      return undefined;
    },
  }));
  const appRows: PaletteItem[] = [
    { id: "app:alerts", icon: <LuBell size={16} />, label: t("alerts.title"), run: onAlerts },
    {
      id: "app:float",
      icon: <LuPictureInPicture2 size={16} />,
      label: t("float.open"),
      run: onFloat,
    },
    {
      id: "app:layout",
      icon: <LuLayoutGrid size={16} />,
      label: t("layout.editor"),
      run: onLayout,
    },
  ]
    // A tablet or a browser tab has one window: no floating one to open.
    .filter((a) => matches(a.label) && !(oneWindow() && a.id === "app:float"))
    .map(({ run, ...row }) => ({
      ...row,
      onRun: () => {
        run();
        return undefined;
      },
    }));
  // Themes and venues show once asked for: by name, or after "theme" / "venue".
  const named = (word: string, label: string) =>
    !intent &&
    text.length > 0 &&
    (text === word ||
      (text.startsWith(`${word} `)
        ? label.toLowerCase().includes(text.slice(word.length + 1).trim())
        : label.toLowerCase().includes(text)));
  const themeRows: PaletteItem[] = themes
    .filter((th) => named("theme", th.label))
    .map((th) => ({
      id: `theme:${th.value}`,
      icon: <LuPalette size={16} />,
      label: th.label,
      meta: t("menu.theme"),
      onRun: () => {
        onTheme(th.value);
        return undefined;
      },
    }));
  const venueRows: PaletteItem[] = venues
    .filter((v) => named("venue", v.label))
    .map((v) => ({
      id: `venue:${v.id}`,
      icon: <LuStore size={16} />,
      label: v.label,
      meta: t("venues.switch"),
      onRun: () => {
        onVenue(v.id);
        return undefined;
      },
    }));
  // Function codes: "btc dom", "dom" for the market on screen, "btc " for them all.
  const functionRows: PaletteItem[] = (intent ? [] : matchFunctions(query, markets, current)).map(
    ({ code, market }) => ({
      id: `fn:${code}:${market.id}`,
      icon: <TokenIcon market={market} size={20} />,
      label: <span className="pd-cmd-code">{code}</span>,
      detail: t(`fn.${code}`),
      meta: market.symbol,
      onRun: () => {
        onFunction(code, market);
        return undefined;
      },
    }),
  );

  const results: PaletteSection[] = [
    { id: "functions", title: t("cmd.functions"), items: functionRows },
    { id: "actions", title: t("cmd.actions"), items: actions },
    { id: "markets", title: t("panel.markets"), items: marketRows },
    { id: "pages", title: t("nav.menu"), items: pageRows },
    { id: "app", title: t("cmd.app"), items: appRows },
    { id: "venues", title: t("nav.venues"), items: venueRows },
    { id: "themes", title: t("menu.theme"), items: themeRows },
  ];
  // Nothing typed, or nothing found: a few lines to try, put in the line to
  // look over before they're run.
  const examples: PaletteSection = {
    id: "examples",
    title: t("cmd.try"),
    suggest: true,
    items: EXAMPLES.map(({ verb, coin, rest, off, price, what, tone }) => {
      const market = findMarket(coin, markets, current);
      const mark = market ? markOf(market.id) : Number.NaN;
      // Three figures: a price someone would type.
      const at = off && mark > 0 ? String(Number((mark * off).toPrecision(3))) : price;
      const [word, ...size] = verb.split(" ");
      const line = [verb, coin, rest, at].filter(Boolean).join(" ");
      return {
        id: `example:${what}`,
        icon: market ? <TokenIcon market={market} size={20} /> : <LuArrowRight size={16} />,
        label: (
          <span className="pd-cmd-line" data-tone={tone}>
            {word && <b>{word}</b>} {size.join(" ")} <strong>{coin}</strong>{" "}
            {rest === "dom" ? <b>{rest}</b> : rest} {at}
          </span>
        ),
        meta: (
          <span className="pd-cmd-tag" data-tone={tone}>
            {t(what)}
          </span>
        ),
        onRun: () => {
          setQuery(line);
          return false;
        },
      };
    }),
  };
  const sections = results.some((s) => s.items.length > 0) ? results : [examples];

  return (
    <CommandPalette
      open
      query={query}
      onQuery={(next) => {
        setArmed(undefined);
        setQuery(next);
      }}
      onClose={onClose}
      placeholder={t("cmd.placeholder")}
      sections={sections}
      history={recent.map((r) => r.text)}
      empty={t("cmd.empty")}
    />
  );
}
