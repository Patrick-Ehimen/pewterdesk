import type { Candle } from "@pewterdesk/core";

// Order flow alerts: what each rule looks for in a market's candles, whose
// buy volume says what was bought and sold at market. Arithmetic only; the
// app reads the candles and does the telling.

export const FLOW_RULES = ["big", "delta", "divergence", "absorption", "level", "gap"] as const;
export type FlowRule = (typeof FLOW_RULES)[number];

/** The candles the rules that go by candles read. */
export const FLOW_ALERT_INTERVALS = ["5m", "15m", "1h"] as const;
export type FlowAlertInterval = (typeof FLOW_ALERT_INTERVALS)[number];

/** One market's alerts. */
export interface FlowAlertRules {
  on: readonly FlowRule[];
  /** The least value of a trade worth telling, in the quote currency. */
  bigMin: number;
  interval: FlowAlertInterval;
}

export const DEFAULT_FLOW_ALERTS: FlowAlertRules = { on: [], bigMin: 250_000, interval: "15m" };

/** Saved rules, as far as they read. */
export function flowAlertRulesFrom(raw: unknown): FlowAlertRules {
  const s = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};
  const on = Array.isArray(s.on) ? s.on : [];
  const min = s.bigMin;
  return {
    on: FLOW_RULES.filter((r) => on.includes(r)),
    bigMin:
      typeof min === "number" && Number.isFinite(min) && min > 0 ? min : DEFAULT_FLOW_ALERTS.bigMin,
    interval: FLOW_ALERT_INTERVALS.find((i) => i === s.interval) ?? DEFAULT_FLOW_ALERTS.interval,
  };
}

/** A candle as the rules read it. */
export interface AlertCandle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  /** Market buys less market sells. */
  delta: number;
}

/** The candles that say who bought, as numbers. */
export function flowCandles(candles: readonly Candle[]): AlertCandle[] {
  return candles.flatMap((c) => {
    if (c.buyVolume === undefined) return [];
    const volume = Number(c.volume);
    return [
      {
        time: c.openTime,
        open: Number(c.open),
        high: Number(c.high),
        low: Number(c.low),
        close: Number(c.close),
        volume,
        delta: 2 * Number(c.buyVolume) - volume,
      },
    ];
  });
}

/** Candles the usual one is taken from, and the fewest to say anything by. */
const USUAL_OVER = 50;
const ENOUGH = 20;
/** A spike is this many times the usual delta, and at least this share of the volume. */
const SPIKE = 3;
const SPIKE_SHARE = 0.1;
const ABSORBED = 2.5;
/** A candle that moved less than this share of the usual range hardly moved. */
const HELD = 0.15;
/** Candles a new high or low is measured over, and how far back the one before must be. */
const LOOK = 30;
const APART = 3;

const median = (values: number[]) => {
  const s = values.sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)] ?? 0;
};

/** What a rule found: buyers or sellers behind it, and the candle's delta. */
export interface FlowFinding {
  side: "buy" | "sell";
  delta: number;
}

/**
 * What the newest of `candles` (each closed) shows of `rule`:
 * `delta`, buyers or sellers did several times the usual; `divergence`, a
 * new low sellers didn't follow (`buy`) or a new high buyers didn't
 * (`sell`); `absorption`, one side did far more than usual and price didn't
 * go its way, `side` being the one that took it.
 */
export function readFlowRule(
  rule: "delta" | "divergence" | "absorption",
  candles: readonly AlertCandle[],
): FlowFinding | undefined {
  const last = candles.at(-1);
  const before = candles.slice(-USUAL_OVER - 1, -1);
  if (!last || before.length < ENOUGH) return undefined;
  const { delta } = last;
  const usual = median(before.map((c) => Math.abs(c.delta)));
  if (!(usual > 0)) return undefined;
  if (rule === "delta") {
    if (Math.abs(delta) < SPIKE * usual || Math.abs(delta) < SPIKE_SHARE * last.volume) {
      return undefined;
    }
    return { side: delta > 0 ? "buy" : "sell", delta };
  }
  if (rule === "absorption") {
    if (Math.abs(delta) < ABSORBED * usual) return undefined;
    const move = (last.close - last.open) * Math.sign(delta);
    const range = median(before.map((c) => c.high - c.low));
    if (move > HELD * range) return undefined;
    return { side: delta > 0 ? "sell" : "buy", delta };
  }
  const seen = candles.slice(-LOOK - 1);
  let sum = 0;
  const cvd = seen.map((c) => {
    sum += c.delta;
    return sum;
  });
  const end = seen.length - 1;
  const earlier = seen.slice(0, end);
  let top = 0;
  let bottom = 0;
  earlier.forEach((c, i) => {
    if (c.high >= (earlier[top] as AlertCandle).high) top = i;
    if (c.low <= (earlier[bottom] as AlertCandle).low) bottom = i;
  });
  const now = cvd[end] as number;
  if (
    last.high > (earlier[top] as AlertCandle).high &&
    end - top >= APART &&
    now < (cvd[top] as number) - usual
  ) {
    return { side: "sell", delta };
  }
  if (
    last.low < (earlier[bottom] as AlertCandle).low &&
    end - bottom >= APART &&
    now > (cvd[bottom] as number) + usual
  ) {
    return { side: "buy", delta };
  }
  return undefined;
}
