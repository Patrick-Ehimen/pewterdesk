import { describe, expect, it } from "vitest";
import {
  limitsOf,
  readRisk,
  setLimits,
  setManagement,
  setSizing,
  setStop,
  sizePreview,
  streakCost,
} from "./graphRisk";
import { graphTemplate, problems } from "./strategyGraph";

describe("a canvas strategy's risk", () => {
  it("reads the entry's profiles", () => {
    const r = readRisk(graphTemplate("bosFvg"));
    expect(r.entries.length).toBeGreaterThan(0);
    expect(r.sizing).toEqual({ type: "balancePct", value: 1 });
    expect(r.stop?.type).toBe("beyondZone");
    expect(r.breakeven).toEqual({ at: 1, lock: 0.1 });
    expect(r.takes).toEqual([]);
  });

  it("writes sizing and the stop back to the nodes", () => {
    let g = setSizing(graphTemplate("turtle"), "kelly", 2);
    g = setStop(g, { type: "atr", value: 2.5 });
    const r = readRisk(g);
    expect(r.sizing).toEqual({ type: "kelly", value: 2 });
    expect(r.stop?.type).toBe("atr");
    expect(r.stop?.value).toBe(2.5);
  });

  it("adds, rewires and takes away break-even, the trail and the ladder", () => {
    const base = graphTemplate("turtle");
    const g = setManagement(base, {
      breakeven: { at: 1, lock: 0 },
      trail: { atr: 3, fromR: 2 },
      takes: [
        { atR: 1, close: 0.4 },
        { atR: 2, close: 0.3 },
      ],
    });
    const r = readRisk(g);
    expect(r.breakeven).toEqual({ at: 1, lock: 0 });
    expect(r.trail).toEqual({ atr: 3, fromR: 2 });
    expect(r.takes).toEqual([
      { atR: 1, close: 0.4 },
      { atR: 2, close: 0.3 },
    ]);
    expect(g.nodes.length).toBe(base.nodes.length + 3);
    expect(problems(g).filter((p) => p.level === "error")).toEqual([]);

    // Changed in place, not added again.
    const again = setManagement(g, { breakeven: { at: 2, lock: 0 }, takes: [] });
    expect(again.nodes.length).toBe(base.nodes.length + 1);
    expect(readRisk(again).breakeven?.at).toBe(2);
    expect(readRisk(again).trail).toBeUndefined();
    // Every wire still ends at a node.
    for (const e of again.edges) {
      expect(again.nodes.some((n) => n.id === e.from)).toBe(true);
      expect(again.nodes.some((n) => n.id === e.to)).toBe(true);
    }
    const none = setManagement(again, { takes: [] });
    expect(none.nodes.length).toBe(base.nodes.length);
  });

  it("keeps the account's limits on the graph and drops empty ones", () => {
    let g = setLimits(graphTemplate("turtle"), {
      maxLeverage: 3,
      margin: "isolated",
      maxShare: 0.25,
      guards: { dailyLoss: 0.03 },
    });
    expect(limitsOf(g)).toEqual({
      maxLeverage: 3,
      margin: "isolated",
      maxShare: 0.25,
      guards: { dailyLoss: 0.03 },
    });
    g = setLimits(g, { guards: { dailyLoss: undefined }, maxShare: undefined });
    expect("guards" in g).toBe(false);
    expect("maxShare" in g).toBe(false);
  });

  it("sizes a trade as the engine does", () => {
    const g = setStop(setSizing(graphTemplate("turtle"), "balancePct", 1), {
      type: "pctOfPrice",
      value: 2,
    });
    const p = sizePreview(readRisk(g), limitsOf(g), 10_000, 100, 1);
    // 1% of 10,000 at a stop 2 away: 50 units, 5,000 of notional.
    expect(p?.size).toBeCloseTo(50);
    expect(p?.risk).toBeCloseTo(0.01);
    // Capped by the leverage.
    const capped = sizePreview(
      readRisk(setSizing(g, "equityPct", 1000)),
      { ...limitsOf(g), maxLeverage: 2 },
      10_000,
      100,
      1,
    );
    expect(capped?.notional).toBeCloseTo(20_000);
  });

  it("counts what a run of losses costs", () => {
    expect(streakCost(0.01, 5)).toBeCloseTo(-0.049, 3);
  });
});

describe("the loss at the stop", () => {
  it("is known from the sizing alone where it says so", async () => {
    const { riskAtStop } = await import("./graphRisk");
    const g = graphTemplate("bosFvg");
    expect(riskAtStop(readRisk(g), 10_000)).toBe(0.01);
    expect(riskAtStop(readRisk(setSizing(g, "fixedUsd", 250)), 10_000)).toBe(0.025);
    expect(riskAtStop(readRisk(setSizing(g, "equityPct", 50)), 10_000)).toBeUndefined();
  });
});
