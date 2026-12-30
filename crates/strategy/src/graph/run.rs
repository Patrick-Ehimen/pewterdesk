//! A graph as a `Strategy`: each candle, every data node in wiring order,
//! then each event that fires walks its flow to its orders.

use std::collections::{HashMap, VecDeque};

use pewterdesk_core::Side;

use super::catalogue::{by_kind, NodeSpec};
use super::eval::{
    filter_masks, time_passes, Ctx, Inputs, OrderSpec, PosView, Profile, RiskKind, State, StopKind,
    TargetKind, Val,
};
use super::structure::Framer;
use super::{Graph, ParamValue, EXEC_IN};
use crate::indicators::Line;
use crate::{Bar, Funnel, Guards, Intent, MarginMode, Reason, Snapshot, Strategy};

const EPS: f64 = 1e-12;
const DAY_MS: u64 = 86_400_000;
const HOUR_MS: f64 = 3_600_000.0;
/// The maintenance margin a liquidation price is worked out with.
const MAINTENANCE: f64 = 0.005;
/// The most nodes one candle's flow may pass through: a loop stops there.
const MAX_STEPS: usize = 1_000;
/// Where a resting entry is known.
const ENTRY_TAG: &str = "entry";
/// Taking profits: `tp0`, `tp1`, ... in the order they're set.
fn partial_tag(k: usize) -> String {
    format!("tp{k}")
}

/// One node, ready to run.
struct NodeRt {
    kind: String,
    spec: &'static NodeSpec,
    /// Per input: its setting, or the default.
    params: Vec<ParamValue>,
    /// Per input: the node and output wired into it.
    wires: Vec<Option<(usize, usize)>>,
    /// Per way out of the flow: the nodes it goes to.
    next: Vec<Vec<usize>>,
    state: State,
    /// An event's longer candles and count, a session's last answer.
    framer: Option<Framer>,
    count: u64,
    was_active: bool,
    /// A Once Per's last key.
    once: Option<u64>,
    /// A Time Filter's window, weekdays and months.
    filter: Option<(u32, u32, Vec<bool>, Vec<bool>)>,
}

/// A trade being planned: where it goes in, out, and how big.
#[derive(Clone, Debug)]
struct Plan {
    dir: f64,
    entry: f64,
    stop: f64,
    target: Option<f64>,
    size: f64,
    /// Trails the best price by this many ATRs from the start.
    trail: Option<f64>,
    manage: Vec<Profile>,
}

impl Plan {
    /// Where profits are taken, in R, and the share of the opening size
    /// closed at each; never more than all of it.
    fn takes(&self) -> Vec<(f64, f64)> {
        let mut steps: Vec<(f64, f64)> = Vec::new();
        for p in &self.manage {
            match p {
                Profile::Partial { at, pct } => steps.push((*at, *pct)),
                Profile::Ladder(l) => steps.extend(l.iter().copied()),
                _ => {}
            }
        }
        let mut left = 1.0_f64;
        steps
            .into_iter()
            .filter(|(at, pct)| *at > 0.0 && *pct > 0.0)
            .map(|(at, pct)| {
                let share = (pct / 100.0).min(left);
                left -= share;
                (at, share)
            })
            .filter(|(_, share)| *share > EPS)
            .collect()
    }
}

/// The open trade.
struct Open {
    plan: Plan,
    /// 1R, per unit.
    risk: f64,
    stop: f64,
    best: f64,
    index: u64,
    equity: f64,
    /// Profit-taking orders resting.
    takes: usize,
}

/// An entry waiting for its price.
struct Pending {
    plan: Plan,
    /// A stop entry the strategy watches itself; else a resting limit.
    stop_entry: bool,
    placed: u64,
    expiry: u32,
}

/// A graph, run.
pub struct GraphStrategy {
    nodes: Vec<NodeRt>,
    order: Vec<usize>,
    outs: Vec<Vec<Val>>,
    events: Vec<usize>,
    max_leverage: f64,
    margin: Option<MarginMode>,
    max_share: Option<f64>,
    guards: Guards,
    vars: HashMap<String, Val>,
    atr: Line,
    atr_now: Option<f64>,
    recent: VecDeque<Bar>,
    index: u64,
    open: Option<Open>,
    pending: Option<Pending>,
    day: u64,
    trades_today: u32,
    trades: u64,
    closed: Option<(f64, bool)>,
    // Guard rails' state.
    day_equity: f64,
    peak: f64,
    streak: u32,
    cool_until: u64,
    halted: bool,
    blocked: u32,
    // The run so far, for Kelly.
    wins: u32,
    losses: u32,
    win_r: f64,
    loss_r: f64,
}

impl GraphStrategy {
    pub fn new(g: &Graph) -> Result<Self, String> {
        g.check()?;
        let specs = by_kind();
        let index: HashMap<&str, usize> = g
            .nodes
            .iter()
            .enumerate()
            .map(|(i, n)| (n.id.as_str(), i))
            .collect();
        let mut nodes = Vec::with_capacity(g.nodes.len());
        for n in &g.nodes {
            let spec = &specs[n.kind.as_str()];
            let params: Vec<ParamValue> = spec
                .inputs
                .iter()
                .map(|i| {
                    n.params
                        .get(&i.id)
                        .cloned()
                        .or_else(|| i.param.as_ref().map(|p| p.default_value()))
                        .unwrap_or(ParamValue::Num(f64::NAN))
                })
                .collect();
            let wires = spec
                .inputs
                .iter()
                .map(|i| {
                    g.edges
                        .iter()
                        .find(|e| e.to == n.id && e.input == i.id && i.ty.is_port())
                        .and_then(|e| {
                            let from = *index.get(e.from.as_str())?;
                            let out = specs[g.nodes[from].kind.as_str()].out_index(&e.out)?;
                            Some((from, out))
                        })
                })
                .collect::<Vec<_>>();
            let next = spec
                .exec_out
                .iter()
                .map(|label| {
                    g.edges
                        .iter()
                        .filter(|e| e.from == n.id && e.out == *label && e.input == EXEC_IN)
                        .filter_map(|e| index.get(e.to.as_str()).copied())
                        .collect()
                })
                .collect();
            let wired: Vec<bool> = wires.iter().map(Option::is_some).collect();
            let none = vec![Val::None; spec.inputs.len()];
            let inputs = Inputs {
                spec,
                vals: &none,
                params: &params,
                wired: &wired,
            };
            let state = State::new(&n.kind, &inputs);
            let framer =
                matches!(n.kind.as_str(), "barClose" | "everyN").then(|| Framer::new(inputs.tf()));
            let filter = (n.kind == "timeFilter").then(|| filter_masks(&inputs));
            nodes.push(NodeRt {
                kind: n.kind.clone(),
                spec,
                params,
                wires,
                next,
                state,
                framer,
                count: 0,
                was_active: false,
                once: None,
                filter,
            });
        }
        let events = nodes
            .iter()
            .enumerate()
            .filter(|(_, n)| n.spec.category == "events")
            .map(|(i, _)| i)
            .collect();
        let order = g.data_order()?;
        Ok(Self {
            outs: nodes
                .iter()
                .map(|n| vec![Val::None; n.spec.outputs.len()])
                .collect(),
            nodes,
            order,
            events,
            max_leverage: g.max_leverage.filter(|l| *l > 0.0).unwrap_or(10.0),
            margin: g.margin,
            max_share: g.max_share,
            guards: g.guards.clone(),
            vars: HashMap::new(),
            atr: Line::atr(14),
            atr_now: None,
            recent: VecDeque::new(),
            index: 0,
            open: None,
            pending: None,
            day: u64::MAX,
            trades_today: 0,
            trades: 0,
            closed: None,
            day_equity: 0.0,
            peak: 0.0,
            streak: 0,
            cool_until: 0,
            halted: false,
            blocked: 0,
            wins: 0,
            losses: 0,
            win_r: 0.0,
            loss_r: 0.0,
        })
    }

    /// The values wired into node `n`, this candle.
    fn values(&self, n: usize) -> Vec<Val> {
        self.nodes[n]
            .wires
            .iter()
            .map(|w| {
                w.map(|(from, out)| self.outs[from][out].clone())
                    .unwrap_or_default()
            })
            .collect()
    }

    /// Every data node takes the candle, in wiring order.
    fn read(&mut self, bar: &Bar, position: PosView) {
        self.atr_now = self.atr.push(bar);
        self.recent.push_back(*bar);
        while self.recent.len() > 20 {
            self.recent.pop_front();
        }
        for k in 0..self.order.len() {
            let n = self.order[k];
            let vals = self.values(n);
            let mut state = std::mem::replace(&mut self.nodes[n].state, State::None);
            let node = &self.nodes[n];
            let wired: Vec<bool> = node.wires.iter().map(Option::is_some).collect();
            let inputs = Inputs {
                spec: node.spec,
                vals: &vals,
                params: &node.params,
                wired: &wired,
            };
            let ctx = Ctx {
                bar,
                position,
                trades_today: self.trades_today,
                vars: &self.vars,
                closed: self.closed,
            };
            let mut out = state.step(&node.kind, &inputs, &ctx);
            self.nodes[n].state = state;
            out.resize(self.nodes[n].spec.outputs.len(), Val::None);
            self.outs[n] = out;
        }
    }

    /// Whether event `n` fires on this candle.
    fn fires(&mut self, n: usize, bar: &Bar) -> bool {
        let closed = self.closed.is_some();
        let node = &mut self.nodes[n];
        match node.kind.as_str() {
            "barClose" => node.framer.as_mut().is_some_and(|f| f.push(bar).is_some()),
            "everyN" => {
                let every = match node.params.first() {
                    Some(ParamValue::Num(v)) => v.round().max(1.0) as u64,
                    _ => 1,
                };
                if node.framer.as_mut().is_some_and(|f| f.push(bar).is_some()) {
                    node.count += 1;
                    node.count.is_multiple_of(every)
                } else {
                    false
                }
            }
            "sessionOpen" => {
                let (from, to) = match node.params.first() {
                    Some(ParamValue::Text(s)) => match s.as_str() {
                        "asia" => (0, 8 * 60),
                        "newYork" => (13 * 60 + 30, 20 * 60),
                        _ => (7 * 60, 16 * 60),
                    },
                    _ => (7 * 60, 16 * 60),
                };
                let minute = ((bar.time % DAY_MS) / 60_000) as u32;
                let active = super::eval::in_window(minute, from, to);
                let opened = active && !node.was_active;
                node.was_active = active;
                opened
            }
            "positionClosed" => closed,
            _ => false,
        }
    }

    /// The flow from event `start`.
    fn walk(&mut self, start: usize, s: &Snapshot<'_>, bar: &Bar, out: &mut Vec<Intent>) {
        let mut queue: VecDeque<usize> = self.nodes[start]
            .next
            .first()
            .cloned()
            .unwrap_or_default()
            .into();
        let mut steps = 0;
        while let Some(n) = queue.pop_front() {
            steps += 1;
            if steps > MAX_STEPS {
                break;
            }
            let vals = self.values(n);
            let wired: Vec<bool> = self.nodes[n].wires.iter().map(Option::is_some).collect();
            let kind = self.nodes[n].kind.clone();
            // Which way out the flow goes: 0 next or true, 1 false, none to stop.
            let way: Option<usize> = {
                let node = &self.nodes[n];
                let inputs = Inputs {
                    spec: node.spec,
                    vals: &vals,
                    params: &node.params,
                    wired: &wired,
                };
                match kind.as_str() {
                    "timeFilter" => {
                        let (from, to, days, months) =
                            node.filter.as_ref().expect("a time filter has its masks");
                        Some(if time_passes(bar.time, *from, *to, days, months) {
                            0
                        } else {
                            1
                        })
                    }
                    "branch" => Some(if inputs.truth("condition") { 0 } else { 1 }),
                    "oncePer" => {
                        let key = match inputs.text("per") {
                            "bar" => self.index,
                            "trade" => self.trades,
                            _ => bar.time / DAY_MS,
                        };
                        (node.once != Some(key)).then_some(0)
                    }
                    "noPosition" => {
                        let flat = s.position.abs() <= EPS && self.pending.is_none();
                        flat.then_some(0)
                    }
                    "setVariable" => {
                        let name = inputs.text("name").to_string();
                        let v = inputs.val("value");
                        self.vars.insert(name, v);
                        Some(0)
                    }
                    "counter" => {
                        let name = inputs.text("name").to_string();
                        let now = self.vars.get(&name).and_then(Val::num).unwrap_or(0.0);
                        let v = if inputs.text("op") == "reset" {
                            0.0
                        } else {
                            now + 1.0
                        };
                        self.vars.insert(name, Val::Num(v));
                        Some(0)
                    }
                    "place" => {
                        if let Val::Order(o) = inputs.val("entry") {
                            let ty = inputs.text("type").to_string();
                            self.place(&o, &ty, s, bar, out);
                        }
                        Some(0)
                    }
                    "closePosition" => {
                        let pct = inputs.set("pct");
                        let side = inputs.text("side").to_string();
                        self.close_part(pct, &side, s, out);
                        Some(0)
                    }
                    "moveStop" => {
                        let to = inputs.text("to").to_string();
                        let v = inputs.set("value");
                        let level = inputs.num("level");
                        self.move_stop(&to, v, level, bar, out);
                        Some(0)
                    }
                    "cancelOrders" => {
                        if let Some(p) = self.pending.take() {
                            if !p.stop_entry {
                                out.push(Intent::Cancel {
                                    tag: ENTRY_TAG.into(),
                                });
                            }
                        }
                        Some(0)
                    }
                    _ => Some(0),
                }
            };
            if kind == "oncePer" && way.is_some() {
                let key = match self.nodes[n].params.first() {
                    Some(ParamValue::Text(t)) if t == "bar" => self.index,
                    Some(ParamValue::Text(t)) if t == "trade" => self.trades,
                    _ => bar.time / DAY_MS,
                };
                self.nodes[n].once = Some(key);
            }
            if let Some(w) = way {
                if let Some(next) = self.nodes[n].next.get(w) {
                    queue.extend(next.iter().copied());
                }
            }
        }
    }

    /// Where an order's stop goes, if it can have one on the right side.
    fn stop_for(&self, p: &Profile, entry: f64, dir: f64) -> Option<f64> {
        let Profile::Stop {
            kind,
            value,
            zone,
            level,
            buffer,
        } = p
        else {
            return None;
        };
        let atr = self.atr_now.unwrap_or(entry * 0.01);
        let pad = buffer * atr;
        let stop = match kind {
            StopKind::PctOfPrice => entry * (1.0 - dir * value / 100.0),
            StopKind::Atr => entry - dir * value * atr,
            StopKind::BeyondZone => {
                let z = (*zone)?;
                if dir > 0.0 {
                    z.bottom - pad
                } else {
                    z.top + pad
                }
            }
            StopKind::BeyondSwing => match level {
                Some(l) => l - dir * pad,
                None => {
                    let recent = self.recent.iter().rev().take(10);
                    let ext = if dir > 0.0 {
                        recent.map(|b| b.low).fold(f64::INFINITY, f64::min)
                    } else {
                        recent.map(|b| b.high).fold(f64::NEG_INFINITY, f64::max)
                    };
                    ext - dir * pad
                }
            },
            StopKind::Level => (*level)?,
        };
        (stop.is_finite() && stop > 0.0 && (entry - stop) * dir > EPS).then_some(stop)
    }

    fn target_for(
        &self,
        p: &Profile,
        entry: f64,
        stop: f64,
        dir: f64,
    ) -> (Option<f64>, Option<f64>) {
        let Profile::Target {
            kind,
            value,
            zone,
            level,
        } = p
        else {
            return (None, None);
        };
        let dist = (entry - stop).abs();
        let t = match kind {
            TargetKind::RMultiple => Some(entry + dir * value * dist),
            TargetKind::PctOfStop => Some(entry + dir * value / 100.0 * dist),
            // The near side of the zone it's heading for.
            TargetKind::Zone => zone.map(|z| if dir > 0.0 { z.bottom } else { z.top }),
            TargetKind::Level => *level,
            TargetKind::TrailAtr => return (None, Some(*value)),
        };
        (t.filter(|t| t.is_finite() && (t - entry) * dir > EPS), None)
    }

    /// Plans `o` at `entry`: its stop, size and target; `None` if it can't
    /// be (no stop on the right side, nothing to size).
    fn plan(&self, o: &OrderSpec, entry: f64, equity: f64) -> Option<Plan> {
        let dir = o.side;
        let stop = self.stop_for(o.stop.as_ref()?, entry, dir)?;
        let dist = (entry - stop).abs();
        let size = match o.risk.as_ref()? {
            Profile::Risk { kind, value } => match kind {
                RiskKind::BalancePct => equity * value / 100.0 / dist,
                RiskKind::EquityPct => equity * value / 100.0 / entry,
                RiskKind::FixedUsd => value / dist,
                RiskKind::FixedSize => *value,
                RiskKind::VolTarget => equity * value / 100.0 / self.atr_now?,
                RiskKind::Kelly => equity * self.kelly(value / 100.0) / dist,
            },
            _ => return None,
        };
        let mut size = size.min(equity * self.max_leverage / entry);
        if let Some(share) = self.max_share {
            size = size.min(equity * share * self.max_leverage / entry);
        }
        if !(size.is_finite() && size > EPS) {
            return None;
        }
        let (target, trail) = o
            .target
            .as_ref()
            .map_or((None, None), |t| self.target_for(t, entry, stop, dir));
        Some(Plan {
            dir,
            entry,
            stop,
            target,
            size,
            trail,
            manage: o.manage.clone(),
        })
    }

    /// The share of equity Kelly would risk at the stop, a quarter of it, at
    /// most `max` (half of `max` until ten trades have closed).
    fn kelly(&self, max: f64) -> f64 {
        let n = self.wins + self.losses;
        if n < 10 || self.wins == 0 || self.losses == 0 {
            return max / 2.0;
        }
        let w = f64::from(self.wins) / f64::from(n);
        let payoff =
            (self.win_r / f64::from(self.wins)) / (self.loss_r / f64::from(self.losses)).max(EPS);
        let k = w - (1.0 - w) / payoff.max(EPS);
        (k / 4.0).clamp(max / 10.0, max)
    }

    /// Whether the guard rails let a trade open now.
    fn allowed(&self, bar: &Bar, equity: f64) -> bool {
        let g = &self.guards;
        if g.daily_loss
            .is_some_and(|l| self.day_equity > 0.0 && equity <= self.day_equity * (1.0 - l))
        {
            return false;
        }
        if g.trades_per_day.is_some_and(|n| self.trades_today >= n) {
            return false;
        }
        bar.time >= self.cool_until
    }

    /// The trade just closed, `r` R: for Kelly and the cool-off.
    fn tally(&mut self, r: f64, time: u64) {
        if r > 0.0 {
            self.wins += 1;
            self.win_r += r;
            self.streak = 0;
        } else {
            self.losses += 1;
            self.loss_r += -r;
            self.streak += 1;
            if let Some(c) = &self.guards.cool_off {
                if self.streak >= c.losses {
                    self.cool_until = time + (c.hours * HOUR_MS) as u64;
                    self.streak = 0;
                }
            }
        }
    }

    fn place(
        &mut self,
        o: &OrderSpec,
        ty: &str,
        s: &Snapshot<'_>,
        bar: &Bar,
        out: &mut Vec<Intent>,
    ) {
        // One position, or one waiting entry, at a time.
        if s.position.abs() > EPS || self.pending.is_some() || o.side == 0.0 {
            return;
        }
        if !self.allowed(bar, s.equity) {
            self.blocked += 1;
            return;
        }
        let entry = match ty {
            "limit" => o.price.unwrap_or(bar.close),
            "stop" => match o.price {
                Some(p) => p,
                None => bar.close,
            },
            _ => bar.close,
        };
        let Some(plan) = self.plan(o, entry, s.equity) else {
            return;
        };
        match ty {
            "limit" => {
                out.push(Intent::Limit {
                    tag: ENTRY_TAG.into(),
                    side: side_of(plan.dir),
                    price: plan.entry,
                    size: plan.size,
                    reduce_only: false,
                    closes: None,
                    stop: Some(plan.stop),
                    reason: Some(Reason::Entry),
                });
                self.pending = Some(Pending {
                    plan,
                    stop_entry: false,
                    placed: self.index,
                    expiry: o.expiry,
                });
            }
            "stop" if o.price.is_some() => {
                self.pending = Some(Pending {
                    plan,
                    stop_entry: true,
                    placed: self.index,
                    expiry: o.expiry,
                });
            }
            _ => self.enter_now(plan, s.equity, out),
        }
    }

    /// In at market at this candle's close.
    fn enter_now(&mut self, plan: Plan, equity: f64, out: &mut Vec<Intent>) {
        let notional = plan.size * plan.entry;
        let liquidation = match self.margin {
            Some(MarginMode::Isolated) => {
                // The trade's own margin, at the most leverage allowed.
                let lev = self.max_leverage.max(1.0);
                plan.entry * (1.0 - plan.dir * (1.0 / lev - MAINTENANCE))
            }
            Some(MarginMode::Cross) => {
                plan.entry
                    - plan.dir * (equity - notional * MAINTENANCE).max(0.0) / plan.size.max(EPS)
            }
            None => {
                let lev = (notional / equity.max(EPS)).max(1.0);
                plan.entry * (1.0 - plan.dir * (1.0 / lev - MAINTENANCE))
            }
        };
        out.push(Intent::Market {
            side: side_of(plan.dir),
            size: plan.size,
            reduce_only: false,
            reason: Reason::Entry,
            stop: Some(plan.stop),
            liquidation: (liquidation.is_finite() && liquidation > 0.0).then_some(liquidation),
        });
        self.opened(plan, equity, out);
    }

    /// The position is on: its exits, and the trade kept.
    fn opened(&mut self, plan: Plan, equity: f64, out: &mut Vec<Intent>) {
        out.push(Intent::Exits {
            stop: Some(plan.stop),
            target: plan.target,
            stop_reason: Reason::Stop,
        });
        let risk = (plan.entry - plan.stop).abs();
        let takes = plan.takes();
        for (k, (at, share)) in takes.iter().enumerate() {
            out.push(Intent::Limit {
                tag: partial_tag(k),
                side: side_of(-plan.dir),
                price: plan.entry + plan.dir * at * risk,
                size: plan.size * share,
                reduce_only: true,
                closes: None,
                stop: None,
                reason: Some(Reason::Target),
            });
        }
        self.trades_today += 1;
        self.trades += 1;
        self.open = Some(Open {
            stop: plan.stop,
            best: plan.entry,
            risk,
            index: self.index,
            equity,
            takes: takes.len(),
            plan,
        });
    }

    fn set_stop(&mut self, stop: f64, out: &mut Vec<Intent>) {
        let Some(o) = self.open.as_mut() else { return };
        // A stop only ever moves closer.
        if (stop - o.stop) * o.plan.dir > EPS {
            o.stop = stop;
            out.push(Intent::Exits {
                stop: Some(stop),
                target: o.plan.target,
                stop_reason: Reason::Stop,
            });
        }
    }

    /// Break-even and trailing, against the best price so far.
    fn manage(&mut self, bar: &Bar, out: &mut Vec<Intent>) {
        let atr = self.atr_now;
        let Some(o) = self.open.as_mut() else { return };
        let dir = o.plan.dir;
        o.best = if dir > 0.0 {
            o.best.max(bar.high)
        } else {
            o.best.min(bar.low)
        };
        if o.risk <= EPS {
            return;
        }
        let up = (o.best - o.plan.entry) * dir / o.risk;
        // The closest of every stop that applies.
        let mut stop: Option<f64> = None;
        let mut closer = |s: f64| {
            stop = Some(match stop {
                Some(t) if (t - s) * dir > 0.0 => t,
                _ => s,
            });
        };
        let mut trails = Vec::new();
        if let Some(mult) = o.plan.trail {
            trails.push(mult);
        }
        for p in &o.plan.manage {
            match *p {
                Profile::Breakeven { at, lock } if up >= at => {
                    closer(o.plan.entry + dir * lock * o.risk);
                }
                Profile::Trail { atr: mult, from } if up >= from => trails.push(mult),
                _ => {}
            }
        }
        if let Some(a) = atr {
            for mult in trails {
                closer(o.best - dir * mult * a);
            }
        }
        if let Some(s) = stop {
            self.set_stop(s, out);
        }
    }

    fn move_stop(
        &mut self,
        to: &str,
        v: f64,
        level: Option<f64>,
        bar: &Bar,
        out: &mut Vec<Intent>,
    ) {
        let Some(o) = &self.open else { return };
        let stop = match to {
            "level" => level,
            "trailAtr" => self.atr_now.map(|a| {
                let best = if o.plan.dir > 0.0 {
                    o.best.max(bar.high)
                } else {
                    o.best.min(bar.low)
                };
                best - o.plan.dir * v * a
            }),
            _ => Some(o.plan.entry + o.plan.dir * v * o.risk),
        };
        // Never through the price.
        if let Some(s) = stop.filter(|s| (bar.close - s) * o.plan.dir > EPS) {
            self.set_stop(s, out);
        }
    }

    fn close_part(&mut self, pct: f64, side: &str, s: &Snapshot<'_>, out: &mut Vec<Intent>) {
        let pos = s.position;
        let matches = match side {
            "long" => pos > EPS,
            "short" => pos < -EPS,
            _ => pos.abs() > EPS,
        };
        if !matches {
            return;
        }
        if pct >= 100.0 - EPS {
            out.push(Intent::Close {
                reason: Reason::Rule,
            });
        } else {
            out.push(Intent::Market {
                side: side_of(-pos.signum()),
                size: pos.abs() * (pct / 100.0).max(0.0),
                reduce_only: true,
                reason: Reason::Rule,
                stop: None,
                liquidation: None,
            });
        }
    }

    fn position_view(&self, s: &Snapshot<'_>, bar: &Bar) -> PosView {
        if s.position.abs() <= EPS {
            return PosView::default();
        }
        let dir = s.position.signum();
        let (bars, r) = match &self.open {
            Some(o) if o.risk > EPS => (
                (self.index - o.index) as u32,
                (bar.close - s.entry) * dir / o.risk,
            ),
            _ => (0, 0.0),
        };
        PosView {
            dir,
            entry: s.entry,
            bars,
            r,
        }
    }

    /// What each Plot node shows, by the node it plots.
    fn plots(&self) -> Vec<(String, bool, Option<f64>)> {
        self.nodes
            .iter()
            .filter(|n| n.kind == "plot")
            .take(6)
            .map(|n| {
                let name = n
                    .wires
                    .first()
                    .copied()
                    .flatten()
                    .map(|(from, out)| {
                        let src = &self.nodes[from];
                        let port = &src.spec.outputs[out].id;
                        if src.spec.outputs.len() > 1 {
                            format!("{} · {port}", src.kind)
                        } else {
                            src.kind.clone()
                        }
                    })
                    .unwrap_or_else(|| "plot".into());
                let pane = matches!(n.params.get(1), Some(ParamValue::Text(t)) if t == "own");
                (name, pane, n.state.plotted())
            })
            .collect()
    }
}

fn side_of(dir: f64) -> Side {
    if dir > 0.0 {
        Side::Buy
    } else {
        Side::Sell
    }
}

impl Strategy for GraphStrategy {
    fn warm(&mut self, bars: &[Bar]) {
        for bar in bars {
            self.read(bar, PosView::default());
        }
    }

    fn on_bar(&mut self, s: &Snapshot<'_>) -> Vec<Intent> {
        let bar = *s
            .bars
            .last()
            .expect("a strategy is shown at least one candle");
        self.index += 1;
        let mut out = Vec::new();
        if self.halted {
            return out;
        }
        let today = bar.time / DAY_MS;
        if today != self.day {
            self.day = today;
            self.trades_today = 0;
            self.day_equity = s.equity;
        }
        let holding = s.position.abs() > EPS;

        // The drawdown guard ends the test, flat.
        self.peak = self.peak.max(s.equity);
        if let Some(dd) = self.guards.max_drawdown {
            if s.equity <= self.peak * (1.0 - dd) {
                self.halted = true;
                if holding {
                    out.push(Intent::Close {
                        reason: Reason::Guard,
                    });
                }
                out.push(Intent::Halt {
                    reason: Reason::Guard,
                });
                return out;
            }
        }

        // Closed since the last candle (a stop, a target, a rule).
        self.closed = None;
        if !holding {
            if let Some(o) = self.open.take() {
                let risk = (o.risk * o.plan.size).max(EPS);
                let r = (s.equity - o.equity) / risk;
                self.closed = Some((r, r > 0.0));
                self.tally(r, bar.time);
                for k in 0..o.takes {
                    out.push(Intent::Cancel {
                        tag: partial_tag(k),
                    });
                }
            }
        }

        // A waiting entry: filled, triggered or out of time.
        if let Some(p) = self.pending.take() {
            if !p.stop_entry && holding {
                // The limit filled this candle. Where the candle also traded
                // through the stop, assume the worst: out at the close.
                let mut plan = p.plan;
                plan.entry = if s.entry > 0.0 { s.entry } else { plan.entry };
                let worst = if plan.dir > 0.0 { bar.low } else { bar.high };
                let through = (worst - plan.stop) * plan.dir <= 0.0;
                self.opened(plan, s.equity, &mut out);
                if through {
                    out.push(Intent::Close {
                        reason: Reason::Stop,
                    });
                }
            } else if p.stop_entry
                && !holding
                && (if p.plan.dir > 0.0 {
                    bar.high >= p.plan.entry
                } else {
                    bar.low <= p.plan.entry
                })
            {
                // Traded through: in at this candle's close.
                let mut plan = p.plan;
                let shift = bar.close - plan.entry;
                plan.entry = bar.close;
                plan.stop += shift;
                plan.target = plan.target.map(|t| t + shift);
                self.enter_now(plan, s.equity, &mut out);
            } else if p.expiry > 0 && self.index - p.placed >= u64::from(p.expiry) {
                if !p.stop_entry {
                    out.push(Intent::Cancel {
                        tag: ENTRY_TAG.into(),
                    });
                }
            } else if !holding {
                self.pending = Some(p);
            }
        }

        let view = self.position_view(s, &bar);
        self.read(&bar, view);
        self.manage(&bar, &mut out);
        for k in 0..self.events.len() {
            let e = self.events[k];
            if self.fires(e, &bar) {
                self.walk(e, s, &bar, &mut out);
            }
        }
        out
    }

    fn studies(&self) -> Vec<(String, bool, Option<f64>)> {
        self.plots()
    }

    /// Only what the guard rails kept from opening.
    fn funnel(&self) -> Option<Funnel> {
        (!self.guards.is_off()).then(|| Funnel {
            blocked: self.blocked,
            ..Funnel::default()
        })
    }
}
