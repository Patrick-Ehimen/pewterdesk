import { describe, expect, it } from "vitest";
import { asSavedRun } from "./backtestRuns";

const run = {
  bars: [],
  trades: [],
  equity: [],
  buyHold: [],
  holdOutFrom: 0,
  barsInMarket: 0,
  asked: [],
};

describe("asSavedRun", () => {
  it("takes a run as it was saved", () => {
    const v = { at: 1, version: 2, parts: [{ market: "BTC", run }] };
    expect(asSavedRun(v)).toEqual(v);
  });

  it("refuses anything else", () => {
    expect(asSavedRun(null)).toBeUndefined();
    expect(asSavedRun({ at: 1, version: 2, parts: [] })).toBeUndefined();
    expect(asSavedRun({ at: "1", version: 2, parts: [{ market: "BTC", run }] })).toBeUndefined();
    expect(
      asSavedRun({ at: 1, version: 2, parts: [{ market: "BTC", run: { bars: [] } }] }),
    ).toBeUndefined();
  });
});
