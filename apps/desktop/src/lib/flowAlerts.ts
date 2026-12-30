import type { VenueId } from "@pewterdesk/core";
import { DEFAULT_FLOW_ALERTS, type FlowAlertRules, flowAlertRulesFrom } from "@pewterdesk/ui";
import { isVenue } from "./venues";

// Which markets have order flow alerts, and which. Kept on this machine and
// shared by every chart and window: a popped-out chart sets them, the main
// window watches (`hooks/useFlowAlerts.ts`). They only ever notify.

const KEY = "pd.flowAlerts";
/** Markets watched at most: each is read again every minute. */
export const MAX_MARKETS = 10;

export interface MarketFlowAlerts {
  venue: VenueId;
  market: string;
  symbol: string;
  rules: FlowAlertRules;
}

export const flowAlertKey = (venue: VenueId, market: string) => `${venue}:${market}`;

export function parseFlowAlerts(raw: string | null): MarketFlowAlerts[] {
  try {
    const parsed: unknown = JSON.parse(raw ?? "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed
      .flatMap((v: Partial<MarketFlowAlerts> | null) => {
        if (!v || typeof v.venue !== "string" || !isVenue(v.venue) || typeof v.market !== "string")
          return [];
        const rules = flowAlertRulesFrom(v.rules);
        const symbol = typeof v.symbol === "string" ? v.symbol : v.market;
        return rules.on.length > 0 ? [{ venue: v.venue, market: v.market, symbol, rules }] : [];
      })
      .slice(0, MAX_MARKETS);
  } catch {
    return [];
  }
}

const read = () => {
  try {
    return parseFlowAlerts(localStorage.getItem(KEY));
  } catch {
    return [];
  }
};

let alerts: readonly MarketFlowAlerts[] | undefined;
const listeners = new Set<() => void>();
const tell = () => {
  for (const l of listeners) l();
};

export function flowAlerts(): readonly MarketFlowAlerts[] {
  alerts ??= read();
  return alerts;
}

export function subscribeFlowAlerts(listener: () => void): () => void {
  if (listeners.size === 0) window.addEventListener("storage", onStorage);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) window.removeEventListener("storage", onStorage);
  };
}
function onStorage(e: StorageEvent) {
  if (e.key !== KEY && e.key !== null) return;
  alerts = read();
  tell();
}

/** `all` with one market's rules set; a market with none on leaves the list. */
export function withRules(
  all: readonly MarketFlowAlerts[],
  entry: MarketFlowAlerts,
): MarketFlowAlerts[] {
  const same = (a: MarketFlowAlerts) => a.venue === entry.venue && a.market === entry.market;
  const at = all.findIndex(same);
  if (entry.rules.on.length === 0) return all.filter((a) => !same(a));
  if (at >= 0) return all.map((a, i) => (i === at ? entry : a));
  return all.length >= MAX_MARKETS ? [...all] : [...all, entry];
}

export function setFlowAlerts(entry: MarketFlowAlerts) {
  // Another window may have changed them since.
  alerts = withRules(read(), entry);
  try {
    localStorage.setItem(KEY, JSON.stringify(alerts));
  } catch {
    // Storage unavailable: they hold while the app is open.
  }
  tell();
}

export const rulesFor = (
  all: readonly MarketFlowAlerts[],
  venue: VenueId,
  market: string,
): FlowAlertRules =>
  all.find((a) => a.venue === venue && a.market === market)?.rules ?? DEFAULT_FLOW_ALERTS;
