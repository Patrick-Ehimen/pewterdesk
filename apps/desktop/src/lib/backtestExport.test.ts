import type { RunResult } from "@pewterdesk/core";
import { describe, expect, it } from "vitest";
import { figuresOf, reportText } from "./backtestExport";
import type { LabStrategy } from "./backtestLab";

const DAY = 86_400_000;
const run: RunResult = {
  bars: Array.from({ length: 60 }, (_, i) => ({
    time: Date.UTC(2026, 0, 1) + i * DAY,
    open: 100,
    high: 100,
    low: 100,
    close: 100 + i,
  })),
  equity: Array.from({ length: 60 }, (_, i) => 10_000 + i * 10),
  buyHold: Array.from({ length: 60 }, (_, i) => 10_000 + i * 100),
  holdOutFrom: 50,
  barsInMarket: 30,
  trades: [],
  asked: [],
};
const strategy = { name: "Test", interval: "1d", venue: "bybit" } as LabStrategy;

describe("the report as text", () => {
  it("says what it made, against holding, and where", () => {
    const f = figuresOf(strategy, run, "BTCUSDT");
    expect(f.ret).toBeCloseTo(0.059);
    expect(f.heldOut).toBeDefined();
    const text = reportText(f);
    expect(text).toContain("Test");
    expect(text).toContain("BTCUSDT · 1d · bybit");
    expect(text).toContain("+5.9%");
    expect(text.split("\n").length).toBeGreaterThan(8);
  });
});
