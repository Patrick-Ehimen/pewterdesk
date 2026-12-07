import type { BotTrade, Intrabar, RunResult } from "@pewterdesk/core";
import {
  type BacktestBar,
  BacktestChart,
  type BacktestChartTrade,
  type ChartLine,
  EquityStrip,
  TokenIcon,
  t,
} from "@pewterdesk/ui";
import {
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  LuCheck,
  LuChevronDown,
  LuCircleAlert,
  LuInfo,
  LuPanelLeftClose,
  LuPanelRightClose,
  LuPlay,
} from "react-icons/lu";
import {
  allMarkets,
  breakdown,
  IMPACT_BPS,
  LAB_INTERVALS,
  type LabInterval,
  type LabStrategy,
  PERIODS,
  periodRange,
  type RunStats,
  stats,
  VENUE_FEES,
} from "../../lib/backtestLab";
import { VENUES } from "../../lib/venues";
import { Rail, useFold } from "./canvas/Fold";
import { Switch } from "./controls";
import {
  day,
  Help,
  MarketPicker,
  marketName,
  money,
  pct,
  price,
  Seg,
  Sentence,
  tone,
  useVenueMarkets,
} from "./parts";
import { AnalyticsTab, SummaryBar, TradeLogTab } from "./ResultsTabs";

const DAY = 86_400_000;

interface Check {
  kind: "ok" | "warn" | "info";
  title: string;
  body: string;
}

function checks(s: RunStats, holdOutDays: number, intrabar?: Intrabar): Check[] {
  const out: Check[] = [];
  if (intrabar && intrabar.both > 0) {
    out.push({
      kind: intrabar.checked === intrabar.both ? "ok" : "info",
      title: t("bt.check.intrabar", { n: intrabar.both }),
      body:
        intrabar.checked === 0
          ? t("bt.check.intrabarNone")
          : t("bt.check.intrabarBody", {
              checked: intrabar.checked,
              target: intrabar.targetFirst,
              stop: intrabar.checked - intrabar.targetFirst,
            }),
    });
  }
  const gap = (s.buyHold - s.ret) * 100;
  out.push(
    s.ret >= s.buyHold
      ? {
          kind: "ok",
          title: t("bt.check.beatHold"),
          body: t("bt.check.beatHoldBody", { pts: (-gap).toFixed(1) }),
        }
      : {
          kind: "warn",
          title: t("bt.check.holdBetter"),
          body: t("bt.check.holdBetterBody", {
            pts: gap.toFixed(1),
            dd: pct(s.maxDrawdown),
            holdDd: pct(s.buyHoldDrawdown, 0),
          }),
        },
  );
  if (holdOutDays > 0) {
    out.push(
      s.tradesOut < 10
        ? {
            kind: "warn",
            title: t("bt.check.fewOut", { n: s.tradesOut, ret: pct(s.retOut) }),
            body: t("bt.check.fewOutBody"),
          }
        : s.retOut < 0
          ? {
              kind: "warn",
              title: t("bt.check.lostOut", { ret: pct(s.retOut) }),
              body: t("bt.check.lostOutBody"),
            }
          : {
              kind: "ok",
              title: t("bt.check.heldUp", { ret: pct(s.retOut) }),
              body: t("bt.check.heldUpBody", { n: s.tradesOut }),
            },
    );
  } else {
    out.push({ kind: "info", title: t("bt.check.noHoldOut"), body: t("bt.check.noHoldOutBody") });
  }
  if (s.best && s.net > 0 && s.best.pnl / s.net > 0.5) {
    out.push({
      kind: "info",
      title: t("bt.check.oneTrade", { share: Math.round((s.best.pnl / s.net) * 100) }),
      body: t("bt.check.oneTradeBody", { n: s.best.n, rest: money(s.net - s.best.pnl, true) }),
    });
  }
  out.push(
    s.trades >= 30
      ? { kind: "ok", title: t("bt.check.enough", { n: s.trades }), body: t("bt.check.enoughBody") }
      : { kind: "warn", title: t("bt.check.few", { n: s.trades }), body: t("bt.check.fewBody") },
  );
  const cost = s.fees + s.funding + s.slippage;
  if (s.gross > 0) {
    const share = Math.round((cost / s.gross) * 100);
    out.push(
      cost > s.gross
        ? {
            kind: "warn",
            title: t("bt.check.costsAll"),
            body: t("bt.check.costsAllBody", { gross: money(s.gross), cost: money(cost) }),
          }
        : cost / s.gross < 0.5
          ? { kind: "ok", title: t("bt.check.costs", { share }), body: t("bt.check.costsBody") }
          : {
              kind: "warn",
              title: t("bt.check.costsHigh", { share }),
              body: t("bt.check.costsHighBody"),
            },
    );
  }
  return out;
}

const ICON: Record<Check["kind"], ReactNode> = {
  ok: <LuCheck size={12} aria-hidden />,
  warn: <LuCircleAlert size={12} aria-hidden />,
  info: <LuInfo size={12} aria-hidden />,
};

/** What the results page can do to the strategy, and the library beside it. */
export interface ResultsActions {
  /** A change to the strategy's setup: saved as a new version, run after. */
  onEdit: (patch: Partial<LabStrategy>) => void;
  /** The builder, on the strategy with a change if given (not saved yet). */
  onBuild: (patch?: Partial<LabStrategy>) => void;
  onRun: () => void;
  /** The strategy with a change, saved as a new version and run at once. */
  onRerun: (patch: Partial<LabStrategy>) => void;
  /** The trader's notes on the strategy; no new version. */
  onNotes: (notes: string) => void;
  canRun: boolean;
  running: boolean;
  /** Every strategy in the library, for the runs list. */
  library: readonly LabStrategy[];
  onOpen: (id: string) => void;
  onLibrary: () => void;
}

/** The trades as a CSV file, saved through the webview's download. */
export function exportCsv(name: string, trades: readonly BotTrade[]) {
  const head = [
    "n",
    "side",
    "opened_utc",
    "closed_utc",
    "entry",
    "exit",
    "size",
    "exit_reason",
    "held_out",
    "r",
    "pnl",
    "fees",
    "funding",
    "slippage",
    "best",
    "worst",
    "best_r",
    "worst_r",
  ];
  const iso = (ms: number) => new Date(ms).toISOString();
  const rows = trades.map((tr) =>
    [
      tr.n,
      tr.side,
      iso(tr.openTime),
      iso(tr.closeTime),
      tr.entry,
      tr.exit,
      tr.size,
      tr.exitReason,
      tr.outOfSample,
      tr.r.toFixed(4),
      tr.pnl.toFixed(2),
      tr.fees.toFixed(2),
      tr.funding.toFixed(2),
      tr.slippage.toFixed(2),
      tr.mfe.toFixed(2),
      tr.mae.toFixed(2),
      tr.risk > 0 ? (tr.mfe / tr.risk).toFixed(4) : "",
      tr.risk > 0 ? (tr.mae / tr.risk).toFixed(4) : "",
    ].join(","),
  );
  const blob = new Blob([[head.join(","), ...rows].join("\n")], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${name.replace(/[^\w.-]+/g, "-").replace(/^-+|-+$/g, "") || "backtest"}-trades.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function ResultsView({
  strategy,
  base,
  run,
  ranAt,
  actions,
}: {
  /** The strategy as it ran on this market (its share of the balance). */
  strategy: LabStrategy;
  /** The strategy as saved, for its setup. */
  base: LabStrategy;
  run: RunResult;
  ranAt: number;
  actions: ResultsActions;
}) {
  const s = useMemo(() => stats(run), [run]);
  const markets = useVenueMarkets(strategy.venue);
  const name = marketName(markets, strategy.market);
  const [focus, setFocus] = useState<number | undefined>(() => s.best?.n);
  const [view, setView] = useState<{ from: number; to: number }>();
  const [shown_, setShown] = useState<{ from: number; to: number }>();
  const range = periodRange(strategy, ranAt);

  // ⌘↵ / Ctrl+Enter runs the backtest again.
  const runRef = useRef(actions);
  runRef.current = actions;
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
        const a = runRef.current;
        if (a.canRun && !a.running) {
          e.preventDefault();
          a.onRun();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const bars = useMemo<BacktestBar[]>(() => run.bars, [run]);
  const lines = useMemo<ChartLine[]>(() => {
    const out: ChartLine[] = [];
    if (strategy.strategy.template === "ema") {
      if (run.fastLine)
        out.push({ values: run.fastLine, tone: "info", label: `EMA ${strategy.strategy.fast}` });
      if (run.slowLine)
        out.push({ values: run.slowLine, tone: "warning", label: `EMA ${strategy.strategy.slow}` });
    }
    return out;
  }, [run, strategy.strategy]);
  const trades = useMemo<BacktestChartTrade[]>(
    () =>
      run.trades.map((tr) => ({
        n: tr.n,
        side: tr.side,
        openTime: tr.openTime,
        closeTime: tr.closeTime,
        entry: tr.entry,
        exit: tr.exit,
        r: tr.r,
        pnl: tr.pnl,
        stop: tr.initialStop,
        target: tr.initialTarget,
      })),
    [run],
  );
  const focused = run.trades.find((tr) => tr.n === focus);
  const holdOut =
    strategy.holdOutDays > 0 && run.holdOutFrom < run.bars.length ? run.holdOutFrom : undefined;
  const onScreen = (() => {
    if (!shown_ || bars.length === 0) return undefined;
    const a = bars[Math.max(0, Math.min(bars.length - 1, Math.round(shown_.from)))];
    const b = bars[Math.max(0, Math.min(bars.length - 1, Math.round(shown_.to)))];
    return a && b ? `${shortDay(a.time)} – ${shortDay(b.time)}` : undefined;
  })();
  const stopLabel =
    strategy.strategy.template === "ema"
      ? t("bt.chart.stopAtr", { x: strategy.strategy.stopAtr.toFixed(1) })
      : t("bt.chart.stop");

  const b = useMemo(() => breakdown(run.trades, strategy.capital), [run.trades, strategy.capital]);
  // Each trade's position tool: its target and stop with their distance, and on the
  // entry the side, the reward to risk it was planned with, and what it made.
  const boxText = useCallback((tr: BacktestChartTrade) => {
    const away = (p: number) => {
      const d = ((p - tr.entry) / tr.entry) * 100;
      return `${d >= 0 ? "+" : "−"}${Math.abs(d).toFixed(2)}%`;
    };
    const rr =
      tr.target !== undefined && tr.stop !== undefined && tr.stop !== tr.entry
        ? Math.abs(tr.target - tr.entry) / Math.abs(tr.entry - tr.stop)
        : undefined;
    return {
      reward:
        tr.target === undefined
          ? undefined
          : t("bt.res.boxTarget", { price: price(tr.target), pct: away(tr.target) }),
      risk:
        tr.stop === undefined
          ? undefined
          : t("bt.res.boxStop", { price: price(tr.stop), pct: away(tr.stop) }),
      entry: [
        t(tr.side === "long" ? "bt.res.long" : "bt.res.short"),
        rr === undefined ? undefined : t("bt.res.boxRr", { rr: rr.toFixed(2) }),
        `${tr.r >= 0 ? "+" : ""}${tr.r.toFixed(2)}R`,
        money(tr.pnl, true),
      ]
        .filter(Boolean)
        .join(" · "),
    };
  }, []);
  const [tab, setTab] = useState<ResultTab>("overview");
  const [railFolded, foldRail] = useFold("resultsSetup");
  const [sideFolded, foldSide] = useFold("resultsSide");

  return (
    <div
      className="lab-results"
      style={{
        gridTemplateColumns: `${railFolded ? "40px" : "272px"} minmax(0, 1fr) ${sideFolded ? "40px" : "320px"}`,
      }}
    >
      {railFolded ? (
        <Rail label={t("bt.res.setup")} side="left" onOpen={() => foldRail(false)} />
      ) : (
        <SetupRail
          strategy={strategy}
          base={base}
          run={run}
          ranAt={ranAt}
          actions={actions}
          onFold={() => foldRail(true)}
        />
      )}

      <div className="lab-col lab-main">
        <SummaryBar
          s={s}
          b={b}
          capital={strategy.capital}
          title={`${t("bt.v.afterCosts", { name: strategy.name })} · ${day(range.since)} – ${day(range.until)}`}
        />

        <section className={`lab-panel lab-res-panel on-${tab}`}>
          <div className="lab-res-tabs" role="tablist">
            {RESULT_TABS.map((k) => (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={tab === k}
                className={tab === k ? "on" : undefined}
                onClick={() => setTab(k)}
              >
                {t(`bt.res.tab.${k}`)}
                {k === "log" && <span className="lab-count">{run.trades.length}</span>}
              </button>
            ))}
          </div>

          {tab === "overview" && (
            <>
              <div className="lab-ph">
                <h2 className="lab-chart-name">{name}</h2>
                <span className="lab-dim">{strategy.interval}</span>
                <span className="lab-legend">
                  {lines.map((l) => (
                    <span key={l.label} className={`lab-line-key ${l.tone}`}>
                      <i />
                      {l.label}
                    </span>
                  ))}
                  <span className="lab-key box reward">{t("bt.res.keyTarget")}</span>
                  <span className="lab-key box risk">{t("bt.res.keyStop")}</span>
                </span>
                <span className="lab-ph-r">
                  {onScreen && <span className="lab-dim">{onScreen}</span>}
                  <span className="lab-seg lab-trade-nav">
                    <button
                      type="button"
                      disabled={!focus || focus <= 1}
                      onClick={() => setFocus((f) => Math.max(1, (f ?? 2) - 1))}
                    >
                      ‹ {t("bt.chart.prev")}
                    </button>
                    <button
                      type="button"
                      disabled={!run.trades.length || (focus ?? 0) >= run.trades.length}
                      onClick={() => setFocus((f) => Math.min(run.trades.length, (f ?? 0) + 1))}
                    >
                      {t("bt.chart.next")} ›
                    </button>
                    <button
                      type="button"
                      className={focus === undefined ? "on" : undefined}
                      onClick={() => setFocus(undefined)}
                    >
                      {t("bt.chart.all")}
                    </button>
                  </span>
                </span>
              </div>
              <BacktestChart
                bars={bars}
                lines={lines}
                trades={trades}
                holdOutFrom={holdOut}
                holdOutLabel={t("bt.chart.heldOutFrom")}
                focus={focus}
                focusLabel={
                  focused
                    ? t("bt.chart.focus", { n: focused.n, pnl: money(focused.pnl, true) })
                    : undefined
                }
                stopLabel={stopLabel}
                onPickTrade={setFocus}
                boxText={boxText}
                view={view}
                onRange={(from, to) => setShown({ from, to })}
                watermark={name}
              />
              <div className="lab-strip">
                <div className="lab-strip-head">
                  <span className="lab-label">{t("bt.strip.title")}</span>
                  <Help title={t("bt.strip.title")} text={t("bt.help.strip")} />
                  <span className="lab-strip-key run">
                    <i />
                    {t("bt.strip.run")}
                  </span>
                  <span className="lab-strip-key hold">
                    <i />
                    {t("bt.strip.hold")}
                  </span>
                  <span className="lab-strip-key dd">
                    <i />
                    {t("bt.strip.dd")}
                  </span>
                  <span className="lab-dim lab-strip-hint">{t("bt.strip.hint")}</span>
                </div>
                <EquityStrip
                  equity={run.equity}
                  buyHold={run.buyHold}
                  holdOutFrom={holdOut}
                  holdOutLabel={
                    holdOut !== undefined
                      ? t("bt.builder.heldOutDays", { n: strategy.holdOutDays })
                      : undefined
                  }
                  window={shown_}
                  onWindow={(from, to) => setView({ from, to })}
                  money={(v) => compactMoney(v)}
                  label={t("bt.strip.label")}
                />
              </div>
            </>
          )}

          {tab === "analytics" && <AnalyticsTab run={run} b={b} s={s} />}

          {tab === "log" && (
            <TradeLogTab
              trades={run.trades}
              b={b}
              market={name}
              focus={focus}
              onPick={(n) => {
                setFocus(n);
                setTab("overview");
              }}
              onExport={() => exportCsv(`${strategy.name}-${name}`, run.trades)}
            />
          )}
        </section>
      </div>

      {sideFolded ? (
        <Rail label={t("bt.res.checks")} side="right" onOpen={() => foldSide(false)} />
      ) : (
        <aside className="lab-panel lab-side-card lab-fill">
          <div className="lab-fill-in">
            <div className="lab-side-top">
              <span className="lab-label">{t("bt.res.checks")}</span>
              <Help title={t("bt.res.checks")} text={t("bt.help.checks")} />
              <button
                type="button"
                className="gx-fold"
                title={t("bt.g.fold", { panel: t("bt.res.checks") })}
                aria-label={t("bt.g.fold", { panel: t("bt.res.checks") })}
                onClick={() => foldSide(true)}
              >
                <LuPanelRightClose size={15} aria-hidden />
              </button>
            </div>
            <Checks s={s} holdOutDays={strategy.holdOutDays} intrabar={run.intrabar} />
            <MoneyBars s={s} />
            <Runs actions={actions} current={base.id} />
          </div>
        </aside>
      )}
    </div>
  );
}

const RESULT_TABS = ["overview", "analytics", "log"] as const;
type ResultTab = (typeof RESULT_TABS)[number];

const shortDay = (ms: number) =>
  new Date(ms).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/** $15k, $9.8k, $1.2M: the strip's axis. */
function compactMoney(v: number) {
  const a = Math.abs(v);
  const sign = v < 0 ? "−" : "";
  if (a >= 1e6) return `${sign}$${(a / 1e6).toFixed(a >= 1e7 ? 0 : 1)}M`;
  if (a >= 1e3) return `${sign}$${(a / 1e3).toFixed(a >= 1e4 ? 0 : 1)}k`;
  return `${sign}$${a.toFixed(0)}`;
}

/** A trade's worst and best while open, red below zero and green above, a tick where it closed. */
export function Checks({
  s,
  holdOutDays,
  intrabar,
}: {
  s: RunStats;
  holdOutDays: number;
  /** How candles that reached both the stop and the target were settled. */
  intrabar?: Intrabar;
}) {
  const list = checks(s, holdOutDays, intrabar);
  return (
    <section className="lab-panel">
      <div className="lab-ph">
        <h2>{t("bt.check.title")}</h2>
        <Help title={t("bt.check.title")} text={t("bt.help.checks")} />
        <span className="lab-ph-r lab-dim">{t("bt.check.count", { n: list.length })}</span>
      </div>
      <div className="lab-checks">
        {list.map((c) => (
          <div key={c.title} className="lab-check">
            <span className={`lab-ic ${c.kind}`}>{ICON[c.kind]}</span>
            <div>
              <b>{c.title}</b>
              <p>{c.body}</p>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

export function MoneyBars({ s }: { s: RunStats }) {
  const rows = [
    { key: "moves", label: t("bt.money.moves"), v: s.gross, kind: s.gross >= 0 ? "up" : "dn" },
    { key: "fees", label: t("bt.money.fees"), v: -s.fees, kind: "cost" },
    { key: "funding", label: t("bt.money.funding"), v: -s.funding, kind: "cost" },
    { key: "slippage", label: t("bt.money.slippage"), v: -s.slippage, kind: "cost" },
    { key: "kept", label: t("bt.money.kept"), v: s.net, kind: "kept" },
  ];
  const most = Math.max(1, ...rows.map((r) => Math.abs(r.v)));
  return (
    <section className="lab-panel">
      <div className="lab-ph">
        <h2>{t("bt.money.title")}</h2>
        <Help title={t("bt.money.title")} text={t("bt.help.money")} />
      </div>
      <div className="lab-money">
        {rows.map((r) => (
          <div key={r.key} className={`lab-money-row ${r.kind}`}>
            <span>{r.label}</span>
            <span className="lab-money-track">
              <i style={{ width: `${Math.max(1.5, (Math.abs(r.v) / most) * 100)}%` }} />
            </span>
            <b className={r.kind === "cost" ? "lab-mut" : tone(r.v)}>{money(r.v, true)}</b>
          </div>
        ))}
      </div>
    </section>
  );
}

export function Runs({ actions, current }: { actions: ResultsActions; current: string }) {
  const list = actions.library
    .filter((x) => x.last)
    .sort((a, b) => (b.last?.at ?? 0) - (a.last?.at ?? 0));
  const week = list.filter((x) => (x.last?.at ?? 0) > Date.now() - 7 * DAY).length;
  return (
    <section className="lab-panel lab-runs">
      <div className="lab-ph">
        <h2>{t("bt.runs.title")}</h2>
        <Help title={t("bt.runs.title")} text={t("bt.help.runs")} />
        <span className="lab-ph-r lab-dim">{t("bt.runs.week", { n: week })}</span>
      </div>
      {list.length === 0 ? (
        <p className="lab-dim lab-pad">{t("bt.runs.none")}</p>
      ) : (
        <div className="lab-runs-list">
          {list.map((x) => (
            <RunRow key={x.id} s={x} on={x.id === current} onOpen={() => actions.onOpen(x.id)} />
          ))}
        </div>
      )}
    </section>
  );
}

function RunRow({ s, on, onOpen }: { s: LabStrategy; on: boolean; onOpen: () => void }) {
  const markets = useVenueMarkets(s.venue);
  const last = s.last;
  if (!last) return null;
  return (
    <button type="button" className={`lab-run${on ? " on" : ""}`} onClick={onOpen}>
      <span className="lab-run-v">v{s.version}</span>
      <span className="lab-run-name">
        <b>{s.name}</b>
        <span className="lab-dim">
          {t("bt.runs.meta", {
            market: marketName(markets, s.market),
            interval: s.interval,
            n: last.trades,
          })}
        </span>
      </span>
      <span className="lab-run-fig">
        <b className={tone(last.ret)}>{pct(last.ret)}</b>
        <span className="lab-dim">{t("bt.runs.dd", { dd: pct(last.maxDrawdown) })}</span>
      </span>
    </button>
  );
}

/** The run's setup down the left: market, candles, period, strategy, costs, and Run. */
export function SetupRail({
  strategy,
  base,
  run,
  ranAt,
  actions,
  onFold,
}: {
  strategy: LabStrategy;
  base: LabStrategy;
  run: RunResult;
  ranAt: number;
  actions: ResultsActions;
  /** Minimizes the rail to a strip at the page's edge. */
  onFold?: () => void;
}) {
  const markets = useVenueMarkets(strategy.venue);
  // The strategy in words is long for a graph: folded to its name unless opened.
  const [said, setSaid] = useState(false);
  const many = allMarkets(base).length;
  const range = periodRange(base, ranAt);
  const days = Math.max(1, Math.round((range.until - range.since) / DAY));
  const fees = VENUE_FEES[strategy.venue];
  const tpl = base.strategy.template;
  return (
    <aside className="lab-rail lab-panel lab-fill">
      <div className="lab-fill-in">
        <div className="lab-rail-sec">
          <div className="lab-rail-h">
            <span className="lab-label">{t("bt.rail.market")}</span>
            <span className="lab-dim">{VENUES[strategy.venue].label}</span>
            {onFold && (
              <button
                type="button"
                className="gx-fold"
                title={t("bt.g.fold", { panel: t("bt.res.setup") })}
                aria-label={t("bt.g.fold", { panel: t("bt.res.setup") })}
                onClick={onFold}
              >
                <LuPanelLeftClose size={15} aria-hidden />
              </button>
            )}
          </div>
          {many > 1 ? (
            <div className="lab-input lab-rail-market">
              <TokenIcon market={markets?.find((m) => m.id === strategy.market)} size={22} />
              <span>
                <b>{marketName(markets, strategy.market)}</b>
                <span className="lab-dim">{t("bt.rail.moreMarkets", { n: many - 1 })}</span>
              </span>
            </div>
          ) : (
            <MarketPicker
              venue={strategy.venue}
              value={base.market}
              list={markets}
              onChange={(market) => market !== base.market && actions.onEdit({ market })}
            />
          )}
          <span className="lab-dim">
            {t("bt.rail.candles", {
              n: run.bars.length.toLocaleString("en-US"),
              venue: VENUES[strategy.venue].label,
            })}
          </span>
          <Seg<LabInterval>
            label={t("bt.builder.timeframe")}
            value={base.interval}
            onChange={(interval) => interval !== base.interval && actions.onEdit({ interval })}
            options={LAB_INTERVALS.map((v) => ({ value: v, label: v }))}
          />
        </div>

        <div className="lab-rail-sec">
          <div className="lab-rail-h">
            <span className="lab-label">{t("bt.rail.period")}</span>
            <span className="lab-dim">
              {day(range.since)} – {day(range.until)}
            </span>
          </div>
          <fieldset className="lab-seg" aria-label={t("bt.rail.period")}>
            {PERIODS.map((p) => (
              <button
                key={p}
                type="button"
                aria-pressed={base.period === p}
                className={base.period === p ? "on" : undefined}
                onClick={() =>
                  p === "custom"
                    ? actions.onBuild()
                    : p !== base.period && actions.onEdit({ period: p })
                }
              >
                {t(`bt.periodShort.${p}`)}
              </button>
            ))}
          </fieldset>
          <SplitBar
            days={days}
            holdOut={base.holdOutDays}
            onChange={(holdOutDays) =>
              holdOutDays !== base.holdOutDays && actions.onEdit({ holdOutDays })
            }
          />
        </div>

        <div className="lab-rail-sec">
          <div className="lab-rail-h">
            <span className="lab-label">{t("bt.rail.strategy")}</span>
            <button type="button" className="lab-link" onClick={actions.onLibrary}>
              {t("bt.rail.library")} <LuChevronDown size={11} aria-hidden />
            </button>
          </div>
          <button
            type="button"
            className="lab-rail-strat"
            aria-expanded={said}
            onClick={() => setSaid((x) => !x)}
          >
            <b>{base.name}</b>
            <span className="lab-dim">
              {tpl === "graph"
                ? t("bt.g.brief", { n: base.strategy.nodes.length, w: base.strategy.edges.length })
                : t("bt.res.oldBuilder")}
            </span>
            <LuChevronDown size={13} className={said ? "open" : undefined} aria-hidden />
          </button>
          {said && (
            <div className="lab-rail-sentence lab-sentence">
              <Sentence config={base.strategy} />
            </div>
          )}
          <button
            type="button"
            className="lab-link lab-rail-edit"
            onClick={() => actions.onBuild()}
          >
            {t("bt.res.editStrategy")}
          </button>
        </div>

        <div className="lab-rail-sec">
          <span className="lab-label">{t("bt.builder.costs")}</span>
          <div className="lab-kv lab-rail-kv">
            <span>{t("bt.builder.capital")}</span>
            <b>{money(base.capital)}</b>
            <span>{t("bt.builder.fees", { venue: VENUES[strategy.venue].label })}</span>
            <b>
              {(fees[0] * 100).toFixed(3).replace(/0$/, "")}% /{" "}
              {(fees[1] * 100).toFixed(3).replace(/0$/, "")}%
            </b>
            <span>{t("bt.builder.slippage")}</span>
            <b>{base.slippageBps} bps</b>
            <span title={t("bt.rail.impactTip", { k: IMPACT_BPS })}>{t("bt.rail.impact")}</span>
            <b>
              <Switch
                on={Boolean(base.impact)}
                label={t("bt.rail.impact")}
                onChange={(on) => actions.onEdit({ impact: on || undefined })}
              />
            </b>
            <span>{t("bt.rail.funding")}</span>
            <b className="lab-rail-on" title={t("bt.rail.fundingOn")}>
              <i aria-hidden />
              <span className="sr-only">{t("bt.rail.fundingOn")}</span>
            </b>
          </div>
        </div>

        <div className="lab-rail-foot">
          <button
            type="button"
            className="lab-btn primary lab-rail-run"
            disabled={!actions.canRun || actions.running}
            onClick={actions.onRun}
          >
            <LuPlay size={12} aria-hidden />
            {actions.running ? t("bt.running") : t("bt.runBacktest")}
            <kbd>⌘↵</kbd>
          </button>
          <span className="lab-dim">{t("bt.rail.note", { name: base.name, v: base.version })}</span>
        </div>
      </div>
    </aside>
  );
}

/** The period split into the days tuned on and the days held out; its handle drags the split. */
function SplitBar({
  days,
  holdOut,
  onChange,
}: {
  days: number;
  holdOut: number;
  onChange: (holdOutDays: number) => void;
}) {
  const [live, setLive] = useState<number>();
  const value = live ?? holdOut;
  const barRef = useRef<HTMLDivElement>(null);
  const max = Math.max(0, days - 1);
  const at = (clientX: number) => {
    const r = barRef.current?.getBoundingClientRect();
    if (!r || r.width === 0) return value;
    const frac = Math.max(0, Math.min(1, (clientX - r.left) / r.width));
    return Math.max(0, Math.min(max, Math.round(days * (1 - frac))));
  };
  const onDown = (e: PointerEvent) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    setLive(at(e.clientX));
  };
  const onMove = (e: PointerEvent) => {
    if (live !== undefined) setLive(at(e.clientX));
  };
  const onUp = () => {
    if (live !== undefined) onChange(live);
    setLive(undefined);
  };
  const onKey = (e: KeyboardEvent) => {
    const by = e.key === "ArrowLeft" ? 1 : e.key === "ArrowRight" ? -1 : 0;
    if (!by) return;
    e.preventDefault();
    setLive(Math.max(0, Math.min(max, value + by * (e.shiftKey ? 10 : 1))));
  };
  const tune = days - value;
  return (
    <div className="lab-rail-split">
      <div
        ref={barRef}
        className="lab-rail-splitbar"
        role="slider"
        tabIndex={0}
        aria-label={t("bt.rail.split")}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={value}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={() => setLive(undefined)}
        onKeyDown={onKey}
        onKeyUp={(e) => (e.key === "ArrowLeft" || e.key === "ArrowRight") && onUp()}
        onBlur={onUp}
      >
        <span className="tune" style={{ width: `${(tune / days) * 100}%` }} />
        <span className="out" style={{ width: `${(value / days) * 100}%` }} />
        <i style={{ left: `${(tune / days) * 100}%` }} />
      </div>
      <div className="lab-rail-splitkey">
        <span className="tune">{t("bt.rail.tune", { n: tune })}</span>
        <span className="out">{t("bt.rail.heldOut", { n: value })}</span>
      </div>
    </div>
  );
}
