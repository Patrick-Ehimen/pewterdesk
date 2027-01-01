import { describe, expect, it } from "vitest";
import { placeBy } from "./placeList";

const room = { width: 1000, height: 800 };
const list = { width: 200, height: 300 };

describe("placeBy", () => {
  it("opens under the field", () => {
    expect(placeBy({ top: 100, bottom: 130, left: 50 }, list, room)).toEqual({
      top: 134,
      left: 50,
    });
  });
  it("opens above near the foot of the window", () => {
    expect(placeBy({ top: 700, bottom: 730, left: 50 }, list, room)).toEqual({
      top: 396,
      left: 50,
    });
  });
  it("stays inside the window", () => {
    expect(placeBy({ top: 100, bottom: 130, left: 950 }, list, room).left).toBe(792);
    const short = { width: 1000, height: 320 };
    expect(placeBy({ top: 100, bottom: 130, left: 50 }, list, short).top).toBe(12);
  });
});
