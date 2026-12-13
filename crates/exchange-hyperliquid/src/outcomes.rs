//! HIP-4 outcome markets, read as odds: what the market prices a macro or
//! price event at. Read-only and keyless (`outcomeMeta` and `allMids` on the
//! info API); nothing here trades an outcome.
//!
//! Each outcome side trades as the coin `#<outcome * 10 + side>`, side 0 being
//! "Yes", priced 0 to 1, so the Yes side's mid is the market's probability.
//! Only the kinds a trader of perps reads are kept - a price above a level, a
//! price touching one, a price in a range and a central bank's rate decision.
//! Sports and anything this module doesn't recognise are dropped, and the
//! venue's text reaches the page only as bounded labels.

use std::collections::HashMap;

use serde::{Deserialize, Serialize};
use serde_json::Value;

/// The longest subject or label passed on, in characters.
const MAX_TEXT: usize = 40;

/// What an outcome asks.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum OddsKind {
    /// Settles above `low` at `time`.
    Above,
    /// Trades at `low` at any point before `time`.
    Touch,
    /// Settles between `low` and `high` at `time` (either end may be open).
    Range,
    /// A central bank's decision on `time`: `rate` says which.
    Rate,
}

/// Which way a rate decision goes.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum RateMove {
    Hold,
    Hike,
    Cut,
}

/// One outcome and the probability the market gives it.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EventOdds {
    /// The venue's outcome number.
    pub id: u32,
    /// Outcomes that answer one question together (a range's buckets, a
    /// decision's moves) share it; a lone outcome has none.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub question: Option<u32>,
    pub kind: OddsKind,
    /// What it's about: a perp's name ("BTC", "xyz:CL"), an instrument, or
    /// the central bank.
    pub subject: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub low: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub high: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rate: Option<RateMove>,
    /// The venue's name for a decision ("January 2027").
    #[serde(skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    /// When it settles, in milliseconds since the Unix epoch.
    pub time: u64,
    /// The Yes side's mid, 0 to 1; none while nothing is quoted.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub yes: Option<f64>,
}

#[derive(Deserialize)]
pub(crate) struct OutcomeMeta {
    #[serde(default)]
    outcomes: Vec<Outcome>,
    #[serde(default)]
    questions: Vec<Question>,
}

#[derive(Deserialize)]
struct Outcome {
    outcome: u32,
    #[serde(default)]
    name: String,
    #[serde(default)]
    description: String,
}

#[derive(Deserialize)]
struct Question {
    question: u32,
    #[serde(default)]
    name: String,
    #[serde(default)]
    description: String,
    #[serde(default, rename = "namedOutcomes")]
    named_outcomes: Vec<u32>,
}

/// The coin an outcome's Yes side trades as.
pub(crate) fn yes_coin(outcome: u32) -> String {
    format!("#{}", u64::from(outcome) * 10)
}

/// `key:value|key:value`, as the venue writes descriptions. A value may hold
/// a colon (`perp:xyz:CL`), so only the first one splits.
fn fields(description: &str) -> HashMap<&str, &str> {
    description
        .split('|')
        .filter_map(|part| part.split_once(':'))
        .map(|(k, v)| (k.trim(), v.trim()))
        .collect()
}

/// Bounded plain text: printable characters only, at most [`MAX_TEXT`].
fn plain(text: &str) -> Option<String> {
    let clean: String = text
        .chars()
        .filter(|c| !c.is_control())
        .take(MAX_TEXT)
        .collect();
    let clean = clean.trim();
    (!clean.is_empty()).then(|| clean.to_owned())
}

fn number(text: Option<&&str>) -> Option<f64> {
    text.and_then(|t| t.parse::<f64>().ok())
        .filter(|n| n.is_finite())
}

/// `20270101-0000` (UTC) as milliseconds since the Unix epoch.
fn time(text: Option<&&str>) -> Option<u64> {
    let text = text?;
    let (date, clock) = text.split_once('-').unwrap_or((text, "0000"));
    if date.len() != 8 || clock.len() != 4 {
        return None;
    }
    let part = |s: &str| s.parse::<i64>().ok();
    let (y, m, d) = (part(&date[..4])?, part(&date[4..6])?, part(&date[6..])?);
    let (h, min) = (part(&clock[..2])?, part(&clock[2..])?);
    if !(1..=12).contains(&m) || !(1..=31).contains(&d) || h > 23 || min > 59 {
        return None;
    }
    // Days from the civil date (Howard Hinnant's algorithm).
    let y = if m <= 2 { y - 1 } else { y };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let mp = (m + 9) % 12;
    let doy = (153 * mp + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    let days = era * 146_097 + doe - 719_468;
    let ms = ((days * 24 + h) * 60 + min) * 60_000;
    u64::try_from(ms).ok()
}

/// The perp a price outcome reads (`perp:`), or the instrument's short name.
fn subject(f: &HashMap<&str, &str>) -> Option<String> {
    f.get("perp")
        .or_else(|| f.get("underlying"))
        .or_else(|| f.get("shortName"))
        .and_then(|s| plain(s))
}

fn lone(
    id: u32,
    kind: OddsKind,
    f: &HashMap<&str, &str>,
    level: &str,
    when: &str,
) -> Option<EventOdds> {
    Some(EventOdds {
        id,
        question: None,
        kind,
        subject: subject(f)?,
        low: Some(number(f.get(level))?),
        high: None,
        rate: None,
        label: None,
        time: time(f.get(when))?,
        yes: None,
    })
}

/// Every outcome this module recognises, without prices yet.
pub(crate) fn parse(meta: &OutcomeMeta) -> Vec<EventOdds> {
    let by_id: HashMap<u32, &Outcome> = meta.outcomes.iter().map(|o| (o.outcome, o)).collect();
    let mut odds = Vec::new();

    for o in &meta.outcomes {
        let f = fields(&o.description);
        let found = match o.name.as_str() {
            "template:binaryPrice" | "template:binaryPriceExternal" => {
                lone(o.outcome, OddsKind::Above, &f, "threshold", "time")
            }
            "template:priceTouch" => lone(o.outcome, OddsKind::Touch, &f, "target", "time"),
            "Recurring" if f.get("class") == Some(&"priceBinary") => {
                lone(o.outcome, OddsKind::Above, &f, "targetPrice", "expiry")
            }
            _ => None,
        };
        odds.extend(found);
    }

    for q in &meta.questions {
        let f = fields(&q.description);
        match q.name.as_str() {
            "Recurring" if f.get("class") == Some(&"priceBucket") => {
                let (Some(subject), Some(at)) = (subject(&f), time(f.get("expiry"))) else {
                    continue;
                };
                let edges: Vec<f64> = f
                    .get("priceThresholds")
                    .map(|t| t.split(',').filter_map(|n| n.trim().parse().ok()).collect())
                    .unwrap_or_default();
                for id in &q.named_outcomes {
                    let Some(o) = by_id.get(id) else { continue };
                    let index = fields(&o.description)
                        .get("index")
                        .and_then(|i| i.parse::<usize>().ok());
                    // Bucket i lies between edge i-1 and edge i; the first and
                    // last are open below and above.
                    let Some(i) = index.filter(|&i| i <= edges.len()) else {
                        continue;
                    };
                    odds.push(EventOdds {
                        id: *id,
                        question: Some(q.question),
                        kind: OddsKind::Range,
                        subject: subject.clone(),
                        low: i.checked_sub(1).map(|j| edges[j]),
                        high: edges.get(i).copied(),
                        rate: None,
                        label: None,
                        time: at,
                        yes: None,
                    });
                }
            }
            "template:policyRateDecision" => {
                let at = time(f.get("scheduledDecision"));
                let Some(at) = at else { continue };
                let Some(subject) = f.get("institution").and_then(|s| plain(s)) else {
                    continue;
                };
                let label = f.get("decisionLabel").and_then(|s| plain(s));
                for id in &q.named_outcomes {
                    let Some(o) = by_id.get(id) else { continue };
                    let rate = match o.name.as_str() {
                        "template:policyRateNoChange" => RateMove::Hold,
                        "template:policyRateIncrease" => RateMove::Hike,
                        "template:policyRateDecrease" => RateMove::Cut,
                        _ => continue,
                    };
                    odds.push(EventOdds {
                        id: *id,
                        question: Some(q.question),
                        kind: OddsKind::Rate,
                        subject: subject.clone(),
                        low: None,
                        high: None,
                        rate: Some(rate),
                        label: label.clone(),
                        time: at,
                        yes: None,
                    });
                }
            }
            _ => {}
        }
    }
    odds
}

/// Fills each outcome's Yes probability from `allMids`.
pub(crate) fn price(odds: &mut [EventOdds], mids: &HashMap<String, Value>) {
    for o in odds {
        o.yes = mids
            .get(&yes_coin(o.id))
            .and_then(|v| v.as_str())
            .and_then(|s| s.parse::<f64>().ok())
            .filter(|p| (0.0..=1.0).contains(p));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn meta(value: Value) -> OutcomeMeta {
        serde_json::from_value(value).unwrap()
    }

    #[test]
    fn reads_the_settlement_time_as_utc() {
        assert_eq!(time(Some(&"19700101-0000")), Some(0));
        assert_eq!(time(Some(&"20270101-0000")), Some(1_798_761_600_000));
        assert_eq!(time(Some(&"20261218-0800")), Some(1_797_580_800_000));
        assert_eq!(time(Some(&"2026-12-18")), None);
        assert_eq!(time(Some(&"20261318-0800")), None);
    }

    #[test]
    fn keeps_price_and_rate_outcomes_and_drops_sports() {
        let m = meta(json!({
            "outcomes": [
                { "outcome": 1, "name": "template:binaryPrice",
                  "description": "perp:xyz:CL|priceDescription:x|seconds:90|threshold:75.5|time:20261218-0800" },
                { "outcome": 2, "name": "template:priceTouch",
                  "description": "perp:HYPE|seconds:3|target:80|time:20270101-0000" },
                { "outcome": 3, "name": "Recurring",
                  "description": "class:priceBinary|underlying:BTC|expiry:20261214-0600|targetPrice:48421|period:1d" },
                { "outcome": 4, "name": "template:sportsContestWinner", "description": "team:x" },
                { "outcome": 10, "name": "Recurring Named Outcome", "description": "index:0" },
                { "outcome": 11, "name": "Recurring Named Outcome", "description": "index:1" },
                { "outcome": 12, "name": "Recurring Named Outcome", "description": "index:2" },
                { "outcome": 20, "name": "template:policyRateNoChange", "description": "" },
                { "outcome": 21, "name": "template:policyRateDecrease", "description": "" }
            ],
            "questions": [
                { "question": 7, "name": "Recurring", "namedOutcomes": [10, 11, 12],
                  "description": "class:priceBucket|underlying:BTC|expiry:20261214-0600|priceThresholds:47452,49389" },
                { "question": 8, "name": "template:policyRateDecision", "namedOutcomes": [20, 21],
                  "description": "decisionLabel:January 2027|institution:Federal Open Market Committee |scheduledDecision:20270127-1900" },
                { "question": 9, "name": "template:sportsTournamentWinner", "namedOutcomes": [4],
                  "description": "competition:x" }
            ]
        }));
        let odds = parse(&m);
        let ids: Vec<u32> = odds.iter().map(|o| o.id).collect();
        assert_eq!(ids, vec![1, 2, 3, 10, 11, 12, 20, 21]);

        assert_eq!(odds[0].kind, OddsKind::Above);
        assert_eq!(odds[0].subject, "xyz:CL");
        assert_eq!(odds[0].low, Some(75.5));
        assert_eq!(odds[1].kind, OddsKind::Touch);
        assert_eq!(odds[2].subject, "BTC");

        assert_eq!((odds[3].low, odds[3].high), (None, Some(47452.0)));
        assert_eq!((odds[4].low, odds[4].high), (Some(47452.0), Some(49389.0)));
        assert_eq!((odds[5].low, odds[5].high), (Some(49389.0), None));
        assert_eq!(odds[5].question, Some(7));

        assert_eq!(odds[6].rate, Some(RateMove::Hold));
        assert_eq!(odds[6].subject, "Federal Open Market Committee");
        assert_eq!(odds[6].label.as_deref(), Some("January 2027"));
        assert_eq!(odds[7].rate, Some(RateMove::Cut));
    }

    #[test]
    fn prices_the_yes_side_and_bounds_it() {
        let mut odds = parse(&meta(json!({
            "outcomes": [
                { "outcome": 6606, "name": "template:priceTouch",
                  "description": "perp:BTC|target:55000|time:20270101-0000" },
                { "outcome": 6607, "name": "template:priceTouch",
                  "description": "perp:BTC|target:60000|time:20270101-0000" }
            ]
        })));
        let mids: HashMap<String, Value> = serde_json::from_value(json!({
            "#66060": "0.21", "#66061": "0.79", "#66070": "4"
        }))
        .unwrap();
        price(&mut odds, &mids);
        assert_eq!(odds[0].yes, Some(0.21));
        assert_eq!(odds[1].yes, None);
    }

    #[test]
    fn bounds_the_venues_text() {
        let long = "x".repeat(200);
        let m = meta(json!({
            "outcomes": [{ "outcome": 1, "name": "template:binaryPrice",
                "description": format!("perp:{long}|threshold:1|time:20270101-0000") }]
        }));
        assert_eq!(parse(&m)[0].subject.len(), MAX_TEXT);
    }
}
