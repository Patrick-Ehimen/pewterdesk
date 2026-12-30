import type { Market, VenueId } from "@pewterdesk/core";
import {
  dateFormat,
  type FlowAlertRules,
  type FlowAlertsControl,
  type FlowRule,
  flowCandles,
  formatCompact,
  formatNumber,
  keyLevels,
  MINUTE_MS,
  nakedLevels,
  type OrderTally,
  openGaps,
  orderValue,
  readFlowRule,
  t,
  tallyOrders,
  toBar,
} from "@pewterdesk/ui";
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { venueClient } from "../api/venueClient";
import { type DeltaMarket, deltaMarket } from "../lib/deltaFeed";
import {
  flowAlertKey,
  flowAlerts,
  MAX_MARKETS,
  type MarketFlowAlerts,
  rulesFor,
  setFlowAlerts,
  subscribeFlowAlerts,
} from "../lib/flowAlerts";
import { flowTrade } from "../lib/flowRecord";
import { notifyEvent } from "../lib/notifications";
import { VENUES } from "../lib/venues";

// Order flow alerts: while the app runs, the markets the trader picked are
// read once a minute (their candles, with what was bought and sold at
// market; their levels) and their trades followed for large orders. What a
// rule finds goes through `notifyEvent`. Public market data only: it reads
// no account and places nothing.

const CHECK_MS = MINUTE_MS;
/** Between one market's reads and the next, to stay well inside rate limits. */
const PACE_MS = 400;
/** The days and half hours behind the levels change slowly. */
const LEVELS_MS = 30 * MINUTE_MS;
/** One telling of big trades in this long; those in between are counted. */
const BIG_EVERY_MS = 30_000;
const RESUBSCRIBE_MS = 5000;
const CANDLES = 120;
const DAY_S = 86_400;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface Level {
  key: string;
  name: string;
  price: number;
}

/** One market's watch: what it has told already, and what it has read. */
export class Watch {
  private rules: FlowAlertRules;
  private from?: DeltaMarket;
  private looked = false;
  private levels: Level[] = [];
  private levelsAt = 0;
  /** What's been told: a rule's candle, a level, a gap. */
  private readonly told = new Set<string>();
  private lastCheck = 0;
  private stopTrades?: () => void;
  private retry?: ReturnType<typeof setTimeout>;
  private closed = false;
  private bigAt = 0;
  private bigMore = 0;

  constructor(
    readonly venue: VenueId,
    readonly market: string,
    private readonly symbol: string,
    rules: FlowAlertRules,
  ) {
    this.rules = rules;
    this.follow();
  }

  set(rules: FlowAlertRules) {
    this.rules = rules;
    this.follow();
  }

  close() {
    this.closed = true;
    clearTimeout(this.retry);
    this.stopTrades?.();
    this.stopTrades = undefined;
  }

  private has(rule: FlowRule) {
    return this.rules.on.includes(rule);
  }

  private tell(title: string, body?: string, tone?: "buy" | "sell") {
    if (this.closed) return;
    notifyEvent({ type: "scan", title, body, tone, venue: this.venue, market: this.market });
  }

  // Big trades.

  private follow() {
    if (!this.has("big")) {
      clearTimeout(this.retry);
      this.stopTrades?.();
      this.stopTrades = undefined;
      return;
    }
    if (this.stopTrades) return;
    // The stream opens on trades already made: those aren't news.
    const since = Date.now();
    const seen = new Set<string>();
    const over = new Set<string>();
    let tally: OrderTally = new Map();
    const lost = () => {
      this.stopTrades?.();
      this.stopTrades = undefined;
      clearTimeout(this.retry);
      if (!this.closed) this.retry = setTimeout(() => this.follow(), RESUBSCRIBE_MS);
    };
    this.stopTrades = venueClient.subscribeTrades(this.venue, this.market, {
      onUpdate: (batch) => {
        const fresh = batch.flatMap((tr) => {
          if (tr.time < since || seen.has(tr.id)) return [];
          seen.add(tr.id);
          return flowTrade(tr) ?? [];
        });
        if (fresh.length === 0) return;
        tallyOrders(fresh, tally);
        for (const orders of tally.values()) {
          for (const [key, order] of orders) {
            if (over.has(key) || orderValue(order) < this.rules.bigMin) continue;
            over.add(key);
            this.big(order.side, orderValue(order), order.price);
          }
        }
        // An order's trades come together: a minute gone by is done with.
        const newest = Math.max(...tally.keys());
        tally = new Map([...tally].filter(([m]) => m >= newest - MINUTE_MS));
        if (seen.size > 50_000) seen.clear();
      },
      onClosed: lost,
      onError: lost,
    });
  }

  private big(side: "buy" | "sell", value: number, price: number) {
    const now = Date.now();
    if (now - this.bigAt < BIG_EVERY_MS) {
      this.bigMore++;
      return;
    }
    const more = this.bigMore;
    this.bigAt = now;
    this.bigMore = 0;
    const at = formatNumber(price);
    this.tell(
      t(`flow.alert.big.${side}`, { symbol: this.symbol, value: formatCompact(value) }),
      more > 0
        ? t("flow.alert.big.more", { price: at, count: more })
        : t("flow.alert.big.at", { price: at }),
      side === "buy" ? "buy" : "sell",
    );
  }

  // What goes by candles.

  /** Whether `key` is news. On the first look nothing is: it only notes where things stand. */
  private news(key: string, first: boolean) {
    if (this.told.has(key)) return false;
    this.told.add(key);
    if (this.told.size > 500) this.told.delete(this.told.values().next().value as string);
    return !first;
  }

  async check() {
    const now = Date.now();
    const first = this.lastCheck === 0;
    // A check that comes late (the machine slept) doesn't tell of what's long past.
    const since = Math.max(this.lastCheck, now - 3 * CHECK_MS);
    this.lastCheck = now;
    const { interval } = this.rules;
    const { venue, market, symbol } = this;
    if (this.has("delta") || this.has("divergence") || this.has("absorption")) {
      if (!this.looked) {
        this.from = await deltaMarket(venue, market);
        this.looked = true;
      }
      const { from } = this;
      if (from) {
        const candles = await venueClient.candles(from.venue, from.market, interval, now, CANDLES);
        // The newest is still trading.
        const closed = flowCandles(candles.slice(0, -1));
        const last = closed.at(-1);
        for (const rule of ["delta", "divergence", "absorption"] as const) {
          if (!last || !this.has(rule)) continue;
          const found = readFlowRule(rule, closed);
          const isNews = this.news(`${rule}:${interval}:${last.time}`, first);
          if (!found || !isNews) continue;
          const delta = formatCompact(Math.abs(found.delta * from.units));
          const body =
            rule === "divergence"
              ? t("flow.alert.divergence.body")
              : t("flow.alert.delta.body", {
                  delta: `${found.delta < 0 ? "−" : "+"}${delta}`,
                  base: symbol.split(/[-/]/)[0] ?? "",
                });
          this.tell(
            t(`flow.alert.${rule}.${found.side}`, { symbol, interval }),
            from.elsewhere ? `${body} (${from.elsewhere})` : body,
            found.side === "buy" ? "buy" : "sell",
          );
        }
      }
    }
    if (!this.has("level") && !this.has("gap")) return;
    const minutes = (await venueClient.candles(venue, market, "1m", now, 5)).filter(
      (c) => c.openTime + MINUTE_MS > since,
    );
    if (minutes.length === 0) return;
    const low = Math.min(...minutes.map((c) => Number(c.low)));
    const high = Math.max(...minutes.map((c) => Number(c.high)));
    if (this.has("level")) {
      if (now - this.levelsAt > LEVELS_MS) {
        this.levels = await this.readLevels(now);
        this.levelsAt = now;
      }
      // Told once a UTC day: a level price sits on would ring every minute.
      const day = Math.floor(now / 1000 / DAY_S);
      for (const l of this.levels) {
        if (l.price < low || l.price > high) continue;
        if (this.news(`level:${l.key}:${day}`, first)) {
          this.tell(
            t("flow.alert.level", { symbol, level: l.name }),
            t("flow.alert.big.at", { price: formatNumber(l.price) }),
          );
        }
      }
    }
    if (this.has("gap")) {
      const candles = await venueClient.candles(venue, market, interval, now, CANDLES);
      // The gaps as they stood before the candle now trading, which may be filling one.
      const bars = candles.slice(0, -1).map(toBar);
      for (const g of openGaps([...bars, ...bars.slice(-1)], 20)) {
        if (high < g.bottom || low > g.top) continue;
        const time = bars[g.index]?.time;
        if (this.news(`gap:${interval}:${time}`, first)) {
          this.tell(
            t(`flow.alert.gap.${g.side}`, { symbol, interval }),
            t("flow.alert.gap.body", { low: formatNumber(g.bottom), high: formatNumber(g.top) }),
          );
        }
      }
    }
  }

  private async readLevels(now: number): Promise<Level[]> {
    const { venue, market } = this;
    const [days, fine] = await Promise.all([
      venueClient.candles(venue, market, "1d", now, 70),
      venueClient.candles(venue, market, "30m", now, 1000),
    ]);
    const seconds = now / 1000;
    return [
      ...keyLevels(days.map(toBar), seconds).map((l) => ({
        key: `${l.id}:${l.from}`,
        name: t(`flow.key.${l.id}`),
        price: l.price,
      })),
      ...nakedLevels(fine.map(toBar), 1800, seconds)
        .filter((l) => l.kind === "poc")
        .map((l) => ({
          key: `poc:${l.from}`,
          name: t("flow.naked.poc", {
            day: dateFormat({ month: "short", day: "numeric", timeZone: "UTC" }).format(
              (l.from - DAY_S) * 1000,
            ),
          }),
          price: l.price,
        })),
    ];
  }
}

const useAlerts = () => useSyncExternalStore(subscribeFlowAlerts, flowAlerts);

/** Watches every market with order flow alerts. Once, in the main window. */
export function useFlowAlertWatch() {
  const alerts = useAlerts();
  const watches = useMemo(() => new Map<string, Watch>(), []);

  useEffect(() => {
    const wanted = new Set(alerts.map((a) => flowAlertKey(a.venue, a.market)));
    for (const [key, w] of watches) {
      if (wanted.has(key)) continue;
      w.close();
      watches.delete(key);
    }
    for (const a of alerts) {
      const key = flowAlertKey(a.venue, a.market);
      const had = watches.get(key);
      if (had) had.set(a.rules);
      else watches.set(key, new Watch(a.venue, a.market, a.symbol, a.rules));
    }
  }, [alerts, watches]);

  const any = alerts.length > 0;
  useEffect(() => {
    if (!any) return;
    let running = true;
    let busy = false;
    const check = async () => {
      if (busy) return;
      busy = true;
      for (const w of [...watches.values()]) {
        if (!running) break;
        // Offline or limited: the next round tries again.
        await w.check().catch(() => {});
        await sleep(PACE_MS);
      }
      busy = false;
    };
    const first = setTimeout(() => void check(), 5000);
    const every = setInterval(() => void check(), CHECK_MS);
    return () => {
      running = false;
      clearTimeout(first);
      clearInterval(every);
    };
  }, [any, watches]);

  useEffect(
    () => () => {
      for (const w of watches.values()) w.close();
      watches.clear();
    },
    [watches],
  );
}

/** A chart's market's alerts, for its Order flow menu. */
export function useFlowAlertsControl(
  venue: VenueId,
  market: Market | undefined,
): FlowAlertsControl | undefined {
  const alerts = useAlerts();
  return useMemo(() => {
    if (!market) return undefined;
    const { id, symbol } = market;
    const others = alerts.filter((a) => a.venue !== venue || a.market !== id);
    const nameOf = (a: MarketFlowAlerts) => `${a.symbol} · ${VENUES[a.venue].label}`;
    return {
      rules: rulesFor(alerts, venue, id),
      onRules: (rules) => setFlowAlerts({ venue, market: id, symbol, rules }),
      others: others.map((a) => ({
        key: flowAlertKey(a.venue, a.market),
        name: nameOf(a),
        count: a.rules.on.length,
      })),
      onRemove: (key) => {
        const a = others.find((o) => flowAlertKey(o.venue, o.market) === key);
        if (a) setFlowAlerts({ ...a, rules: { ...a.rules, on: [] } });
      },
      full: others.length >= MAX_MARKETS,
    };
  }, [alerts, venue, market]);
}
