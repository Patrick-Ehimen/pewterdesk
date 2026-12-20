import { describe, expect, it } from "vitest";
import {
  addList,
  DEFAULT_LISTS,
  MAX_NAME,
  moveList,
  nameProblem,
  removeList,
  renameList,
  toggleCoin,
} from "./lists";

describe("lists", () => {
  it("makes a list under a new name only", () => {
    const { lists, id } = addList(DEFAULT_LISTS, "  TradFi ");
    expect(id).toBeDefined();
    expect(lists.at(-1)).toEqual({ id, name: "TradFi", coins: [] });
    expect(addList(lists, "tradfi").id).toBeUndefined();
    expect(addList(lists, "Starred").id).toBeUndefined();
    expect(addList(lists, "  ").id).toBeUndefined();
    expect(nameProblem("x".repeat(MAX_NAME + 1), lists)).toBe("long");
  });

  it("renames, keeping its own name allowed, and refuses a taken one", () => {
    expect(renameList(DEFAULT_LISTS, "majors", "MAJORS")[0]?.name).toBe("MAJORS");
    expect(renameList(DEFAULT_LISTS, "majors", "Memes")[0]?.name).toBe("Majors");
  });

  it("moves, deletes and toggles coins", () => {
    expect(moveList(DEFAULT_LISTS, "memes", -1).map((l) => l.id)).toEqual(["memes", "majors"]);
    expect(moveList(DEFAULT_LISTS, "majors", -1).map((l) => l.id)).toEqual(["majors", "memes"]);
    expect(removeList(DEFAULT_LISTS, "memes").map((l) => l.id)).toEqual(["majors"]);
    expect(toggleCoin(["BTC"], "ETH")).toEqual(["BTC", "ETH"]);
    expect(toggleCoin(["BTC", "ETH"], "BTC")).toEqual(["ETH"]);
  });
});
