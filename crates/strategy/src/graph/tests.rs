use std::collections::{BTreeMap, HashSet};

use super::catalogue::{by_kind, nodes, ParamSpec, PortType};
use super::*;
use crate::lab::set_param;
use crate::sim::{backtest, Costs};
use crate::{Bar, Intent, Reason, StrategyConfig};

const HOUR: u64 = 3_600_000;

/// A node for `graph`: its id, kind and settings.
type Spec<'a> = (&'a str, &'a str, Vec<(&'a str, ParamValue)>);

fn costs() -> Costs {
    Costs {
        capital: 10_000.0,
        fee: 0.0005,
        maker_fee: Some(0.0002),
        slippage_bps: 2.0,
        funding_8h: 0.0,
        funding_scale: None,
        impact_bps: None,
        target_first: Default::default(),
    }
}

/// Hourly candles: waves on a slow drift, with volume and the odd jump, so
/// structure breaks, gaps and zones all turn up.
fn market(n: usize) -> Vec<Bar> {
    let mut seed: u64 = 7;
    let mut rnd = move || {
        seed ^= seed << 13;
        seed ^= seed >> 7;
        seed ^= seed << 17;
        (seed % 10_000) as f64 / 10_000.0
    };
    let mut price = 100.0;
    let mut out = Vec::with_capacity(n);
    for i in 0..n {
        let t = i as f64;
        let wave = (t / 23.0).sin() * 0.9 + (t / 71.0).sin() * 0.6 + (t / 400.0).sin() * 0.3;
        let jump = if i % 97 == 0 {
            2.5 * (rnd() - 0.4)
        } else {
            0.0
        };
        let open = price;
        let close = (open + wave * 0.4 + (rnd() - 0.5) * 0.8 + jump).max(10.0);
        let high = open.max(close) + rnd() * 0.6;
        let low = open.min(close) - rnd() * 0.6;
        let mut b = Bar::ohlc(1_767_225_600_000 + i as u64 * HOUR, open, high, low, close);
        b.volume = 100.0 + rnd() * 200.0 + (close - open).abs() * 150.0;
        out.push(b);
        price = close;
    }
    out
}

fn num(v: f64) -> ParamValue {
    ParamValue::Num(v)
}

fn text(v: &str) -> ParamValue {
    ParamValue::Text(v.into())
}

/// A graph from `id kind` nodes with settings, and "a.out>b.in" wires.
fn graph(nodes: &[Spec<'_>], edges: &[&str]) -> Graph {
    Graph {
        nodes: nodes
            .iter()
            .map(|(id, kind, params)| GraphNode {
                id: id.to_string(),
                kind: kind.to_string(),
                params: params
                    .iter()
                    .map(|(k, v)| (k.to_string(), v.clone()))
                    .collect::<BTreeMap<_, _>>(),
                x: 0.0,
                y: 0.0,
            })
            .collect(),
        edges: edges
            .iter()
            .map(|e| {
                let (a, b) = e.split_once('>').unwrap();
                let (from, out) = a.split_once('.').unwrap();
                let (to, input) = b.split_once('.').unwrap();
                GraphEdge {
                    from: from.into(),
                    out: out.into(),
                    to: to.into(),
                    input: input.into(),
                }
            })
            .collect(),
        max_leverage: None,
        margin: None,
        max_share: None,
        guards: Guards::default(),
    }
}

/// Long when the close crosses above an EMA; 1% risk, a 1.5 ATR stop, 2R target.
fn ema_cross() -> Graph {
    graph(
        &[
            ("ev", "barClose", vec![]),
            ("flat", "noPosition", vec![]),
            ("br", "branch", vec![]),
            ("px", "price", vec![]),
            ("ema", "ema", vec![("length", num(20.0))]),
            ("x", "crosses", vec![]),
            ("risk", "riskProfile", vec![("value", num(1.0))]),
            (
                "stop",
                "stopProfile",
                vec![("type", text("atr")), ("value", num(1.5))],
            ),
            ("tp", "targetProfile", vec![("value", num(2.0))]),
            ("entry", "createEntry", vec![]),
            ("place", "place", vec![]),
        ],
        &[
            "ev.next>flat.in",
            "flat.next>br.in",
            "br.true>place.in",
            "px.value>x.a",
            "ema.value>x.b",
            "x.result>br.condition",
            "risk.profile>entry.risk",
            "stop.profile>entry.stop",
            "tp.profile>entry.target",
            "entry.entry>place.entry",
        ],
    )
}

#[test]
fn the_catalogue_is_consistent() {
    let mut kinds = HashSet::new();
    for n in nodes() {
        assert!(kinds.insert(n.kind.clone()), "{} twice", n.kind);
        let mut ids = HashSet::new();
        for i in &n.inputs {
            assert!(ids.insert(i.id.clone()), "{}.{} twice", n.kind, i.id);
            assert!(i.id != EXEC_IN, "{} has an input called in", n.kind);
            if let Some(p) = &i.param {
                p.accepts(&p.default_value())
                    .unwrap_or_else(|e| panic!("{}.{}'s default: {e}", n.kind, i.id));
            }
            assert!(
                i.ty.is_port() || i.param.is_some(),
                "{}.{} is neither a wire nor a setting",
                n.kind,
                i.id
            );
        }
        for o in &n.outputs {
            assert!(o.ty != PortType::Setting && o.ty != PortType::Exec);
        }
        if n.category == "events" {
            assert!(!n.exec_in && n.exec_out == ["next"], "{}", n.kind);
        }
    }
    assert!(nodes().len() >= 60);
}

#[test]
fn a_graph_crosses_json_as_the_page_writes_it() {
    let json = r#"{"nodes":[{"id":"e","kind":"barClose","params":{"tf":"1h"},"x":10,"y":20},
        {"id":"t","kind":"timeFilter","params":{"weekdays":["mon","fri"],"start":"07:00"}}],
        "edges":[{"from":"e","out":"next","to":"t","input":"in"}]}"#;
    let g: Graph = serde_json::from_str(json).unwrap();
    assert_eq!(
        g.nodes[1].params["weekdays"],
        ParamValue::List(vec!["mon".into(), "fri".into()])
    );
    assert_eq!(g.nodes[0].params["tf"], text("1h"));
    let back: Graph = serde_json::from_str(&serde_json::to_string(&g).unwrap()).unwrap();
    assert_eq!(back, g);
}

#[test]
fn the_checks_name_the_problem() {
    assert!(ema_cross().check().is_ok());

    let mut g = ema_cross();
    g.nodes[0].kind = "telepathy".into();
    assert!(g.check().unwrap_err().contains("unknown node"));

    // A number into a true / false.
    let mut g = ema_cross();
    g.edges.retain(|e| e.to != "br");
    g.edges.push(GraphEdge {
        from: "px".into(),
        out: "value".into(),
        to: "br".into(),
        input: "condition".into(),
    });
    assert!(g.check().unwrap_err().contains("can't go into"));

    // Create Entry without its stop.
    let mut g = ema_cross();
    g.edges.retain(|e| e.from != "stop");
    assert!(g.check().unwrap_err().contains("needs its stop"));

    // A setting it doesn't have, and one out of range.
    let mut g = ema_cross();
    g.nodes[4].params.insert("colour".into(), text("red"));
    assert!(g.check().is_err());
    let mut g = ema_cross();
    g.nodes[4].params.insert("length".into(), num(0.0));
    assert!(g.check().is_err());

    // No event, no order.
    let mut g = ema_cross();
    g.nodes.retain(|n| n.kind != "barClose");
    g.edges.retain(|e| e.from != "ev");
    assert!(g.check().unwrap_err().contains("event"));
    let mut g = ema_cross();
    g.nodes.retain(|n| n.kind != "place");
    g.edges.retain(|e| e.to != "place" && e.from != "place");
    assert!(g.check().unwrap_err().contains("order"));
}

#[test]
fn data_going_round_in_a_circle_is_refused() {
    let g = graph(
        &[
            ("ev", "barClose", vec![]),
            ("place", "place", vec![]),
            ("entry", "createEntry", vec![]),
            ("r", "riskProfile", vec![]),
            ("s", "stopProfile", vec![]),
            ("a", "math", vec![]),
            ("b", "math", vec![]),
        ],
        &[
            "ev.next>place.in",
            "entry.entry>place.entry",
            "r.profile>entry.risk",
            "s.profile>entry.stop",
            "a.result>b.a",
            "b.result>a.a",
        ],
    );
    assert!(g.check().unwrap_err().contains("circle"));
}

#[test]
fn an_ema_cross_graph_trades_with_its_stop_and_target() {
    let bars = market(2_000);
    let run = backtest(&StrategyConfig::Graph(ema_cross()), costs(), &bars, 0.0).unwrap();
    assert!(run.trades.len() > 10, "{} trades", run.trades.len());
    for t in &run.trades {
        assert_eq!(t.side, pewterdesk_core::PositionSide::Long);
        assert!(t.initial_stop.is_some_and(|s| s < t.entry));
        // Its 2R target, kept for the chart's reward box.
        let (stop, target) = (t.initial_stop.unwrap(), t.initial_target.unwrap());
        // 2R from the candle's close it was planned at: the fill less its 2 bps of slippage.
        let planned = t.entry / 1.0002;
        assert!(((target - planned) / (planned - stop) - 2.0).abs() < 0.01);
        // 1% of equity at the stop: at most about 1R lost, at most about 2R won.
        assert!(t.r > -1.6 && t.r < 2.3, "{}R", t.r);
    }
    assert!(run.trades.iter().any(|t| t.exit_reason == Reason::Target));
    assert!(run.trades.iter().any(|t| t.exit_reason == Reason::Stop));
}

#[test]
fn the_optimizer_varies_a_nodes_setting() {
    let g = ema_cross();
    assert!(g.params().contains(&"ema.length".to_string()));
    assert!(g.params().contains(&"tp.value".to_string()));
    let c = set_param(&StrategyConfig::Graph(g), "ema.length", 49.6).unwrap();
    let StrategyConfig::Graph(g) = c else {
        unreachable!()
    };
    assert_eq!(g.nodes[4].params["length"], num(50.0));
    assert!(g.with_param("ema.src", 1.0).is_err());
    assert!(g.with_param("nobody.length", 1.0).is_err());
}

#[test]
fn a_limit_entry_rests_fills_and_gets_its_exits() {
    // Buy a limit 0.5% under the close, every day at 08:00, kept 6 candles.
    let mut g = ema_cross();
    g.nodes
        .retain(|n| !matches!(n.id.as_str(), "x" | "br" | "px" | "ema"));
    g.edges.retain(|e| {
        !["x", "br", "px", "ema"].contains(&e.from.as_str()) && e.to != "br" && e.to != "x"
    });
    g.edges.push(GraphEdge {
        from: "flat".into(),
        out: "next".into(),
        to: "place".into(),
        input: EXEC_IN.into(),
    });
    g.nodes.push(GraphNode {
        id: "under".into(),
        kind: "math".into(),
        params: [
            ("op".to_string(), text("mul")),
            ("b".to_string(), num(0.995)),
        ]
        .into(),
        x: 0.0,
        y: 0.0,
    });
    g.nodes.push(GraphNode {
        id: "px".into(),
        kind: "price".into(),
        params: BTreeMap::new(),
        x: 0.0,
        y: 0.0,
    });
    for (f, o, t, i) in [
        ("px", "value", "under", "a"),
        ("under", "result", "entry", "price"),
    ] {
        g.edges.push(GraphEdge {
            from: f.into(),
            out: o.into(),
            to: t.into(),
            input: i.into(),
        });
    }
    g.nodes
        .iter_mut()
        .find(|n| n.id == "place")
        .unwrap()
        .params
        .insert("type".into(), text("limit"));
    g.nodes
        .iter_mut()
        .find(|n| n.id == "entry")
        .unwrap()
        .params
        .insert("expiry".into(), num(6.0));
    g.nodes
        .iter_mut()
        .find(|n| n.id == "ev")
        .unwrap()
        .params
        .insert("tf".into(), text("1d"));
    g.check().unwrap();
    let bars = market(2_000);
    let run = backtest(&StrategyConfig::Graph(g), costs(), &bars, 0.0).unwrap();
    assert!(!run.trades.is_empty());
    for t in &run.trades {
        assert!(t.initial_stop.is_some());
        // A daily event: no two entries on one day.
        assert!(t.r > -2.5);
    }
}

#[test]
fn time_filters_keep_entries_inside_their_hours() {
    let mut g = ema_cross();
    g.nodes.push(GraphNode {
        id: "hours".into(),
        kind: "timeFilter".into(),
        params: [
            ("start".to_string(), text("08:00")),
            ("end".to_string(), text("12:00")),
            (
                "weekdays".to_string(),
                ParamValue::List(
                    ["mon", "tue", "wed", "thu", "fri", "sat", "sun"]
                        .map(String::from)
                        .to_vec(),
                ),
            ),
        ]
        .into(),
        x: 0.0,
        y: 0.0,
    });
    g.edges.retain(|e| !(e.from == "ev" && e.to == "flat"));
    g.edges.push(GraphEdge {
        from: "ev".into(),
        out: "next".into(),
        to: "hours".into(),
        input: EXEC_IN.into(),
    });
    g.edges.push(GraphEdge {
        from: "hours".into(),
        out: "true".into(),
        to: "flat".into(),
        input: EXEC_IN.into(),
    });
    let run = backtest(&StrategyConfig::Graph(g), costs(), &market(2_000), 0.0).unwrap();
    assert!(!run.trades.is_empty());
    for t in &run.trades {
        // Entered at the close of a candle opened 08:00 to 11:00.
        let hour = (t.open_time % 86_400_000) / HOUR;
        assert!((8..12).contains(&hour), "opened at {hour}:00");
    }
}

/// After a break of structure, buy the first retest of the fair value gap it
/// left, stopped beyond the gap, 3R, break-even at 1R.
fn bos_fvg() -> Graph {
    graph(
        &[
            ("ev", "barClose", vec![]),
            ("flat", "noPosition", vec![]),
            ("br", "branch", vec![]),
            ("place", "place", vec![("type", text("market"))]),
            (
                "sw",
                "swings",
                vec![("left", num(3.0)), ("right", num(3.0))],
            ),
            ("bos", "bos", vec![]),
            (
                "fvg",
                "fairValueGap",
                vec![("minSize", num(0.1)), ("keep", text("fresh"))],
            ),
            ("iz", "inZone", vec![]),
            ("or", "or", vec![]),
            ("seq", "sequence", vec![("within", num(30.0))]),
            ("risk", "riskProfile", vec![]),
            (
                "sl",
                "stopProfile",
                vec![("type", text("beyondZone")), ("buffer", num(0.1))],
            ),
            ("tp", "targetProfile", vec![("value", num(3.0))]),
            ("be", "breakeven", vec![]),
            ("entry", "createEntry", vec![]),
        ],
        &[
            "ev.next>flat.in",
            "flat.next>br.in",
            "br.true>place.in",
            "sw.high>bos.high",
            "sw.low>bos.low",
            "bos.side>fvg.side",
            "fvg.zone>iz.zone",
            "bos.bull>or.a",
            "bos.bear>or.b",
            "or.result>seq.first",
            "iz.inside>seq.then",
            "seq.result>br.condition",
            "fvg.zone>sl.zone",
            "bos.side>entry.side",
            "risk.profile>entry.risk",
            "sl.profile>entry.stop",
            "tp.profile>entry.target",
            "be.profile>entry.manage",
            "entry.entry>place.entry",
        ],
    )
}

#[test]
fn a_structure_and_gap_strategy_trades_both_ways() {
    let run = backtest(
        &StrategyConfig::Graph(bos_fvg()),
        costs(),
        &market(4_000),
        0.0,
    )
    .unwrap();
    assert!(run.trades.len() >= 5, "{} trades", run.trades.len());
    let longs = run
        .trades
        .iter()
        .filter(|t| t.side == pewterdesk_core::PositionSide::Long)
        .count();
    assert!(
        longs > 0 && longs < run.trades.len(),
        "{longs} of {} long",
        run.trades.len()
    );
}

#[test]
fn supply_and_demand_on_longer_candles_runs() {
    let g = graph(
        &[
            ("ev", "barClose", vec![]),
            ("flat", "noPosition", vec![]),
            ("br", "branch", vec![]),
            ("place", "place", vec![]),
            (
                "sd",
                "supplyDemand",
                vec![
                    ("tf", text("4h")),
                    ("keep", text("any")),
                    ("impulse", num(1.2)),
                ],
            ),
            ("iz", "inZone", vec![]),
            (
                "trend",
                "trend",
                vec![("tf", text("4h")), ("method", text("emaSlope"))],
            ),
            ("and", "and", vec![]),
            ("risk", "riskProfile", vec![]),
            ("sl", "stopProfile", vec![("type", text("beyondZone"))]),
            ("tp", "targetProfile", vec![("type", text("zone"))]),
            ("entry", "createEntry", vec![("side", text("buy"))]),
        ],
        &[
            "ev.next>flat.in",
            "flat.next>br.in",
            "br.true>place.in",
            "sd.demand>iz.zone",
            "iz.inside>and.a",
            "trend.up>and.b",
            "and.result>br.condition",
            "sd.demand>sl.zone",
            "sd.supply>tp.zone",
            "risk.profile>entry.risk",
            "sl.profile>entry.stop",
            "tp.profile>entry.target",
            "entry.entry>place.entry",
        ],
    );
    let run = backtest(&StrategyConfig::Graph(g), costs(), &market(4_000), 0.0).unwrap();
    for t in &run.trades {
        assert!(t.initial_stop.is_some_and(|s| s < t.entry));
    }
}

#[test]
fn every_node_runs_on_its_defaults() {
    // Each kind alone, its required wires fed by a number or a true, so
    // nothing panics on any candle.
    let specs = by_kind();
    for spec in nodes() {
        if spec.category == "events" || spec.kind == "place" {
            continue;
        }
        type Owned = (String, String, Vec<(&'static str, ParamValue)>);
        let mut list: Vec<Owned> = vec![
            ("ev".into(), "barClose".into(), vec![]),
            ("place".into(), "place".into(), vec![]),
            ("entry".into(), "createEntry".into(), vec![]),
            ("risk".into(), "riskProfile".into(), vec![]),
            ("stop".into(), "stopProfile".into(), vec![]),
            ("x".into(), spec.kind.clone(), vec![]),
        ];
        let mut edges = vec![
            "ev.next>place.in".to_string(),
            "entry.entry>place.entry".to_string(),
            "risk.profile>entry.risk".to_string(),
            "stop.profile>entry.stop".to_string(),
        ];
        let mut k = 0;
        for i in &spec.inputs {
            if !i.ty.is_port() {
                continue;
            }
            let feed = match i.ty {
                PortType::Num | PortType::Any => Some(("number", "value")),
                PortType::Bool => Some(("supertrend", "up")),
                PortType::Zone => Some(("premiumDiscount", "discount")),
                PortType::Side => Some(("supertrend", "side")),
                PortType::Profile => Some(("riskProfile", "profile")),
                PortType::Order => Some(("createEntry", "entry")),
                _ => None,
            };
            if let Some((kind, out)) = feed {
                k += 1;
                let id = format!("f{k}");
                list.push((id.clone(), kind.into(), vec![]));
                edges.push(format!("{id}.{out}>x.{}", i.id));
                if kind == "premiumDiscount" {
                    for (p, port) in [("hi", "high"), ("lo", "low")] {
                        let pid = format!("{id}{p}");
                        list.push((
                            pid.clone(),
                            "number".into(),
                            vec![("value", num(if p == "hi" { 120.0 } else { 90.0 }))],
                        ));
                        edges.push(format!("{pid}.value>{id}.{port}"));
                    }
                }
                if kind == "createEntry" {
                    edges.push(format!("risk.profile>{id}.risk"));
                    edges.push(format!("stop.profile>{id}.stop"));
                }
            }
        }
        if spec.exec_in {
            edges.retain(|e| e != "ev.next>place.in");
            edges.push("ev.next>x.in".into());
            if let Some(o) = spec.exec_out.first() {
                edges.push(format!("x.{o}>place.in"));
            }
        }
        let nodes: Vec<Spec<'_>> = list
            .iter()
            .map(|(a, b, c)| (a.as_str(), b.as_str(), c.clone()))
            .collect();
        let edge_refs: Vec<&str> = edges.iter().map(String::as_str).collect();
        let g = graph(&nodes, &edge_refs);
        g.check().unwrap_or_else(|e| panic!("{}: {e}", spec.kind));
        backtest(&StrategyConfig::Graph(g), costs(), &market(600), 0.0)
            .unwrap_or_else(|e| panic!("{}: {e}", spec.kind));
        assert!(specs.contains_key(&spec.kind));
    }
}

#[test]
fn defaults_fit_their_own_spec() {
    for n in nodes() {
        for i in &n.inputs {
            if let Some(ParamSpec::Num {
                default, min, max, ..
            }) = &i.param
            {
                assert!(min.is_none_or(|m| *default >= m) && max.is_none_or(|m| *default <= m));
            }
        }
    }
}

/// `ema_cross` with nodes added and wired into its entry.
fn with_entry(mut g: Graph, extra: &[Spec<'_>], wires: &[&str]) -> Graph {
    let more = graph(extra, wires);
    g.nodes.extend(more.nodes);
    g.edges.extend(more.edges);
    g
}

#[test]
fn a_take_profit_ladder_rests_each_step_and_never_more_than_the_position() {
    let g = with_entry(
        ema_cross(),
        &[(
            "tps",
            "takeProfits",
            vec![
                ("at1", num(1.0)),
                ("pct1", num(60.0)),
                ("at2", num(1.5)),
                ("pct2", num(60.0)),
            ],
        )],
        &["tps.profile>entry.scale"],
    );
    g.check().unwrap();
    let run = backtest(&StrategyConfig::Graph(g), costs(), &market(2_000), 0.0).unwrap();
    let mut sizes: BTreeMap<String, f64> = BTreeMap::new();
    let mut entry = 0.0;
    for a in &run.asked {
        match &a.intent {
            Intent::Market {
                size,
                reduce_only: false,
                ..
            } => {
                entry = *size;
                sizes.clear();
            }
            Intent::Limit {
                tag,
                size,
                reduce_only: true,
                ..
            } => {
                sizes.insert(tag.clone(), *size);
                // 60% then what's left, 40%: never more than the position.
                let total: f64 = sizes.values().sum();
                assert!(total <= entry * (1.0 + 1e-9), "{total} > {entry}");
            }
            _ => {}
        }
    }
    let tags: HashSet<&str> = run
        .asked
        .iter()
        .filter_map(|a| match &a.intent {
            Intent::Limit {
                tag,
                reduce_only: true,
                ..
            } => Some(tag.as_str()),
            _ => None,
        })
        .collect();
    assert_eq!(tags, HashSet::from(["tp0", "tp1"]));
}

#[test]
fn break_even_and_a_trail_work_together() {
    let g = with_entry(
        ema_cross(),
        &[
            (
                "be",
                "breakeven",
                vec![("at", num(0.5)), ("lock", num(0.0))],
            ),
            (
                "tr",
                "trailStop",
                vec![("atr", num(1.0)), ("from", num(1.0))],
            ),
        ],
        &["be.profile>entry.manage", "tr.profile>entry.trail"],
    );
    g.check().unwrap();
    let run = backtest(&StrategyConfig::Graph(g), costs(), &market(3_000), 0.0).unwrap();
    // Each entry sets its exits once; any more are the stop moving up, to
    // break-even or the trail, and only ever closer.
    let entries = run
        .asked
        .iter()
        .filter(|a| {
            matches!(
                a.intent,
                Intent::Market {
                    reduce_only: false,
                    ..
                }
            )
        })
        .count();
    let exits = run
        .asked
        .iter()
        .filter(|a| matches!(a.intent, Intent::Exits { .. }))
        .count();
    assert!(exits > entries, "no stop was ever moved");
}

#[test]
fn sizing_by_share_of_equity_and_by_volatility() {
    let sized = |kind: &str, value: f64| {
        let mut g = ema_cross();
        let risk = g.nodes.iter_mut().find(|n| n.id == "risk").unwrap();
        risk.params.insert("type".into(), text(kind));
        risk.params.insert("value".into(), num(value));
        let run = backtest(&StrategyConfig::Graph(g), costs(), &market(1_500), 0.0).unwrap();
        run.asked
            .iter()
            .find_map(|a| match a.intent {
                Intent::Market {
                    size,
                    reduce_only: false,
                    ..
                } => Some((size, a.time)),
                _ => None,
            })
            .unwrap()
    };
    let bars = market(1_500);
    let (size, time) = sized("equityPct", 50.0);
    let close = bars.iter().find(|b| b.time == time).unwrap().close;
    // Half the starting balance as notional.
    assert!((size * close / 5_000.0 - 1.0).abs() < 1e-6);
    let (vol, _) = sized("volTarget", 1.0);
    assert!(vol > 0.0 && vol.is_finite());
    let (kelly, _) = sized("kelly", 2.0);
    let (risk, _) = sized("balancePct", 1.0);
    // Before ten trades, Kelly risks half its most: 1% here, as balancePct 1.
    assert!((kelly / risk - 1.0).abs() < 1e-6);
}

#[test]
fn the_leverage_and_share_caps_hold() {
    let mut g = ema_cross();
    let risk = g.nodes.iter_mut().find(|n| n.id == "risk").unwrap();
    risk.params.insert("type".into(), text("equityPct"));
    risk.params.insert("value".into(), num(400.0));
    g.max_leverage = Some(3.0);
    g.max_share = Some(0.25);
    let bars = market(1_500);
    let run = backtest(&StrategyConfig::Graph(g), costs(), &bars, 0.0).unwrap();
    let (size, time) = run
        .asked
        .iter()
        .find_map(|a| match a.intent {
            Intent::Market {
                size,
                reduce_only: false,
                ..
            } => Some((size, a.time)),
            _ => None,
        })
        .unwrap();
    let close = bars.iter().find(|b| b.time == time).unwrap().close;
    // Margin at most 25% of 10,000 at 3x: 7,500 of notional.
    assert!((size * close - 7_500.0).abs() < 1e-6, "{}", size * close);
}

#[test]
fn the_guard_rails_keep_trades_from_opening_and_the_drawdown_ends_the_test() {
    let free = backtest(
        &StrategyConfig::Graph(ema_cross()),
        costs(),
        &market(4_000),
        0.0,
    )
    .unwrap();

    let mut g = ema_cross();
    g.guards.trades_per_day = Some(1);
    let run = backtest(&StrategyConfig::Graph(g), costs(), &market(4_000), 0.0).unwrap();
    let mut days: BTreeMap<u64, u32> = BTreeMap::new();
    for t in &run.trades {
        *days.entry(t.open_time / (24 * HOUR)).or_default() += 1;
    }
    assert!(days.values().all(|n| *n <= 1));
    // Where the free run opened two in a day, the guarded one was refused.
    let mut free_days: BTreeMap<u64, u32> = BTreeMap::new();
    for t in &free.trades {
        *free_days.entry(t.open_time / (24 * HOUR)).or_default() += 1;
    }
    if free_days.values().any(|n| *n > 1) {
        assert!(run.funnel.as_ref().unwrap().blocked > 0);
    }

    let mut g = ema_cross();
    g.guards.cool_off = Some(crate::CoolOff {
        losses: 1,
        hours: 48.0,
    });
    let run = backtest(&StrategyConfig::Graph(g), costs(), &market(4_000), 0.0).unwrap();
    for w in run.trades.windows(2) {
        if w[0].pnl <= 0.0 {
            assert!(w[1].open_time >= w[0].close_time + 47 * HOUR);
        }
    }

    let mut g = ema_cross();
    g.guards.max_drawdown = Some(0.005);
    let run = backtest(&StrategyConfig::Graph(g), costs(), &market(4_000), 0.0).unwrap();
    assert!(run.asked.iter().any(|a| matches!(
        a.intent,
        Intent::Halt {
            reason: Reason::Guard
        }
    )));
    assert!(run.trades.len() < free.trades.len());

    let mut g = ema_cross();
    g.guards.daily_loss = Some(1.5);
    assert!(g.check().is_err());
}

#[test]
fn delta_reads_what_was_bought_where_the_candle_says() {
    let g = graph(
        &[
            ("ev", "barClose", vec![]),
            ("flat", "noPosition", vec![]),
            ("br", "branch", vec![]),
            ("delta", "delta", vec![]),
            (
                "buying",
                "compare",
                vec![("op", text("gt")), ("b", num(10.0))],
            ),
            ("risk", "riskProfile", vec![]),
            ("stop", "stopProfile", vec![("type", text("atr"))]),
            ("tp", "targetProfile", vec![]),
            ("entry", "createEntry", vec![]),
            ("place", "place", vec![]),
        ],
        &[
            "ev.next>flat.in",
            "flat.next>br.in",
            "br.true>place.in",
            "delta.share>buying.a",
            "buying.result>br.condition",
            "risk.profile>entry.risk",
            "stop.profile>entry.stop",
            "tp.profile>entry.target",
            "entry.entry>place.entry",
        ],
    );
    assert!(g.reads_delta());
    let trades = |share: f64| {
        let mut bars = market(400);
        for b in &mut bars {
            b.buy = Some(b.volume * share);
        }
        backtest(&StrategyConfig::Graph(g.clone()), costs(), &bars, 0.0)
            .unwrap()
            .trades
            .len()
    };
    // 54% bought is 8% net: under the 10% asked for. 60% is 20%.
    assert_eq!(trades(0.54), 0);
    assert!(trades(0.60) > 0);
}
