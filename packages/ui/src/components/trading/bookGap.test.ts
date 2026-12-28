import { describe, expect, it } from "vitest";
import { sampleEnd } from "./OrderFlowLayers";

describe("a book sample on the heatmap", () => {
  it("stands until the next, but not across hours nothing was recorded", () => {
    expect(sampleEnd(0, 60_000, 1e9)).toBe(60_000);
    expect(sampleEnd(0, 8 * 3_600_000, 1e9)).toBe(60_000);
    expect(sampleEnd(0, undefined, 1000)).toBeUndefined();
    expect(sampleEnd(0, undefined, 3_600_000)).toBe(60_000);
  });
});
