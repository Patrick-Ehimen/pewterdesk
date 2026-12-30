//! What the structure, zone and volume nodes read, a candle at a time:
//! swings, breaks of structure, supply and demand, order blocks, fair value
//! gaps, a volume profile, and the few indicators `indicators.rs` lacks.
//! Each only ever sees closed candles.

use std::collections::VecDeque;

use crate::indicators::Line;
use crate::Bar;

const EPS: f64 = 1e-12;

/// A price range: a zone's top and bottom.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct Zone {
    pub top: f64,
    pub bottom: f64,
}

impl Zone {
    pub fn new(a: f64, b: f64) -> Self {
        Self {
            top: a.max(b),
            bottom: a.min(b),
        }
    }

    pub fn mid(&self) -> f64 {
        (self.top + self.bottom) / 2.0
    }

    /// Whether the candle reaches into it.
    pub fn touched_by(&self, bar: &Bar) -> bool {
        bar.low <= self.top && bar.high >= self.bottom
    }
}

/// Longer candles built from the run's own: each given back once closed.
/// `None` builds nothing: every candle is given back as it is.
pub(crate) struct Framer {
    ms: Option<u64>,
    cur: Option<Bar>,
    prev_time: Option<u64>,
}

impl Framer {
    pub fn new(ms: Option<u64>) -> Self {
        Self {
            ms: ms.filter(|m| *m > 0),
            cur: None,
            prev_time: None,
        }
    }

    /// Takes the next candle; the longer one it closes, if it closes one.
    pub fn push(&mut self, bar: &Bar) -> Option<Bar> {
        let Some(ms) = self.ms else {
            return Some(*bar);
        };
        let start = bar.time - bar.time % ms;
        let step = self.prev_time.map(|p| bar.time.saturating_sub(p));
        self.prev_time = Some(bar.time);
        // A new longer candle began without the last one closing on time
        // (a gap in the history): what there was of it is closed now.
        let mut closed = self.cur.take_if(|c| c.time != start);
        let merged = match self.cur.take() {
            Some(c) => Bar {
                time: c.time,
                open: c.open,
                high: c.high.max(bar.high),
                low: c.low.min(bar.low),
                close: bar.close,
                volume: c.volume + bar.volume,
                funding: bar.funding,
                oi: bar.oi,
                buy: c.buy.zip(bar.buy).map(|(a, b)| a + b),
            },
            None => Bar {
                time: start,
                ..*bar
            },
        };
        if step.is_some_and(|st| st > 0 && bar.time + st >= start + ms) {
            // This candle closes it.
            closed = Some(merged);
        } else {
            self.cur = Some(merged);
        }
        closed
    }

    /// The longer candle forming now, if any.
    pub fn forming(&self) -> Option<&Bar> {
        self.cur.as_ref()
    }
}

/// Confirmed swing highs and lows: a candle with `left` candles before it
/// and `right` after it that all stay below (above) it.
pub(crate) struct Swings {
    left: usize,
    right: usize,
    window: VecDeque<Bar>,
    pub high: Option<f64>,
    pub low: Option<f64>,
    pub new_high: bool,
    pub new_low: bool,
}

impl Swings {
    pub fn new(left: usize, right: usize) -> Self {
        Self {
            left: left.max(1),
            right: right.max(1),
            window: VecDeque::new(),
            high: None,
            low: None,
            new_high: false,
            new_low: false,
        }
    }

    pub fn push(&mut self, bar: &Bar) {
        self.new_high = false;
        self.new_low = false;
        self.window.push_back(*bar);
        let size = self.left + self.right + 1;
        while self.window.len() > size {
            self.window.pop_front();
        }
        if self.window.len() < size {
            return;
        }
        let c = self.window[self.left];
        let others = self
            .window
            .iter()
            .enumerate()
            .filter(|(i, _)| *i != self.left);
        let (mut is_high, mut is_low) = (true, true);
        for (i, b) in others {
            // Earlier candles may tie it; later ones must stay under it.
            if (i < self.left && b.high > c.high) || (i > self.left && b.high >= c.high) {
                is_high = false;
            }
            if (i < self.left && b.low < c.low) || (i > self.left && b.low <= c.low) {
                is_low = false;
            }
        }
        if is_high {
            self.high = Some(c.high);
            self.new_high = true;
        }
        if is_low {
            self.low = Some(c.low);
            self.new_low = true;
        }
    }
}

/// How a break must close.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Confirm {
    Close,
    Wick,
    /// A close through, on a candle whose body is at least `disp` ATRs.
    Displacement,
}

/// A break of the last swing high or low.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct Break {
    pub dir: f64,
    pub level: f64,
    /// Against the trend before it: a change of character.
    pub against: bool,
}

/// The market's structure: which way it broke last, and each swing broken
/// once only.
pub(crate) struct Structure {
    pub trend: f64,
    broken_high: Option<f64>,
    broken_low: Option<f64>,
    pub last_level: Option<f64>,
    atr: Line,
    atr_now: Option<f64>,
}

impl Structure {
    pub fn new() -> Self {
        Self {
            trend: 0.0,
            broken_high: None,
            broken_low: None,
            last_level: None,
            atr: Line::atr(14),
            atr_now: None,
        }
    }

    /// Takes the candle and the swings standing before it; the break it
    /// makes, if it makes one.
    pub fn push(
        &mut self,
        bar: &Bar,
        high: Option<f64>,
        low: Option<f64>,
        confirm: Confirm,
        disp: f64,
    ) -> Option<Break> {
        let atr = self.atr_now;
        self.atr_now = self.atr.push(bar);
        let body = bar.close - bar.open;
        let through = |level: f64, dir: f64| match confirm {
            Confirm::Wick => {
                if dir > 0.0 {
                    bar.high > level
                } else {
                    bar.low < level
                }
            }
            Confirm::Close => (bar.close - level) * dir > 0.0,
            Confirm::Displacement => {
                (bar.close - level) * dir > 0.0
                    && body * dir > 0.0
                    && atr.is_some_and(|a| body.abs() >= disp * a)
            }
        };
        if let Some(h) = high.filter(|h| self.broken_high != Some(*h)) {
            if through(h, 1.0) {
                self.broken_high = Some(h);
                let against = self.trend < 0.0;
                self.trend = 1.0;
                self.last_level = Some(h);
                return Some(Break {
                    dir: 1.0,
                    level: h,
                    against,
                });
            }
        }
        if let Some(l) = low.filter(|l| self.broken_low != Some(*l)) {
            if through(l, -1.0) {
                self.broken_low = Some(l);
                let against = self.trend > 0.0;
                self.trend = -1.0;
                self.last_level = Some(l);
                return Some(Break {
                    dir: -1.0,
                    level: l,
                    against,
                });
            }
        }
        None
    }
}

/// Which zones to keep.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Keep {
    /// Never reached since it formed.
    Fresh,
    /// Reached at most once.
    TestedOnce,
    Any,
}

#[derive(Clone, Copy, Debug)]
struct SdZone {
    zone: Zone,
    dir: f64,
    born: u64,
    touches: u32,
    /// Whether the last candle was inside it: a touch is counted once per visit.
    inside: bool,
}

/// Supply and demand: a base of up to `base` quiet candles (bodies at most
/// half an ATR), then an impulse of at least `impulse` ATRs away from it.
/// The base is the zone: demand below an impulse up, supply above one down.
/// A zone goes once a candle closes through it, or it's older than `age`.
pub(crate) struct SupplyDemand {
    base: usize,
    impulse: f64,
    keep: Keep,
    age: u64,
    atr: Line,
    quiet: VecDeque<Bar>,
    zones: Vec<SdZone>,
    index: u64,
}

impl SupplyDemand {
    pub fn new(base: usize, impulse: f64, keep: Keep, age: u64) -> Self {
        Self {
            base: base.max(1),
            impulse,
            keep,
            age: age.max(1),
            atr: Line::atr(14),
            quiet: VecDeque::new(),
            zones: Vec::new(),
            index: 0,
        }
    }

    /// The nearest kept demand at or below `bar` and supply at or above it,
    /// and how many zones are kept: as they stand, before `bar` is taken in.
    pub fn nearest(&self, bar: &Bar) -> (Option<Zone>, Option<Zone>, usize) {
        let kept = |z: &SdZone| match self.keep {
            Keep::Fresh => z.touches == 0,
            Keep::TestedOnce => z.touches <= 1,
            Keep::Any => true,
        };
        let demand = self
            .zones
            .iter()
            .filter(|z| z.dir > 0.0 && kept(z) && z.zone.bottom <= bar.close.max(bar.low))
            .max_by(|a, b| a.zone.top.total_cmp(&b.zone.top))
            .map(|z| z.zone);
        let supply = self
            .zones
            .iter()
            .filter(|z| z.dir < 0.0 && kept(z) && z.zone.top >= bar.close.min(bar.high))
            .min_by(|a, b| a.zone.bottom.total_cmp(&b.zone.bottom))
            .map(|z| z.zone);
        (
            demand,
            supply,
            self.zones.iter().filter(|z| kept(z)).count(),
        )
    }

    /// Takes a closed candle in: touches, breaks, and a new zone.
    pub fn update(&mut self, bar: &Bar) {
        // This candle against the zones there were.
        let index = self.index;
        self.zones.retain_mut(|z| {
            let inside = z.zone.touched_by(bar);
            if inside && !z.inside {
                z.touches += 1;
            }
            z.inside = inside;
            let through = if z.dir > 0.0 {
                bar.close < z.zone.bottom
            } else {
                bar.close > z.zone.top
            };
            !through && index - z.born <= self.age
        });

        // A new zone, if this candle is an impulse off a base.
        let atr = self.atr.push(bar);
        if let Some(a) = atr.filter(|a| *a > EPS) {
            let body = bar.close - bar.open;
            if body.abs() >= self.impulse * a && !self.quiet.is_empty() {
                let dir = body.signum();
                let (lo, hi) =
                    self.quiet
                        .iter()
                        .fold((f64::INFINITY, f64::NEG_INFINITY), |(lo, hi), b| {
                            if dir > 0.0 {
                                (lo.min(b.low), hi.max(b.open.max(b.close)))
                            } else {
                                (lo.min(b.open.min(b.close)), hi.max(b.high))
                            }
                        });
                if lo.is_finite() && hi > lo {
                    self.zones.push(SdZone {
                        zone: Zone::new(lo, hi),
                        dir,
                        born: index,
                        touches: 0,
                        inside: true,
                    });
                    if self.zones.len() > 40 {
                        self.zones.remove(0);
                    }
                }
                self.quiet.clear();
            } else if body.abs() <= 0.5 * a {
                self.quiet.push_back(*bar);
                while self.quiet.len() > self.base {
                    self.quiet.pop_front();
                }
            } else {
                self.quiet.clear();
            }
        }
        self.index += 1;
    }
}

/// What ends an order block.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Mitigation {
    /// A wick through its far side.
    Wick,
    /// A close through its far side.
    Close,
    /// A close past its middle.
    Half,
}

/// Order blocks: the last opposite candle before a break of structure (3/3
/// swings), bullish below a break up, bearish above one down, until
/// mitigated.
pub(crate) struct OrderBlocks {
    swings: Swings,
    structure: Structure,
    recent: VecDeque<Bar>,
    mitigation: Mitigation,
    pub bull: Option<Zone>,
    pub bear: Option<Zone>,
}

impl OrderBlocks {
    pub fn new(mitigation: Mitigation) -> Self {
        Self {
            swings: Swings::new(3, 3),
            structure: Structure::new(),
            recent: VecDeque::new(),
            mitigation,
            bull: None,
            bear: None,
        }
    }

    pub fn push(&mut self, bar: &Bar) {
        let gone = |z: &Zone, dir: f64| match self.mitigation {
            Mitigation::Wick => {
                if dir > 0.0 {
                    bar.low < z.bottom
                } else {
                    bar.high > z.top
                }
            }
            Mitigation::Close => {
                if dir > 0.0 {
                    bar.close < z.bottom
                } else {
                    bar.close > z.top
                }
            }
            Mitigation::Half => (bar.close - z.mid()) * dir < 0.0,
        };
        if self.bull.is_some_and(|z| gone(&z, 1.0)) {
            self.bull = None;
        }
        if self.bear.is_some_and(|z| gone(&z, -1.0)) {
            self.bear = None;
        }
        let brk = self
            .structure
            .push(bar, self.swings.high, self.swings.low, Confirm::Close, 0.0);
        if let Some(b) = brk {
            // The last candle the other way before the move that broke it.
            let opposite = self
                .recent
                .iter()
                .rev()
                .take(20)
                .find(|c| (c.close - c.open) * b.dir < 0.0);
            if let Some(c) = opposite {
                let z = Zone::new(c.high, c.low);
                if b.dir > 0.0 {
                    self.bull = Some(z);
                } else {
                    self.bear = Some(z);
                }
            }
        }
        self.swings.push(bar);
        self.recent.push_back(*bar);
        while self.recent.len() > 30 {
            self.recent.pop_front();
        }
    }
}

#[derive(Clone, Copy, Debug)]
struct Gap {
    zone: Zone,
    entered: bool,
}

/// Fair value gaps: candle 1's wick and candle 3's leave a gap (at least
/// `min` ATRs) that candle 2 ran through. One goes once price fills it.
pub(crate) struct Gaps {
    min: f64,
    atr: Line,
    atr_now: Option<f64>,
    last: VecDeque<Bar>,
    bull: Vec<Gap>,
    bear: Vec<Gap>,
}

/// Which gaps to keep.
pub(crate) type GapKeep = Keep;

impl Gaps {
    pub fn new(min: f64) -> Self {
        Self {
            min: min.max(0.0),
            atr: Line::atr(14),
            atr_now: None,
            last: VecDeque::new(),
            bull: Vec::new(),
            bear: Vec::new(),
        }
    }

    /// The newest gap on `dir`'s side kept by `keep` (`Fresh`: never
    /// entered; `TestedOnce`: entered, not filled; `Any`: not filled), and
    /// whether it's fresh: as they stand, before the next candle.
    pub fn find(&self, dir: f64, keep: GapKeep) -> Option<(Zone, bool)> {
        let list = if dir > 0.0 { &self.bull } else { &self.bear };
        list.iter()
            .rev()
            .find(|g| match keep {
                Keep::Fresh => !g.entered,
                Keep::TestedOnce => g.entered,
                Keep::Any => true,
            })
            .map(|g| (g.zone, !g.entered))
    }

    /// Takes a closed candle in: fills, and a new gap.
    pub fn update(&mut self, bar: &Bar) {
        // Fills.
        self.bull.retain_mut(|g| {
            if bar.low <= g.zone.top {
                g.entered = true;
            }
            bar.low > g.zone.bottom
        });
        self.bear.retain_mut(|g| {
            if bar.high >= g.zone.bottom {
                g.entered = true;
            }
            bar.high < g.zone.top
        });

        // A new gap, from the last three candles.
        self.last.push_back(*bar);
        while self.last.len() > 3 {
            self.last.pop_front();
        }
        let min = self.min * self.atr_now.unwrap_or(0.0);
        if self.last.len() == 3 {
            let (a, c) = (self.last[0], self.last[2]);
            if c.low > a.high && c.low - a.high >= min.max(EPS) {
                self.bull.push(Gap {
                    zone: Zone::new(c.low, a.high),
                    entered: false,
                });
            } else if c.high < a.low && a.low - c.high >= min.max(EPS) {
                self.bear.push(Gap {
                    zone: Zone::new(a.low, c.high),
                    entered: false,
                });
            }
            for list in [&mut self.bull, &mut self.bear] {
                if list.len() > 30 {
                    list.remove(0);
                }
            }
        }
        self.atr_now = self.atr.push(bar);
    }
}

/// Volume by price over some candles: the point of control and the value
/// area holding `share` of the volume, over 24 rows.
pub(crate) fn volume_profile(bars: &[Bar], share: f64) -> Option<(f64, f64, f64)> {
    const ROWS: usize = 24;
    let lo = bars.iter().map(|b| b.low).fold(f64::INFINITY, f64::min);
    let hi = bars
        .iter()
        .map(|b| b.high)
        .fold(f64::NEG_INFINITY, f64::max);
    if !(lo.is_finite() && hi > lo) {
        return None;
    }
    let step = (hi - lo) / ROWS as f64;
    let mut rows = [0.0f64; ROWS];
    for b in bars {
        let v = if b.volume > 0.0 { b.volume } else { 1.0 };
        let first = (((b.low - lo) / step) as usize).min(ROWS - 1);
        let last = (((b.high - lo) / step) as usize).min(ROWS - 1);
        let each = v / (last - first + 1) as f64;
        for r in rows.iter_mut().take(last + 1).skip(first) {
            *r += each;
        }
    }
    let total: f64 = rows.iter().sum();
    let poc = rows
        .iter()
        .enumerate()
        .max_by(|a, b| a.1.total_cmp(b.1))
        .map_or(0, |(i, _)| i);
    let (mut a, mut b, mut held) = (poc, poc, rows[poc]);
    while held < total * share.clamp(0.0, 1.0) && (a > 0 || b < ROWS - 1) {
        let below = if a > 0 { rows[a - 1] } else { -1.0 };
        let above = if b < ROWS - 1 { rows[b + 1] } else { -1.0 };
        if above >= below {
            b += 1;
            held += above;
        } else {
            a -= 1;
            held += below;
        }
    }
    let mid = |i: usize| lo + step * (i as f64 + 0.5);
    Some((mid(poc), lo + step * (b + 1) as f64, lo + step * a as f64))
}

/// A simple average and standard deviation over a window.
pub(crate) struct Stats {
    period: usize,
    window: VecDeque<f64>,
}

impl Stats {
    pub fn new(period: usize) -> Self {
        Self {
            period: period.max(1),
            window: VecDeque::new(),
        }
    }

    pub fn push(&mut self, v: f64) -> Option<(f64, f64)> {
        self.window.push_back(v);
        while self.window.len() > self.period {
            self.window.pop_front();
        }
        if self.window.len() < self.period {
            return None;
        }
        let n = self.period as f64;
        let mean = self.window.iter().sum::<f64>() / n;
        let var = self.window.iter().map(|x| (x - mean).powi(2)).sum::<f64>() / n;
        Some((mean, var.sqrt()))
    }
}

/// Wilder's ADX with its two directional lines.
pub(crate) struct Adx {
    period: f64,
    prev: Option<Bar>,
    seen: usize,
    tr: f64,
    plus: f64,
    minus: f64,
    adx: Option<f64>,
    dx_sum: f64,
    dx_seen: usize,
}

impl Adx {
    pub fn new(period: usize) -> Self {
        Self {
            period: period.max(1) as f64,
            prev: None,
            seen: 0,
            tr: 0.0,
            plus: 0.0,
            minus: 0.0,
            adx: None,
            dx_sum: 0.0,
            dx_seen: 0,
        }
    }

    /// ADX, +DI, −DI.
    pub fn push(&mut self, bar: &Bar) -> Option<(f64, f64, f64)> {
        let p = self.prev.replace(*bar)?;
        let up = bar.high - p.high;
        let down = p.low - bar.low;
        let pdm = if up > down && up > 0.0 { up } else { 0.0 };
        let mdm = if down > up && down > 0.0 { down } else { 0.0 };
        let tr = (bar.high - bar.low)
            .max((bar.high - p.close).abs())
            .max((bar.low - p.close).abs());
        let n = self.period;
        self.seen += 1;
        if (self.seen as f64) <= n {
            self.tr += tr;
            self.plus += pdm;
            self.minus += mdm;
            if (self.seen as f64) < n {
                return None;
            }
        } else {
            self.tr = self.tr - self.tr / n + tr;
            self.plus = self.plus - self.plus / n + pdm;
            self.minus = self.minus - self.minus / n + mdm;
        }
        if self.tr <= EPS {
            return None;
        }
        let pdi = 100.0 * self.plus / self.tr;
        let mdi = 100.0 * self.minus / self.tr;
        let dx = if pdi + mdi > EPS {
            100.0 * (pdi - mdi).abs() / (pdi + mdi)
        } else {
            0.0
        };
        self.adx = match self.adx {
            Some(a) => Some((a * (n - 1.0) + dx) / n),
            None => {
                self.dx_sum += dx;
                self.dx_seen += 1;
                (self.dx_seen as f64 >= n).then(|| self.dx_sum / n)
            }
        };
        self.adx.map(|a| (a, pdi, mdi))
    }
}

/// Supertrend: an ATR band that flips sides when the close crosses it.
pub(crate) struct Supertrend {
    atr: Line,
    mult: f64,
    upper: Option<f64>,
    lower: Option<f64>,
    prev_close: Option<f64>,
    pub dir: f64,
}

impl Supertrend {
    pub fn new(period: usize, mult: f64) -> Self {
        Self {
            atr: Line::atr(period),
            mult,
            upper: None,
            lower: None,
            prev_close: None,
            dir: 1.0,
        }
    }

    /// The line, and which side of it price is (+1 above).
    pub fn push(&mut self, bar: &Bar) -> Option<(f64, f64)> {
        let atr = self.atr.push(bar);
        let prev_close = self.prev_close.replace(bar.close);
        let a = atr?;
        let hl2 = (bar.high + bar.low) / 2.0;
        let (bu, bl) = (hl2 + self.mult * a, hl2 - self.mult * a);
        let upper = match (self.upper, prev_close) {
            (Some(u), Some(pc)) if bu > u && pc <= u => u,
            _ => bu,
        };
        let lower = match (self.lower, prev_close) {
            (Some(l), Some(pc)) if bl < l && pc >= l => l,
            _ => bl,
        };
        if self.dir > 0.0 && bar.close < lower {
            self.dir = -1.0;
        } else if self.dir < 0.0 && bar.close > upper {
            self.dir = 1.0;
        }
        self.upper = Some(upper);
        self.lower = Some(lower);
        Some((if self.dir > 0.0 { lower } else { upper }, self.dir))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn bar(t: u64, o: f64, h: f64, l: f64, c: f64) -> Bar {
        Bar::ohlc(t * 3_600_000, o, h, l, c)
    }

    #[test]
    fn a_swing_high_needs_lower_candles_both_sides() {
        let mut s = Swings::new(2, 2);
        let highs = [10.0, 11.0, 14.0, 12.0, 11.0, 13.0];
        for (i, h) in highs.iter().enumerate() {
            s.push(&bar(i as u64, h - 1.0, *h, h - 2.0, h - 0.5));
        }
        // 14 has two lower highs either side once the fifth candle closes.
        assert_eq!(s.high, Some(14.0));
    }

    #[test]
    fn a_break_counts_once_and_a_reversal_is_against_the_trend() {
        let mut st = Structure::new();
        let b = bar(0, 100.0, 106.0, 99.0, 105.0);
        let up = st
            .push(&b, Some(104.0), Some(95.0), Confirm::Close, 0.0)
            .unwrap();
        assert_eq!((up.dir, up.level, up.against), (1.0, 104.0, false));
        // The same swing again: no second break.
        assert!(st
            .push(&b, Some(104.0), Some(95.0), Confirm::Close, 0.0)
            .is_none());
        let down = st
            .push(
                &bar(1, 96.0, 97.0, 90.0, 94.0),
                Some(104.0),
                Some(95.0),
                Confirm::Close,
                0.0,
            )
            .unwrap();
        assert!(down.against);
        assert_eq!(st.trend, -1.0);
    }

    #[test]
    fn a_wick_through_isnt_a_close_through() {
        let mut st = Structure::new();
        let b = bar(0, 100.0, 106.0, 99.0, 103.0);
        assert!(st
            .push(&b, Some(104.0), None, Confirm::Close, 0.0)
            .is_none());
        assert!(st.push(&b, Some(104.0), None, Confirm::Wick, 0.0).is_some());
    }

    #[test]
    fn a_fair_value_gap_is_found_then_filled() {
        let mut g = Gaps::new(0.0);
        let bars = [
            bar(0, 100.0, 101.0, 99.0, 100.5),
            bar(1, 100.5, 106.0, 100.4, 105.5),
            bar(2, 105.5, 107.0, 103.0, 106.0),
        ];
        for b in &bars {
            g.update(b);
        }
        // Candle 1's high 101, candle 3's low 103.
        let (zone, fresh) = g.find(1.0, Keep::Any).unwrap();
        assert_eq!((zone.bottom, zone.top, fresh), (101.0, 103.0, true));
        // Entered, not filled.
        g.update(&bar(3, 105.0, 105.5, 102.0, 104.0));
        assert_eq!(g.find(1.0, Keep::Any).map(|z| z.1), Some(false));
        assert!(g.find(1.0, Keep::Fresh).is_none());
        // Filled through its bottom: gone.
        g.update(&bar(4, 104.0, 104.5, 100.0, 100.5));
        assert!(g.find(1.0, Keep::Any).is_none());
    }

    #[test]
    fn the_point_of_control_sits_where_the_volume_traded() {
        let mut bars = Vec::new();
        for i in 0..20 {
            let mut b = bar(i, 100.0, 101.0, 99.0, 100.0);
            b.volume = 10.0;
            bars.push(b);
        }
        let mut wide = bar(20, 90.0, 110.0, 90.0, 100.0);
        wide.volume = 1.0;
        bars.push(wide);
        let (poc, vah, val) = volume_profile(&bars, 0.7).unwrap();
        assert!((98.0..=102.0).contains(&poc), "{poc}");
        assert!(val <= poc && poc <= vah);
    }

    #[test]
    fn longer_candles_close_on_their_last_short_one() {
        let mut f = Framer::new(Some(4 * 3_600_000));
        let mut closed = Vec::new();
        for i in 0..8 {
            if let Some(b) = f.push(&bar(i, 1.0, 2.0 + i as f64, 0.5, 1.5)) {
                closed.push(b);
            }
        }
        assert_eq!(closed.len(), 2);
        assert_eq!(closed[0].high, 5.0);
        assert_eq!(closed[1].time, 4 * 3_600_000);
    }
}
