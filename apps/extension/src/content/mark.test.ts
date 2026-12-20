import { describe, expect, it } from "vitest";
import { barsOf } from "./mark";

describe("barsOf", () => {
  it("reads the mark's bars, keeping geometry and a hex fill only", () => {
    const raw = `<svg><rect x="6.000" y="25" width="44" height="6" rx="3" fill="#C9A45C" onload="x"/>
      <rect x="1" y="2" width="3" height="4" fill="url(#g)"/></svg>`;
    expect(barsOf(raw)).toEqual([
      { x: "6.000", y: "25", width: "44", height: "6", rx: "3", fill: "#C9A45C" },
      { x: "1", y: "2", width: "3", height: "4" },
    ]);
  });
});
