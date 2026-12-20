import { describe, expect, it } from "vitest";
import { apr, pct, usd } from "./format";

describe("usd", () => {
  it("steps up a unit when rounding reaches the next", () => {
    expect(usd(999_960)).toBe("$1.0M");
    expect(usd(999.7)).toBe("$1.0k");
    expect(usd(412_800_000)).toBe("$412.8M");
    expect(usd(1_210_000_000)).toBe("$1.21B");
    expect(usd(9_400)).toBe("$9.4k");
    expect(usd(294)).toBe("$294");
  });
});

describe("pct and apr", () => {
  it("signs with a real minus and annualises by the interval", () => {
    expect(pct(0.0241)).toBe("+2.41%");
    expect(pct(-0.0184)).toBe("−1.84%");
    expect(apr(0.0001, 28_800)).toBeCloseTo(0.1095, 4);
  });
});
