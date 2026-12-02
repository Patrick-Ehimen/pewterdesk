import type { Guards, MarginMode } from "@pewterdesk/core";
import {
  type Graph,
  type GraphEdge,
  type GraphNode,
  NODE_W,
  newNode,
  newNodeId,
  paramOf,
} from "./strategyGraph";
import type { RulesView } from "./tradingRules";

/**
 * A canvas strategy's risk as one form reads it: how each entry is sized,
 * stopped and taken off (its Create Entry's profile nodes), and the account's
 * limits the graph carries itself. Writing it back changes those nodes'
 * settings, and adds, wires or takes away the management ones (break-even,
 * trail, the take-profit ladder), so the canvas and the form stay one
 * strategy.
 */

export const SIZINGS = [
  "balancePct",
  "equityPct",
  "fixedUsd",
  "fixedSize",
  "volTarget",
  "kelly",
] as const;
export type SizingType = (typeof SIZINGS)[number];

/** The stops the form offers; a zone or a level is set on the canvas. */
export const FORM_STOPS = ["pctOfPrice", "atr", "beyondSwing"] as const;
export type StopType = "pctOfPrice" | "atr" | "beyondZone" | "beyondSwing" | "level";

/** One part taken off at a profit: at `atR`, `close` of the opening size (0.4 = 40%). */
export interface TakeStep {
  atR: number;
  close: number;
}

export interface GraphRisk {
  /** The Create Entry nodes the form sets. */
  entries: string[];
  sizing?: { type: SizingType; value: number };
  stop?: { type: StopType; value: number; buffer: number };
  target?: { type: string; value: number };
  breakeven?: { at: number; lock: number };
  trail?: { atr: number; fromR: number };
  takes: TakeStep[];
  /** The entries aren't set alike: the form shows the first and sets them all. */
  mixed: boolean;
}

/** Where an entry's management goes in, each kind to its own. */
const SLOTS = { breakeven: "manage", takeProfits: "scale", trailStop: "trail" } as const;
const MANAGE_INPUTS = ["manage", "scale", "trail"];
const MANAGE_KINDS = new Set(["breakeven", "takeProfits", "trailStop", "partialExit"]);
/** The ladder's three steps, as the node names its settings. */
const LADDER = [
  ["at1", "pct1"],
  ["at2", "pct2"],
  ["at3", "pct3"],
] as const;
export const MAX_TAKES = LADDER.length;

const num = (n: GraphNode, id: string): number => {
  const v = paramOf(n, id);
  return typeof v === "number" ? v : 0;
};
const text = (n: GraphNode, id: string): string => {
  const v = paramOf(n, id);
  return typeof v === "string" ? v : "";
};

/** The node wired into `node.input`. */
function source(g: Graph, node: string, input: string): GraphNode | undefined {
  const e = g.edges.find((x) => x.to === node && x.input === input);
  return e && g.nodes.find((n) => n.id === e.from);
}

/** The nodes wired into an entry's management inputs. */
function managers(g: Graph, entry: string): GraphNode[] {
  return MANAGE_INPUTS.flatMap((i) => {
    const n = source(g, entry, i);
    return n ? [n] : [];
  });
}

/** The take-profit steps a node gives, in order. */
function stepsOf(n: GraphNode): TakeStep[] {
  if (n.kind === "partialExit") {
    const at = num(n, "at");
    const pct = num(n, "pct");
    return at > 0 && pct > 0 ? [{ atR: at, close: pct / 100 }] : [];
  }
  if (n.kind !== "takeProfits") return [];
  return LADDER.flatMap(([a, p]) => {
    const at = num(n, a);
    const pct = num(n, p);
    return at > 0 && pct > 0 ? [{ atR: at, close: pct / 100 }] : [];
  });
}

function readEntry(g: Graph, entry: string): Omit<GraphRisk, "entries" | "mixed"> {
  const risk = source(g, entry, "risk");
  const stop = source(g, entry, "stop");
  const target = source(g, entry, "target");
  const out: Omit<GraphRisk, "entries" | "mixed"> = { takes: [] };
  if (risk?.kind === "riskProfile") {
    out.sizing = { type: text(risk, "type") as SizingType, value: num(risk, "value") };
  }
  if (stop?.kind === "stopProfile") {
    out.stop = {
      type: text(stop, "type") as StopType,
      value: num(stop, "value"),
      buffer: num(stop, "buffer"),
    };
  }
  if (target?.kind === "targetProfile") {
    out.target = { type: text(target, "type"), value: num(target, "value") };
  }
  for (const m of managers(g, entry)) {
    if (m.kind === "breakeven") out.breakeven = { at: num(m, "at"), lock: num(m, "lock") };
    else if (m.kind === "trailStop") out.trail = { atr: num(m, "atr"), fromR: num(m, "from") };
    else out.takes.push(...stepsOf(m));
  }
  return out;
}

export function readRisk(g: Graph): GraphRisk {
  const entries = g.nodes.filter((n) => n.kind === "createEntry").map((n) => n.id);
  const each = entries.map((e) => readEntry(g, e));
  const first = each[0] ?? { takes: [] };
  const key = (r: (typeof each)[number]) => JSON.stringify(r);
  return {
    ...first,
    entries,
    mixed: each.some((r) => key(r) !== key(first)),
  };
}

/** `g` with each listed node's settings changed. */
function setParams(g: Graph, ids: ReadonlySet<string>, params: GraphNode["params"]): Graph {
  return {
    ...g,
    nodes: g.nodes.map((n) => (ids.has(n.id) ? { ...n, params: { ...n.params, ...params } } : n)),
  };
}

/** The profile nodes of `kind` wired into every entry's `input`. */
function sources(g: Graph, input: string, kind: string): Set<string> {
  const ids = new Set<string>();
  for (const e of g.nodes) {
    if (e.kind !== "createEntry") continue;
    const n = source(g, e.id, input);
    if (n?.kind === kind) ids.add(n.id);
  }
  return ids;
}

export function setSizing(g: Graph, type: SizingType, value: number): Graph {
  return setParams(g, sources(g, "risk", "riskProfile"), { type, value });
}

export function setStop(g: Graph, patch: { type?: StopType; value?: number }): Graph {
  return setParams(g, sources(g, "stop", "stopProfile"), patch);
}

export function setTargetValue(g: Graph, value: number): Graph {
  return setParams(g, sources(g, "target", "targetProfile"), { value });
}

export interface Management {
  breakeven?: { at: number; lock: number };
  trail?: { atr: number; fromR: number };
  takes: TakeStep[];
}

const ladderParams = (takes: readonly TakeStep[]): GraphNode["params"] =>
  Object.fromEntries(
    LADDER.flatMap(([a, p], k) => {
      const s = takes[k];
      return [
        [a, s ? s.atR : 0],
        [p, s ? Math.round(s.close * 1000) / 10 : 0],
      ];
    }),
  );

/**
 * `g` with every entry's break-even, trail and take-profit ladder as `m`:
 * the nodes it already has are kept and changed, missing ones added beside
 * the entry, ones no longer wanted taken away (where nothing else reads
 * them), and each wired into its own input.
 */
export function setManagement(g: Graph, m: Management): Graph {
  let nodes = [...g.nodes];
  let edges: GraphEdge[] = [...g.edges];
  const taken = (id: string) => nodes.some((n) => n.id === id);
  const dropped = new Set<string>();
  const want: Record<keyof typeof SLOTS, GraphNode["params"] | undefined> = {
    breakeven: m.breakeven ? { at: m.breakeven.at, lock: m.breakeven.lock } : undefined,
    takeProfits: m.takes.length > 0 ? ladderParams(m.takes.slice(0, MAX_TAKES)) : undefined,
    trailStop: m.trail ? { atr: m.trail.atr, from: m.trail.fromR } : undefined,
  };
  for (const entry of g.nodes.filter((n) => n.kind === "createEntry")) {
    const had = managers({ ...g, nodes, edges }, entry.id);
    edges = edges.filter((e) => !(e.to === entry.id && MANAGE_INPUTS.includes(e.input)));
    let row = 0;
    for (const kind of Object.keys(SLOTS) as (keyof typeof SLOTS)[]) {
      const params = want[kind];
      const old = had.find((n) => n.kind === kind);
      if (!params) {
        if (old) dropped.add(old.id);
        continue;
      }
      let id = old?.id;
      if (id) {
        const keep = id;
        nodes = nodes.map((n) =>
          n.id === keep ? { ...n, params: { ...n.params, ...params } } : n,
        );
      } else {
        id = newNodeId(kind, taken);
        const fresh = newNode(kind, entry.x - NODE_W - 60, entry.y + 230 + row * 150, id);
        nodes.push({ ...fresh, params });
      }
      row += 1;
      edges.push({ from: id, out: "profile", to: entry.id, input: SLOTS[kind] });
    }
    // A single take-profit is now the ladder's first step.
    for (const n of had) if (n.kind === "partialExit") dropped.add(n.id);
  }
  // Take away what was let go and nothing else reads.
  const gone = new Set(
    [...dropped].filter(
      (id) =>
        MANAGE_KINDS.has(nodes.find((n) => n.id === id)?.kind ?? "") &&
        !edges.some((e) => e.from === id),
    ),
  );
  return {
    ...g,
    nodes: nodes.filter((n) => !gone.has(n.id)),
    edges: edges.filter((e) => !gone.has(e.from) && !gone.has(e.to)),
  };
}

// --- The account's limits -------------------------------------------------------

export interface AccountLimits {
  maxLeverage: number;
  margin: MarginMode | undefined;
  /** A trade's margin at most this share of equity (0.25 = 25%). */
  maxShare: number | undefined;
  guards: Guards;
}

export const DEFAULT_LEVERAGE = 10;

export function limitsOf(g: Graph): AccountLimits {
  return {
    maxLeverage: g.maxLeverage ?? DEFAULT_LEVERAGE,
    margin: g.margin,
    maxShare: g.maxShare,
    guards: g.guards ?? {},
  };
}

export function setLimits(g: Graph, patch: Partial<AccountLimits>): Graph {
  const next: Graph = { ...g };
  if ("maxLeverage" in patch) next.maxLeverage = patch.maxLeverage;
  if ("margin" in patch) next.margin = patch.margin;
  if ("maxShare" in patch) next.maxShare = patch.maxShare;
  if ("guards" in patch) {
    const gd = patch.guards ?? {};
    const off = Object.values(gd).every((v) => v === undefined);
    next.guards = off ? undefined : gd;
  }
  // Keep the JSON free of empty keys, as Rust writes it.
  for (const k of ["maxLeverage", "margin", "maxShare", "guards"] as const)
    if (next[k] === undefined) delete next[k];
  return next;
}

/** A trading rules set's limits, as the backtest's guard rails. */
export function guardsFrom(view: RulesView): Guards {
  const r = view.rules;
  return {
    dailyLoss: r.challenge.dailyPct > 0 ? r.challenge.dailyPct / 100 : undefined,
    maxDrawdown: r.challenge.maxPct > 0 ? r.challenge.maxPct / 100 : undefined,
    tradesPerDay: r.tradesPerDay > 0 ? r.tradesPerDay : undefined,
    coolOff:
      r.coolOff.losses > 0 && r.coolOff.minutes > 0
        ? { losses: r.coolOff.losses, hours: r.coolOff.minutes / 60 }
        : undefined,
  };
}

export const sameGuards = (a: Guards, b: Guards) =>
  a.dailyLoss === b.dailyLoss &&
  a.maxDrawdown === b.maxDrawdown &&
  a.tradesPerDay === b.tradesPerDay &&
  a.coolOff?.losses === b.coolOff?.losses &&
  a.coolOff?.hours === b.coolOff?.hours;

// --- What it comes to -----------------------------------------------------------

/** How far the stop sits from the entry, a fraction of the price; unknown for a zone or level. */
export function stopDistance(
  r: GraphRisk,
  price: number,
  atr: number | undefined,
): number | undefined {
  const s = r.stop;
  if (!s || !(price > 0)) return undefined;
  switch (s.type) {
    case "pctOfPrice":
      return s.value / 100;
    case "atr":
      return atr ? (s.value * atr) / price : undefined;
    case "beyondSwing":
      // Beyond the last ten candles' extreme: about two ATRs, plus the buffer.
      return atr ? ((2 + s.buffer) * atr) / price : undefined;
    default:
      return undefined;
  }
}

export interface SizePreview {
  notional: number;
  size: number;
  /** Notional over equity. */
  leverage: number;
  /** The share of equity lost at the stop. */
  risk: number;
  stopAt?: number;
  liquidation?: number;
  /** How much further the liquidation is than the stop. */
  further?: number;
}

/**
 * One long trade's size and liquidation on `equity` at `price`, as the
 * engine works them out (`graph/run.rs`), with `atr` the market's typical
 * candle; Kelly at half its most, as it starts.
 */
export function sizePreview(
  r: GraphRisk,
  limits: AccountLimits,
  equity: number,
  price: number,
  atr: number | undefined,
): SizePreview | undefined {
  const s = r.sizing;
  if (!s || !(equity > 0 && price > 0)) return undefined;
  const dist = stopDistance(r, price, atr);
  const stopUnits = dist !== undefined ? dist * price : undefined;
  let size: number | undefined;
  switch (s.type) {
    case "balancePct":
      size = stopUnits ? (equity * s.value) / 100 / stopUnits : undefined;
      break;
    case "equityPct":
      size = (equity * s.value) / 100 / price;
      break;
    case "fixedUsd":
      size = stopUnits ? s.value / stopUnits : undefined;
      break;
    case "fixedSize":
      size = s.value;
      break;
    case "volTarget":
      size = atr ? (equity * s.value) / 100 / atr : undefined;
      break;
    case "kelly":
      size = stopUnits ? (equity * s.value) / 200 / stopUnits : undefined;
      break;
  }
  if (size === undefined || !Number.isFinite(size) || size <= 0) return undefined;
  const lev = limits.maxLeverage > 0 ? limits.maxLeverage : DEFAULT_LEVERAGE;
  size = Math.min(size, (equity * lev) / price);
  if (limits.maxShare) size = Math.min(size, (equity * limits.maxShare * lev) / price);
  const notional = size * price;
  const MAINTENANCE = 0.005;
  const liquidation =
    limits.margin === "isolated"
      ? price * (1 - (1 / Math.max(1, lev) - MAINTENANCE))
      : limits.margin === "cross"
        ? price - Math.max(0, equity - notional * MAINTENANCE) / size
        : price * (1 - (1 / Math.max(1, notional / equity) - MAINTENANCE));
  const stopAt = dist !== undefined ? price * (1 - dist) : undefined;
  const liq = Number.isFinite(liquidation) && liquidation > 0 ? liquidation : undefined;
  return {
    notional,
    size,
    leverage: notional / equity,
    risk: stopUnits !== undefined ? (size * stopUnits) / equity : 0,
    stopAt,
    liquidation: liq,
    further:
      liq !== undefined && stopAt !== undefined && price > stopAt
        ? (price - liq) / (price - stopAt)
        : undefined,
  };
}

/**
 * The share of equity a trade loses at its stop where the sizing says so
 * whatever the stop's distance (a %, Kelly as it starts, a fixed $); else
 * undefined, to be worked out from a size.
 */
export function riskAtStop(r: GraphRisk, equity: number): number | undefined {
  const s = r.sizing;
  if (!s || !(equity > 0)) return undefined;
  if (s.type === "balancePct") return s.value / 100;
  if (s.type === "kelly") return s.value / 200;
  if (s.type === "fixedUsd") return s.value / equity;
  return undefined;
}

/** What `n` losses in a row at `risk` a trade take off the account, compounded. */
export const streakCost = (risk: number, n: number) => (1 - risk) ** n - 1;
