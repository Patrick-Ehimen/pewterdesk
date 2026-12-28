import {
  amounts,
  hoursNow,
  openAt,
  type RulesStatus,
  type TradingRules,
  WARN_AT,
} from "./tradingRules";

/**
 * What the Trading rules page draws, worked out from the rules and where Rust
 * says the account stands: how much room is left, the floor as it climbed,
 * and the UTC day. It explains; Rust's own check decides.
 */

const DAY_MS = 86_400_000;
const MINUTE_MS = 60_000;

/** The start of `at`'s UTC day. */
export const utcDay = (at: number) => Math.floor(at / DAY_MS) * DAY_MS;

export interface Room {
  /** Equity at which the day's limit, and the account's, is reached. */
  dayFloor: number;
  accountFloor: number;
  /** What may be lost before the nearer of the two; below zero once past it. */
  left: number;
  nearer: "day" | "account";
  /** Losing trades at full risk that fit in it, as far as the day's trades allow. */
  trades: number;
}

/** How much the account may still lose, and which limit it meets first. */
export function roomLeft(rules: TradingRules, status: RulesStatus): Room {
  const usd = amounts(rules);
  const dayFloor = status.dayStart - usd.daily;
  const accountFloor = status.peak - usd.max;
  const day = status.equity - dayFloor;
  const account = status.equity - accountFloor;
  const left = Math.min(day, account);
  const tradesLeft = Math.max(rules.tradesPerDay - status.tradesToday, 0);
  // A hair over, so 200 of room at 100 a trade isn't 1.999… trades.
  const fits =
    usd.tradeLoss > 0 ? Math.floor(Math.max(left, 0) / usd.tradeLoss + 1e-9) : tradesLeft;
  return {
    dayFloor,
    accountFloor,
    left,
    nearer: account < day ? "account" : "day",
    trades: Math.min(fits, tradesLeft),
  };
}

/** Why no new position may be opened right now, the first that applies. */
export type Pause =
  | { why: "lock"; until?: number }
  | { why: "coolOff"; until: number }
  | { why: "news"; until: number; title: string }
  | { why: "trades" }
  | { why: "hours"; until?: number };

export function pauseNow(rules: TradingRules, status: RulesStatus, now: Date): Pause | undefined {
  if (status.lock) return { why: "lock", until: status.lock.until ?? undefined };
  if (status.coolOffUntil != null && status.coolOffUntil > now.getTime()) {
    return { why: "coolOff", until: status.coolOffUntil };
  }
  if (status.news?.active) {
    return {
      why: "news",
      until: status.news.at + rules.news.minutes * MINUTE_MS,
      title: `${status.news.currency} ${status.news.title}`,
    };
  }
  if (status.tradesToday >= rules.tradesPerDay) return { why: "trades" };
  const hours = hoursNow(rules.hours, now);
  if (hours.open) return undefined;
  return {
    why: "hours",
    until:
      hours.minutes === undefined
        ? undefined
        : Math.floor(now.getTime() / MINUTE_MS) * MINUTE_MS + hours.minutes * MINUTE_MS,
  };
}

export interface EquityPoint {
  at: number;
  equity: number;
  /** The account's floor from this point on. */
  floor: number;
}

/**
 * The equity curve (one reading a day, then now) with the account's floor at
 * each point: fixed, or following the highest equity until it reaches the
 * account size, as Rust's `drawdown_from` has it. The last is Rust's own
 * figure, since the highs inside a day aren't in the curve.
 */
export function equityPoints(rules: TradingRules, status: RulesStatus): EquityPoint[] {
  const { size, maxKind } = rules.challenge;
  const { max } = amounts(rules);
  const now = status.curve.at(-1) ?? { at: Date.now(), equity: status.equity };
  const past = status.curve.slice(0, -1);
  // On the first day the line starts where the day did.
  const points = past.length > 0 ? past : [{ at: utcDay(now.at), equity: status.dayStart }];
  let high = size;
  const last = status.peak - max;
  return [
    ...points.map((p) => {
      if (maxKind !== "static") high = Math.max(high, Math.min(p.equity, size + max));
      return { at: p.at, equity: p.equity, floor: Math.min(high - max, last) };
    }),
    { at: now.at, equity: status.equity, floor: last },
  ];
}

/** A stretch of a UTC day, as shares of it from 0 to 1. */
export interface Stretch {
  from: number;
  to: number;
}

/** The parts of `now`'s UTC day the trading hours are open. */
export function openStretches(hours: TradingRules["hours"], now: Date): Stretch[] {
  const start = utcDay(now.getTime());
  const out: Stretch[] = [];
  for (let m = 0; m < 1440; m++) {
    if (!openAt(hours, new Date(start + m * MINUTE_MS))) continue;
    const last = out.at(-1);
    if (last && last.to === m) last.to = m + 1;
    else out.push({ from: m, to: m + 1 });
  }
  return out.map((s) => ({ from: s.from / 1440, to: s.to / 1440 }));
}

/** `from` to `to` as a stretch of `now`'s UTC day; undefined where it's all on another. */
export function dayStretch(from: number, to: number, now: number): Stretch | undefined {
  const start = utcDay(now);
  const share = (at: number) => Math.min(Math.max((at - start) / DAY_MS, 0), 1);
  const stretch = { from: share(from), to: share(to) };
  return stretch.to > stretch.from ? stretch : undefined;
}

/** How close a limit is, for its colour: fine, close (the warning's share), or reached. */
export const roomTone = (share: number): "ok" | "warn" | "over" =>
  share >= 1 ? "over" : share >= WARN_AT ? "warn" : "ok";

/**
 * `items` with their places moved apart until each is at least `gap` from the
 * next, staying inside 0 to `end` where there's room for them all.
 */
export function spread<T extends { at: number }>(items: readonly T[], gap: number, end = 1): T[] {
  const out = [...items].sort((a, b) => a.at - b.at).map((item) => ({ ...item }));
  // Down from the top, each pushed clear of the one above...
  for (const [i, item] of out.entries()) {
    const above = out[i - 1];
    if (above && item.at < above.at + gap) item.at = above.at + gap;
  }
  // ...then back up from the bottom, for any pushed past the end.
  for (let i = out.length - 1; i >= 0; i--) {
    const item = out[i];
    const below = out[i + 1];
    if (!item) continue;
    const limit = below ? below.at - gap : end;
    if (item.at > limit) item.at = Math.max(limit, 0);
  }
  return out;
}
