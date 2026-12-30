//! Strategies drawn as a graph: nodes wired on the Backtest page's canvas.
//!
//! A node is a kind from the catalogue (`catalogue::nodes`) with its
//! settings; an edge wires one node's output into another's input. Two
//! sorts of wire: the flow (an event, through filters and branches, to an
//! order) and data (numbers, true / false, zones, sides, profiles, orders).
//! Every candle, each data node takes the candle and gives its outputs, in
//! wiring order; then each event that fires walks its flow (`run`).
//!
//! Like the rest of this crate: candles in, intents out, no I/O.

pub mod catalogue;
mod eval;
mod run;
mod structure;

use std::collections::{BTreeMap, HashMap};

use serde::{Deserialize, Serialize};
use ts_rs::TS;

pub use catalogue::{InputSpec, NodeSpec, ParamSpec, PortSpec, PortType};
pub use run::GraphStrategy;

use crate::{Guards, MarginMode, TS_FILE};

/// The most nodes and wires a graph may have.
pub const MAX_NODES: usize = 300;
pub const MAX_EDGES: usize = 900;

/// A strategy as a graph.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export_to = TS_FILE, rename = "StrategyGraph")]
pub struct Graph {
    pub nodes: Vec<GraphNode>,
    pub edges: Vec<GraphEdge>,
    /// Notional at most this many times equity (10 if unset).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub max_leverage: Option<f64>,
    /// How the liquidation price is worked out: isolated on the trade's
    /// own margin (notional ÷ max leverage), cross on the whole account.
    /// Unset: cross, as a graph always was.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub margin: Option<MarginMode>,
    /// One trade's margin (notional ÷ max leverage) at most this share of
    /// equity (0.25 = 25%).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub max_share: Option<f64>,
    /// The account's limits: each keeps a trade from opening, but the
    /// drawdown, which ends the test.
    #[serde(default, skip_serializing_if = "Guards::is_off")]
    #[ts(as = "Option<Guards>", optional)]
    pub guards: Guards,
}

/// One node: a kind from the catalogue, its settings, and where it sits on
/// the canvas (which the strategy doesn't read).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export_to = TS_FILE)]
pub struct GraphNode {
    pub id: String,
    pub kind: String,
    /// Settings by id; one left out takes the catalogue's default.
    #[serde(default)]
    pub params: BTreeMap<String, ParamValue>,
    #[serde(default)]
    pub x: f64,
    #[serde(default)]
    pub y: f64,
}

/// A setting's value: a number, a choice or a time ("07:00"), or a list of
/// choices (weekdays).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(untagged)]
#[ts(export_to = TS_FILE)]
pub enum ParamValue {
    Num(f64),
    Text(String),
    List(Vec<String>),
}

/// A wire from `from`'s output `out` to `to`'s input `input`. The flow's
/// ports are `in` (into a node) and `next`, `true`, `false` (out of one).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export_to = TS_FILE)]
pub struct GraphEdge {
    pub from: String,
    pub out: String,
    pub to: String,
    pub input: String,
}

/// The flow's way into a node.
pub const EXEC_IN: &str = "in";

impl Graph {
    /// Whether the graph can run: every kind known, every wire between
    /// ports that exist and carry the same thing, every required input
    /// wired, the data acyclic, an event and an order. The first problem.
    pub fn check(&self) -> Result<(), String> {
        if self.nodes.len() > MAX_NODES || self.edges.len() > MAX_EDGES {
            return Err(format!("at most {MAX_NODES} nodes and {MAX_EDGES} wires"));
        }
        let specs = catalogue::by_kind();
        let mut ids: HashMap<&str, &NodeSpec> = HashMap::new();
        for n in &self.nodes {
            let spec = specs
                .get(n.kind.as_str())
                .ok_or_else(|| format!("unknown node \"{}\"", n.kind))?;
            if ids.insert(n.id.as_str(), spec).is_some() {
                return Err(format!("two nodes are called \"{}\"", n.id));
            }
            for (k, v) in &n.params {
                let input = spec
                    .inputs
                    .iter()
                    .find(|i| i.id == *k)
                    .ok_or_else(|| format!("{} has no setting \"{k}\"", spec.kind))?;
                if let Some(p) = &input.param {
                    p.accepts(v)
                        .map_err(|e| format!("{} · {}: {e}", spec.kind, input.id))?;
                }
            }
        }
        let mut wired: HashMap<(&str, &str), usize> = HashMap::new();
        for e in &self.edges {
            let from = ids
                .get(e.from.as_str())
                .ok_or_else(|| format!("a wire comes from \"{}\", which isn't there", e.from))?;
            let to = ids
                .get(e.to.as_str())
                .ok_or_else(|| format!("a wire goes to \"{}\", which isn't there", e.to))?;
            let out_ty = from
                .out_type(&e.out)
                .ok_or_else(|| format!("{} has no output \"{}\"", from.kind, e.out))?;
            let in_ty = to
                .in_type(&e.input)
                .ok_or_else(|| format!("{} has no input \"{}\"", to.kind, e.input))?;
            if !out_ty.fits(in_ty) {
                return Err(format!(
                    "{}'s {} can't go into {}'s {}",
                    from.kind, e.out, to.kind, e.input
                ));
            }
            if e.from == e.to {
                return Err(format!("{} is wired into itself", to.kind));
            }
            let count = wired.entry((e.to.as_str(), e.input.as_str())).or_insert(0);
            *count += 1;
            if in_ty != PortType::Exec && *count > 1 {
                return Err(format!("{}'s {} has two wires into it", to.kind, e.input));
            }
        }
        for n in &self.nodes {
            let spec = ids[n.id.as_str()];
            for i in &spec.inputs {
                let needs = i.ty.is_port() && i.param.is_none() && !i.optional;
                if needs && !wired.contains_key(&(n.id.as_str(), i.id.as_str())) {
                    return Err(format!("{} needs its {} wired", spec.kind, i.id));
                }
            }
        }
        if !self
            .nodes
            .iter()
            .any(|n| ids[n.id.as_str()].category == "events")
        {
            return Err("nothing starts it: add an event".into());
        }
        if !self.nodes.iter().any(|n| n.kind == "place") {
            return Err("nothing places an order".into());
        }
        if self
            .max_leverage
            .is_some_and(|l| !(l.is_finite() && l > 0.0))
        {
            return Err("max leverage must be above 0".into());
        }
        if self
            .max_share
            .is_some_and(|s| !(s.is_finite() && s > 0.0 && s <= 1.0))
        {
            return Err("a trade's share of equity must be above 0% and at most 100%".into());
        }
        self.guards.check()?;
        self.data_order().map(|_| ())
    }

    /// The nodes in an order where each comes after everything wired into
    /// it by data; an error where the data goes round in a circle.
    pub(crate) fn data_order(&self) -> Result<Vec<usize>, String> {
        let index: HashMap<&str, usize> = self
            .nodes
            .iter()
            .enumerate()
            .map(|(i, n)| (n.id.as_str(), i))
            .collect();
        let mut deps: Vec<Vec<usize>> = vec![Vec::new(); self.nodes.len()];
        for e in &self.edges {
            if e.input == EXEC_IN {
                continue;
            }
            if let (Some(&f), Some(&t)) = (index.get(e.from.as_str()), index.get(e.to.as_str())) {
                deps[t].push(f);
            }
        }
        // Depth-first, marking each node in progress (1) and done (2).
        let mut state = vec![0u8; self.nodes.len()];
        let mut order = Vec::with_capacity(self.nodes.len());
        for start in 0..self.nodes.len() {
            if state[start] != 0 {
                continue;
            }
            let mut stack = vec![(start, 0usize)];
            state[start] = 1;
            while let Some(&mut (node, ref mut next)) = stack.last_mut() {
                if let Some(&dep) = deps[node].get(*next) {
                    *next += 1;
                    match state[dep] {
                        0 => {
                            state[dep] = 1;
                            stack.push((dep, 0));
                        }
                        1 => {
                            return Err(format!(
                                "the data goes round in a circle through {}",
                                self.nodes[dep].kind
                            ))
                        }
                        _ => {}
                    }
                } else {
                    state[node] = 2;
                    order.push(node);
                    stack.pop();
                }
            }
        }
        Ok(order)
    }

    /// Whether it reads open interest, which a backtest then loads from
    /// the venue's history (funding is always loaded).
    pub fn reads_open_interest(&self) -> bool {
        self.nodes.iter().any(|n| n.kind == "openInterest")
    }

    /// Whether it reads what was bought and sold at market.
    pub fn reads_delta(&self) -> bool {
        self.nodes.iter().any(|n| n.kind == "delta")
    }

    /// The numbers the optimizer may vary: `node.setting` for every number
    /// setting that isn't wired over.
    pub fn params(&self) -> Vec<String> {
        let specs = catalogue::by_kind();
        let mut out = Vec::new();
        for n in &self.nodes {
            let Some(spec) = specs.get(n.kind.as_str()) else {
                continue;
            };
            for i in &spec.inputs {
                let wired = self.edges.iter().any(|e| e.to == n.id && e.input == i.id);
                if matches!(i.param, Some(ParamSpec::Num { .. })) && !wired {
                    out.push(format!("{}.{}", n.id, i.id));
                }
            }
        }
        out
    }

    /// The graph with one number setting changed (`node.setting`); counts
    /// are rounded to whole numbers.
    pub fn with_param(&self, name: &str, v: f64) -> Result<Graph, String> {
        let (node, setting) = name
            .split_once('.')
            .ok_or_else(|| format!("{name} isn't a node's setting"))?;
        let mut g = self.clone();
        let n = g
            .nodes
            .iter_mut()
            .find(|n| n.id == node)
            .ok_or_else(|| format!("no node \"{node}\""))?;
        let specs = catalogue::by_kind();
        let spec = specs
            .get(n.kind.as_str())
            .ok_or_else(|| format!("unknown node \"{}\"", n.kind))?;
        match spec
            .inputs
            .iter()
            .find(|i| i.id == setting)
            .and_then(|i| i.param.as_ref())
        {
            Some(ParamSpec::Num { whole, .. }) => {
                let v = if *whole { v.round() } else { v };
                n.params.insert(setting.to_string(), ParamValue::Num(v));
                Ok(g)
            }
            _ => Err(format!("{name} isn't a number setting")),
        }
    }
}

#[cfg(test)]
mod tests;
