import type { FlowRule } from "@pewterdesk/ui";
import { describe, expect, it } from "vitest";
import { MAX_MARKETS, parseFlowAlerts, withRules } from "./flowAlerts";

const entry = (market: string, on: FlowRule[] = ["delta"]) => ({
  venue: "bybit" as const,
  market,
  symbol: market,
  rules: { on, bigMin: 1000, interval: "15m" as const },
});

describe("order flow alerts kept", () => {
  it("add, change and drop a market's, up to the most watched", () => {
    const one = withRules([], entry("A"));
    expect(withRules(one, entry("A", ["gap"]))[0]?.rules.on).toEqual(["gap"]);
    expect(withRules(one, entry("A", []))).toEqual([]);
    const full = Array.from({ length: MAX_MARKETS }, (_, i) => entry(`M${i}`));
    expect(withRules(full, entry("Z"))).toHaveLength(MAX_MARKETS);
  });

  it("read back only what makes sense", () => {
    const raw = JSON.stringify([entry("A"), { venue: "nope", market: "B" }, null, entry("C", [])]);
    expect(parseFlowAlerts(raw)).toEqual([entry("A")]);
    expect(parseFlowAlerts("{")).toEqual([]);
  });
});
