import { describe, expect, it } from "vitest";
import type { EventOdds } from "../api/venueClient";
import { favourite, inFilter, oddsSets, subjectName, subjects } from "./eventOdds";

const NOW = 1_000;

const odds: EventOdds[] = [
  { id: 1, kind: "touch", subject: "BTC", low: 60_000, time: 5_000, yes: 0.1 },
  { id: 2, kind: "touch", subject: "BTC", low: 55_000, time: 5_000, yes: 0.3 },
  { id: 3, kind: "above", subject: "xyz:CL", low: 75, time: 2_000, yes: 0.6 },
  { id: 4, kind: "range", question: 7, subject: "BTC", low: 49_000, time: 3_000, yes: 0.2 },
  { id: 5, kind: "range", question: 7, subject: "BTC", high: 49_000, time: 3_000, yes: 0.8 },
  { id: 6, kind: "rate", question: 8, subject: "FOMC", rate: "hike", time: 9_000, yes: 0.02 },
  { id: 7, kind: "rate", question: 8, subject: "FOMC", rate: "hold", time: 9_000, yes: 0.9 },
  { id: 8, kind: "rate", question: 8, subject: "FOMC", rate: "cut", time: 9_000 },
  { id: 9, kind: "above", subject: "ETH", low: 2_000, time: 500, yes: 0.5 },
];

describe("oddsSets", () => {
  it("groups questions and levels, drops settled ones, puts rates first", () => {
    const sets = oddsSets(odds, NOW);
    expect(sets.map((s) => s.key)).toEqual(["q8", "above:xyz:CL:2000", "q7", "touch:BTC:5000"]);
    const [rates, , range, touch] = sets;
    expect(rates?.rows.map((r) => r.rate)).toEqual(["cut", "hold", "hike"]);
    // An open-below bucket sorts first; levels go up.
    expect(range?.rows.map((r) => r.id)).toEqual([5, 4]);
    expect(touch?.rows.map((r) => r.low)).toEqual([55_000, 60_000]);
  });

  it("picks the likeliest quoted row", () => {
    const rates = oddsSets(odds, NOW).find((s) => s.kind === "rate");
    expect(rates && favourite(rates)?.rate).toBe("hold");
  });

  it("filters by subject, a perp's exchange prefix left off", () => {
    const sets = oddsSets(odds, NOW);
    expect(subjectName("xyz:CL")).toBe("CL");
    expect(subjects(sets)).toEqual(["BTC", "rates", "CL"]);
    expect(sets.filter((s) => inFilter(s, "CL")).map((s) => s.key)).toEqual(["above:xyz:CL:2000"]);
    expect(sets.filter((s) => inFilter(s, "rates"))).toHaveLength(1);
    expect(sets.filter((s) => inFilter(s, "all"))).toHaveLength(4);
  });
});
