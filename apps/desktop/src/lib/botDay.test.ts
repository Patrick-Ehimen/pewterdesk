import { beforeEach, describe, expect, it, vi } from "vitest";
import { recordDay, sayYesterday } from "./botDay";

// The tests run without a browser: a storage of their own.
const store = new Map<string, string>();
vi.stubGlobal("localStorage", {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => store.set(k, v),
  removeItem: (k: string) => store.delete(k),
  clear: () => store.clear(),
});

const DAY = 86_400_000;
const at = (day: number, hour = 12) => day * DAY + hour * 3_600_000;

describe("the bots' day", () => {
  beforeEach(() => localStorage.clear());

  it("says how yesterday went once, the first time it sees today", () => {
    recordDay([{ id: "a", mode: "live", pnlToday: -40, trades: 10 }], at(100, 1));
    recordDay([{ id: "a", mode: "live", pnlToday: -55, trades: 13 }], at(100, 20));
    recordDay([{ id: "b", mode: "paper", pnlToday: 12, trades: 2 }], at(100, 21));
    expect(sayYesterday(at(100, 23))).toBeUndefined();
    const said = sayYesterday(at(101, 0));
    expect(said?.body).toContain("−$55");
    expect(said?.body).toContain("+$12");
    expect(said?.body).toContain("3 trades");
    expect(said?.tone).toBe("warn");
    expect(sayYesterday(at(101, 1))).toBeUndefined();
  });

  it("keeps yesterday's to be said before starting today's", () => {
    recordDay([{ id: "a", mode: "paper", pnlToday: 5, trades: 1 }], at(100));
    recordDay([{ id: "a", mode: "paper", pnlToday: 0, trades: 1 }], at(101, 0));
    expect(sayYesterday(at(101, 0))?.body).toContain("+$5");
  });
});
