import type {
  AllBotsLimits,
  BotIntent,
  BotStatus,
  BotView,
  Market,
  StrategyConfig,
} from "@pewterdesk/core";
import { type MessageKey, t } from "@pewterdesk/ui";
import { useEffect, useState } from "react";
import {
  LuBot,
  LuCheck,
  LuFlaskConical,
  LuPause,
  LuPlay,
  LuRadio,
  LuSquare,
  LuTrash2,
  LuTriangleAlert,
} from "react-icons/lu";
import { isDemoAccount } from "../../lib/account";
import { botEngine, botReason, engineHere, useEngineBots } from "../../lib/botEngine";
import { PAPER_DAYS, paperRun } from "../../lib/bots";
import { VENUES } from "../../lib/venues";
import { ConfirmDialog } from "../plan/parts";
import { BotPage } from "./BotPage";
import { Help, marketName, money, Seg, tone, useVenueMarkets } from "./parts";

const DAY = 86_400_000;
const FILTERS = ["all", "paper", "live"] as const;
type Filter = (typeof FILTERS)[number];

const KIND: Record<StrategyConfig["template"], MessageKey> = {
  grid: "bots.kind.grid",
  dca: "bots.kind.dca",
  ema: "bots.kind.trend",
  custom: "bots.kind.custom",
  graph: "bots.kind.graph",
};

const paperOf = (view: BotView, now: number) => paperRun(view, now);

const live = (s: BotStatus) => s === "running";

type Ask =
  | { kind: "goLive"; view: BotView }
  | { kind: "flatten"; view: BotView }
  | { kind: "delete"; view: BotView };

/**
 * The Bots tab of Backtest & Bots: the engine's bots, each made from a
 * backtested strategy (Create bot, on its results). A bot paper trades for
 * `PAPER_DAYS`, then may go live, where every order goes through the trading
 * gate. Without the app's Rust side there's no engine, and the tab says so.
 */
export function BotsView({
  account,
  strategyOf,
  onOpenStrategy,
  onLibrary,
}: {
  markets: readonly Market[];
  /** The account on the venue on screen: the one a bot goes live on. */
  account?: string;
  /** The strategy a bot was made from, if it's still in the library. */
  strategyOf: (botId: string) => string | undefined;
  onOpenStrategy: (strategyId: string) => void;
  onLibrary: () => void;
}) {
  const engine = engineHere();
  const { bots, error, refresh } = useEngineBots();
  const [failed, setFailed] = useState<string>();
  const [busy, setBusy] = useState<string>();
  const [filter, setFilter] = useState<Filter>("all");
  const [ask, setAsk] = useState<Ask>();
  // The bot whose page is open.
  const [openId, setOpenId] = useState<string>();
  // Days tick over while the tab is open.
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);

  const act = async (id: string, task: () => Promise<unknown>) => {
    setFailed(undefined);
    setBusy(id);
    try {
      await task();
      refresh();
    } catch (e) {
      setFailed(e instanceof Error ? e.message : t("error.failed"));
    } finally {
      setBusy(undefined);
    }
  };

  if (!engine) {
    return (
      <div className="lab-panel lab-empty">
        <LuBot size={22} aria-hidden />
        <p>{t("bt.bots.noEngine")}</p>
      </div>
    );
  }

  const opened = openId ? bots.find((b) => b.id === openId) : undefined;
  if (opened) return <BotPage view={opened} onBack={() => setOpenId(undefined)} />;

  const shown = bots.filter((b) => filter === "all" || b.mode === filter);
  const running = bots.filter((b) => live(b.status)).length;
  const paper = bots.filter((b) => b.mode === "paper");
  const ready = paper.filter((b) => paperOf(b, now).ready).length;
  const liveBots = bots.filter((b) => b.mode === "live");
  const todayPaper = paper.reduce((a, b) => a + b.pnlToday, 0);
  const todayLive = liveBots.reduce((a, b) => a + b.pnlToday, 0);

  return (
    <div className="lab-bots">
      <div className="lab-bots-top">
        <section className="lab-panel lab-bots-head">
          <span className="lab-label">
            {t("bt.bots.title")}{" "}
            <Help title={t("bt.bots.title")} text={t("bt.bots.help", { days: PAPER_DAYS })} />
          </span>
          <h3>{t("bt.bots.lead")}</h3>
          <Path />
        </section>
        <Tile
          label={t("bt.bots.tRunning")}
          value={`${running}`}
          hint={t("bt.bots.tOf", { n: bots.length })}
        />
        <Tile
          label={t("bt.bots.tPaper")}
          value={`${paper.length}`}
          hint={ready ? t("bt.bots.tReady", { n: ready }) : t("bt.bots.tNoneReady")}
        />
        <Tile
          label={t("bt.bots.tLive")}
          value={`${liveBots.length}`}
          hint={t("bt.bots.tLiveHint")}
        />
        <Tile
          label={t("bt.bots.tToday")}
          value={money(liveBots.length ? todayLive : todayPaper, true, 2)}
          tone={tone(liveBots.length ? todayLive : todayPaper)}
          hint={liveBots.length ? t("bt.bots.tTodayLive") : t("bt.bots.tTodayPaper")}
        />
      </div>

      <div className="lab-bots-bar">
        <Seg<Filter>
          label={t("bots.filter")}
          value={filter}
          onChange={setFilter}
          options={FILTERS.map((f) => ({
            value: f,
            label: `${t(`bots.filter.${f}`)} ${f === "all" ? bots.length : bots.filter((b) => b.mode === f).length}`,
          }))}
        />
        <span className="lab-grow" />
        <span className="lab-dim">{t("bt.bots.fromBacktest")}</span>
        <button type="button" className="lab-btn" onClick={onLibrary}>
          <LuFlaskConical size={12} aria-hidden />
          {t("bt.toLibrary")}
        </button>
      </div>

      {bots.length > 0 && <AllBotsLimitsCard bots={bots} />}

      {(failed ?? error) && (
        <div className="lab-stale" role="alert">
          <LuTriangleAlert size={13} aria-hidden />
          {failed ?? error}
        </div>
      )}

      {bots.length === 0 ? (
        <Empty onLibrary={onLibrary} />
      ) : shown.length === 0 ? (
        <div className="lab-panel lab-empty">
          <p>{t("bots.none")}</p>
        </div>
      ) : (
        <div className="lab-bot-grid">
          {shown.map((view) => {
            const from = strategyOf(view.id);
            const p = paperOf(view, now);
            return (
              <BotPanel
                key={view.id}
                view={view}
                now={now}
                busy={busy === view.id}
                onStart={() =>
                  void act(view.id, () =>
                    view.status === "paused" ? botEngine.resume(view.id) : botEngine.start(view.id),
                  )
                }
                onPause={() => void act(view.id, () => botEngine.pause(view.id))}
                onStop={() => void act(view.id, () => botEngine.stop(view.id, false))}
                onFlatten={() => setAsk({ kind: "flatten", view })}
                onDelete={() => setAsk({ kind: "delete", view })}
                onGoLive={p.ready ? () => setAsk({ kind: "goLive", view }) : undefined}
                onStrategy={from ? () => onOpenStrategy(from) : undefined}
                onOpen={() => setOpenId(view.id)}
              />
            );
          })}
        </div>
      )}
      <p className="lab-dim lab-bots-foot">{t("bots.gateNote")}</p>

      {ask && (
        <ConfirmDialog
          title={
            ask.kind === "goLive"
              ? t("bt.bots.liveTitle", { name: nameOf(ask.view) })
              : ask.kind === "flatten"
                ? t("bt.bots.flattenTitle", { name: nameOf(ask.view) })
                : t("bt.bots.deleteTitle", { name: nameOf(ask.view) })
          }
          body={
            ask.kind === "goLive"
              ? t("bt.bots.liveBody", {
                  account: ask.view.spec.account || account || t("bt.bots.noAccount"),
                  venue: VENUES[ask.view.spec.venue]?.label ?? ask.view.spec.venue,
                })
              : ask.kind === "flatten"
                ? t("bt.bots.flattenBody")
                : t("bt.bots.deleteBody")
          }
          action={
            ask.kind === "goLive"
              ? t("bots.action.goLive")
              : ask.kind === "flatten"
                ? t("bots.action.flatten")
                : t("bt.bots.delete")
          }
          danger={ask.kind !== "goLive"}
          onClose={() => setAsk(undefined)}
          onConfirm={() => {
            const id = ask.view.id;
            if (ask.kind === "goLive") void act(id, () => botEngine.goLive(id));
            else if (ask.kind === "flatten") void act(id, () => botEngine.stop(id, true));
            else void act(id, () => botEngine.remove(id));
          }}
        />
      )}
    </div>
  );
}

const nameOf = (view: BotView) => view.spec.name || t(KIND[view.spec.strategy.template]);

function Tile({
  label,
  value,
  hint,
  tone: tn,
}: {
  label: string;
  value: string;
  hint: string;
  tone?: string;
}) {
  return (
    <section className="lab-panel lab-rob-tile">
      <span className="lab-label">{label}</span>
      <b className={tn}>{value}</b>
      <small className="lab-dim">{hint}</small>
    </section>
  );
}

/** Backtest, then a week on paper, then live: the way every bot goes. */
function Path() {
  return (
    <ol className="lab-bot-path">
      <li>
        <i>1</i>
        {t("bots.stage.backtest")}
      </li>
      <li>
        <i>2</i>
        {t("bt.bots.pathPaper", { days: PAPER_DAYS })}
      </li>
      <li>
        <i>3</i>
        {t("bots.stage.live")}
      </li>
    </ol>
  );
}

function Empty({ onLibrary }: { onLibrary: () => void }) {
  return (
    <div className="lab-panel lab-bots-empty">
      <LuBot size={24} aria-hidden />
      <b>{t("bt.bots.emptyTitle")}</b>
      <p>{t("bt.bots.none")}</p>
      <ol>
        <li>
          <i>1</i>
          <span>
            <b>{t("bots.stage.backtest")}</b>
            {t("bt.bots.step1")}
          </span>
        </li>
        <li>
          <i>2</i>
          <span>
            <b>{t("bots.stage.paper")}</b>
            {t("bt.bots.step2", { days: PAPER_DAYS })}
          </span>
        </li>
        <li>
          <i>3</i>
          <span>
            <b>{t("bots.stage.live")}</b>
            {t("bt.bots.step3")}
          </span>
        </li>
      </ol>
      <button type="button" className="lab-btn primary" onClick={onLibrary}>
        <LuFlaskConical size={12} aria-hidden />
        {t("bt.toLibrary")}
      </button>
    </div>
  );
}

const STATUS: Record<BotStatus, MessageKey> = {
  running: "bots.state.running",
  paused: "bots.state.paused",
  stopped: "bots.state.stopped",
  limit: "bots.state.limit",
  failed: "bt.bots.failed",
};

const clock = (ms: number) =>
  new Date(ms).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "UTC",
  });

/** What the bot last asked for, in a few words. */
function askedText(intent: BotIntent, base: string): string {
  switch (intent.kind) {
    case "market":
      return t("bt.bots.askMarket", { side: t(`bt.bots.${intent.side}`), size: intent.size, base });
    case "limit":
      return t("bt.bots.askLimit", {
        side: t(`bt.bots.${intent.side}`),
        size: intent.size,
        base,
        price: intent.price,
      });
    case "cancel":
      return t("bt.bots.askCancel");
    case "exits":
      return t("bt.bots.askExits");
    case "close":
      return t("bt.bots.askClose");
    default:
      return t("bt.bots.askHalt");
  }
}

/** One bot: its state, its way to live, how it's doing, what it last did, and its controls. */
function BotPanel({
  view,
  now,
  busy,
  onStart,
  onPause,
  onStop,
  onFlatten,
  onDelete,
  onGoLive,
  onStrategy,
  onOpen,
}: {
  view: BotView;
  now: number;
  busy: boolean;
  onStart: () => void;
  onPause: () => void;
  onStop: () => void;
  onFlatten: () => void;
  onDelete: () => void;
  onGoLive?: () => void;
  onStrategy?: () => void;
  /** Opens its page. */
  onOpen: () => void;
}) {
  const markets = useVenueMarkets(view.spec.venue);
  const market = markets?.find((m) => m.id === view.spec.market);
  const base = market?.base ?? view.spec.market;
  const p = paperOf(view, now);
  const isLive = view.mode === "live";
  const running = view.status === "running";
  const paused = view.status === "paused";
  const since = isLive ? view.liveSince : view.paperSince;
  const days = since ? Math.max(0, Math.floor((now - since) / DAY)) : 0;
  const capital = view.spec.paperCapital;
  const limits = view.spec.limits;
  return (
    <article className="lab-panel lab-bot" data-status={view.status} data-mode={view.mode}>
      <header className="lab-bot-head">
        <span className="lab-bot-status" data-status={view.status}>
          {running ? (
            <i className="lab-bot-dot" />
          ) : paused ? (
            <LuPause size={11} aria-hidden />
          ) : view.status === "stopped" ? (
            <LuSquare size={10} aria-hidden />
          ) : (
            <LuTriangleAlert size={12} aria-hidden />
          )}
          {t(STATUS[view.status])}
        </span>
        <button type="button" className="lab-bot-title" onClick={onOpen} title={t("bt.bot.open")}>
          <b>{nameOf(view)}</b>
          <span className="lab-dim">
            {marketName(markets, view.spec.market)} · {VENUES[view.spec.venue]?.label} ·{" "}
            {view.spec.interval}
          </span>
        </button>
        <span className={`lab-bot-mode ${view.mode}`}>
          {isLive && <LuRadio size={11} aria-hidden />}
          {t(`bots.mode.${view.mode}`)}
        </span>
      </header>

      <div className="lab-bot-steps">
        <span className="done">
          <LuCheck size={11} aria-hidden />
          {t("bots.stage.backtest")}
        </span>
        <span className={`lab-bot-paper${isLive ? " done" : ""}`}>
          {isLive ? (
            <>
              <LuCheck size={11} aria-hidden />
              {t("bots.stage.paper")}
            </>
          ) : (
            <>
              <em>
                {p.ready
                  ? t("bt.bots.paperDone", { days: PAPER_DAYS })
                  : view.paperSince === undefined
                    ? t("bt.bots.paperNotYet")
                    : t("bots.mode.paperDay", { day: p.day, days: PAPER_DAYS })}
              </em>
              <span className="lab-bot-bar">
                <i style={{ width: `${p.share * 100}%` }} />
              </span>
            </>
          )}
        </span>
        <span className={isLive ? "on" : p.ready ? "next" : undefined}>
          {isLive ? <LuRadio size={11} aria-hidden /> : null}
          {isLive
            ? t("bt.bots.liveSince", { days })
            : p.ready
              ? t("bt.bots.readyLive")
              : t("bt.bots.liveIn", { n: p.left })}
        </span>
      </div>

      <dl className="lab-bot-figs">
        <div>
          <dt>{t("bots.card.pnlToday")}</dt>
          <dd className={tone(view.pnlToday)}>{money(view.pnlToday, true, 2)}</dd>
        </div>
        <div>
          <dt>{t("bt.bots.sinceStart", { days })}</dt>
          <dd className={tone(view.pnlTotal)}>{money(view.pnlTotal, true, 2)}</dd>
          {!isLive && capital > 0 && (
            <small className="lab-dim">
              {t("bt.bots.ofCapital", {
                pct: `${view.pnlTotal >= 0 ? "+" : "−"}${Math.abs((view.pnlTotal / capital) * 100).toFixed(2)}%`,
                capital: money(capital),
              })}
            </small>
          )}
        </div>
        <div>
          <dt>{isLive ? t("bots.card.position") : t("bots.card.positionSimulated")}</dt>
          <dd className={view.position > 0 ? "up" : view.position < 0 ? "dn" : undefined}>
            {view.position === 0
              ? t("bots.card.flat")
              : `${view.position > 0 ? t("bt.bots.long") : t("bt.bots.short")} ${Math.abs(view.position)} ${base}`}
          </dd>
          {view.position !== 0 && (
            <small className="lab-dim">{t("bt.bots.at", { price: view.entry })}</small>
          )}
        </div>
        <div>
          <dt>{t("bt.bots.trades")}</dt>
          <dd>{view.trades}</dd>
          <small className="lab-dim">{t("bt.bots.candles", { n: view.candles })}</small>
        </div>
      </dl>

      <div className="lab-bot-meta">
        {view.reason ? (
          <span className="lab-bot-why">
            <LuTriangleAlert size={12} aria-hidden />
            {t("bt.bots.stoppedBy", { why: botReason(view.reason) })}
          </span>
        ) : view.last ? (
          <span>
            <time className="lab-dim">{clock(view.last.time)}</time>{" "}
            {askedText(view.last.intent, base)}
          </span>
        ) : (
          <span className="lab-dim">
            {running
              ? t("bt.bots.waiting", { interval: view.spec.interval })
              : t("bt.bots.nothingYet")}
          </span>
        )}
        <span className="lab-bot-limits">
          {limits.dailyLoss !== undefined && (
            <em>{t("bt.bots.limDaily", { v: money(limits.dailyLoss) })}</em>
          )}
          {limits.maxPosition !== undefined && (
            <em>{t("bt.bots.limPos", { v: money(limits.maxPosition) })}</em>
          )}
          {limits.hours && (
            <em>
              {t("bt.bots.limHours", {
                from: String(limits.hours[0]).padStart(2, "0"),
                to: String(limits.hours[1]).padStart(2, "0"),
              })}
            </em>
          )}
          <em>{t("bt.bots.limOrders", { n: limits.ordersPerMinute })}</em>
          {limits.driftGuard && <em>{t("bt.bots.driftChip")}</em>}
          {view.spec.account && isDemo(view) && <em className="lab-info">{t("bt.bots.demo")}</em>}
        </span>
      </div>

      <footer className="lab-bot-acts">
        {running ? (
          <button type="button" className="lab-btn" disabled={busy} onClick={onPause}>
            <LuPause size={12} aria-hidden />
            {t("bots.action.pause")}
          </button>
        ) : (
          <button type="button" className="lab-btn primary" disabled={busy} onClick={onStart}>
            <LuPlay size={12} aria-hidden />
            {paused ? t("bt.bots.resume") : t("bots.action.start")}
          </button>
        )}
        {(running || paused) && (
          <button type="button" className="lab-btn" disabled={busy} onClick={onStop}>
            <LuSquare size={11} aria-hidden />
            {t("bots.action.stop")}
          </button>
        )}
        {(running || paused) && view.position !== 0 && (
          <button type="button" className="lab-btn" disabled={busy} onClick={onFlatten}>
            {t("bots.action.flatten")}
          </button>
        )}
        {!running && !paused && (
          <button type="button" className="lab-btn ghost" disabled={busy} onClick={onDelete}>
            <LuTrash2 size={12} aria-hidden />
            {t("bt.bots.delete")}
          </button>
        )}
        <span className="lab-grow" />
        <button type="button" className="lab-btn ghost" onClick={onOpen}>
          {t("bt.bot.open")}
        </button>
        {onStrategy && (
          <button type="button" className="lab-btn ghost" onClick={onStrategy}>
            {t("bt.bots.strategy")}
          </button>
        )}
        {!isLive && (
          <button
            type="button"
            className="lab-btn lab-bot-live"
            disabled={busy || !onGoLive}
            title={onGoLive ? undefined : t("bots.goLiveAfter", { days: p.left })}
            onClick={onGoLive}
          >
            <LuRadio size={12} aria-hidden />
            {t("bots.action.goLive")}
          </button>
        )}
      </footer>
    </article>
  );
}

const isDemo = (view: BotView) => isDemoAccount({ venue: view.spec.venue, id: view.spec.account });

/**
 * Limits across every bot: the day's loss and the exposure, for the paper
 * bots together and for the live ones together, against where they stand.
 * The engine keeps and enforces them; they only ever stop bots.
 */
function AllBotsLimitsCard({ bots }: { bots: readonly BotView[] }) {
  const [limits, setLimits] = useState<AllBotsLimits>();
  const [loss, setLoss] = useState("");
  const [exposure, setExposure] = useState("");
  const [note, setNote] = useState<string>();
  useEffect(() => {
    let live = true;
    botEngine.limits().then(
      (l) => {
        if (!live) return;
        setLimits(l);
        setLoss(l.dailyLoss === undefined ? "" : String(l.dailyLoss));
        setExposure(l.exposure === undefined ? "" : String(l.exposure));
      },
      () => live && setLimits({}),
    );
    return () => {
      live = false;
    };
  }, []);
  const num = (text: string) => {
    const v = Number(text.replace(/[$,\s]/g, ""));
    return text.trim() !== "" && Number.isFinite(v) && v > 0 ? v : undefined;
  };
  const running = bots.filter((b) => b.status === "running" || b.status === "paused");
  const group = (mode: BotView["mode"]) => running.filter((b) => b.mode === mode);
  const stand = (mode: BotView["mode"]) => {
    const g = group(mode);
    return {
      n: g.length,
      today: g.reduce((a, b) => a + b.pnlToday, 0),
      held: g.reduce((a, b) => a + Math.abs(b.position) * b.entry, 0),
    };
  };
  const live = stand("live");
  const paper = stand("paper");
  const next: AllBotsLimits = {
    ...(num(loss) !== undefined && { dailyLoss: num(loss) }),
    ...(num(exposure) !== undefined && { exposure: num(exposure) }),
  };
  const changed =
    limits !== undefined &&
    (next.dailyLoss !== limits.dailyLoss || next.exposure !== limits.exposure);
  const save = async () => {
    setNote(undefined);
    try {
      setLimits(await botEngine.setLimits(next));
      setNote(t("bt.bots.limitsSaved"));
    } catch (e) {
      setNote(e instanceof Error ? e.message : t("error.failed"));
    }
  };
  return (
    <section className="lab-panel lab-all-limits">
      <div className="lab-ph">
        <h2>{t("bt.bots.allLimits")}</h2>
        <Help title={t("bt.bots.allLimits")} text={t("bt.help.allLimits")} />
        <span className="lab-ph-r lab-dim">
          {t("bt.bots.standLive", {
            n: live.n,
            today: money(live.today, true, 2),
            held: money(live.held),
          })}
          {" · "}
          {t("bt.bots.standPaper", {
            n: paper.n,
            today: money(paper.today, true, 2),
            held: money(paper.held),
          })}
        </span>
      </div>
      <div className="lab-all-limits-row">
        <label className="lab-field">
          <span>{t("bt.bots.allLoss")}</span>
          <input
            inputMode="decimal"
            value={loss}
            placeholder={t("bt.bots.noneShort")}
            onChange={(e) => setLoss(e.target.value)}
          />
        </label>
        <label className="lab-field">
          <span>{t("bt.bots.allExposure")}</span>
          <input
            inputMode="decimal"
            value={exposure}
            placeholder={t("bt.bots.noneShort")}
            onChange={(e) => setExposure(e.target.value)}
          />
        </label>
        <button type="button" className="lab-btn" disabled={!changed} onClick={() => void save()}>
          {t("bt.bots.saveLimits")}
        </button>
        {note && <span className="lab-dim">{note}</span>}
      </div>
    </section>
  );
}
