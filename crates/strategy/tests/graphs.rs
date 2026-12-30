//! The Backtest canvas's ready-made strategies (`tests/fixtures/graphs.json`,
//! kept in step with the page by `apps/desktop/tests/graphFixtures.test.ts`):
//! each passes the engine's own check and runs a whole backtest.

use std::collections::BTreeMap;

use pewterdesk_strategy::graph::Graph;
use pewterdesk_strategy::sim::{backtest, Costs};
use pewterdesk_strategy::{Bar, StrategyConfig};
use serde::Deserialize;

#[derive(Deserialize)]
struct Fixtures {
    version: u32,
    graphs: BTreeMap<String, Graph>,
}

/// Hourly candles in waves on a drift, with volume: something for every
/// strategy to find.
fn market(n: usize) -> Vec<Bar> {
    let mut seed: u64 = 11;
    let mut rnd = move || {
        seed ^= seed << 13;
        seed ^= seed >> 7;
        seed ^= seed << 17;
        (seed % 10_000) as f64 / 10_000.0
    };
    let mut price = 100.0;
    (0..n)
        .map(|i| {
            let t = i as f64;
            let wave = (t / 23.0).sin() * 0.9 + (t / 71.0).sin() * 0.6 + (t / 400.0).sin() * 0.3;
            let open = price;
            let close = (open + wave * 0.4 + (rnd() - 0.5) * 0.8).max(10.0);
            let mut b = Bar::ohlc(
                1_767_225_600_000 + i as u64 * 3_600_000,
                open,
                open.max(close) + rnd() * 0.6,
                open.min(close) - rnd() * 0.6,
                close,
            );
            b.volume = 100.0 + rnd() * 200.0 + (close - open).abs() * 150.0;
            price = close;
            b
        })
        .collect()
}

#[test]
fn every_ready_made_graph_checks_and_runs() {
    let path = concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../tests/fixtures/graphs.json"
    );
    let file: Fixtures = serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap();
    assert_eq!(file.version, 1);
    assert!(file.graphs.len() >= 7);
    let bars = market(4_000);
    let costs = Costs {
        capital: 10_000.0,
        fee: 0.0005,
        maker_fee: Some(0.0002),
        slippage_bps: 2.0,
        funding_8h: 0.0001,
        funding_scale: None,
        impact_bps: None,
        target_first: Default::default(),
    };
    let mut traded = 0;
    for (name, g) in file.graphs {
        g.check().unwrap_or_else(|e| panic!("{name}: {e}"));
        let run = backtest(&StrategyConfig::Graph(g), costs.clone(), &bars, 30.0)
            .unwrap_or_else(|e| panic!("{name}: {e}"));
        if !run.trades.is_empty() {
            traded += 1;
        }
        for t in &run.trades {
            assert!(t.initial_stop.is_some(), "{name}: a trade without its stop");
        }
    }
    // Sample candles don't suit every idea; most should still trade.
    assert!(traded >= 4, "only {traded} of the strategies traded");
}
