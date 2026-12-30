//! The data nodes, a candle at a time: each keeps what it needs between
//! candles and gives its outputs for this one.

use std::collections::{HashMap, VecDeque};

use super::catalogue::{minutes, timeframe_ms, NodeSpec, MONTHS, WEEKDAYS};
use super::structure::{
    volume_profile, Adx, Confirm, Framer, Gaps, Keep, Mitigation, OrderBlocks, Stats, Structure,
    Supertrend, SupplyDemand, Swings, Zone,
};
use super::ParamValue;
use crate::indicators::Line;
use crate::Bar;

const DAY_MS: u64 = 86_400_000;
const EPS: f64 = 1e-12;

/// What a wire carries, this candle. `None`: nothing yet (an average still
/// warming up), which reads as false and fails every comparison.
#[derive(Clone, Debug, Default, PartialEq)]
pub(crate) enum Val {
    #[default]
    None,
    Num(f64),
    Bool(bool),
    Zone(Zone),
    /// +1 long, −1 short.
    Side(f64),
    Profile(Profile),
    Order(Box<OrderSpec>),
}

impl Val {
    pub fn num(&self) -> Option<f64> {
        match self {
            Val::Num(n) if n.is_finite() => Some(*n),
            Val::Side(s) => Some(*s),
            Val::Bool(b) => Some(f64::from(u8::from(*b))),
            _ => None,
        }
    }

    pub fn truth(&self) -> bool {
        match self {
            Val::Bool(b) => *b,
            Val::Num(n) => *n != 0.0 && n.is_finite(),
            _ => false,
        }
    }

    fn opt_num(v: Option<f64>) -> Val {
        v.filter(|n| n.is_finite()).map_or(Val::None, Val::Num)
    }

    fn opt_zone(z: Option<Zone>) -> Val {
        z.map_or(Val::None, Val::Zone)
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum RiskKind {
    /// Loses this % of equity at the stop.
    BalancePct,
    /// A notional of this % of equity.
    EquityPct,
    FixedUsd,
    FixedSize,
    /// One ATR against it costs this % of equity: smaller when the market
    /// swings more.
    VolTarget,
    /// A quarter of Kelly's share at the stop, from the run's own trades so
    /// far, at most this % (half of it until ten have closed).
    Kelly,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum StopKind {
    PctOfPrice,
    Atr,
    BeyondZone,
    BeyondSwing,
    Level,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum TargetKind {
    RMultiple,
    PctOfStop,
    Zone,
    Level,
    TrailAtr,
}

/// How an order is sized, stopped, targeted or managed.
#[derive(Clone, Debug, PartialEq)]
pub(crate) enum Profile {
    Risk {
        kind: RiskKind,
        value: f64,
    },
    Stop {
        kind: StopKind,
        value: f64,
        zone: Option<Zone>,
        level: Option<f64>,
        buffer: f64,
    },
    Target {
        kind: TargetKind,
        value: f64,
        zone: Option<Zone>,
        level: Option<f64>,
    },
    Breakeven {
        at: f64,
        lock: f64,
    },
    Partial {
        at: f64,
        pct: f64,
    },
    /// Parts of the opening size taken off at profits in R: (at, % closed).
    Ladder(Vec<(f64, f64)>),
    /// The stop trails the best price by `atr` ATRs once `from` R up.
    Trail {
        atr: f64,
        from: f64,
    },
}

/// An order before it's placed: what Create Entry gives Place Order.
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct OrderSpec {
    pub side: f64,
    /// 0 or unset: at the market (or, for a limit, at the close).
    pub price: Option<f64>,
    pub risk: Option<Profile>,
    pub stop: Option<Profile>,
    pub target: Option<Profile>,
    /// Break-even, trailing and taking profits, as many as are wired.
    pub manage: Vec<Profile>,
    /// A resting entry is taken off after this many candles; 0 never.
    pub expiry: u32,
}

/// The position, as the nodes read it.
#[derive(Clone, Copy, Debug, Default)]
pub(crate) struct PosView {
    /// +1 long, −1 short, 0 flat.
    pub dir: f64,
    pub entry: f64,
    pub bars: u32,
    pub r: f64,
}

/// What every node may read besides its wires.
pub(crate) struct Ctx<'a> {
    pub bar: &'a Bar,
    pub position: PosView,
    pub trades_today: u32,
    pub vars: &'a HashMap<String, Val>,
    /// A position closed since the last candle: its R and whether it won.
    pub closed: Option<(f64, bool)>,
}

/// A node's inputs for this candle: each wired value, or its setting.
pub(crate) struct Inputs<'a> {
    pub spec: &'a NodeSpec,
    pub vals: &'a [Val],
    pub params: &'a [ParamValue],
    pub wired: &'a [bool],
}

impl Inputs<'_> {
    fn at(&self, id: &str) -> Option<usize> {
        self.spec.inputs.iter().position(|i| i.id == id)
    }

    pub fn is_wired(&self, id: &str) -> bool {
        self.at(id).is_some_and(|i| self.wired[i])
    }

    pub fn val(&self, id: &str) -> Val {
        self.at(id)
            .filter(|i| self.wired[*i])
            .map(|i| self.vals[i].clone())
            .unwrap_or_default()
    }

    /// A wired number, or the setting's.
    pub fn num(&self, id: &str) -> Option<f64> {
        let i = self.at(id)?;
        if self.wired[i] {
            return self.vals[i].num();
        }
        match &self.params[i] {
            ParamValue::Num(n) if n.is_finite() => Some(*n),
            _ => None,
        }
    }

    /// A setting's number (0 when it isn't one).
    pub fn set(&self, id: &str) -> f64 {
        match self.at(id).map(|i| &self.params[i]) {
            Some(ParamValue::Num(n)) if n.is_finite() => *n,
            _ => 0.0,
        }
    }

    pub fn count(&self, id: &str) -> usize {
        self.set(id).round().max(0.0) as usize
    }

    pub fn text(&self, id: &str) -> &str {
        match self.at(id).map(|i| &self.params[i]) {
            Some(ParamValue::Text(t)) => t,
            _ => "",
        }
    }

    pub fn list(&self, id: &str) -> &[String] {
        match self.at(id).map(|i| &self.params[i]) {
            Some(ParamValue::List(l)) => l,
            _ => &[],
        }
    }

    pub fn truth(&self, id: &str) -> bool {
        self.val(id).truth()
    }

    pub fn zone(&self, id: &str) -> Option<Zone> {
        match self.val(id) {
            Val::Zone(z) => Some(z),
            _ => None,
        }
    }

    /// A wired side, or the setting's ("buy", "bullish", "long" are +1).
    pub fn side(&self, id: &str) -> Option<f64> {
        if self.is_wired(id) {
            return match self.val(id) {
                Val::Side(s) if s != 0.0 => Some(s.signum()),
                _ => None,
            };
        }
        match self.text(id) {
            "buy" | "bullish" | "long" => Some(1.0),
            "sell" | "bearish" | "short" => Some(-1.0),
            _ => None,
        }
    }

    pub fn profile(&self, id: &str) -> Option<Profile> {
        match self.val(id) {
            Val::Profile(p) => Some(p),
            _ => None,
        }
    }

    pub fn tf(&self) -> Option<u64> {
        timeframe_ms(self.text("tf"))
    }
}

/// A candle's value by name ("close", "hl2").
fn field(bar: &Bar, name: &str) -> f64 {
    match name {
        "open" => bar.open,
        "high" => bar.high,
        "low" => bar.low,
        "hl2" => (bar.high + bar.low) / 2.0,
        "hlc3" => (bar.high + bar.low + bar.close) / 3.0,
        "ohlc4" => (bar.open + bar.high + bar.low + bar.close) / 4.0,
        _ => bar.close,
    }
}

/// A candle whose close is `v`, for an indicator over a wired number.
fn of_value(time: u64, v: f64) -> Bar {
    Bar::ohlc(time, v, v, v, v)
}

/// Monday 0 ... Sunday 6.
pub(crate) fn weekday(time: u64) -> usize {
    ((time / DAY_MS + 3) % 7) as usize
}

/// The month of a time, 0 for January.
pub(crate) fn month(time: u64) -> usize {
    // Howard Hinnant's days-to-civil.
    let z = (time / DAY_MS) as i64 + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    (m - 1) as usize
}

fn minute_of_day(time: u64) -> u32 {
    ((time % DAY_MS) / 60_000) as u32
}

/// Whether `minute` is in [from, to), wrapping past midnight.
pub(crate) fn in_window(minute: u32, from: u32, to: u32) -> bool {
    if from <= to {
        minute >= from && minute < to
    } else {
        minute >= from || minute < to
    }
}

/// A session's hours in UTC (no daylight saving).
fn session_window(name: &str, start: &str, end: &str) -> (u32, u32) {
    match name {
        "asia" => (0, 8 * 60),
        "london" => (7 * 60, 16 * 60),
        "newYork" => (13 * 60 + 30, 20 * 60),
        _ => (minutes(start).unwrap_or(0), minutes(end).unwrap_or(0)),
    }
}

pub(crate) fn mask(list: &[String], all: &[&str]) -> Vec<bool> {
    all.iter().map(|d| list.iter().any(|l| l == d)).collect()
}

fn keep_of(s: &str) -> Keep {
    match s {
        "testedOnce" => Keep::TestedOnce,
        "any" => Keep::Any,
        _ => Keep::Fresh,
    }
}

fn push_cap<T>(q: &mut VecDeque<T>, v: T, cap: usize) {
    q.push_back(v);
    while q.len() > cap.max(1) {
        q.pop_front();
    }
}

/// One node's state between candles.
// Made once per node per run, never moved about: not worth boxing.
#[allow(clippy::large_enum_variant)]
pub(crate) enum State {
    /// Nothing kept, or nothing given (events, steps of the flow, notes).
    None,
    Price {
        framer: Framer,
        hist: VecDeque<Bar>,
        offset: usize,
        field: String,
    },
    Range {
        framer: Framer,
        hist: VecDeque<Bar>,
        start: usize,
        end: usize,
        kind: String,
    },
    Htf {
        framer: Framer,
        hist: VecDeque<Bar>,
        offset: usize,
    },
    OpenInterest {
        change: bool,
        hist: VecDeque<f64>,
        n: usize,
    },
    /// An EMA, SMA, RSI or ATR, on longer candles if asked.
    Indicator {
        framer: Framer,
        line: Line,
        field: String,
        value: Option<f64>,
    },
    Macd {
        fast: Line,
        slow: Line,
        signal: Line,
        field: String,
    },
    Bollinger {
        stats: Stats,
        mult: f64,
        field: String,
    },
    Vwap {
        anchor: String,
        key: u64,
        pv: f64,
        v: f64,
        pv2: f64,
    },
    Adx(Adx),
    Donchian {
        framer: Framer,
        hist: VecDeque<Bar>,
        len: usize,
        value: Option<(f64, f64)>,
    },
    Supertrend(Supertrend),
    Swings {
        framer: Framer,
        swings: Swings,
    },
    Breaks {
        framer: Framer,
        structure: Structure,
        confirm: Confirm,
        disp: f64,
        against: bool,
    },
    Trend {
        framer: Framer,
        method: String,
        swings: Swings,
        structure: Structure,
        ema: Line,
        prev: Option<f64>,
        st: Supertrend,
        side: f64,
    },
    EqualHighsLows {
        swings: Swings,
        highs: VecDeque<(u64, f64)>,
        lows: VecDeque<(u64, f64)>,
        tol: f64,
        look: u64,
        index: u64,
    },
    SupplyDemand {
        framer: Framer,
        sd: SupplyDemand,
    },
    OrderBlock {
        framer: Framer,
        blocks: OrderBlocks,
    },
    Gap {
        framer: Framer,
        gaps: Gaps,
        keep: Keep,
    },
    Sweep {
        reclaim: u32,
        buy_side: bool,
        pending: Option<(f64, f64, u32)>,
    },
    Volume {
        framer: Framer,
        avg: Line,
        value: (Option<f64>, Option<f64>),
    },
    VolumeSpike {
        hist: VecDeque<f64>,
        len: usize,
        mult: f64,
    },
    VolumeProfile {
        range: String,
        bars: usize,
        share: f64,
        key: u64,
        cur: Vec<Bar>,
        recent: VecDeque<Bar>,
        since: usize,
        value: Option<(f64, f64, f64)>,
    },
    Delta {
        reset: String,
        key: u64,
        cvd: f64,
    },
    Divergence {
        kind: String,
        hist: VecDeque<(f64, f64)>,
        look: usize,
    },
    RelativeVolume {
        days: usize,
        by_minute: HashMap<u32, VecDeque<f64>>,
    },
    Session {
        window: (u32, u32),
        cur: Option<(f64, f64, f64)>,
        last: Option<(f64, f64, f64)>,
    },
    Days(Vec<bool>),
    Crosses {
        prev: Option<(f64, f64)>,
    },
    Sequence {
        since: Option<u32>,
        within: u32,
    },
    Window {
        hist: VecDeque<f64>,
        n: usize,
    },
    Plot {
        value: Option<f64>,
    },
}

impl State {
    /// The state a node starts with, from its settings.
    pub fn new(kind: &str, i: &Inputs<'_>) -> State {
        let src = |i: &Inputs<'_>| i.text("src").to_string();
        match kind {
            "price" => State::Price {
                framer: Framer::new(i.tf()),
                hist: VecDeque::new(),
                offset: i.count("offset"),
                field: i.text("field").to_string(),
            },
            "candleRange" => State::Range {
                framer: Framer::new(i.tf()),
                hist: VecDeque::new(),
                start: i.count("start"),
                end: i.count("end").max(i.count("start")),
                kind: i.text("type").to_string(),
            },
            "htfCandle" => State::Htf {
                framer: Framer::new(i.tf()),
                hist: VecDeque::new(),
                offset: i.count("offset"),
            },
            "openInterest" => State::OpenInterest {
                change: i.text("mode") == "changePct",
                hist: VecDeque::new(),
                n: i.count("n").max(1),
            },
            "ema" | "sma" | "rsi" | "atr" => {
                let len = i.count("length").max(1);
                let line = match kind {
                    "ema" => Line::ema(len),
                    "sma" => Line::sma(len),
                    "rsi" => Line::rsi(len),
                    _ => Line::atr(len),
                };
                // Over a wired number the run's own candles are used.
                let tf = if i.is_wired("src") { None } else { i.tf() };
                State::Indicator {
                    framer: Framer::new(tf),
                    line,
                    field: src(i),
                    value: None,
                }
            }
            "macd" => State::Macd {
                fast: Line::ema(i.count("fast").max(1)),
                slow: Line::ema(i.count("slow").max(2)),
                signal: Line::ema(i.count("signal").max(1)),
                field: src(i),
            },
            "bollinger" => State::Bollinger {
                stats: Stats::new(i.count("length").max(2)),
                mult: i.set("mult"),
                field: src(i),
            },
            "vwap" => State::Vwap {
                anchor: i.text("anchor").to_string(),
                key: u64::MAX,
                pv: 0.0,
                v: 0.0,
                pv2: 0.0,
            },
            "adx" => State::Adx(Adx::new(i.count("length"))),
            "donchian" => State::Donchian {
                framer: Framer::new(i.tf()),
                hist: VecDeque::new(),
                len: i.count("length").max(1),
                value: None,
            },
            "supertrend" => State::Supertrend(Supertrend::new(i.count("length"), i.set("mult"))),
            "swings" => State::Swings {
                framer: Framer::new(i.tf()),
                swings: Swings::new(i.count("left"), i.count("right")),
            },
            "bos" | "choch" => State::Breaks {
                framer: Framer::new(i.tf()),
                structure: Structure::new(),
                confirm: match i.text("confirm") {
                    "wick" => Confirm::Wick,
                    "displacement" => Confirm::Displacement,
                    _ => Confirm::Close,
                },
                disp: i.set("displacement"),
                against: kind == "choch",
            },
            "trend" => State::Trend {
                framer: Framer::new(i.tf()),
                method: i.text("method").to_string(),
                swings: Swings::new(3, 3),
                structure: Structure::new(),
                ema: Line::ema(50),
                prev: None,
                st: Supertrend::new(10, 3.0),
                side: 0.0,
            },
            "equalHighsLows" => State::EqualHighsLows {
                swings: Swings::new(3, 3),
                highs: VecDeque::new(),
                lows: VecDeque::new(),
                tol: i.set("tolerance") / 100.0,
                look: i.count("lookback") as u64,
                index: 0,
            },
            "supplyDemand" => State::SupplyDemand {
                framer: Framer::new(i.tf()),
                sd: SupplyDemand::new(
                    i.count("base"),
                    i.set("impulse"),
                    keep_of(i.text("keep")),
                    i.count("age") as u64,
                ),
            },
            "orderBlock" => State::OrderBlock {
                framer: Framer::new(i.tf()),
                blocks: OrderBlocks::new(match i.text("mitigation") {
                    "wick" => Mitigation::Wick,
                    "half" => Mitigation::Half,
                    _ => Mitigation::Close,
                }),
            },
            "fairValueGap" => State::Gap {
                framer: Framer::new(i.tf()),
                gaps: Gaps::new(i.set("minSize")),
                keep: keep_of(i.text("keep")),
            },
            "liquiditySweep" => State::Sweep {
                reclaim: i.count("reclaim").max(1) as u32,
                buy_side: i.text("pool") == "buySide",
                pending: None,
            },
            "volume" => State::Volume {
                framer: Framer::new(i.tf()),
                avg: Line::volume_avg(i.count("avg").max(1)),
                value: (None, None),
            },
            "volumeSpike" => State::VolumeSpike {
                hist: VecDeque::new(),
                len: i.count("length").max(1),
                mult: i.set("mult"),
            },
            "volumeProfile" => State::VolumeProfile {
                range: i.text("range").to_string(),
                bars: i.count("bars").max(10),
                share: i.set("valueArea") / 100.0,
                key: u64::MAX,
                cur: Vec::new(),
                recent: VecDeque::new(),
                since: usize::MAX,
                value: None,
            },
            "delta" => State::Delta {
                reset: i.text("reset").to_string(),
                key: u64::MAX,
                cvd: 0.0,
            },
            "divergence" => State::Divergence {
                kind: i.text("kind").to_string(),
                hist: VecDeque::new(),
                look: i.count("lookback").max(3),
            },
            "relativeVolume" => State::RelativeVolume {
                days: i.count("days").max(1),
                by_minute: HashMap::new(),
            },
            "session" => State::Session {
                window: session_window(i.text("session"), i.text("start"), i.text("end")),
                cur: None,
                last: None,
            },
            "dayOfWeek" => State::Days(mask(i.list("days"), WEEKDAYS)),
            "crosses" => State::Crosses { prev: None },
            "sequence" => State::Sequence {
                since: None,
                within: i.count("within").max(1) as u32,
            },
            "highestLowest" | "barsAgo" | "change" => State::Window {
                hist: VecDeque::new(),
                n: match kind {
                    "highestLowest" => i.count("length").max(1),
                    _ => i.count("n").max(1) + 1,
                },
            },
            "plot" => State::Plot { value: None },
            _ => State::None,
        }
    }

    /// The value it plots, for a Plot node.
    pub fn plotted(&self) -> Option<f64> {
        match self {
            State::Plot { value } => *value,
            _ => None,
        }
    }

    /// Takes this candle; the node's outputs, in the catalogue's order.
    pub fn step(&mut self, kind: &str, i: &Inputs<'_>, c: &Ctx<'_>) -> Vec<Val> {
        let bar = c.bar;
        match self {
            State::None => stateless(kind, i, c),
            State::Price {
                framer,
                hist,
                offset,
                field: f,
            } => {
                if let Some(b) = framer.push(bar) {
                    push_cap(hist, b, *offset + 1);
                }
                let v = hist
                    .len()
                    .checked_sub(*offset + 1)
                    .and_then(|k| hist.get(k))
                    .map(|b| field(b, f));
                vec![Val::opt_num(v)]
            }
            State::Range {
                framer,
                hist,
                start,
                end,
                kind: k,
            } => {
                if let Some(b) = framer.push(bar) {
                    push_cap(hist, b, *end + 1);
                }
                // Candles `start` to `end` back, 0 being the last closed.
                let n = hist.len();
                let picked: Vec<&Bar> = (*start..=*end)
                    .filter_map(|back| n.checked_sub(back + 1).and_then(|k| hist.get(k)))
                    .collect();
                let v = (!picked.is_empty()).then(|| {
                    let hi = picked
                        .iter()
                        .map(|b| b.high)
                        .fold(f64::NEG_INFINITY, f64::max);
                    let lo = picked.iter().map(|b| b.low).fold(f64::INFINITY, f64::min);
                    match k.as_str() {
                        "lowest" => lo,
                        "size" => hi - lo,
                        "avgClose" => {
                            picked.iter().map(|b| b.close).sum::<f64>() / picked.len() as f64
                        }
                        _ => hi,
                    }
                });
                vec![Val::opt_num(v)]
            }
            State::Htf {
                framer,
                hist,
                offset,
            } => {
                if let Some(b) = framer.push(bar) {
                    push_cap(hist, b, (*offset).max(1));
                }
                let b = if *offset == 0 {
                    framer.forming().copied().or_else(|| hist.back().copied())
                } else {
                    hist.len()
                        .checked_sub(*offset)
                        .and_then(|k| hist.get(k))
                        .copied()
                };
                match b {
                    Some(b) => vec![
                        Val::Num(b.open),
                        Val::Num(b.high),
                        Val::Num(b.low),
                        Val::Num(b.close),
                    ],
                    None => vec![Val::None; 4],
                }
            }
            State::OpenInterest { change, hist, n } => {
                let Some(oi) = bar.oi else {
                    return vec![Val::None];
                };
                push_cap(hist, oi, *n + 1);
                let v = if *change {
                    (hist.len() > *n)
                        .then(|| hist.front().copied())
                        .flatten()
                        .filter(|then| *then > EPS)
                        .map(|then| (oi / then - 1.0) * 100.0)
                } else {
                    Some(oi)
                };
                vec![Val::opt_num(v)]
            }
            State::Indicator {
                framer,
                line,
                field: f,
                value,
            } => {
                if i.is_wired("src") {
                    if let Some(v) = i.num("src") {
                        *value = line.push(&of_value(bar.time, v));
                    }
                } else if let Some(b) = framer.push(bar) {
                    let b = if kind == "atr" {
                        b
                    } else {
                        of_value(b.time, field(&b, f))
                    };
                    *value = line.push(&b);
                }
                vec![Val::opt_num(*value)]
            }
            State::Macd {
                fast,
                slow,
                signal,
                field: f,
            } => {
                let v = if i.is_wired("src") {
                    i.num("src")
                } else {
                    Some(field(bar, f))
                };
                let Some(v) = v else {
                    return vec![Val::None; 3];
                };
                let b = of_value(bar.time, v);
                let (a, s) = (fast.push(&b), slow.push(&b));
                let macd = a.zip(s).map(|(a, s)| a - s);
                let sig = macd.and_then(|m| signal.push(&of_value(bar.time, m)));
                vec![
                    Val::opt_num(macd),
                    Val::opt_num(sig),
                    Val::opt_num(macd.zip(sig).map(|(m, s)| m - s)),
                ]
            }
            State::Bollinger {
                stats,
                mult,
                field: f,
            } => {
                let v = if i.is_wired("src") {
                    i.num("src")
                } else {
                    Some(field(bar, f))
                };
                let Some((mean, sd)) = v.and_then(|v| stats.push(v)) else {
                    return vec![Val::None; 4];
                };
                let (up, lo) = (mean + *mult * sd, mean - *mult * sd);
                let pct = (up - lo > EPS).then(|| (v.unwrap_or(mean) - lo) / (up - lo));
                vec![
                    Val::Num(up),
                    Val::Num(mean),
                    Val::Num(lo),
                    Val::opt_num(pct),
                ]
            }
            State::Vwap {
                anchor,
                key,
                pv,
                v,
                pv2,
            } => {
                let day = bar.time / DAY_MS;
                let k = match anchor.as_str() {
                    "week" => (day + 3) / 7,
                    "month" => {
                        let m = month(bar.time) as u64;
                        // Months since 1970, near enough to tell them apart.
                        day / 28 * 12 + m
                    }
                    _ => day,
                };
                if k != *key {
                    *key = k;
                    (*pv, *v, *pv2) = (0.0, 0.0, 0.0);
                }
                let tp = (bar.high + bar.low + bar.close) / 3.0;
                let vol = if bar.volume > 0.0 { bar.volume } else { 1.0 };
                *pv += tp * vol;
                *v += vol;
                *pv2 += tp * tp * vol;
                let vwap = *pv / *v;
                let sd = (*pv2 / *v - vwap * vwap).max(0.0).sqrt();
                vec![Val::Num(vwap), Val::Num(vwap + sd), Val::Num(vwap - sd)]
            }
            State::Adx(a) => match a.push(bar) {
                Some((adx, p, m)) => vec![Val::Num(adx), Val::Num(p), Val::Num(m)],
                None => vec![Val::None; 3],
            },
            State::Donchian {
                framer,
                hist,
                len,
                value,
            } => {
                if let Some(b) = framer.push(bar) {
                    // Over the candles before this one, so a close can break it.
                    if hist.len() == *len {
                        let hi = hist
                            .iter()
                            .map(|b| b.high)
                            .fold(f64::NEG_INFINITY, f64::max);
                        let lo = hist.iter().map(|b| b.low).fold(f64::INFINITY, f64::min);
                        *value = Some((hi, lo));
                    }
                    push_cap(hist, b, *len);
                }
                match value {
                    Some((hi, lo)) => {
                        vec![Val::Num(*hi), Val::Num((*hi + *lo) / 2.0), Val::Num(*lo)]
                    }
                    None => vec![Val::None; 3],
                }
            }
            State::Supertrend(st) => match st.push(bar) {
                Some((line, dir)) => vec![Val::Num(line), Val::Side(dir), Val::Bool(dir > 0.0)],
                None => vec![Val::None; 3],
            },
            State::Swings { framer, swings } => {
                let closed = framer.push(bar);
                if let Some(b) = &closed {
                    swings.push(b);
                }
                let fresh = closed.is_some();
                vec![
                    Val::opt_num(swings.high),
                    Val::opt_num(swings.low),
                    Val::Bool(fresh && swings.new_high),
                    Val::Bool(fresh && swings.new_low),
                ]
            }
            State::Breaks {
                framer,
                structure,
                confirm,
                disp,
                against,
            } => {
                let mut bull = false;
                let mut bear = false;
                if let Some(b) = framer.push(bar) {
                    let brk = structure.push(&b, i.num("high"), i.num("low"), *confirm, *disp);
                    if let Some(k) = brk.filter(|k| k.against == *against) {
                        bull = k.dir > 0.0;
                        bear = k.dir < 0.0;
                    }
                }
                let side = if structure.trend == 0.0 {
                    Val::None
                } else {
                    Val::Side(structure.trend)
                };
                vec![
                    Val::Bool(bull),
                    Val::Bool(bear),
                    Val::opt_num(structure.last_level),
                    side,
                ]
            }
            State::Trend {
                framer,
                method,
                swings,
                structure,
                ema,
                prev,
                st,
                side,
            } => {
                if let Some(b) = framer.push(bar) {
                    match method.as_str() {
                        "emaSlope" => {
                            let now = ema.push(&b);
                            if let (Some(n), Some(p)) = (now, *prev) {
                                *side = if n > p { 1.0 } else { -1.0 };
                            }
                            *prev = now;
                        }
                        "supertrend" => {
                            if let Some((_, d)) = st.push(&b) {
                                *side = d;
                            }
                        }
                        _ => {
                            structure.push(&b, swings.high, swings.low, Confirm::Close, 0.0);
                            swings.push(&b);
                            *side = structure.trend;
                        }
                    }
                }
                let s = if *side == 0.0 {
                    Val::None
                } else {
                    Val::Side(*side)
                };
                vec![s, Val::Bool(*side > 0.0), Val::Bool(*side < 0.0)]
            }
            State::EqualHighsLows {
                swings,
                highs,
                lows,
                tol,
                look,
                index,
            } => {
                swings.push(bar);
                *index += 1;
                if swings.new_high {
                    if let Some(h) = swings.high {
                        push_cap(highs, (*index, h), 8);
                    }
                }
                if swings.new_low {
                    if let Some(l) = swings.low {
                        push_cap(lows, (*index, l), 8);
                    }
                }
                let from = index.saturating_sub(*look);
                let pair = |list: &VecDeque<(u64, f64)>, high: bool| -> Option<f64> {
                    let recent: Vec<f64> = list
                        .iter()
                        .filter(|(t, _)| *t >= from)
                        .map(|(_, v)| *v)
                        .collect();
                    let mut best: Option<f64> = None;
                    for a in 0..recent.len() {
                        for b in a + 1..recent.len() {
                            let (x, y) = (recent[a], recent[b]);
                            if (x - y).abs() <= x.abs() * *tol {
                                let level = if high { x.max(y) } else { x.min(y) };
                                best = Some(match best {
                                    Some(v) if high => v.max(level),
                                    Some(v) => v.min(level),
                                    None => level,
                                });
                            }
                        }
                    }
                    best
                };
                let (h, l) = (pair(highs, true), pair(lows, false));
                vec![
                    Val::opt_num(h),
                    Val::opt_num(l),
                    Val::Bool(h.is_some() || l.is_some()),
                ]
            }
            State::SupplyDemand { framer, sd } => {
                let (d, s, n) = sd.nearest(bar);
                if let Some(b) = framer.push(bar) {
                    sd.update(&b);
                }
                vec![Val::opt_zone(d), Val::opt_zone(s), Val::Num(n as f64)]
            }
            State::OrderBlock { framer, blocks } => {
                let z = match i.side("side") {
                    Some(d) if d > 0.0 => blocks.bull,
                    Some(_) => blocks.bear,
                    None => None,
                };
                if let Some(b) = framer.push(bar) {
                    blocks.push(&b);
                }
                vec![Val::opt_zone(z), Val::Bool(z.is_some())]
            }
            State::Gap { framer, gaps, keep } => {
                let found = i.side("side").and_then(|d| gaps.find(d, *keep));
                if let Some(b) = framer.push(bar) {
                    gaps.update(&b);
                }
                match found {
                    Some((z, fresh)) => vec![Val::Zone(z), Val::Num(z.mid()), Val::Bool(fresh)],
                    None => vec![Val::None, Val::None, Val::Bool(false)],
                }
            }
            State::Sweep {
                reclaim,
                buy_side,
                pending,
            } => {
                let Some(level) = i.num("level") else {
                    *pending = None;
                    return vec![Val::Bool(false), Val::None];
                };
                let dir = if *buy_side { 1.0 } else { -1.0 };
                let beyond = |p: f64| (p - level) * dir > 0.0;
                let extreme = if *buy_side { bar.high } else { bar.low };
                // A different level: start over.
                if pending.is_some_and(|(_, l, _)| l != level) {
                    *pending = None;
                }
                if beyond(extreme) {
                    let ext = match *pending {
                        Some((e, ..)) if (e - extreme) * dir > 0.0 => e,
                        _ => extreme,
                    };
                    let bars = pending.map_or(0, |(.., n)| n);
                    *pending = Some((ext, level, bars));
                }
                let mut out = vec![Val::Bool(false), Val::None];
                if let Some((ext, l, n)) = *pending {
                    if !beyond(bar.close) {
                        out = vec![Val::Bool(true), Val::Num(ext)];
                        *pending = None;
                    } else if n + 1 > *reclaim {
                        *pending = None;
                    } else {
                        *pending = Some((ext, l, n + 1));
                    }
                }
                out
            }
            State::Volume { framer, avg, value } => {
                if let Some(b) = framer.push(bar) {
                    *value = (Some(b.volume), avg.push(&b));
                }
                vec![Val::opt_num(value.0), Val::opt_num(value.1)]
            }
            State::VolumeSpike { hist, len, mult } => {
                let avg = (hist.len() == *len).then(|| hist.iter().sum::<f64>() / *len as f64);
                push_cap(hist, bar.volume, *len);
                match avg.filter(|a| *a > EPS) {
                    Some(a) => {
                        let ratio = bar.volume / a;
                        vec![Val::Bool(ratio >= *mult), Val::Num(ratio)]
                    }
                    None => vec![Val::Bool(false), Val::None],
                }
            }
            State::VolumeProfile {
                range,
                bars,
                share,
                key,
                cur,
                recent,
                since,
                value,
            } => {
                let day = bar.time / DAY_MS;
                match range.as_str() {
                    "lastBars" => {
                        push_cap(recent, *bar, *bars);
                        // Worked out again every twentieth of the window.
                        *since = since.saturating_add(1);
                        if *since >= (*bars / 20).max(1) && recent.len() == *bars {
                            *since = 0;
                            *value = volume_profile(recent.make_contiguous(), *share);
                        }
                    }
                    _ => {
                        let k = if range == "prevWeek" {
                            (day + 3) / 7
                        } else {
                            day
                        };
                        if k != *key {
                            if !cur.is_empty() {
                                *value = volume_profile(cur, *share);
                            }
                            cur.clear();
                            *key = k;
                        }
                        cur.push(*bar);
                    }
                }
                match value {
                    Some((poc, vah, val)) => vec![
                        Val::Num(*poc),
                        Val::Num(*vah),
                        Val::Num(*val),
                        Val::Zone(Zone::new(*vah, *val)),
                    ],
                    None => vec![Val::None; 4],
                }
            }
            State::Delta { reset, key, cvd } => {
                let day = bar.time / DAY_MS;
                let k = match reset.as_str() {
                    "week" => (day + 3) / 7,
                    "never" => 0,
                    _ => day,
                };
                if k != *key {
                    *key = k;
                    *cvd = 0.0;
                }
                // Where the candle doesn't say who bought, an estimate: its
                // volume split by where it closed in its range.
                let range = bar.high - bar.low;
                let delta = match bar.buy {
                    Some(buy) => 2.0 * buy - bar.volume,
                    None if range > EPS => bar.volume * (bar.close - bar.open) / range,
                    None => 0.0,
                };
                *cvd += delta;
                // The candle's delta against all it traded, -100 to 100.
                let share = if bar.volume > 0.0 {
                    100.0 * delta / bar.volume
                } else {
                    0.0
                };
                vec![Val::Num(*cvd), Val::Num(delta), Val::Num(share)]
            }
            State::Divergence { kind, hist, look } => {
                let (Some(p), Some(o)) = (i.num("price"), i.num("osc")) else {
                    return vec![Val::Bool(false)];
                };
                let found = if hist.len() < 3 {
                    false
                } else {
                    let by = |key: fn(&(f64, f64)) -> f64, low: bool| {
                        hist.iter()
                            .copied()
                            .reduce(|a, b| {
                                let better = if low {
                                    key(&b) < key(&a)
                                } else {
                                    key(&b) > key(&a)
                                };
                                if better {
                                    b
                                } else {
                                    a
                                }
                            })
                            .expect("not empty")
                    };
                    match kind.as_str() {
                        // Price lower low, oscillator higher low.
                        "regularBull" => {
                            let (pp, po) = by(|x| x.0, true);
                            p < pp && o > po
                        }
                        "regularBear" => {
                            let (pp, po) = by(|x| x.0, false);
                            p > pp && o < po
                        }
                        // Oscillator lower low, price higher low.
                        "hiddenBull" => {
                            let (pp, po) = by(|x| x.1, true);
                            o < po && p > pp
                        }
                        _ => {
                            let (pp, po) = by(|x| x.1, false);
                            o > po && p < pp
                        }
                    }
                };
                push_cap(hist, (p, o), *look);
                vec![Val::Bool(found)]
            }
            State::RelativeVolume { days, by_minute } => {
                let q = by_minute.entry(minute_of_day(bar.time)).or_default();
                let avg = (q.len() == *days).then(|| q.iter().sum::<f64>() / *days as f64);
                push_cap(q, bar.volume, *days);
                vec![Val::opt_num(
                    avg.filter(|a| *a > EPS).map(|a| bar.volume / a),
                )]
            }
            State::Session { window, cur, last } => {
                let active = in_window(minute_of_day(bar.time), window.0, window.1);
                if active {
                    *cur = Some(match *cur {
                        Some((h, l, o)) => (h.max(bar.high), l.min(bar.low), o),
                        None => (bar.high, bar.low, bar.open),
                    });
                } else if let Some(c) = cur.take() {
                    *last = Some(c);
                }
                let shown = if active { *cur } else { *last };
                match shown {
                    Some((h, l, o)) => {
                        vec![Val::Bool(active), Val::Num(h), Val::Num(l), Val::Num(o)]
                    }
                    None => vec![Val::Bool(active), Val::None, Val::None, Val::None],
                }
            }
            State::Days(days) => vec![Val::Bool(days[weekday(bar.time)])],
            State::Crosses { prev } => {
                let (Some(a), Some(b)) = (i.num("a"), i.num("b")) else {
                    *prev = None;
                    return vec![Val::Bool(false)];
                };
                let r = match prev.replace((a, b)) {
                    Some((pa, pb)) => {
                        let up = pa <= pb && a > b;
                        let down = pa >= pb && a < b;
                        match i.text("dir") {
                            "below" => down,
                            "either" => up || down,
                            _ => up,
                        }
                    }
                    None => false,
                };
                vec![Val::Bool(r)]
            }
            State::Sequence { since, within } => {
                if i.truth("first") {
                    *since = Some(0);
                    return vec![Val::Bool(false)];
                }
                let r = match since {
                    Some(n) if *n < *within => {
                        *n += 1;
                        i.truth("then")
                    }
                    _ => {
                        *since = None;
                        false
                    }
                };
                if r {
                    *since = None;
                }
                vec![Val::Bool(r)]
            }
            State::Window { hist, n } => {
                let v = if kind == "highestLowest" && !i.is_wired("src") {
                    Some(field(bar, i.text("src")))
                } else {
                    i.num(if kind == "highestLowest" {
                        "src"
                    } else {
                        "value"
                    })
                };
                let Some(v) = v else {
                    return vec![Val::None];
                };
                push_cap(hist, v, *n);
                let full = hist.len() == *n;
                let out = match kind {
                    "highestLowest" => full.then(|| {
                        if i.text("mode") == "lowest" {
                            hist.iter().copied().fold(f64::INFINITY, f64::min)
                        } else {
                            hist.iter().copied().fold(f64::NEG_INFINITY, f64::max)
                        }
                    }),
                    "barsAgo" => full.then(|| hist[0]),
                    _ => full
                        .then(|| hist[0])
                        .filter(|then| then.abs() > EPS)
                        .map(|then| (v / then - 1.0) * 100.0),
                };
                vec![Val::opt_num(out)]
            }
            State::Plot { value } => {
                *value = i.num("value");
                vec![]
            }
        }
    }
}

/// The nodes that keep nothing between candles.
fn stateless(kind: &str, i: &Inputs<'_>, c: &Ctx<'_>) -> Vec<Val> {
    let bar = c.bar;
    let truth = |id: &str| i.truth(id);
    match kind {
        "positionClosed" => match c.closed {
            Some((r, won)) => vec![Val::Num(r), Val::Bool(won)],
            None => vec![Val::None, Val::Bool(false)],
        },
        // A backtest's candles have no book: the close stands for it.
        "quote" => vec![Val::Num(bar.close); 3],
        "funding" => vec![Val::opt_num(bar.funding.map(|f| f * 100.0))],
        "premiumDiscount" => {
            let (Some(h), Some(l)) = (i.num("high"), i.num("low")) else {
                return vec![Val::None; 3];
            };
            let (h, l) = (h.max(l), h.min(l));
            let eq = l + (h - l) * (i.set("equilibrium") / 100.0).clamp(0.0, 1.0);
            vec![
                Val::Zone(Zone::new(l, eq)),
                Val::Zone(Zone::new(eq, h)),
                Val::Num(eq),
            ]
        }
        "inZone" => {
            let Some(z) = i.zone("zone") else {
                return vec![Val::Bool(false), Val::None, Val::None, Val::None];
            };
            let inside = match i.text("touch") {
                "close" => bar.close >= z.bottom && bar.close <= z.top,
                "mid" => {
                    let m = (bar.high + bar.low) / 2.0;
                    m >= z.bottom && m <= z.top
                }
                _ => z.touched_by(bar),
            };
            vec![
                Val::Bool(inside),
                Val::Num(z.top),
                Val::Num(z.mid()),
                Val::Num(z.bottom),
            ]
        }
        "zoneFilter" => {
            let z = i.zone("zone").filter(|z| {
                let d = if bar.close > z.top {
                    bar.close - z.top
                } else if bar.close < z.bottom {
                    z.bottom - bar.close
                } else {
                    0.0
                };
                d <= bar.close * i.set("distance") / 100.0
            });
            vec![Val::opt_zone(z)]
        }
        // History has no calendar: always clear in a backtest.
        "newsBlackout" => vec![Val::Bool(true)],
        "and" => {
            let c_ok = !i.is_wired("c") || truth("c");
            vec![Val::Bool(truth("a") && truth("b") && c_ok)]
        }
        "or" => vec![Val::Bool(truth("a") || truth("b") || truth("c"))],
        "not" => vec![Val::Bool(!truth("a"))],
        "compare" => {
            let r = match (i.num("a"), i.num("b")) {
                (Some(a), Some(b)) => match i.text("op") {
                    "gte" => a >= b,
                    "lt" => a < b,
                    "lte" => a <= b,
                    "eq" => (a - b).abs() <= EPS * a.abs().max(1.0),
                    "ne" => (a - b).abs() > EPS * a.abs().max(1.0),
                    _ => a > b,
                },
                _ => false,
            };
            vec![Val::Bool(r)]
        }
        "within" => {
            let r = match (i.num("a"), i.num("b")) {
                (Some(a), Some(b)) => (a - b).abs() <= b.abs() * i.set("pct") / 100.0,
                _ => false,
            };
            vec![Val::Bool(r)]
        }
        "sideIs" => {
            let want = if i.text("is") == "short" { -1.0 } else { 1.0 };
            let r = matches!(i.val("side"), Val::Side(s) if s * want > 0.0);
            vec![Val::Bool(r)]
        }
        "math" => {
            let v = i
                .num("a")
                .zip(i.num("b"))
                .and_then(|(a, b)| match i.text("op") {
                    "sub" => Some(a - b),
                    "mul" => Some(a * b),
                    "div" => (b.abs() > EPS).then(|| a / b),
                    "min" => Some(a.min(b)),
                    "max" => Some(a.max(b)),
                    _ => Some(a + b),
                });
            vec![Val::opt_num(v)]
        }
        "number" => vec![Val::Num(i.set("value"))],
        "getVariable" => vec![c.vars.get(i.text("name")).cloned().unwrap_or_default()],
        "counter" => vec![c
            .vars
            .get(i.text("name"))
            .and_then(Val::num)
            .map_or(Val::Num(0.0), Val::Num)],
        "riskProfile" => vec![Val::Profile(Profile::Risk {
            kind: match i.text("type") {
                "equityPct" => RiskKind::EquityPct,
                "fixedUsd" => RiskKind::FixedUsd,
                "fixedSize" => RiskKind::FixedSize,
                "volTarget" => RiskKind::VolTarget,
                "kelly" => RiskKind::Kelly,
                _ => RiskKind::BalancePct,
            },
            value: i.set("value"),
        })],
        "stopProfile" => vec![Val::Profile(Profile::Stop {
            kind: match i.text("type") {
                "pctOfPrice" => StopKind::PctOfPrice,
                "beyondZone" => StopKind::BeyondZone,
                "beyondSwing" => StopKind::BeyondSwing,
                "level" => StopKind::Level,
                _ => StopKind::Atr,
            },
            value: i.set("value"),
            zone: i.zone("zone"),
            level: i.num("level"),
            buffer: i.set("buffer"),
        })],
        "targetProfile" => vec![Val::Profile(Profile::Target {
            kind: match i.text("type") {
                "pctOfStop" => TargetKind::PctOfStop,
                "zone" => TargetKind::Zone,
                "level" => TargetKind::Level,
                "trailAtr" => TargetKind::TrailAtr,
                _ => TargetKind::RMultiple,
            },
            value: i.set("value"),
            zone: i.zone("zone"),
            level: i.num("level"),
        })],
        "breakeven" => vec![Val::Profile(Profile::Breakeven {
            at: i.set("at"),
            lock: i.set("lock"),
        })],
        "partialExit" => vec![Val::Profile(Profile::Partial {
            at: i.set("at"),
            pct: i.set("pct"),
        })],
        "takeProfits" => vec![Val::Profile(Profile::Ladder(
            [("at1", "pct1"), ("at2", "pct2"), ("at3", "pct3")]
                .iter()
                .map(|(at, pct)| (i.set(at), i.set(pct)))
                .filter(|(at, pct)| *at > 0.0 && *pct > 0.0)
                .collect(),
        ))],
        "trailStop" => vec![Val::Profile(Profile::Trail {
            atr: i.set("atr"),
            from: i.set("from"),
        })],
        "createEntry" => {
            let Some(side) = i.side("side") else {
                return vec![Val::None];
            };
            vec![Val::Order(Box::new(OrderSpec {
                side,
                price: i.num("price").filter(|p| *p > 0.0),
                risk: i.profile("risk"),
                stop: i.profile("stop"),
                target: i.profile("target"),
                manage: ["manage", "scale", "trail"]
                    .iter()
                    .filter_map(|id| i.profile(id))
                    .collect(),
                expiry: i.count("expiry") as u32,
            }))]
        }
        "position" => {
            let p = c.position;
            if p.dir == 0.0 {
                vec![Val::Bool(false), Val::None, Val::None, Val::None, Val::None]
            } else {
                vec![
                    Val::Bool(true),
                    Val::Side(p.dir),
                    Val::Num(p.r),
                    Val::Num(f64::from(p.bars)),
                    Val::Num(p.entry),
                ]
            }
        }
        "tradesToday" => vec![Val::Num(f64::from(c.trades_today))],
        _ => Vec::new(),
    }
}

/// Whether a time passes a Time Filter's settings.
pub(crate) fn time_passes(time: u64, from: u32, to: u32, days: &[bool], months: &[bool]) -> bool {
    in_window(minute_of_day(time), from, to)
        && days.get(weekday(time)).copied().unwrap_or(false)
        && months.get(month(time)).copied().unwrap_or(false)
}

/// The masks of a Time Filter.
pub(crate) fn filter_masks(i: &Inputs<'_>) -> (u32, u32, Vec<bool>, Vec<bool>) {
    (
        minutes(i.text("start")).unwrap_or(0),
        minutes(i.text("end")).unwrap_or(24 * 60),
        mask(i.list("weekdays"), WEEKDAYS),
        mask(i.list("months"), MONTHS),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn calendar_arithmetic() {
        // 2026-03-04 was a Wednesday.
        let t = 1_772_582_400_000;
        assert_eq!(weekday(t), 2);
        assert_eq!(month(t), 2);
        // 1970-01-01, a Thursday in January.
        assert_eq!((weekday(0), month(0)), (3, 0));
        assert!(in_window(23 * 60, 22 * 60, 2 * 60));
        assert!(!in_window(12 * 60, 22 * 60, 2 * 60));
    }
}
