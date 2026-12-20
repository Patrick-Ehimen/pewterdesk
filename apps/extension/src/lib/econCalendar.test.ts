import { describe, expect, it } from "vitest";
import { isoTime, parseEvents, plain } from "./econCalendar";

describe("plain", () => {
  it("strips markup and bounds text, as the app's does", () => {
    expect(plain("&lt;b&gt;Bold&lt;/b&gt; move", 80)).toBe("Bold move");
    expect(plain("a\u0007\n\n  b", 80)).toBe("a b");
    expect(plain("AT&T & co &bogus; done", 80)).toBe("AT&T & co &bogus; done");
    expect(plain("abcdef", 3)).toBe("abc");
  });
});

describe("isoTime", () => {
  it("reads the feed's offsets", () => {
    expect(isoTime("2026-12-16T08:30:00-05:00")).toBe(Date.UTC(2026, 11, 16, 13, 30));
    expect(isoTime("2026-12-16T13:30:00Z")).toBe(Date.UTC(2026, 11, 16, 13, 30));
    expect(isoTime("2026-12-16T13:30:00.5+01:00")).toBe(Date.UTC(2026, 11, 16, 12, 30, 0, 500));
  });
  it("refuses anything else", () => {
    expect(isoTime("2026-12-16 13:30")).toBeUndefined();
    expect(isoTime("2026-13-16T13:30:00Z")).toBeUndefined();
    expect(isoTime("tomorrow")).toBeUndefined();
  });
});

describe("parseEvents", () => {
  it("keeps what it can read, soonest first", () => {
    const events = parseEvents(
      JSON.stringify([
        {
          title: "CPI m/m",
          country: "USD",
          date: "2026-12-16T08:30:00-05:00",
          impact: "High",
          forecast: "0.3%",
          previous: "0.2%",
        },
        {
          title: "Bank Holiday",
          country: "all",
          date: "2026-12-14T00:00:00-05:00",
          impact: "Holiday",
        },
        { title: "", country: "USD", date: "2026-12-16T08:30:00-05:00", impact: "High" },
        { title: "Odd", country: "US", date: "2026-12-16T08:30:00-05:00", impact: "High" },
        { title: "Odd", country: "USD", date: "soon", impact: "High" },
        { title: "Odd", country: "USD", date: "2026-12-16T08:30:00-05:00", impact: "Huge" },
        "junk",
      ]),
    );
    expect(events).toEqual([
      {
        title: "Bank Holiday",
        currency: "All",
        time: Date.UTC(2026, 11, 14, 5),
        impact: "holiday",
        forecast: null,
        previous: null,
      },
      {
        title: "CPI m/m",
        currency: "USD",
        time: Date.UTC(2026, 11, 16, 13, 30),
        impact: "high",
        forecast: "0.3%",
        previous: "0.2%",
      },
    ]);
  });
  it("refuses a feed that isn't a list", () => {
    expect(() => parseEvents("{}")).toThrow();
  });
});
