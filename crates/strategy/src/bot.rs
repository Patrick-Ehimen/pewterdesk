//! A bot as the engine keeps it: which strategy, on which account and
//! market, its limits, and where it is on its way from paper to live.
//! Types only: the engine's bot host runs them.

use pewterdesk_core::{CandleInterval, VenueId};
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::sim::Asked;
use crate::{StrategyConfig, TS_FILE};

/// Paper trading lasts this long before a bot may go live.
pub const PAPER_DAYS: u64 = 7;
pub const DAY_MS: u64 = 86_400_000;

/// A bot's own limits, on top of the account's trading rules. Hitting one
/// stops the bot (and flattens it, with `flatten_on_stop`); it never waits
/// and tries again.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export_to = TS_FILE)]
pub struct BotLimits {
    /// The largest position, as its notional in the quote asset.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub max_position: Option<f64>,
    /// The most it may lose in a UTC day, in the quote asset.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub daily_loss: Option<f64>,
    /// The most orders it may send in a minute (a loop's guard).
    pub orders_per_minute: u32,
    /// The UTC hours it may open positions in, from and to (to excluded).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub hours: Option<(u8, u8)>,
    /// On a limit, close the position too, not only stop.
    pub flatten_on_stop: bool,
    /// Stop it when its results fall below what its own backtest says is
    /// a 1-in-100 bad run for that many trades (`drift_floor`): the market
    /// has likely changed under it. Reason "drift".
    #[serde(default)]
    pub drift_guard: bool,
}

impl Default for BotLimits {
    fn default() -> Self {
        Self {
            max_position: None,
            daily_loss: None,
            orders_per_minute: 20,
            hours: None,
            flatten_on_stop: true,
            drift_guard: false,
        }
    }
}

/// What a bot is.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export_to = TS_FILE)]
pub struct BotSpec {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub name: Option<String>,
    pub venue: VenueId,
    /// The account it trades live (as the app names it); paper needs none
    /// to be connected, but it's the one it will go live on.
    pub account: String,
    pub market: String,
    pub interval: CandleInterval,
    pub strategy: StrategyConfig,
    pub limits: BotLimits,
    /// The paper account's starting balance, in the quote asset.
    pub paper_capital: f64,
    /// The bound on its market orders, in basis points.
    #[serde(default = "default_slippage")]
    pub max_slippage_bps: u32,
}

fn default_slippage() -> u32 {
    500
}

/// The venue's fees, for paper trading: taker and maker, per side (the
/// app's `VENUES[venue].fees`), with a few basis points of slippage.
pub fn paper_costs(venue: VenueId, capital: f64) -> crate::sim::Costs {
    let (taker, maker) = match venue {
        VenueId::Bybit => (0.00055, 0.0002),
        VenueId::Hyperliquid => (0.00045, 0.00015),
        VenueId::Aster => (0.00035, 0.0001),
        VenueId::Binance => (0.0005, 0.0002),
        VenueId::Blofin => (0.0006, 0.0002),
    };
    crate::sim::Costs {
        capital,
        fee: taker,
        maker_fee: Some(maker),
        slippage_bps: 5.0,
        funding_8h: 0.00005,
        funding_scale: None,
        impact_bps: None,
        target_first: Default::default(),
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export_to = TS_FILE)]
pub enum BotMode {
    /// Simulated fills on live candles (the backtester's fill model).
    Paper,
    /// Real orders, through the engine's router and gate.
    Live,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export_to = TS_FILE)]
pub enum BotStatus {
    Running,
    Paused,
    /// Stopped by the trader.
    Stopped,
    /// Stopped by one of its limits, or by its strategy (a grid's range left).
    Limit,
    /// Stopped by something going wrong (a refusal, data it couldn't read).
    Failed,
}

impl BotStatus {
    pub fn running(self) -> bool {
        self == BotStatus::Running
    }
}

/// A bot as the page and `pd` show it.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export_to = TS_FILE)]
pub struct BotView {
    pub id: String,
    pub spec: BotSpec,
    pub mode: BotMode,
    pub status: BotStatus,
    /// Why it stopped or paused, in the engine's words ("dailyLoss",
    /// "stopOut", "refused: ...").
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub reason: Option<String>,
    #[ts(type = "number")]
    pub created_at: u64,
    /// When its paper run began.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional, type = "number")]
    pub paper_since: Option<u64>,
    /// How long it has run on paper, ms, up to `running_since`: paused or
    /// stopped time doesn't count. It may go live after `PAPER_DAYS` of it.
    /// A bot kept from before this was counted starts at none.
    #[serde(default)]
    #[ts(type = "number")]
    pub paper_ms: u64,
    /// When the stretch it's running now began (or was last counted up to).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional, type = "number")]
    pub running_since: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional, type = "number")]
    pub live_since: Option<u64>,
    /// Its position on the market, in base units: above zero long.
    pub position: f64,
    pub entry: f64,
    /// P&L since the start of today (UTC), and since it started this mode.
    pub pnl_today: f64,
    pub pnl_total: f64,
    /// Equity of its paper account; for a live bot, the account's.
    pub equity: f64,
    pub trades: u32,
    /// Candles seen in this mode.
    pub candles: u32,
    /// What it last asked for.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub last: Option<Asked>,
}

/// Limits across every bot, on top of each bot's own: checked for the
/// paper bots together and for the live ones together. Kept by the engine
/// (`bot-limits.json`), shared by the app's and the daemon's.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export_to = TS_FILE)]
pub struct AllBotsLimits {
    /// The most the bots may lose together in a UTC day, in the quote
    /// asset: past it, every bot stops ("allBotsLoss").
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub daily_loss: Option<f64>,
    /// The most they may hold together, as notional in the quote asset:
    /// the bot that takes them past it stops ("allBotsExposure").
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub exposure: Option<f64>,
}

impl AllBotsLimits {
    /// Only limits above zero, and finite.
    pub fn checked(self) -> Result<Self, String> {
        let ok = |v: Option<f64>| v.is_none_or(|v| v.is_finite() && v > 0.0);
        if ok(self.daily_loss) && ok(self.exposure) {
            Ok(self)
        } else {
            Err("a limit is above zero".into())
        }
    }
}

/// Trades a bot must close before the drift guard judges it.
pub const DRIFT_MIN_TRADES: u32 = 5;

/**
 * The drift guard's floor: for k = 1, 2, ... trades, the return (a fraction
 * of the starting balance, trades' P&L added up) that only 1 run in 100 of
 * the backtest's own trades, drawn again at random, falls below. Seeded, so
 * the same trades give the same floor. None with fewer than 10 trades to
 * draw from: too few to say what's unusual.
 */
pub fn drift_floor(returns: &[f64], max_trades: usize, draws: usize) -> Option<Vec<f64>> {
    let n = returns.len();
    if n < 10 || max_trades == 0 || draws == 0 {
        return None;
    }
    let mut seed: u64 = 7;
    let mut next = || {
        seed = seed
            .wrapping_mul(6364136223846793005)
            .wrapping_add(1442695040888963407);
        ((seed >> 33) as usize) % n
    };
    // Each draw's running sum after every trade: draws × max_trades.
    let mut sums = vec![vec![0.0f64; draws]; max_trades];
    for d in 0..draws {
        let mut total = 0.0;
        for row in sums.iter_mut() {
            total += returns[next()];
            row[d] = total;
        }
    }
    Some(
        sums.into_iter()
            .map(|mut row| {
                row.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
                row[(draws / 100).min(draws - 1)]
            })
            .collect(),
    )
}

/// Whether a bot `ret` (a fraction of its start) after `trades` closed has
/// fallen below its floor.
pub fn drifted(floor: &[f64], trades: u32, ret: f64) -> bool {
    if trades < DRIFT_MIN_TRADES || floor.is_empty() {
        return false;
    }
    let k = (trades as usize).min(floor.len()) - 1;
    ret < floor[k]
}

impl BotView {
    /// How long it has run on paper by `now`: what's counted, and the
    /// stretch it's running now.
    pub fn paper_time(&self, now: u64) -> u64 {
        let open = match (self.mode, self.status, self.running_since) {
            (BotMode::Paper, BotStatus::Running, Some(since)) => now.saturating_sub(since),
            _ => 0,
        };
        self.paper_ms + open
    }

    /// Whether it has run on paper long enough to go live, at `now`: a full
    /// `PAPER_DAYS` of running, not of the calendar.
    pub fn ready_for_live(&self, now: u64) -> bool {
        self.paper_since.is_some() && self.paper_time(now) >= PAPER_DAYS * DAY_MS
    }

    /// Changes its status, counting the paper time of a stretch that ends.
    pub fn set_status(&mut self, status: BotStatus, now: u64) {
        let was = self.status.running();
        if was && !status.running() {
            self.count(now);
            self.running_since = None;
        } else if !was && status.running() {
            self.running_since = Some(now);
        }
        self.status = status;
    }

    /// Counts the stretch it's running now up to `now`, and goes on from
    /// there: done as each candle closes, so a crash loses at most one.
    pub fn count(&mut self, now: u64) {
        if self.mode == BotMode::Paper && self.status.running() {
            if let Some(since) = self.running_since {
                self.paper_ms += now.saturating_sub(since);
                self.running_since = Some(now);
            }
        }
    }

    /// Forgets a stretch it was running when its engine went away without
    /// saying so: that time isn't known to have been run, so it isn't counted.
    pub fn drop_stretch(&mut self) {
        self.running_since = None;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::GridParams;

    fn view() -> BotView {
        BotView {
            id: "b".into(),
            spec: BotSpec {
                name: None,
                venue: VenueId::Bybit,
                account: "demo:1".into(),
                market: "BTCUSDT".into(),
                interval: CandleInterval::OneHour,
                strategy: StrategyConfig::Grid(GridParams {
                    lower: 90.0,
                    upper: 110.0,
                    levels: 9,
                    size_per_level: 1.0,
                    stop_below: 70.0,
                    stop_above: 130.0,
                }),
                limits: BotLimits::default(),
                paper_capital: 10_000.0,
                max_slippage_bps: 500,
            },
            mode: BotMode::Paper,
            status: BotStatus::Stopped,
            reason: None,
            created_at: 0,
            paper_since: Some(0),
            paper_ms: 0,
            running_since: None,
            live_since: None,
            position: 0.0,
            entry: 0.0,
            pnl_today: 0.0,
            pnl_total: 0.0,
            equity: 0.0,
            trades: 0,
            candles: 0,
            last: None,
        }
    }

    #[test]
    fn the_drift_floor_sits_below_most_runs_and_catches_a_collapse() {
        // A modest edge: wins of 1%, losses of 0.8%, about half each.
        let returns: Vec<f64> = (0..40)
            .map(|i| if i % 2 == 0 { 0.01 } else { -0.008 })
            .collect();
        let floor = drift_floor(&returns, 50, 2000).unwrap();
        assert_eq!(floor.len(), 50);
        // Lower the more trades there are to go wrong over.
        assert!(floor[30] < floor[2]);
        assert!(floor[0] >= -0.008 - 1e-12);
        // Ten straight losses is far below anything it did.
        assert!(drifted(&floor, 10, -0.08));
        // Breaking even after ten is well inside.
        assert!(!drifted(&floor, 10, 0.0));
        // Not judged before five trades.
        assert!(!drifted(&floor, 3, -0.5));
        assert!(drift_floor(&returns[..5], 50, 2000).is_none());
    }

    #[test]
    fn only_days_it_ran_count_toward_going_live() {
        let mut v = view();
        v.set_status(BotStatus::Running, 0);
        v.set_status(BotStatus::Paused, 3 * DAY_MS);
        // Paused for 30 days: none of it counts.
        assert_eq!(v.paper_time(33 * DAY_MS), 3 * DAY_MS);
        assert!(!v.ready_for_live(33 * DAY_MS));
        v.set_status(BotStatus::Running, 33 * DAY_MS);
        assert!(!v.ready_for_live(36 * DAY_MS));
        assert!(v.ready_for_live(37 * DAY_MS));
    }

    #[test]
    fn a_stretch_is_counted_as_it_goes_and_a_lost_one_is_dropped() {
        let mut v = view();
        v.set_status(BotStatus::Running, 0);
        v.count(DAY_MS);
        assert_eq!(v.paper_ms, DAY_MS);
        assert_eq!(v.paper_time(2 * DAY_MS), 2 * DAY_MS);
        // Its engine went away: the stretch since the last count isn't known.
        v.drop_stretch();
        v.status = BotStatus::Stopped;
        assert_eq!(v.paper_time(10 * DAY_MS), DAY_MS);
    }

    #[test]
    fn a_bot_kept_from_before_starts_its_paper_week_over() {
        let mut json = serde_json::to_value(view()).unwrap();
        json.as_object_mut().unwrap().remove("paperMs");
        let v: BotView = serde_json::from_value(json).unwrap();
        assert_eq!(v.paper_ms, 0);
        assert!(!v.ready_for_live(100 * DAY_MS));
    }
}
