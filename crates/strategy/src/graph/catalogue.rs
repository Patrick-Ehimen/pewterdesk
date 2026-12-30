//! Every kind of node, its ports and its settings: the one list both the
//! evaluator and the canvas read (written to
//! `packages/core/src/generated/graphNodes.ts` by `make rust-bindings`).
//! Labels and descriptions are the page's (its locale files), by these ids.

use std::collections::HashMap;
use std::sync::OnceLock;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::ParamValue;
use crate::TS_FILE;

/// What a wire carries.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export_to = TS_FILE, rename = "GraphPortType")]
pub enum PortType {
    /// The flow: which node runs next.
    Exec,
    Num,
    Bool,
    Zone,
    /// Long or short.
    Side,
    /// How an order is sized, stopped, targeted or managed.
    Profile,
    Order,
    /// Anything but the flow.
    Any,
    /// A setting only: no wire comes in.
    Setting,
}

impl PortType {
    /// Whether a wire can come in.
    pub fn is_port(self) -> bool {
        self != PortType::Setting
    }

    /// Whether this output can be wired into `input`.
    pub fn fits(self, input: PortType) -> bool {
        use PortType::*;
        match (self, input) {
            (Setting, _) | (_, Setting) => false,
            (Exec, Exec) => true,
            (Exec, _) | (_, Exec) => false,
            (Any, _) | (_, Any) => true,
            (a, b) => a == b,
        }
    }
}

/// A setting: what it takes, and its default.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(tag = "kind", rename_all = "camelCase")]
#[ts(export_to = TS_FILE, rename = "GraphParamSpec")]
pub enum ParamSpec {
    #[serde(rename_all = "camelCase")]
    Num {
        default: f64,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[ts(optional)]
        min: Option<f64>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[ts(optional)]
        max: Option<f64>,
        step: f64,
        /// A count: rounded to a whole number.
        whole: bool,
    },
    Choice {
        options: Vec<String>,
        default: String,
    },
    /// A time of the UTC day, "HH:MM".
    Time {
        default: String,
    },
    /// Some of `options` (weekdays, months).
    Days {
        options: Vec<String>,
        default: Vec<String>,
    },
    Text {
        default: String,
    },
}

impl ParamSpec {
    pub fn default_value(&self) -> ParamValue {
        match self {
            ParamSpec::Num { default, .. } => ParamValue::Num(*default),
            ParamSpec::Choice { default, .. }
            | ParamSpec::Time { default }
            | ParamSpec::Text { default } => ParamValue::Text(default.clone()),
            ParamSpec::Days { default, .. } => ParamValue::List(default.clone()),
        }
    }

    /// Whether `v` is a value this setting takes.
    pub fn accepts(&self, v: &ParamValue) -> Result<(), String> {
        match (self, v) {
            (ParamSpec::Num { min, max, .. }, ParamValue::Num(n)) => {
                if !n.is_finite() {
                    return Err("not a number".into());
                }
                if min.is_some_and(|m| *n < m) || max.is_some_and(|m| *n > m) {
                    return Err(format!(
                        "{n} is outside {} to {}",
                        min.map_or("−∞".into(), |m| m.to_string()),
                        max.map_or("∞".into(), |m| m.to_string())
                    ));
                }
                Ok(())
            }
            (ParamSpec::Choice { options, .. }, ParamValue::Text(t)) => {
                if options.iter().any(|o| o == t) {
                    Ok(())
                } else {
                    Err(format!("\"{t}\" isn't one of its choices"))
                }
            }
            (ParamSpec::Time { .. }, ParamValue::Text(t)) => minutes(t)
                .map(|_| ())
                .ok_or_else(|| format!("\"{t}\" isn't a time")),
            (ParamSpec::Days { options, .. }, ParamValue::List(l)) => {
                match l.iter().find(|d| !options.contains(d)) {
                    Some(d) => Err(format!("\"{d}\" isn't one of its choices")),
                    None => Ok(()),
                }
            }
            (ParamSpec::Text { .. }, ParamValue::Text(t)) => {
                if t.chars().count() <= 2000 {
                    Ok(())
                } else {
                    Err("too long".into())
                }
            }
            _ => Err("the wrong sort of value".into()),
        }
    }
}

/// "07:30" as minutes from midnight.
pub(crate) fn minutes(t: &str) -> Option<u32> {
    let (h, m) = t.split_once(':')?;
    let (h, m): (u32, u32) = (h.parse().ok()?, m.parse().ok()?);
    (h < 24 && m < 60).then_some(h * 60 + m)
}

/// An input: a wire in (`ty`), a setting (`param`), or a setting a wire
/// can take the place of (both).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export_to = TS_FILE, rename = "GraphInputSpec")]
pub struct InputSpec {
    pub id: String,
    pub ty: PortType,
    /// A wire it can do without.
    pub optional: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub param: Option<ParamSpec>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export_to = TS_FILE, rename = "GraphPortSpec")]
pub struct PortSpec {
    pub id: String,
    pub ty: PortType,
}

/// A kind of node.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export_to = TS_FILE, rename = "GraphNodeSpec")]
pub struct NodeSpec {
    pub kind: String,
    pub category: String,
    /// Whether the flow comes in.
    pub exec_in: bool,
    /// The flow's ways out (`next`, or `true` and `false`).
    pub exec_out: Vec<String>,
    pub inputs: Vec<InputSpec>,
    pub outputs: Vec<PortSpec>,
    /// It reads something history doesn't have: in a backtest it gives a
    /// fixed answer (the page says which).
    pub live_only: bool,
}

impl NodeSpec {
    pub fn out_type(&self, id: &str) -> Option<PortType> {
        if self.exec_out.iter().any(|o| o == id) {
            return Some(PortType::Exec);
        }
        self.outputs.iter().find(|o| o.id == id).map(|o| o.ty)
    }

    pub fn in_type(&self, id: &str) -> Option<PortType> {
        if id == super::EXEC_IN {
            return self.exec_in.then_some(PortType::Exec);
        }
        self.inputs
            .iter()
            .find(|i| i.id == id && i.ty.is_port())
            .map(|i| i.ty)
    }

    pub fn out_index(&self, id: &str) -> Option<usize> {
        self.outputs.iter().position(|o| o.id == id)
    }
}

// The pieces the list is made of.

fn input(id: &str, ty: PortType, optional: bool, param: Option<ParamSpec>) -> InputSpec {
    InputSpec {
        id: id.into(),
        ty,
        optional,
        param,
    }
}

fn num_spec(default: f64, min: Option<f64>, max: Option<f64>, step: f64, whole: bool) -> ParamSpec {
    ParamSpec::Num {
        default,
        min,
        max,
        step,
        whole,
    }
}

/// A number a wire can stand in for.
fn num(id: &str, default: f64, step: f64) -> InputSpec {
    input(
        id,
        PortType::Num,
        false,
        Some(num_spec(default, None, None, step, false)),
    )
}

/// A number setting, at least `min`.
fn setting(id: &str, default: f64, min: f64, step: f64) -> InputSpec {
    input(
        id,
        PortType::Setting,
        false,
        Some(num_spec(default, Some(min), None, step, false)),
    )
}

/// A count setting: 1 to `max`.
fn count(id: &str, default: f64, min: f64, max: f64) -> InputSpec {
    input(
        id,
        PortType::Setting,
        false,
        Some(num_spec(default, Some(min), Some(max), 1.0, true)),
    )
}

fn strings(options: &[&str]) -> Vec<String> {
    options.iter().map(|s| s.to_string()).collect()
}

fn choice(id: &str, options: &[&str], default: &str) -> InputSpec {
    input(
        id,
        PortType::Setting,
        false,
        Some(ParamSpec::Choice {
            options: strings(options),
            default: default.into(),
        }),
    )
}

/// A choice a wire can stand in for (a side, a price).
fn wired_choice(id: &str, ty: PortType, options: &[&str], default: &str) -> InputSpec {
    input(
        id,
        ty,
        false,
        Some(ParamSpec::Choice {
            options: strings(options),
            default: default.into(),
        }),
    )
}

fn wire(id: &str, ty: PortType) -> InputSpec {
    input(id, ty, false, None)
}

fn optional(id: &str, ty: PortType) -> InputSpec {
    input(id, ty, true, None)
}

fn time(id: &str, default: &str) -> InputSpec {
    input(
        id,
        PortType::Setting,
        false,
        Some(ParamSpec::Time {
            default: default.into(),
        }),
    )
}

fn days(id: &str, options: &[&str], default: &[&str]) -> InputSpec {
    input(
        id,
        PortType::Setting,
        false,
        Some(ParamSpec::Days {
            options: strings(options),
            default: strings(default),
        }),
    )
}

fn text(id: &str, default: &str) -> InputSpec {
    input(
        id,
        PortType::Setting,
        false,
        Some(ParamSpec::Text {
            default: default.into(),
        }),
    )
}

fn out(id: &str, ty: PortType) -> PortSpec {
    PortSpec { id: id.into(), ty }
}

pub const TIMEFRAMES: &[&str] = &["chart", "5m", "15m", "1h", "4h", "1d", "1w"];
pub const SOURCES: &[&str] = &["close", "open", "high", "low", "hl2", "hlc3", "ohlc4"];
pub const WEEKDAYS: &[&str] = &["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
pub const MONTHS: &[&str] = &[
    "jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec",
];

/// A timeframe's length; `None` for the run's own candles.
pub(crate) fn timeframe_ms(tf: &str) -> Option<u64> {
    const MIN: u64 = 60_000;
    Some(match tf {
        "5m" => 5 * MIN,
        "15m" => 15 * MIN,
        "1h" => 60 * MIN,
        "4h" => 240 * MIN,
        "1d" => 1_440 * MIN,
        "1w" => 10_080 * MIN,
        _ => return None,
    })
}

fn tf(default: &str) -> InputSpec {
    choice("tf", TIMEFRAMES, default)
}

fn source() -> InputSpec {
    wired_choice("src", PortType::Num, SOURCES, "close")
}

struct Builder(Vec<NodeSpec>);

impl Builder {
    #[allow(clippy::too_many_arguments)]
    fn node(
        &mut self,
        category: &str,
        kind: &str,
        exec_in: bool,
        exec_out: &[&str],
        inputs: Vec<InputSpec>,
        outputs: Vec<PortSpec>,
    ) -> &mut NodeSpec {
        self.0.push(NodeSpec {
            kind: kind.into(),
            category: category.into(),
            exec_in,
            exec_out: strings(exec_out),
            inputs,
            outputs,
            live_only: false,
        });
        self.0.last_mut().expect("just pushed")
    }

    /// Data only: no flow in or out.
    fn data(&mut self, category: &str, kind: &str, inputs: Vec<InputSpec>, outputs: Vec<PortSpec>) {
        self.node(category, kind, false, &[], inputs, outputs);
    }

    /// A step of the flow.
    fn step(&mut self, category: &str, kind: &str, inputs: Vec<InputSpec>, outputs: Vec<PortSpec>) {
        self.node(category, kind, true, &["next"], inputs, outputs);
    }
}

fn build() -> Vec<NodeSpec> {
    use PortType::*;
    let mut b = Builder(Vec::new());

    // Events: where the flow starts.
    b.node(
        "events",
        "barClose",
        false,
        &["next"],
        vec![tf("chart")],
        vec![],
    );
    b.node(
        "events",
        "everyN",
        false,
        &["next"],
        vec![count("n", 4.0, 1.0, 1000.0), tf("chart")],
        vec![],
    );
    b.node(
        "events",
        "sessionOpen",
        false,
        &["next"],
        vec![choice("session", &["asia", "london", "newYork"], "london")],
        vec![],
    );
    b.node(
        "events",
        "positionClosed",
        false,
        &["next"],
        vec![],
        vec![out("r", Num), out("won", Bool)],
    );

    // Market data.
    b.data(
        "market",
        "price",
        vec![
            choice("field", SOURCES, "close"),
            tf("chart"),
            count("offset", 0.0, 0.0, 500.0),
        ],
        vec![out("value", Num)],
    );
    b.data(
        "market",
        "quote",
        vec![],
        vec![out("bid", Num), out("mid", Num), out("ask", Num)],
    );
    b.data(
        "market",
        "candleRange",
        vec![
            count("start", 1.0, 0.0, 500.0),
            count("end", 10.0, 1.0, 500.0),
            choice(
                "type",
                &["highest", "lowest", "size", "avgClose"],
                "highest",
            ),
            tf("chart"),
        ],
        vec![out("value", Num)],
    );
    b.data(
        "market",
        "htfCandle",
        vec![tf("1d"), count("offset", 1.0, 0.0, 100.0)],
        vec![
            out("open", Num),
            out("high", Num),
            out("low", Num),
            out("close", Num),
        ],
    );
    b.data("market", "funding", vec![], vec![out("rate", Num)]);
    b.data(
        "market",
        "openInterest",
        vec![
            choice("mode", &["value", "changePct"], "value"),
            count("n", 24.0, 1.0, 1000.0),
        ],
        vec![out("value", Num)],
    );

    // Indicators.
    for (kind, len) in [("ema", 21.0), ("sma", 50.0), ("rsi", 14.0)] {
        b.data(
            "indicators",
            kind,
            vec![source(), count("length", len, 1.0, 1000.0), tf("chart")],
            vec![out("value", Num)],
        );
    }
    b.data(
        "indicators",
        "atr",
        vec![count("length", 14.0, 1.0, 1000.0), tf("chart")],
        vec![out("value", Num)],
    );
    b.data(
        "indicators",
        "macd",
        vec![
            source(),
            count("fast", 12.0, 1.0, 500.0),
            count("slow", 26.0, 2.0, 500.0),
            count("signal", 9.0, 1.0, 500.0),
        ],
        vec![out("macd", Num), out("signal", Num), out("hist", Num)],
    );
    b.data(
        "indicators",
        "bollinger",
        vec![
            source(),
            count("length", 20.0, 2.0, 500.0),
            setting("mult", 2.0, 0.1, 0.1),
        ],
        vec![
            out("upper", Num),
            out("mid", Num),
            out("lower", Num),
            out("pctB", Num),
        ],
    );
    b.data(
        "indicators",
        "vwap",
        vec![choice("anchor", &["day", "week", "month"], "day")],
        vec![out("vwap", Num), out("upper", Num), out("lower", Num)],
    );
    b.data(
        "indicators",
        "adx",
        vec![count("length", 14.0, 2.0, 200.0)],
        vec![out("adx", Num), out("plusDi", Num), out("minusDi", Num)],
    );
    b.data(
        "indicators",
        "donchian",
        vec![count("length", 20.0, 1.0, 1000.0), tf("chart")],
        vec![out("upper", Num), out("mid", Num), out("lower", Num)],
    );
    b.data(
        "indicators",
        "supertrend",
        vec![
            count("length", 10.0, 1.0, 500.0),
            setting("mult", 3.0, 0.1, 0.1),
        ],
        vec![out("line", Num), out("side", Side), out("up", Bool)],
    );

    // Market structure.
    b.data(
        "structure",
        "swings",
        vec![
            count("left", 3.0, 1.0, 50.0),
            count("right", 3.0, 1.0, 50.0),
            tf("chart"),
        ],
        vec![
            out("high", Num),
            out("low", Num),
            out("newHigh", Bool),
            out("newLow", Bool),
        ],
    );
    for kind in ["bos", "choch"] {
        b.data(
            "structure",
            kind,
            vec![
                wire("high", Num),
                wire("low", Num),
                choice("confirm", &["close", "wick", "displacement"], "close"),
                setting("displacement", 1.0, 0.0, 0.1),
                tf("chart"),
            ],
            vec![
                out("bull", Bool),
                out("bear", Bool),
                out("level", Num),
                out("side", Side),
            ],
        );
    }
    b.data(
        "structure",
        "trend",
        vec![
            choice("method", &["swings", "emaSlope", "supertrend"], "swings"),
            tf("4h"),
        ],
        vec![out("side", Side), out("up", Bool), out("down", Bool)],
    );
    b.data(
        "structure",
        "premiumDiscount",
        vec![
            wire("high", Num),
            wire("low", Num),
            setting("equilibrium", 50.0, 1.0, 1.0),
        ],
        vec![out("discount", Zone), out("premium", Zone), out("mid", Num)],
    );
    b.data(
        "structure",
        "equalHighsLows",
        vec![
            setting("tolerance", 0.1, 0.0, 0.05),
            count("lookback", 50.0, 5.0, 1000.0),
        ],
        vec![out("highs", Num), out("lows", Num), out("found", Bool)],
    );

    // Zones.
    b.data(
        "zones",
        "supplyDemand",
        vec![
            tf("chart"),
            count("base", 3.0, 1.0, 10.0),
            setting("impulse", 2.0, 0.1, 0.1),
            choice("keep", &["fresh", "testedOnce", "any"], "fresh"),
            count("age", 200.0, 5.0, 5000.0),
        ],
        vec![out("demand", Zone), out("supply", Zone), out("count", Num)],
    );
    b.data(
        "zones",
        "orderBlock",
        vec![
            wired_choice("side", Side, &["bullish", "bearish"], "bullish"),
            tf("chart"),
            choice("mitigation", &["wick", "close", "half"], "close"),
        ],
        vec![out("zone", Zone), out("valid", Bool)],
    );
    b.data(
        "zones",
        "fairValueGap",
        vec![
            wired_choice("side", Side, &["bullish", "bearish"], "bullish"),
            setting("minSize", 0.3, 0.0, 0.05),
            choice("keep", &["fresh", "testedOnce", "any"], "fresh"),
            tf("chart"),
        ],
        vec![out("zone", Zone), out("mid", Num), out("fresh", Bool)],
    );
    b.data(
        "zones",
        "liquiditySweep",
        vec![
            wire("level", Num),
            choice("pool", &["buySide", "sellSide"], "sellSide"),
            count("reclaim", 3.0, 1.0, 100.0),
        ],
        vec![out("swept", Bool), out("extreme", Num)],
    );
    b.data(
        "zones",
        "inZone",
        vec![
            wire("zone", Zone),
            choice("touch", &["wick", "close", "mid"], "wick"),
        ],
        vec![
            out("inside", Bool),
            out("top", Num),
            out("mid", Num),
            out("bottom", Num),
        ],
    );
    b.data(
        "zones",
        "zoneFilter",
        vec![wire("zone", Zone), setting("distance", 2.0, 0.0, 0.1)],
        vec![out("zone", Zone)],
    );

    // Volume.
    b.data(
        "volume",
        "volume",
        vec![tf("chart"), count("avg", 20.0, 1.0, 1000.0)],
        vec![out("value", Num), out("avg", Num)],
    );
    b.data(
        "volume",
        "volumeSpike",
        vec![
            setting("mult", 1.5, 0.1, 0.1),
            count("length", 20.0, 1.0, 1000.0),
        ],
        vec![out("spike", Bool), out("ratio", Num)],
    );
    b.data(
        "volume",
        "volumeProfile",
        vec![
            choice("range", &["prevDay", "prevWeek", "lastBars"], "prevDay"),
            count("bars", 200.0, 10.0, 5000.0),
            setting("valueArea", 70.0, 10.0, 5.0),
        ],
        vec![
            out("poc", Num),
            out("vah", Num),
            out("val", Num),
            out("area", Zone),
        ],
    );
    b.data(
        "volume",
        "delta",
        vec![choice("reset", &["day", "week", "never"], "day")],
        vec![out("cvd", Num), out("delta", Num), out("share", Num)],
    );
    b.data(
        "volume",
        "divergence",
        vec![
            wire("price", Num),
            wire("osc", Num),
            choice(
                "kind",
                &["regularBull", "regularBear", "hiddenBull", "hiddenBear"],
                "regularBull",
            ),
            count("lookback", 30.0, 3.0, 500.0),
        ],
        vec![out("found", Bool)],
    );
    b.data(
        "volume",
        "relativeVolume",
        vec![count("days", 10.0, 1.0, 100.0)],
        vec![out("value", Num)],
    );

    // Time and sessions.
    b.node(
        "time",
        "timeFilter",
        true,
        &["true", "false"],
        vec![
            time("start", "07:00"),
            time("end", "20:00"),
            days("weekdays", WEEKDAYS, &["mon", "tue", "wed", "thu", "fri"]),
            days("months", MONTHS, MONTHS),
        ],
        vec![],
    );
    b.data(
        "time",
        "session",
        vec![
            choice("session", &["asia", "london", "newYork", "custom"], "asia"),
            time("start", "00:00"),
            time("end", "08:00"),
        ],
        vec![
            out("active", Bool),
            out("high", Num),
            out("low", Num),
            out("open", Num),
        ],
    );
    b.data(
        "time",
        "dayOfWeek",
        vec![days("days", WEEKDAYS, &["tue", "wed", "thu"])],
        vec![out("match", Bool)],
    );
    b.node(
        "time",
        "newsBlackout",
        false,
        &[],
        vec![
            count("minutes", 30.0, 5.0, 240.0),
            choice("impact", &["high", "highMedium"], "high"),
        ],
        vec![out("clear", Bool)],
    )
    .live_only = true;

    // Logic.
    b.node(
        "logic",
        "branch",
        true,
        &["true", "false"],
        vec![wire("condition", Bool)],
        vec![],
    );
    for kind in ["and", "or"] {
        b.data(
            "logic",
            kind,
            vec![wire("a", Bool), wire("b", Bool), optional("c", Bool)],
            vec![out("result", Bool)],
        );
    }
    b.data(
        "logic",
        "not",
        vec![wire("a", Bool)],
        vec![out("result", Bool)],
    );
    b.data(
        "logic",
        "compare",
        vec![
            wire("a", Num),
            choice("op", &["gt", "gte", "lt", "lte", "eq", "ne"], "gt"),
            num("b", 0.0, 0.1),
        ],
        vec![out("result", Bool)],
    );
    b.data(
        "logic",
        "crosses",
        vec![
            wire("a", Num),
            choice("dir", &["above", "below", "either"], "above"),
            num("b", 0.0, 0.1),
        ],
        vec![out("result", Bool)],
    );
    b.data(
        "logic",
        "within",
        vec![
            wire("a", Num),
            wire("b", Num),
            setting("pct", 0.5, 0.0, 0.05),
        ],
        vec![out("result", Bool)],
    );
    b.data(
        "logic",
        "sequence",
        vec![
            wire("first", Bool),
            wire("then", Bool),
            count("within", 20.0, 1.0, 1000.0),
        ],
        vec![out("result", Bool)],
    );
    b.step(
        "logic",
        "oncePer",
        vec![choice("per", &["bar", "day", "trade"], "day")],
        vec![],
    );
    b.data(
        "logic",
        "sideIs",
        vec![wire("side", Side), choice("is", &["long", "short"], "long")],
        vec![out("result", Bool)],
    );

    // Math.
    b.data(
        "math",
        "math",
        vec![
            wire("a", Num),
            choice("op", &["add", "sub", "mul", "div", "min", "max"], "add"),
            num("b", 0.0, 0.1),
        ],
        vec![out("result", Num)],
    );
    b.data(
        "math",
        "highestLowest",
        vec![
            source(),
            choice("mode", &["highest", "lowest"], "highest"),
            count("length", 20.0, 1.0, 1000.0),
        ],
        vec![out("value", Num)],
    );
    b.data(
        "math",
        "barsAgo",
        vec![wire("value", Num), count("n", 1.0, 1.0, 1000.0)],
        vec![out("value", Num)],
    );
    b.data(
        "math",
        "change",
        vec![wire("value", Num), count("n", 1.0, 1.0, 1000.0)],
        vec![out("pct", Num)],
    );
    b.data(
        "math",
        "number",
        vec![input(
            "value",
            Setting,
            false,
            Some(num_spec(1.0, None, None, 0.1, false)),
        )],
        vec![out("value", Num)],
    );

    // Variables.
    b.step(
        "variables",
        "setVariable",
        vec![text("name", "level"), wire("value", Any)],
        vec![],
    );
    b.data(
        "variables",
        "getVariable",
        vec![text("name", "level")],
        vec![out("value", Any)],
    );
    b.step(
        "variables",
        "counter",
        vec![
            text("name", "tries"),
            choice("op", &["add", "reset"], "add"),
        ],
        vec![out("count", Num)],
    );

    // Profiles: how an order is sized, stopped, targeted and managed.
    b.data(
        "profiles",
        "riskProfile",
        vec![
            choice(
                "type",
                &[
                    "balancePct",
                    "equityPct",
                    "fixedUsd",
                    "fixedSize",
                    "volTarget",
                    "kelly",
                ],
                "balancePct",
            ),
            setting("value", 1.0, 0.0, 0.1),
        ],
        vec![out("profile", Profile)],
    );
    b.data(
        "profiles",
        "stopProfile",
        vec![
            choice(
                "type",
                &["pctOfPrice", "atr", "beyondZone", "beyondSwing", "level"],
                "atr",
            ),
            setting("value", 1.5, 0.0, 0.1),
            optional("zone", Zone),
            optional("level", Num),
            setting("buffer", 0.1, 0.0, 0.05),
        ],
        vec![out("profile", Profile)],
    );
    b.data(
        "profiles",
        "targetProfile",
        vec![
            choice(
                "type",
                &["rMultiple", "pctOfStop", "zone", "level", "trailAtr"],
                "rMultiple",
            ),
            setting("value", 3.0, 0.0, 0.25),
            optional("zone", Zone),
            optional("level", Num),
        ],
        vec![out("profile", Profile)],
    );
    b.data(
        "profiles",
        "breakeven",
        vec![
            setting("at", 1.0, 0.0, 0.25),
            setting("lock", 0.1, 0.0, 0.05),
        ],
        vec![out("profile", Profile)],
    );
    b.data(
        "profiles",
        "partialExit",
        vec![
            setting("at", 2.0, 0.0, 0.25),
            setting("pct", 50.0, 1.0, 5.0),
        ],
        vec![out("profile", Profile)],
    );
    b.data(
        "profiles",
        "takeProfits",
        vec![
            setting("at1", 1.0, 0.0, 0.25),
            setting("pct1", 40.0, 0.0, 5.0),
            setting("at2", 2.0, 0.0, 0.25),
            setting("pct2", 30.0, 0.0, 5.0),
            setting("at3", 3.0, 0.0, 0.25),
            setting("pct3", 0.0, 0.0, 5.0),
        ],
        vec![out("profile", Profile)],
    );
    b.data(
        "profiles",
        "trailStop",
        vec![
            setting("atr", 3.0, 0.1, 0.25),
            setting("from", 2.0, 0.0, 0.25),
        ],
        vec![out("profile", Profile)],
    );

    // Orders.
    b.data(
        "orders",
        "createEntry",
        vec![
            wired_choice("side", Side, &["buy", "sell"], "buy"),
            num("price", 0.0, 0.1),
            wire("risk", Profile),
            wire("stop", Profile),
            optional("target", Profile),
            optional("manage", Profile),
            optional("scale", Profile),
            optional("trail", Profile),
            count("expiry", 0.0, 0.0, 10_000.0),
        ],
        vec![out("entry", Order)],
    );
    b.step(
        "orders",
        "place",
        vec![
            wire("entry", Order),
            choice("type", &["market", "limit", "stop"], "market"),
        ],
        vec![],
    );
    b.step(
        "orders",
        "closePosition",
        vec![
            setting("pct", 100.0, 1.0, 5.0),
            choice("side", &["all", "long", "short"], "all"),
        ],
        vec![],
    );
    b.step(
        "orders",
        "moveStop",
        vec![
            choice("to", &["breakeven", "level", "trailAtr"], "breakeven"),
            setting("value", 0.0, 0.0, 0.1),
            optional("level", Num),
        ],
        vec![],
    );
    b.step("orders", "cancelOrders", vec![], vec![]);

    // Positions.
    b.step("positions", "noPosition", vec![], vec![]);
    b.data(
        "positions",
        "position",
        vec![],
        vec![
            out("open", Bool),
            out("side", Side),
            out("r", Num),
            out("bars", Num),
            out("entry", Num),
        ],
    );
    b.data("positions", "tradesToday", vec![], vec![out("count", Num)]);

    // Debug.
    b.data(
        "debug",
        "plot",
        vec![
            wire("value", Num),
            choice("pane", &["price", "own"], "price"),
        ],
        vec![],
    );
    b.data("debug", "note", vec![text("text", "")], vec![]);

    b.0
}

/// Every kind of node, in the palette's order.
pub fn nodes() -> &'static [NodeSpec] {
    static NODES: OnceLock<Vec<NodeSpec>> = OnceLock::new();
    NODES.get_or_init(build)
}

/// The catalogue by kind.
pub fn by_kind() -> &'static HashMap<String, NodeSpec> {
    static MAP: OnceLock<HashMap<String, NodeSpec>> = OnceLock::new();
    MAP.get_or_init(|| {
        nodes()
            .iter()
            .map(|n| (n.kind.clone(), n.clone()))
            .collect()
    })
}
