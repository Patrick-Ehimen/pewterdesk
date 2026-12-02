import { GRAPH_NODES } from "@pewterdesk/core";
import { type MessageKey, t } from "@pewterdesk/ui";
import { describe, expect, it } from "vitest";
import {
  bounds,
  CATEGORIES,
  connect,
  errorsOf,
  GRAPH_TEMPLATES,
  getGraphParam,
  graphFromJson,
  graphParams,
  graphTemplate,
  heightOf,
  outline,
  portPoint,
  problems,
  setGraphParam,
  widthOf,
} from "./strategyGraph";

const has = (key: string) => typeof t(key as MessageKey) === "string";

describe("the catalogue's words", () => {
  it("names every node, group, input, output and choice the engine has", () => {
    const missing: string[] = [];
    const need = (key: string) => has(key) || missing.push(key);
    for (const n of GRAPH_NODES) {
      need(`bt.g.node.${n.kind}`);
      need(`bt.g.desc.${n.kind}`);
      need(`bt.g.cat.${n.category}`);
      for (const i of n.inputs) {
        need(`bt.g.in.${i.id}`);
        if (i.param?.kind === "choice" || i.param?.kind === "days")
          for (const o of i.param.options) need(`bt.g.opt.${o}`);
      }
      for (const o of n.outputs) need(`bt.g.out.${o.id}`);
      for (const x of n.execOut) need(`bt.g.x.${x}`);
    }
    expect(missing).toEqual([]);
  });

  it("has a palette group for every category", () => {
    const cats = new Set(CATEGORIES.map((c) => c.id));
    for (const n of GRAPH_NODES) expect(cats.has(n.category)).toBe(true);
  });
});

describe("the ready-made strategies", () => {
  it.each([...GRAPH_TEMPLATES, "blank" as const])("%s is laid out without overlaps", (id) => {
    const g = graphTemplate(id);
    for (const a of g.nodes)
      for (const b of g.nodes) {
        if (a === b) continue;
        const apart =
          a.x + widthOf(a.kind) <= b.x ||
          b.x + widthOf(b.kind) <= a.x ||
          a.y + heightOf(a.kind) <= b.y ||
          b.y + heightOf(b.kind) <= a.y;
        expect(apart, `${a.id} on ${b.id}`).toBe(true);
      }
  });

  it.each(GRAPH_TEMPLATES)("%s runs as it is", (id) => {
    expect(errorsOf(graphTemplate(id))).toEqual([]);
    expect(outline(graphTemplate(id)).length).toBeGreaterThan(3);
  });

  it("starts blank with an event and asks for an order", () => {
    const p = problems(graphTemplate("blank")).map((x) => x.text);
    expect(p).toContain(t("bt.g.p.noOrder"));
  });
});

describe("wiring", () => {
  const g = graphTemplate("donchian");

  it("refuses a wire between different things", () => {
    const r = connect(g, "price", "value", "branch", "condition");
    expect("error" in r && r.error).toBeTruthy();
  });

  it("gives a data input one wire, replacing the last", () => {
    const r = connect(g, "channel", "lower", "breakout", "b");
    if ("error" in r) throw new Error(r.error);
    const into = r.edges.filter((e) => e.to === "breakout" && e.input === "b");
    expect(into).toEqual([{ from: "channel", out: "lower", to: "breakout", input: "b" }]);
  });

  it("puts a port at the node's edge", () => {
    const n = g.nodes.find((x) => x.id === "channel");
    if (!n) throw new Error("no channel");
    const p = portPoint(n, "upper", "out");
    expect(p?.x).toBe(n.x + widthOf(n.kind));
    expect(p && p.y > n.y && p.y < n.y + heightOf(n.kind)).toBe(true);
    expect(bounds(g).w).toBeGreaterThan(0);
  });
});

describe("the optimizer's settings", () => {
  it("lists numbers no wire stands in for, and sets them as the engine does", () => {
    const g = graphTemplate("donchian");
    const names = graphParams(g).map((p) => p.name);
    expect(names).toContain("channel.length");
    expect(names).not.toContain("breakout.b");
    const next = setGraphParam(g, "channel.length", 33.6);
    expect(getGraphParam(next, "channel.length")).toBe(34);
    expect(getGraphParam(g, "channel.length")).toBe(20);
  });
});

describe("files", () => {
  it("reads a graph back, and refuses what isn't one", () => {
    const g = graphTemplate("asia");
    expect(graphFromJson(JSON.stringify(g))?.nodes.length).toBe(g.nodes.length);
    expect(graphFromJson(JSON.stringify({ strategy: g }))?.edges.length).toBe(g.edges.length);
    expect(graphFromJson("{}")).toBeUndefined();
    expect(
      graphFromJson(
        JSON.stringify({ nodes: [{ id: "x", kind: "telepathy", x: 0, y: 0 }], edges: [] }),
      ),
    ).toBeUndefined();
  });
});
