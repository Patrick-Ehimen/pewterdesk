import { readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { GRAPH_TEMPLATES, graphTemplate } from "../src/lib/strategyGraph";

// The canvas's ready-made strategies, as the engine runs them:
// `tests/fixtures/graphs.json` holds each one, and `crates/strategy`'s
// `tests/graphs.rs` checks and backtests every graph in it. This keeps the
// file in step with `graphTemplate`; `UPDATE_FIXTURES=1` writes it instead.

const FILE = new URL("../../../tests/fixtures/graphs.json", import.meta.url);

describe("the strategy graph fixtures", () => {
  it("hold every ready-made strategy as the canvas makes it", () => {
    const now = Object.fromEntries(GRAPH_TEMPLATES.map((id) => [id, graphTemplate(id)]));
    if (process.env.UPDATE_FIXTURES) {
      writeFileSync(FILE, `${JSON.stringify({ version: 1, graphs: now }, null, 2)}\n`);
      return;
    }
    const kept = JSON.parse(readFileSync(FILE, "utf8")) as { graphs: Record<string, unknown> };
    expect(kept.graphs).toEqual(now);
  });
});
