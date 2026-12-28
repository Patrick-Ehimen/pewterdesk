import {
  GRAPH_NODES,
  type GraphEdge,
  type GraphInputSpec,
  type GraphNode,
  type GraphNodeSpec,
  type GraphPortType,
  type ParamValue,
  type StrategyGraph,
} from "@pewterdesk/core";
import { type MessageKey, t } from "@pewterdesk/ui";

/**
 * Strategies drawn as nodes, for the Backtest page's canvas. The kinds of
 * node, their ports and settings are the engine's own list (`GRAPH_NODES`,
 * from `crates/strategy`'s `graph::catalogue`), which also runs them; this
 * is what the canvas needs around it: words, sizes, checks as the engine
 * makes them, the optimizer's settings, ready-made strategies and a layout.
 */

export type Graph = StrategyGraph;
export type { GraphEdge, GraphNode, GraphNodeSpec, GraphPortType, ParamValue };

export const SPECS: ReadonlyMap<string, GraphNodeSpec> = new Map(
  GRAPH_NODES.map((n) => [n.kind, n]),
);

/** The palette's groups, in order, each with a hue from the tag palette. */
export const CATEGORIES: readonly { id: string; hue: number; mark: string }[] = [
  { id: "events", hue: 80, mark: "E" },
  { id: "market", hue: 230, mark: "M" },
  { id: "indicators", hue: 260, mark: "I" },
  { id: "structure", hue: 300, mark: "S" },
  { id: "zones", hue: 195, mark: "Z" },
  { id: "volume", hue: 160, mark: "V" },
  { id: "time", hue: 50, mark: "T" },
  { id: "logic", hue: 330, mark: "L" },
  { id: "math", hue: 210, mark: "±" },
  { id: "variables", hue: 120, mark: "x" },
  { id: "profiles", hue: 290, mark: "P" },
  { id: "orders", hue: 25, mark: "O" },
  { id: "positions", hue: 350, mark: "◎" },
  { id: "debug", hue: 100, mark: "✎" },
];
const CAT = new Map(CATEGORIES.map((c) => [c.id, c]));
const UNKNOWN = { id: "debug", hue: 100, mark: "?" };
export const categoryOf = (kind: string) => CAT.get(SPECS.get(kind)?.category ?? "") ?? UNKNOWN;

/** The port types, for the legend (a setting has no wire). */
export const PORT_TYPES: readonly GraphPortType[] = [
  "exec",
  "num",
  "bool",
  "zone",
  "side",
  "profile",
  "order",
];

// --- Words ------------------------------------------------------------------

const say = (key: string) => t(key as MessageKey);
export const nodeName = (kind: string) => say(`bt.g.node.${kind}`);
export const nodeDesc = (kind: string) => say(`bt.g.desc.${kind}`);
export const categoryName = (id: string) => say(`bt.g.cat.${id}`);
export const inputName = (id: string) => say(`bt.g.in.${id}`);
export const outputName = (id: string, exec = false) =>
  say(exec ? `bt.g.x.${id}` : `bt.g.out.${id}`);
export const optionName = (v: string) => say(`bt.g.opt.${v}`);
export const typeName = (ty: GraphPortType) => say(`bt.g.type.${ty}`);

// --- Ports ------------------------------------------------------------------

/** The flow's way into a node. */
export const EXEC_IN = "in";

export function outType(spec: GraphNodeSpec, id: string): GraphPortType | undefined {
  if (spec.execOut.includes(id)) return "exec";
  return spec.outputs.find((o) => o.id === id)?.ty;
}

export function inType(spec: GraphNodeSpec, id: string): GraphPortType | undefined {
  if (id === EXEC_IN) return spec.execIn ? "exec" : undefined;
  const i = spec.inputs.find((x) => x.id === id);
  return i && i.ty !== "setting" ? i.ty : undefined;
}

/** Whether an output of type `out` can be wired into an input of type `into`, as the engine allows. */
export function fits(out: GraphPortType, into: GraphPortType): boolean {
  if (out === "setting" || into === "setting") return false;
  if (out === "exec" || into === "exec") return out === into;
  return out === "any" || into === "any" || out === into;
}

/** A port's colour: the type's, for wires and dots. */
export const portVar = (ty: GraphPortType) => `var(--gx-${ty})`;

// --- Sizes --------------------------------------------------------------------

/**
 * A node's layout, fixed so a wire's ends are worked out, not measured:
 * the CSS (`gx-*` in backtest.css) draws to these same numbers.
 */
export const NODE_W = 240;
export const HEAD = 32;
const PAD_TOP = 6;
const PAD_BOTTOM = 8;
export const ROW = 26;
export const XROW = 24;
export const SEP = 9;
export const NOTE_W = 260;
export const NOTE_H = 132;

/** Where each port sits from a node's top-left, and how tall it is. */
export function layoutOf(spec: GraphNodeSpec): {
  height: number;
  ins: Record<string, number>;
  outs: Record<string, number>;
} {
  const ins: Record<string, number> = {};
  const outs: Record<string, number> = {};
  if (spec.kind === "note") return { height: NOTE_H, ins, outs };
  if (spec.execIn) ins[EXEC_IN] = HEAD / 2;
  const only = spec.execOut.length === 1 ? spec.execOut[0] : undefined;
  if (only !== undefined) outs[only] = HEAD / 2;
  const rows =
    (spec.execOut.length > 1 ? spec.execOut.length : 0) + spec.outputs.length + spec.inputs.length;
  if (rows === 0) return { height: HEAD, ins, outs };
  let y = HEAD + PAD_TOP;
  if (spec.execOut.length > 1) {
    for (const x of spec.execOut) {
      outs[x] = y + XROW / 2;
      y += XROW;
    }
  }
  for (const o of spec.outputs) {
    outs[o.id] = y + ROW / 2;
    y += ROW;
  }
  if (spec.outputs.length > 0 && spec.inputs.length > 0) y += SEP;
  for (const i of spec.inputs) {
    ins[i.id] = y + ROW / 2;
    y += ROW;
  }
  return { height: y + PAD_BOTTOM, ins, outs };
}

const LAYOUTS = new Map(GRAPH_NODES.map((s) => [s.kind, layoutOf(s)]));
export const heightOf = (kind: string) => LAYOUTS.get(kind)?.height ?? HEAD;
export const widthOf = (kind: string) => (kind === "note" ? NOTE_W : NODE_W);

/** A port's point on the canvas. */
export function portPoint(
  n: GraphNode,
  id: string,
  dir: "in" | "out",
): { x: number; y: number } | undefined {
  const l = LAYOUTS.get(n.kind);
  const dy = dir === "in" ? l?.ins[id] : l?.outs[id];
  if (dy === undefined) return undefined;
  return { x: dir === "in" ? n.x : n.x + widthOf(n.kind), y: n.y + dy };
}

// --- Nodes and settings -------------------------------------------------------

export function defaultOf(i: GraphInputSpec): ParamValue | undefined {
  const p = i.param;
  if (!p) return undefined;
  switch (p.kind) {
    case "num":
      return p.default;
    case "days":
      return [...p.default];
    default:
      return p.default;
  }
}

/** A setting's value: as set, else the default. */
export function paramOf(n: GraphNode, id: string): ParamValue | undefined {
  const set = n.params[id];
  if (set !== undefined) return set;
  const i = SPECS.get(n.kind)?.inputs.find((x) => x.id === id);
  return i ? defaultOf(i) : undefined;
}

let seq = 0;
export function newNodeId(kind: string, taken: (id: string) => boolean): string {
  let id: string;
  do {
    seq += 1;
    id = `${kind.slice(0, 6)}${(Date.now() % 1e6).toString(36)}${seq}`;
  } while (taken(id));
  return id;
}

export function newNode(kind: string, x: number, y: number, id: string): GraphNode {
  return { id, kind, params: {}, x: Math.round(x), y: Math.round(y) };
}

export const isWired = (g: Graph, node: string, input: string) =>
  g.edges.some((e) => e.to === node && e.input === input);

/** `g` with a wire from `from.out` to `to.input`; a data input keeps one wire, a flow output one. */
export function connect(
  g: Graph,
  from: string,
  out: string,
  to: string,
  input: string,
): Graph | { error: string } {
  const a = g.nodes.find((n) => n.id === from);
  const b = g.nodes.find((n) => n.id === to);
  const sa = a && SPECS.get(a.kind);
  const sb = b && SPECS.get(b.kind);
  if (!sa || !sb) return { error: "" };
  if (from === to) return { error: t("bt.g.self") };
  const ta = outType(sa, out);
  const tb = inType(sb, input);
  if (!ta || !tb) return { error: "" };
  if (!fits(ta, tb)) return { error: t("bt.g.cantWire", { from: typeName(ta), to: typeName(tb) }) };
  const edges = g.edges.filter((e) =>
    tb === "exec" ? !(e.from === from && e.out === out) : !(e.to === to && e.input === input),
  );
  if (edges.some((e) => e.from === from && e.out === out && e.to === to && e.input === input))
    return g;
  return { ...g, edges: [...edges, { from, out, to, input }] };
}

// --- Checks -------------------------------------------------------------------

export interface Problem {
  level: "error" | "warn";
  text: string;
  node?: string;
}

export const MAX_NODES = 300;
export const MAX_EDGES = 900;

/** Nodes in data order; the node where the data goes round in a circle, if it does. */
function dataOrder(g: Graph): { order: string[]; circle?: string } {
  const deps = new Map<string, string[]>(g.nodes.map((n) => [n.id, []]));
  for (const e of g.edges) if (e.input !== EXEC_IN) deps.get(e.to)?.push(e.from);
  const state = new Map<string, 1 | 2>();
  const order: string[] = [];
  for (const start of g.nodes) {
    if (state.has(start.id)) continue;
    const stack: [string, number][] = [[start.id, 0]];
    state.set(start.id, 1);
    for (let top = stack.at(-1); top; top = stack.at(-1)) {
      const [node, next] = top;
      const dep = deps.get(node)?.[next];
      if (dep !== undefined) {
        top[1] = next + 1;
        const s = state.get(dep);
        if (s === undefined) {
          state.set(dep, 1);
          stack.push([dep, 0]);
        } else if (s === 1) return { order, circle: dep };
      } else {
        state.set(node, 2);
        order.push(node);
        stack.pop();
      }
    }
  }
  return { order };
}

/**
 * What stops the graph running, as the engine's `Graph::check` would say
 * it (errors), and what's likely a mistake though it runs (warnings).
 */
export function problems(g: Graph): Problem[] {
  const out: Problem[] = [];
  if (g.nodes.length > MAX_NODES || g.edges.length > MAX_EDGES)
    out.push({ level: "error", text: t("bt.g.p.tooMany", { nodes: MAX_NODES, wires: MAX_EDGES }) });
  if (!g.nodes.some((n) => SPECS.get(n.kind)?.category === "events"))
    out.push({ level: "error", text: t("bt.g.p.noEvent") });
  if (!g.nodes.some((n) => n.kind === "place"))
    out.push({ level: "error", text: t("bt.g.p.noOrder") });
  for (const n of g.nodes) {
    const spec = SPECS.get(n.kind);
    if (!spec) continue;
    const name = nodeName(n.kind);
    for (const i of spec.inputs) {
      if (i.ty !== "setting" && !i.param && !i.optional && !isWired(g, n.id, i.id))
        out.push({
          level: "error",
          node: n.id,
          text: t("bt.g.p.needs", { node: name, input: inputName(i.id).toLowerCase() }),
        });
    }
    if (spec.execIn && !g.edges.some((e) => e.to === n.id && e.input === EXEC_IN))
      out.push({ level: "warn", node: n.id, text: t("bt.g.p.unreached", { node: name }) });
    const data = !spec.execIn && spec.execOut.length === 0;
    if (data && spec.outputs.length > 0 && !g.edges.some((e) => e.from === n.id))
      out.push({ level: "warn", node: n.id, text: t("bt.g.p.unused", { node: name }) });
    if (spec.liveOnly)
      out.push({ level: "warn", node: n.id, text: t("bt.g.p.liveOnly", { node: name }) });
  }
  const { circle } = dataOrder(g);
  if (circle) {
    const n = g.nodes.find((x) => x.id === circle);
    out.push({
      level: "error",
      node: circle,
      text: t("bt.g.p.circle", { node: n ? nodeName(n.kind) : circle }),
    });
  }
  return out;
}

export const errorsOf = (g: Graph) => problems(g).filter((p) => p.level === "error");

// --- The optimizer ------------------------------------------------------------

export interface GraphParam {
  /** `node.setting`, as the engine's `set_param` takes it. */
  name: string;
  label: string;
  whole: boolean;
  min?: number;
  max?: number;
  step: number;
}

/** Every number setting no wire stands in for: what the optimizer may vary. */
export function graphParams(g: Graph): GraphParam[] {
  const out: GraphParam[] = [];
  for (const n of g.nodes) {
    const spec = SPECS.get(n.kind);
    if (!spec) continue;
    for (const i of spec.inputs) {
      if (i.param?.kind !== "num" || isWired(g, n.id, i.id)) continue;
      out.push({
        name: `${n.id}.${i.id}`,
        label: `${nodeName(n.kind)} · ${inputName(i.id)}`,
        whole: i.param.whole,
        min: i.param.min,
        max: i.param.max,
        step: i.param.step,
      });
    }
  }
  return out;
}

/** "node.setting" as its two halves. */
function halves(s: string, sep: string): [string, string] {
  const at = s.indexOf(sep);
  return at < 0 ? [s, ""] : [s.slice(0, at), s.slice(at + sep.length)];
}

export function getGraphParam(g: Graph, name: string): number {
  const [id, setting] = halves(name, ".");
  const n = g.nodes.find((x) => x.id === id);
  const v = n ? paramOf(n, setting) : undefined;
  return typeof v === "number" ? v : 0;
}

export function setGraphParam(g: Graph, name: string, v: number): Graph {
  const [id, setting] = halves(name, ".");
  const p = graphParams(g).find((x) => x.name === name);
  const value = p?.whole ? Math.max(0, Math.round(v)) : v;
  return {
    ...g,
    nodes: g.nodes.map((n) =>
      n.id === id ? { ...n, params: { ...n.params, [setting]: value } } : n,
    ),
  };
}

// --- Layout -------------------------------------------------------------------

const COL = 300;
const GAP = 28;

/**
 * Columns by what feeds what: each node one column right of the furthest
 * thing wired into it; flow steps first in each column, notes kept where
 * they are.
 */
export function tidy(g: Graph): Graph {
  const into = new Map<string, string[]>(g.nodes.map((n) => [n.id, []]));
  for (const e of g.edges) into.get(e.to)?.push(e.from);
  const depth = new Map<string, number>();
  const visiting = new Set<string>();
  const depthOf = (id: string): number => {
    const known = depth.get(id);
    if (known !== undefined) return known;
    if (visiting.has(id)) return 0;
    visiting.add(id);
    const from = into.get(id) ?? [];
    const d = from.length === 0 ? 0 : 1 + Math.max(...from.map(depthOf));
    visiting.delete(id);
    depth.set(id, d);
    return d;
  };
  const cols = new Map<number, GraphNode[]>();
  for (const n of g.nodes) {
    if (n.kind === "note") continue;
    const d = depthOf(n.id);
    cols.set(d, [...(cols.get(d) ?? []), n]);
  }
  const placed = new Map<string, { x: number; y: number }>();
  for (const [c, list] of [...cols.entries()].sort((a, b) => a[0] - b[0])) {
    const flow = (n: GraphNode) => {
      const s = SPECS.get(n.kind);
      return s && (s.execIn || s.execOut.length > 0) ? 0 : 1;
    };
    // Flow steps on top; the rest near what feeds them.
    const near = (n: GraphNode) => {
      const ys = (into.get(n.id) ?? []).flatMap((f) => {
        const p = placed.get(f);
        return p ? [p.y] : [];
      });
      return ys.length ? ys.reduce((a, b) => a + b, 0) / ys.length : n.y;
    };
    list.sort((a, b) => flow(a) - flow(b) || near(a) - near(b));
    let y = 40;
    for (const n of list) {
      placed.set(n.id, { x: 40 + c * COL, y });
      y += heightOf(n.kind) + GAP;
    }
  }
  return { ...g, nodes: g.nodes.map((n) => ({ ...n, ...(placed.get(n.id) ?? {}) })) };
}

/** The box around every node: x, y, width, height. */
export function bounds(g: Graph): { x: number; y: number; w: number; h: number } {
  if (g.nodes.length === 0) return { x: 0, y: 0, w: 1, h: 1 };
  let x0 = Number.POSITIVE_INFINITY;
  let y0 = Number.POSITIVE_INFINITY;
  let x1 = Number.NEGATIVE_INFINITY;
  let y1 = Number.NEGATIVE_INFINITY;
  for (const n of g.nodes) {
    x0 = Math.min(x0, n.x);
    y0 = Math.min(y0, n.y);
    x1 = Math.max(x1, n.x + widthOf(n.kind));
    y1 = Math.max(y1, n.y + heightOf(n.kind));
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

// --- Reading it back ----------------------------------------------------------

/** One line of the strategy in words: its depth, and its parts. */
export interface Said {
  depth: number;
  node?: string;
  text: string;
}

/** "Buffer ATR×" as "buffer ATR×": mid-sentence, abbreviations kept. */
const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

function settingsText(n: GraphNode): string {
  const spec = SPECS.get(n.kind);
  if (!spec) return "";
  const parts: string[] = [];
  for (const i of spec.inputs) {
    if (!i.param || i.param.kind === "text") continue;
    const v = paramOf(n, i.id);
    if (v === undefined) continue;
    const shown =
      typeof v === "number"
        ? String(v)
        : Array.isArray(v)
          ? v.map(optionName).join(" ")
          : i.param.kind === "time"
            ? v
            : optionName(v);
    parts.push(`${lowerFirst(inputName(i.id))} ${shown}`);
  }
  return parts.join(", ");
}

/** What feeds a data input, as words ("Break of Structure · bullish"). */
function sourceText(g: Graph, node: string, input: string, depth = 0): string {
  const e = g.edges.find((x) => x.to === node && x.input === input);
  const from = e && g.nodes.find((n) => n.id === e.from);
  if (!e || !from) return "?";
  const spec = SPECS.get(from.kind);
  if ((from.kind === "and" || from.kind === "or") && depth < 3) {
    const parts = ["a", "b", "c"]
      .filter((k) => isWired(g, from.id, k))
      .map((k) => sourceText(g, from.id, k, depth + 1));
    return `(${parts.join(` ${nodeName(from.kind)} `)})`;
  }
  if (from.kind === "not" && depth < 3)
    return `${t("bt.g.say.not")} ${sourceText(g, from.id, "a", depth + 1)}`;
  if (from.kind === "sequence" && depth < 3)
    return `(${sourceText(g, from.id, "first", depth + 1)} ${t("bt.g.say.then", { n: String(paramOf(from, "within")) })} ${sourceText(g, from.id, "then", depth + 1)})`;
  const port = spec && spec.outputs.length > 1 ? ` · ${outputName(e.out).toLowerCase()}` : "";
  return `${nodeName(from.kind)}${port}`;
}

/** The strategy read out from each event along its flow. */
export function outline(g: Graph): Said[] {
  const lines: Said[] = [];
  const seen = new Set<string>();
  const walk = (id: string, depth: number, via: string) => {
    const n = g.nodes.find((x) => x.id === id);
    const spec = n && SPECS.get(n.kind);
    if (!n || !spec || seen.has(`${id}:${depth}`) || lines.length > 200) return;
    seen.add(`${id}:${depth}`);
    const s = settingsText(n);
    lines.push({
      depth,
      node: id,
      text: `${via ? `${via} → ` : ""}${nodeName(n.kind)}${s ? ` · ${s}` : ""}`,
    });
    if (n.kind === "branch")
      lines.push({
        depth: depth + 1,
        text: `${t("bt.g.say.when")} ${sourceText(g, n.id, "condition")}`,
      });
    if (n.kind === "place") {
      const e = g.edges.find((x) => x.to === n.id && x.input === "entry");
      const entry = e && g.nodes.find((x) => x.id === e.from);
      if (entry) {
        const side = isWired(g, entry.id, "side")
          ? sourceText(g, entry.id, "side")
          : optionName(String(paramOf(entry, "side")));
        lines.push({ depth: depth + 1, node: entry.id, text: `${t("bt.g.say.order")} · ${side}` });
        for (const k of ["risk", "stop", "target", "manage"]) {
          const pe = g.edges.find((x) => x.to === entry.id && x.input === k);
          const p = pe && g.nodes.find((x) => x.id === pe.from);
          if (p)
            lines.push({
              depth: depth + 2,
              node: p.id,
              text: `${nodeName(p.kind)} · ${settingsText(p)}`,
            });
        }
      }
    }
    const many = spec.execOut.length > 1;
    for (const x of spec.execOut) {
      for (const e of g.edges.filter((y) => y.from === id && y.out === x)) {
        walk(e.to, depth + (many ? 1 : 0), many ? outputName(x, true) : "");
      }
    }
  };
  for (const n of g.nodes) if (SPECS.get(n.kind)?.category === "events") walk(n.id, 0, "");
  return lines;
}

// --- Ready-made strategies ------------------------------------------------------

type NodeDef = [id: string, kind: string, params?: Record<string, ParamValue>];

function build(nodes: NodeDef[], wires: string[], note?: string): Graph {
  const g: Graph = {
    nodes: nodes.map(([id, kind, params]) => ({ id, kind, params: params ?? {}, x: 0, y: 0 })),
    edges: wires.map((w) => {
      const [a, b] = halves(w, ">");
      const [from, out] = halves(a, ".");
      const [to, input] = halves(b, ".");
      return { from, out, to, input };
    }),
  };
  const laid = tidy(g);
  if (!note) return laid;
  const box = bounds(laid);
  return {
    ...laid,
    nodes: [
      ...laid.nodes,
      { id: "note", kind: "note", params: { text: note }, x: box.x, y: box.y + box.h + 60 },
    ],
  };
}

const PROFILE_WIRES = [
  "risk.profile>entry.risk",
  "stop.profile>entry.stop",
  "entry.entry>place.entry",
];

export const GRAPH_TEMPLATES = [
  "bosFvg",
  "demand",
  "asia",
  "turtle",
  "valueArea",
  "chochOb",
  "donchian",
  "deltaBreakout",
  "deltaDivergence",
] as const;
export type GraphTemplate = (typeof GRAPH_TEMPLATES)[number];

/** A ready-made strategy, laid out. */
export function graphTemplate(id: GraphTemplate | "blank"): Graph {
  switch (id) {
    case "blank":
      return { nodes: [{ id: "event", kind: "barClose", params: {}, x: 80, y: 80 }], edges: [] };
    case "bosFvg":
      return build(
        [
          ["event", "barClose"],
          ["hours", "timeFilter", { start: "07:00", end: "20:00" }],
          ["flat", "noPosition"],
          ["branch", "branch"],
          ["place", "place", { type: "limit" }],
          ["swings", "swings", { tf: "1h" }],
          ["bos", "bos", { tf: "1h" }],
          ["fvg", "fairValueGap", { minSize: 0.3 }],
          ["either", "or"],
          ["inZone", "inZone"],
          ["retest", "sequence", { within: 20 }],
          ["risk", "riskProfile", { value: 1 }],
          ["stop", "stopProfile", { type: "beyondZone", buffer: 0.1 }],
          ["target", "targetProfile", { type: "rMultiple", value: 3 }],
          ["be", "breakeven", { at: 1, lock: 0.1 }],
          ["entry", "createEntry", { expiry: 12 }],
        ],
        [
          "event.next>hours.in",
          "hours.true>flat.in",
          "flat.next>branch.in",
          "branch.true>place.in",
          "swings.high>bos.high",
          "swings.low>bos.low",
          "bos.side>fvg.side",
          "fvg.zone>inZone.zone",
          "bos.bull>either.a",
          "bos.bear>either.b",
          "either.result>retest.first",
          "inZone.inside>retest.then",
          "retest.result>branch.condition",
          "fvg.zone>stop.zone",
          "bos.side>entry.side",
          "inZone.mid>entry.price",
          "target.profile>entry.target",
          "be.profile>entry.manage",
          ...PROFILE_WIRES,
        ],
        t("bt.g.tplBody.bosFvg"),
      );
    case "demand":
      return build(
        [
          ["event", "barClose"],
          ["flat", "noPosition"],
          ["branch", "branch"],
          ["place", "place"],
          ["zones", "supplyDemand", { tf: "4h", keep: "fresh" }],
          ["inZone", "inZone"],
          ["trend", "trend", { tf: "4h", method: "emaSlope" }],
          ["rsi", "rsi"],
          ["cooled", "compare", { op: "lt", b: 45 }],
          ["all", "and"],
          ["risk", "riskProfile"],
          ["stop", "stopProfile", { type: "beyondZone" }],
          ["target", "targetProfile", { type: "zone" }],
          ["entry", "createEntry", { side: "buy" }],
        ],
        [
          "event.next>flat.in",
          "flat.next>branch.in",
          "branch.true>place.in",
          "zones.demand>inZone.zone",
          "rsi.value>cooled.a",
          "inZone.inside>all.a",
          "trend.up>all.b",
          "cooled.result>all.c",
          "all.result>branch.condition",
          "zones.demand>stop.zone",
          "zones.supply>target.zone",
          "target.profile>entry.target",
          ...PROFILE_WIRES,
        ],
      );
    case "asia":
      return build(
        [
          ["event", "barClose"],
          ["hours", "timeFilter", { start: "02:00", end: "23:00" }],
          ["branch", "branch"],
          ["flat", "noPosition"],
          ["place", "place"],
          ["session", "session", { session: "asia" }],
          ["quote", "quote"],
          ["cross", "crosses", { dir: "above" }],
          ["risk", "riskProfile"],
          ["stop", "stopProfile", { type: "pctOfPrice", value: 0.6 }],
          ["target", "targetProfile", { type: "pctOfStop", value: 500 }],
          ["entry", "createEntry", { side: "buy" }],
        ],
        [
          "event.next>hours.in",
          "hours.true>branch.in",
          "branch.true>flat.in",
          "flat.next>place.in",
          "quote.ask>cross.a",
          "session.high>cross.b",
          "cross.result>branch.condition",
          "target.profile>entry.target",
          ...PROFILE_WIRES,
        ],
      );
    case "turtle":
      return build(
        [
          ["event", "barClose"],
          ["flat", "noPosition"],
          ["branch", "branch"],
          ["place", "place"],
          ["equal", "equalHighsLows"],
          ["sweep", "liquiditySweep", { pool: "sellSide", reclaim: 3 }],
          ["spike", "volumeSpike"],
          ["all", "and"],
          ["risk", "riskProfile"],
          ["stop", "stopProfile", { type: "beyondSwing" }],
          ["target", "targetProfile", { type: "level" }],
          ["entry", "createEntry", { side: "buy" }],
        ],
        [
          "event.next>flat.in",
          "flat.next>branch.in",
          "branch.true>place.in",
          "equal.lows>sweep.level",
          "sweep.swept>all.a",
          "spike.spike>all.b",
          "all.result>branch.condition",
          "sweep.extreme>stop.level",
          "equal.highs>target.level",
          "target.profile>entry.target",
          ...PROFILE_WIRES,
        ],
      );
    case "valueArea":
      return build(
        [
          ["event", "barClose"],
          ["once", "oncePer", { per: "day" }],
          ["branch", "branch"],
          ["place", "place"],
          ["profile", "volumeProfile", { range: "prevDay" }],
          ["inZone", "inZone", { touch: "close" }],
          ["delta", "delta"],
          ["buying", "compare", { op: "gt", b: 0 }],
          ["all", "and"],
          ["risk", "riskProfile"],
          ["stop", "stopProfile", { type: "atr", value: 1.2 }],
          ["target", "targetProfile", { type: "level" }],
          ["entry", "createEntry", { side: "buy" }],
        ],
        [
          "event.next>branch.in",
          "branch.true>once.in",
          "once.next>place.in",
          "profile.area>inZone.zone",
          "delta.delta>buying.a",
          "inZone.inside>all.a",
          "buying.result>all.b",
          "all.result>branch.condition",
          "profile.poc>target.level",
          "target.profile>entry.target",
          ...PROFILE_WIRES,
        ],
      );
    case "chochOb":
      return build(
        [
          ["event", "barClose"],
          ["flat", "noPosition"],
          ["branch", "branch"],
          ["place", "place", { type: "limit" }],
          ["swings", "swings"],
          ["choch", "choch"],
          ["block", "orderBlock"],
          ["swings4h", "swings", { tf: "4h" }],
          ["pd", "premiumDiscount"],
          ["inDiscount", "inZone"],
          ["all", "and"],
          ["risk", "riskProfile"],
          ["stop", "stopProfile", { type: "beyondZone" }],
          ["target", "targetProfile", { value: 2.5 }],
          ["blockTop", "inZone"],
          ["entry", "createEntry", { side: "buy", expiry: 24 }],
        ],
        [
          "event.next>flat.in",
          "flat.next>branch.in",
          "branch.true>place.in",
          "swings.high>choch.high",
          "swings.low>choch.low",
          "choch.side>block.side",
          "swings4h.high>pd.high",
          "swings4h.low>pd.low",
          "pd.discount>inDiscount.zone",
          "choch.bull>all.a",
          "inDiscount.inside>all.b",
          "block.valid>all.c",
          "all.result>branch.condition",
          "block.zone>stop.zone",
          "block.zone>blockTop.zone",
          "blockTop.top>entry.price",
          "target.profile>entry.target",
          ...PROFILE_WIRES,
        ],
      );
    case "donchian":
      return build(
        [
          ["event", "barClose"],
          ["flat", "noPosition"],
          ["branch", "branch"],
          ["place", "place"],
          ["channel", "donchian"],
          ["price", "price"],
          ["breakout", "crosses", { dir: "above" }],
          ["adx", "adx"],
          ["trending", "compare", { op: "gt", b: 20 }],
          ["all", "and"],
          ["risk", "riskProfile"],
          ["stop", "stopProfile", { type: "atr", value: 2 }],
          ["target", "targetProfile", { type: "trailAtr", value: 3 }],
          ["entry", "createEntry", { side: "buy" }],
        ],
        [
          "event.next>flat.in",
          "flat.next>branch.in",
          "branch.true>place.in",
          "price.value>breakout.a",
          "channel.upper>breakout.b",
          "adx.adx>trending.a",
          "breakout.result>all.a",
          "trending.result>all.b",
          "all.result>branch.condition",
          "target.profile>entry.target",
          ...PROFILE_WIRES,
        ],
      );
    case "deltaBreakout":
      return build(
        [
          ["event", "barClose"],
          ["flat", "noPosition"],
          ["branch", "branch"],
          ["place", "place"],
          ["channel", "donchian"],
          ["price", "price"],
          ["breakout", "crosses", { dir: "above" }],
          ["delta", "delta"],
          ["buying", "compare", { op: "gt", b: 10 }],
          ["all", "and"],
          ["risk", "riskProfile"],
          ["stop", "stopProfile", { type: "atr", value: 2 }],
          ["target", "targetProfile", { type: "trailAtr", value: 3 }],
          ["entry", "createEntry", { side: "buy" }],
        ],
        [
          "event.next>flat.in",
          "flat.next>branch.in",
          "branch.true>place.in",
          "price.value>breakout.a",
          "channel.upper>breakout.b",
          "delta.share>buying.a",
          "breakout.result>all.a",
          "buying.result>all.b",
          "all.result>branch.condition",
          "target.profile>entry.target",
          ...PROFILE_WIRES,
        ],
      );
    case "deltaDivergence":
      return build(
        [
          ["event", "barClose"],
          ["flat", "noPosition"],
          ["branch", "branch"],
          ["place", "place"],
          ["price", "price"],
          ["delta", "delta", { reset: "never" }],
          ["divergence", "divergence", { kind: "regularBull", lookback: 30 }],
          ["buying", "compare", { op: "gt", b: 0 }],
          ["turn", "sequence", { within: 5 }],
          ["risk", "riskProfile"],
          ["stop", "stopProfile", { type: "atr", value: 1.5 }],
          ["target", "targetProfile", { type: "rMultiple", value: 2 }],
          ["entry", "createEntry", { side: "buy" }],
        ],
        [
          "event.next>flat.in",
          "flat.next>branch.in",
          "branch.true>place.in",
          "price.value>divergence.price",
          "delta.cvd>divergence.osc",
          "delta.share>buying.a",
          "divergence.found>turn.first",
          "buying.result>turn.then",
          "turn.result>branch.condition",
          "target.profile>entry.target",
          ...PROFILE_WIRES,
        ],
      );
  }
}

/** A graph from a file, if it reads as one (kinds the catalogue knows). */
export function graphFromJson(text: string): Graph | undefined {
  try {
    const raw = JSON.parse(text) as unknown;
    const g = (
      typeof raw === "object" && raw !== null && "strategy" in raw
        ? (raw as { strategy: unknown }).strategy
        : raw
    ) as Partial<Graph>;
    if (!Array.isArray(g.nodes) || !Array.isArray(g.edges)) return undefined;
    const ok =
      g.nodes.every(
        (n) =>
          typeof n?.id === "string" &&
          typeof n.kind === "string" &&
          SPECS.has(n.kind) &&
          typeof n.x === "number" &&
          typeof n.y === "number",
      ) &&
      g.edges.every(
        (e) =>
          typeof e?.from === "string" &&
          typeof e.out === "string" &&
          typeof e.to === "string" &&
          typeof e.input === "string",
      );
    if (!ok) return undefined;
    return {
      nodes: g.nodes.map((n) => ({ ...n, params: n.params ?? {} })),
      edges: g.edges,
      ...(typeof g.maxLeverage === "number" ? { maxLeverage: g.maxLeverage } : {}),
    };
  } catch {
    return undefined;
  }
}
