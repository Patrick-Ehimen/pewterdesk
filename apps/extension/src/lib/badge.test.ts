import { describe, expect, it } from "vitest";
import { badgeFor } from "./badge";
import { badgePrice } from "./format";

const base = { mode: "change" as const, colorblind: false };

describe("badgeFor", () => {
  it("shows the change in four characters at most", () => {
    expect(badgeFor({ ...base, change: 0.0241 }).text).toBe("+2.4");
    expect(badgeFor({ ...base, change: -0.0184 }).text).toBe("−1.8");
    expect(badgeFor({ ...base, change: 0.3142 }).text).toBe("+31");
    for (const change of [0.0001, -0.999, 9.99]) {
      expect(badgeFor({ ...base, change }).text.length).toBeLessThanOrEqual(4);
    }
  });

  it("says stale rather than freeze", () => {
    expect(badgeFor({ ...base }).text).toBe("···");
    expect(badgeFor({ ...base, mode: "none", change: 0.02 }).text).toBe("");
  });

  it("swaps colours for colourblind traders", () => {
    const plain = badgeFor({ ...base, change: 0.01 }).color;
    const cb = badgeFor({ ...base, change: 0.01, colorblind: true }).color;
    expect(plain).not.toBe(cb);
  });
});

describe("badgePrice", () => {
  it("fits any price in four characters", () => {
    expect(badgePrice(98_412.5)).toBe("98k");
    expect(badgePrice(3612.4)).toBe("3612");
    expect(badgePrice(38.214)).toBe("38.2");
    expect(badgePrice(0.01823)).toBe(".018");
    for (const p of [1_234_567, 98_412.5, 12_345, 212.06, 1.284, 0.39]) {
      expect(badgePrice(p).length).toBeLessThanOrEqual(4);
    }
  });
});
