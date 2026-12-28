import type { Position } from "@pewterdesk/core";
import { formatNumber, formatSigned, t, trendClass } from "@pewterdesk/ui";
import { type CSSProperties, type ReactNode, useState } from "react";
import type { IconType } from "react-icons";
import {
  LuCheck,
  LuClock,
  LuGauge,
  LuLock,
  LuRepeat,
  LuTrendingUp,
  LuTriangleAlert,
  LuX,
} from "react-icons/lu";
import { type Pause, pauseNow, type Room, roomLeft, roomTone, utcDay } from "../../lib/rulesRoom";
import {
  amounts,
  hasTarget,
  hoursNow,
  type RulesStatus,
  type RulesView,
  ruleChanges,
  type TradingRules,
} from "../../lib/tradingRules";
import { AllowLadder } from "./AllowLadder";
import { DayStrip } from "./DayStrip";
import { EquityCorridor } from "./EquityCorridor";
import { ChangeList, InfoTip } from "./explain";
import { clockTime, Meter, money, Sentence, span, utcClock } from "./parts";
import { PRESET_NAME } from "./presets";

const MINUTE_MS = 60_000;
/** Whole minutes from `now` until `at`, one at least. */
const minutesTo = (at: number, now: Date) =>
  Math.max(1, Math.ceil((at - now.getTime()) / MINUTE_MS));

/** The page's headline: how much may still be lost, or that it's stopped. */
function headline(rules: TradingRules, status: RulesStatus, room: Room, now: Date) {
  const usd = amounts(rules);
  if (status.lock) {
    const { until, reason } = status.lock;
    return {
      title: until ? (
        <Sentence
          of="rules.room.stoppedFor"
          slots={{ time: <strong data-over>{span(minutesTo(until, now))}</strong> }}
        />
      ) : (
        t("rules.room.stopped")
      ),
      body: t(reason === "dailyLoss" ? "rules.room.lockDay" : "rules.room.lockAccount", {
        limit: money(reason === "dailyLoss" ? usd.daily : usd.max),
      }),
    };
  }
  const warnOnly = rules.breach === "warn";
  if (room.left <= 0) {
    return {
      title: (
        <Sentence
          of={room.nearer === "day" ? "rules.room.pastDay" : "rules.room.pastAccount"}
          slots={{ amount: <strong data-over>{money(-room.left)}</strong> }}
        />
      ),
      // Between a limit's crossing and the next reading, the lock is on its way.
      body: warnOnly ? t("rules.room.then.warn") : "",
    };
  }
  const trades =
    status.tradesToday >= rules.tradesPerDay
      ? t("rules.room.trades.none")
      : room.trades === 0
        ? t("rules.room.trades.zero")
        : room.trades === 1
          ? t("rules.room.trades.one")
          : t("rules.room.trades.many", { count: room.trades });
  const then = t(
    warnOnly
      ? "rules.room.then.warn"
      : room.nearer === "day"
        ? "rules.room.then.day"
        : "rules.room.then.account",
  );
  return {
    title: (
      <Sentence
        of={room.nearer === "day" ? "rules.room.day" : "rules.room.account"}
        slots={{ amount: <strong>{money(room.left)}</strong> }}
      />
    ),
    body: `${trades} ${then}`,
  };
}

/** Whether new positions are open right now, and what changes that next. */
function todayText(rules: TradingRules, status: RulesStatus, pause: Pause | undefined, now: Date) {
  const warns = rules.breach === "warn" ? ` ${t("rules.day.warnOnly")}` : "";
  switch (pause?.why) {
    case "lock":
      return t("rules.day.lock");
    case "coolOff":
      return (
        t("rules.day.coolOff", { count: status.lossStreak, at: utcClock(pause.until) }) + warns
      );
    case "news":
      return t("rules.day.news", { title: pause.title, at: utcClock(pause.until) }) + warns;
    case "trades":
      return t("rules.day.trades", { count: rules.tradesPerDay }) + warns;
    case "hours":
      return (
        (pause.until === undefined
          ? t("rules.day.hoursNever")
          : t("rules.day.hours", {
              time: span(minutesTo(pause.until, now)),
              at: utcClock(pause.until),
            })) + warns
      );
  }
  const hours = hoursNow(rules.hours, now);
  const news = status.news;
  const pausesAt = news ? news.at - rules.news.minutes * MINUTE_MS : Number.POSITIVE_INFINITY;
  const closesIn = hours.minutes ?? Number.POSITIVE_INFINITY;
  if (news && utcDay(news.at) === utcDay(now.getTime()) && minutesTo(pausesAt, now) < closesIn) {
    const only = rules.breach === "warn";
    return t(only ? "rules.day.newsSoonWarn" : "rules.day.newsSoon", {
      title: `${news.currency} ${news.title}`,
      time: span(minutesTo(only ? news.at : pausesAt, now)),
      at: utcClock(news.at),
    });
  }
  return hours.minutes === undefined
    ? t("rules.day.open")
    : t("rules.day.openFor", { time: span(hours.minutes) });
}

/** One limit: what's left of it, how much is used, and by what. */
function Limit({
  label,
  help,
  left,
  share,
  count,
  children,
}: {
  label: string;
  help: Parameters<typeof InfoTip>[0]["help"];
  left: ReactNode;
  share?: number;
  count?: number;
  /** What's used; left out, with its meter, where the account isn't read. */
  children?: ReactNode;
}) {
  return (
    <div className="rules-limit" data-tone={roomTone(share ?? 0)}>
      <div className="rules-limit-head">
        <span>
          {label}
          <InfoTip label={label} help={help} />
        </span>
        <b>{left}</b>
      </div>
      {children !== undefined && (
        <>
          <Meter label={label} share={share} count={count} />
          <p>{children}</p>
        </>
      )}
    </div>
  );
}

/** A tilt signal that's showing. */
function Signal({
  icon: Glyph,
  title,
  children,
  extra,
}: {
  icon: IconType;
  title: string;
  children: ReactNode;
  extra?: ReactNode;
}) {
  return (
    <li className="rules-signal">
      <span className="rules-signal-icon" aria-hidden>
        <Glyph size={16} />
      </span>
      <div>
        <strong>{title}</strong>
        <p>{children}</p>
      </div>
      {extra}
    </li>
  );
}

/** A count of a few gets a tick each; past this, thirty for the lot. */
const COUNTED = 20;
const ticksFor = (limit: number) =>
  Number.isInteger(limit) && limit > 0 && limit <= COUNTED ? limit : undefined;
const shareOf = (used: number, limit: number) => (limit > 0 ? used / limit : used > 0 ? 1 : 0);

interface RulesDashboardProps {
  /** The chosen account's rules. */
  view: RulesView;
  /** Where the account stands; unset while the rules are off or not read yet. */
  status?: RulesStatus;
  /** Why the account couldn't be read, when it couldn't. */
  error?: string;
  /** The account's open positions, where it's the live one on screen. */
  positions?: readonly Position[];
  /** Opens a position, to close or protect it. */
  onPosition?: (position: Position) => void;
  /** A market's coin. */
  coinOf: (market: string) => string;
  now: Date;
  /** Saves the rules in force again, dropping a change that's waiting. */
  onKeep: () => Promise<void>;
}

/**
 * Where an account stands: how much it may still lose, its equity between the
 * target and the floors, the day, and what each limit has left. Stopped, it
 * says for how long and what still works.
 */
export function RulesDashboard({
  view,
  status,
  error,
  positions = [],
  onPosition,
  coinOf,
  now,
  onKeep,
}: RulesDashboardProps) {
  const { rules } = view;
  const { challenge } = rules;
  const room = status && roomLeft(rules, status);
  const head =
    status && room
      ? headline(rules, status, room, now)
      : !view.on
        ? { title: t("rules.room.off"), body: t("rules.room.offBody") }
        : error
          ? {
              title: t("rules.room.unread"),
              body: rules.breach === "warn" ? "" : t("rules.room.unreadBody"),
            }
          : { title: t("rules.room.reading"), body: t("rules.room.readingBody") };

  return (
    <div className="rules-dash">
      <Waiting view={view} onKeep={onKeep} />
      {error && (
        <p className="rules-strip" data-tone="warn" role="alert">
          <LuTriangleAlert size={16} aria-hidden />
          <span>{error}</span>
        </p>
      )}
      <section className="rules-panel rules-main" data-locked={status?.lock ? true : undefined}>
        <header className="rules-hero">
          <div>
            <h2>{head.title}</h2>
            {head.body && <p>{head.body}</p>}
          </div>
          <div className="rules-phase">
            <strong>{t(PRESET_NAME[rules.preset])}</strong>
            {status && <span>{progress(rules, status)}</span>}
          </div>
        </header>
        {status && room ? (
          <>
            <EquityCorridor rules={rules} status={status} room={room} />
            <div className="rules-today">
              <h3>{t("rules.today")}</h3>
              <p>{todayText(rules, status, pauseNow(rules, status, now), now)}</p>
              <b className={`pd-num ${trendClass(status.dayPnl)}`}>
                {formatSigned(status.dayPnl)} USD
              </b>
            </div>
            <DayStrip rules={rules} status={status} now={now} coinOf={coinOf} />
          </>
        ) : (
          challenge.size > 0 && (
            <div className="rules-main-ladder">
              <AllowLadder rules={rules} />
            </div>
          )
        )}
      </section>

      <aside className="rules-aside">
        {status?.lock && <CanStill positions={positions} onPosition={onPosition} coinOf={coinOf} />}
        {status ? (
          <RoomPanel rules={rules} status={status} now={now} />
        ) : (
          <LimitsPanel rules={rules} />
        )}
        <Signals rules={rules} status={status} coinOf={coinOf} />
      </aside>
      <footer className="rules-foot">
        <LuLock size={14} aria-hidden />
        {t("rules.footer")}
      </footer>
    </div>
  );
}

/** "Day 17 of 30, minimum met". */
function progress(rules: TradingRules, status: RulesStatus): string {
  const { minDays, maxDays } = rules.challenge;
  if (!hasTarget(rules.preset)) return t("rules.room.dayN", { day: status.day });
  const day =
    maxDays > 0
      ? t("rules.room.dayOf", { day: status.day, days: maxDays })
      : t("rules.room.dayN", { day: status.day });
  if (minDays <= 0) return day;
  return `${day}, ${
    status.tradingDays >= minDays
      ? t("rules.room.minMet")
      : t("rules.room.minLeft", { done: status.tradingDays, days: minDays })
  }`;
}

/** A loosening saved earlier: when it starts, what it changes, and the way back. */
function Waiting({ view, onKeep }: { view: RulesView; onKeep: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string>();
  const pending = view.pending;
  if (!pending) return null;
  const keep = async () => {
    setBusy(true);
    setFailed(undefined);
    try {
      await onKeep();
    } catch (e) {
      setFailed(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
  };
  return (
    <section className="rules-strip rules-waiting" data-tone="brass">
      <LuClock size={16} aria-hidden />
      <div>
        <strong>{t("rules.pending.title", { time: clockTime(pending.at) })}</strong>
        <p role={failed ? "alert" : undefined}>{failed ?? t("rules.pending.body")}</p>
      </div>
      <ChangeList
        changes={ruleChanges(view.rules, pending.rules)}
        was={view.rules}
        next={pending.rules}
        turnsOff={view.on && !pending.on}
      />
      <button
        type="button"
        className="rules-button"
        title={t("rules.pending.keepTip")}
        disabled={busy}
        onClick={() => void keep()}
      >
        {t("rules.pending.keep")}
      </button>
    </section>
  );
}

/** While stopped: what goes through and what doesn't, and the open positions. */
function CanStill({
  positions,
  onPosition,
  coinOf,
}: {
  positions: readonly Position[];
  onPosition?: (position: Position) => void;
  coinOf: (market: string) => string;
}) {
  const rows = [
    ["rules.can.close", true],
    ["rules.can.cancel", true],
    ["rules.can.stop", true],
    ["rules.can.open", false],
    ["rules.can.stopAway", false],
  ] as const;
  return (
    <section className="rules-panel">
      <h3>{t("rules.can.title")}</h3>
      <ul className="rules-can">
        {rows.map(([key, yes]) => (
          <li key={key} data-no={!yes || undefined}>
            {yes ? <LuCheck size={16} aria-hidden /> : <LuX size={16} aria-hidden />}
            <span className="pd-visually-hidden">
              {t(yes ? "rules.can.yes" : "rules.can.no")}:{" "}
            </span>
            {t(key)}
          </li>
        ))}
      </ul>
      {positions.length > 0 && (
        <ul className="rules-positions">
          {positions.map((p) => {
            const pnl = Number(p.unrealizedPnl);
            return (
              <li key={`${p.market}:${p.side}`}>
                <strong>{coinOf(p.market)}</strong>
                <span className={p.side === "long" ? "pd-up" : "pd-down"}>
                  {t(p.side === "long" ? "side.long" : "side.short")}
                </span>
                <span className={`rules-position-pnl ${trendClass(pnl)}`}>{formatSigned(pnl)}</span>
                {onPosition && (
                  <button type="button" className="rules-button" onClick={() => onPosition(p)}>
                    {t("rules.can.manage")}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** The limits themselves, while there's no reading of what's used. */
function LimitsPanel({ rules }: { rules: TradingRules }) {
  const { position, tradesPerDay, coolOff } = rules;
  return (
    <section className="rules-panel">
      <h3>{t("rules.left.limits")}</h3>
      <Limit
        label={t("rules.left.trade")}
        help="rules.help.tradeLoss"
        left={`${money(amounts(rules).tradeLoss)} USD`}
      />
      <Limit
        label={t("rules.left.market")}
        help="rules.help.position"
        left={`${formatNumber(position.usd, 0)} USD`}
      />
      <Limit
        label={t("rules.left.leverage")}
        help="rules.help.leverage"
        left={`${position.leverage}×`}
      />
      <Limit
        label={t("rules.left.tradesPerDay")}
        help="rules.help.tradesPerDay"
        left={tradesPerDay}
      />
      <Limit label={t("rules.left.losses")} help="rules.help.coolOff" left={coolOff.losses} />
    </section>
  );
}

/** What each limit has left. Stopped, only the day's: the rest are for opening. */
function RoomPanel({
  rules,
  status,
  now,
}: {
  rules: TradingRules;
  status: RulesStatus;
  now: Date;
}) {
  const usd = amounts(rules);
  const lost = Math.max(-status.dayPnl, 0);
  const risk = status.lastRisk ?? undefined;
  const held = status.position?.notional ?? 0;
  const leverage = status.position?.leverage ?? 0;
  const taken = status.tradesToday;
  const tradesLeft = Math.max(rules.tradesPerDay - taken, 0);
  const { losses, minutes } = rules.coolOff;
  const streak = status.lossStreak;
  const cooling = status.coolOffUntil != null && status.coolOffUntil > now.getTime();
  const toPause = Math.max(losses - streak, 0);
  const over = (left: number, text: string) => (left > 0 ? text : t("rules.left.none"));
  const trades = (
    <Limit
      label={t("rules.left.trades")}
      help="rules.help.tradesPerDay"
      left={
        tradesLeft === 0
          ? t("rules.left.none")
          : tradesLeft === 1
            ? t("rules.left.tradesOne")
            : t("rules.left.tradesMany", { count: tradesLeft })
      }
      share={shareOf(taken, rules.tradesPerDay)}
      count={ticksFor(rules.tradesPerDay)}
    >
      {t("rules.left.tradesUsed", { used: taken, limit: rules.tradesPerDay })}
    </Limit>
  );
  if (status.lock) {
    return (
      <section className="rules-panel">
        <h3>{t("rules.left.title")}</h3>
        <Limit
          label={t("rules.left.today")}
          help="rules.help.daily"
          left={over(usd.daily - lost, `${money(usd.daily - lost)} USD`)}
          share={shareOf(lost, usd.daily)}
        >
          {t("rules.left.of", { used: money(lost), limit: money(usd.daily) })}
        </Limit>
        {trades}
      </section>
    );
  }
  return (
    <section className="rules-panel">
      <h3>{t("rules.left.title")}</h3>
      <Limit
        label={t("rules.left.trade")}
        help="rules.help.tradeLoss"
        left={`${money(usd.tradeLoss)} USD`}
        share={risk === undefined ? undefined : shareOf(risk, usd.tradeLoss)}
      >
        {risk !== undefined
          ? t("rules.left.tradeLast", { risk: money(risk) })
          : t(status.needsStop ? "rules.left.tradeNoStop" : "rules.left.tradeNone")}
      </Limit>
      <Limit
        label={t("rules.left.market")}
        help="rules.help.position"
        left={over(rules.position.usd - held, `${formatNumber(rules.position.usd - held, 0)} USD`)}
        share={shareOf(held, rules.position.usd)}
      >
        {t("rules.left.marketUsed", {
          used: formatNumber(held, 0),
          limit: formatNumber(rules.position.usd, 0),
        })}
      </Limit>
      <Limit
        label={t("rules.left.leverage")}
        help="rules.help.leverage"
        left={over(
          rules.position.leverage - leverage,
          `${formatNumber(rules.position.leverage - leverage, 1)}×`,
        )}
        share={shareOf(leverage, rules.position.leverage)}
      >
        {t("rules.left.leverageUsed", {
          used: formatNumber(leverage, leverage < 10 ? 2 : 1),
          limit: rules.position.leverage,
        })}
      </Limit>
      {trades}
      <Limit
        label={t("rules.left.losses")}
        help="rules.help.coolOff"
        left={
          cooling
            ? t("rules.left.pausing")
            : toPause === 0
              ? t("rules.left.paused")
              : toPause === 1
                ? t("rules.left.lossesOne")
                : t("rules.left.lossesMany", { count: toPause })
        }
        share={shareOf(streak, losses)}
        count={ticksFor(losses)}
      >
        {t("rules.left.lossesUsed", { used: streak, limit: losses, time: span(minutes) })}
      </Limit>
    </section>
  );
}

/** The tilt signals showing now, each with what set it off. */
function Signals({
  rules,
  status,
  coinOf,
}: {
  rules: TradingRules;
  status?: RulesStatus;
  coinOf: (market: string) => string;
}) {
  const { revenge, sizeCreep, overtrading } = rules.tilt;
  const sizes = status?.sizes;
  const last = sizes?.recent.at(-1);
  const creeping =
    sizeCreep.on &&
    sizes != null &&
    last !== undefined &&
    sizes.usual > 0 &&
    last / sizes.usual >= sizeCreep.factor;
  const pace = status?.pace;
  const rushing =
    overtrading.on &&
    pace != null &&
    pace.average > 0 &&
    pace.today / pace.average >= overtrading.factor;
  const again = revenge.on ? status?.revenge : undefined;
  const biggest = Math.max(...(sizes?.recent ?? []), 1);
  return (
    <section className="rules-panel rules-signals">
      <h3>{t("rules.tilt")}</h3>
      {again || creeping || rushing ? (
        <ul>
          {again && (
            <Signal icon={LuRepeat} title={t("rules.revenge")}>
              {t("rules.signal.revenge", { coin: coinOf(again.market), minutes: again.minutes })}
            </Signal>
          )}
          {creeping && (
            <Signal
              icon={LuTrendingUp}
              title={t("rules.sizeCreepShort")}
              extra={
                <span className="rules-signal-bars" aria-hidden>
                  {sizes.recent.map((size, i, all) => (
                    <i
                      // biome-ignore lint/suspicious/noArrayIndexKey: a trade is its place among the last few
                      key={i}
                      data-hot={i === all.length - 1 || undefined}
                      style={{ "--size": size / biggest } as CSSProperties}
                    />
                  ))}
                </span>
              }
            >
              {t("rules.signal.size", {
                size: formatNumber(last, 0),
                usual: formatNumber(sizes.usual, 0),
              })}
            </Signal>
          )}
          {rushing && (
            <Signal icon={LuGauge} title={t("rules.overtrading")}>
              {t("rules.signal.pace", {
                today: pace.today,
                usual: formatNumber(pace.average, 1),
              })}
            </Signal>
          )}
        </ul>
      ) : (
        <p className="rules-signals-quiet">
          {!(revenge.on || sizeCreep.on || overtrading.on)
            ? t("rules.signal.off")
            : t(status ? "rules.signal.quiet" : "rules.notTracked")}
        </p>
      )}
    </section>
  );
}
