import { describe, expect, it } from "vitest";
import {
  afterShown,
  loadQuoteState,
  ownQuotes,
  pickQuote,
  QUOTE_EVERY_MS,
  QUOTES,
  type Quote,
  quoteDue,
  quoteKey,
  quotePool,
  saveQuoteState,
  withHidden,
} from "./tradingQuotes";

const memory = () => {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => m.set(k, v),
  };
};

describe("ownQuotes", () => {
  it("takes every line written as a quote, and nothing else", () => {
    const quotes = ownQuotes([
      "Goals 2027\n> Cut losses, let winners run\n- not a quote\n  > Size down after two losses",
      "> \n>no space is not a quote",
    ]);
    expect(quotes).toEqual([
      { kind: "own", text: "Cut losses, let winners run", source: undefined },
      { kind: "own", text: "Size down after two losses", source: undefined },
    ]);
  });

  it("reads a trailing dash and a name as the source", () => {
    expect(ownQuotes(["> “Plan the trade, trade the plan” — Old desk saying"])).toEqual([
      { kind: "own", text: "Plan the trade, trade the plan", source: "Old desk saying" },
    ]);
    expect(ownQuotes(["> Patience pays - Me"])[0]).toMatchObject({ source: "Me" });
  });

  it("keeps a dash inside the words", () => {
    expect(ownQuotes(["> risk - reward first, always"])[0]).toMatchObject({
      text: "risk - reward first, always",
      source: undefined,
    });
  });

  it("drops a repeat and bounds the length", () => {
    expect(ownQuotes(["> Same", "> same"])).toHaveLength(1);
    const long = ownQuotes([`> ${"x".repeat(500)}`])[0];
    expect(long?.kind === "own" && long.text.length).toBe(280);
  });
});

describe("pickQuote", () => {
  const pool = quotePool(["> Mine"]);

  it("draws from the built-in quotes and the trader's own", () => {
    expect(pool).toHaveLength(QUOTES.length + 1);
    expect(pickQuote(pool, [], () => 0.9999)).toEqual({
      kind: "own",
      text: "Mine",
      source: undefined,
    });
  });

  it("leaves out what showed lately while another is left", () => {
    const recent = pool.slice(1).map(quoteKey);
    expect(pickQuote(pool, recent, () => 0.5)).toEqual(pool[0]);
  });

  it("takes any once every one has shown lately, and nothing from nothing", () => {
    expect(pickQuote(pool, pool.map(quoteKey), () => 0)).toEqual(pool[0]);
    expect(pickQuote([], [])).toBeUndefined();
  });
});

describe("when a quote is due", () => {
  const now = 1_800_000_000_000;

  it("is due at first, and 6 hours after the last", () => {
    expect(quoteDue({ last: 0, recent: [], hidden: [] }, now)).toBe(true);
    expect(quoteDue({ last: now - QUOTE_EVERY_MS + 1, recent: [], hidden: [] }, now)).toBe(false);
    expect(quoteDue({ last: now - QUOTE_EVERY_MS, recent: [], hidden: [] }, now)).toBe(true);
  });

  it("is due when the last is in the future (the clock went back)", () => {
    expect(quoteDue({ last: now + 60_000, recent: [], hidden: [] }, now)).toBe(true);
  });

  it("remembers what showed, newest first, and round-trips through storage", () => {
    const store = memory();
    const a: Quote = { kind: "own", text: "A" };
    const b: Quote = { kind: "builtin", id: "edge", source: "x" };
    const state = afterShown(afterShown(afterShown(loadQuoteState(store), a, 1), b, 2), a, 3);
    expect(state).toEqual({ last: 3, recent: ["o:a", "b:edge"], hidden: [] });
    saveQuoteState(state, store);
    expect(loadQuoteState(store)).toEqual(state);
  });

  it("reads nonsense as nothing shown yet", () => {
    const store = memory();
    store.setItem("pd.quotes", "{bad");
    expect(loadQuoteState(store)).toEqual({ last: 0, recent: [], hidden: [] });
  });

  it("leaves hidden built-in quotes out of the pool, and keeps the choice", () => {
    const store = memory();
    let state = withHidden(loadQuoteState(store), "edge", true);
    state = withHidden(withHidden(state, "ruleOne", true), "ruleOne", false);
    expect(state.hidden).toEqual(["edge"]);
    saveQuoteState(state, store);
    expect(loadQuoteState(store).hidden).toEqual(["edge"]);
    const pool = quotePool([], state.hidden);
    expect(pool).toHaveLength(QUOTES.length - 1);
    expect(pool.some((q) => q.kind === "builtin" && q.id === "edge")).toBe(false);
  });

  it("drops a hidden id it doesn't know", () => {
    const store = memory();
    store.setItem(
      "pd.quotes",
      JSON.stringify({ last: 1, recent: [], hidden: ["edge", "gone", 3] }),
    );
    expect(loadQuoteState(store).hidden).toEqual(["edge"]);
  });
});
