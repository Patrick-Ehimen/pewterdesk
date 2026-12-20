import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { THEMES } from "./themes";

describe("themes", () => {
  it("offers every theme the app has, in its order", () => {
    const source = readFileSync(
      new URL("../../../desktop/src/hooks/useAppearance.ts", import.meta.url),
      "utf8",
    );
    const list = source.slice(source.indexOf("export const THEMES"), source.indexOf("] as const"));
    const app = [...list.matchAll(/^\s*"([a-z]+)",/gm)].map((m) => m[1]);
    expect(app.length).toBeGreaterThan(20);
    expect([...THEMES]).toEqual(app);
  });
});
