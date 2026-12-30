//! A past day's largest trades in one market, for the charts' Big trades:
//! read from the daily trade files Binance (`data.binance.vision`) and Bybit
//! (`public.bybit.com`) publish. Data sources, not the venues' trading APIs:
//! no key, nothing signed, one read-only GET to a file whose address is built
//! here from a checked market and date, no redirects followed, a size cap.
//!
//! A busy market's file runs to a hundred megabytes, so it's read as it
//! arrives and never kept: only the day's `KEPT` largest orders leave here
//! and, for a replay (`flow`), what was bought and sold each minute at each price.
//! The page says how much it will take (`max_bytes`), and is told the size
//! instead when a file is over that.

use std::cmp::Ordering;
use std::collections::{BTreeMap, BinaryHeap};
use std::io::Write;
use std::time::Duration;

use flate2::write::{DeflateDecoder, MultiGzDecoder};
use pewterdesk_core::{VenueError, VenueId};
use serde::Serialize;
use tauri::State;

const BINANCE: &str = "https://data.binance.vision/data/futures/um/daily/aggTrades/";
const BYBIT: &str = "https://public.bybit.com/trading/";
/// Between two pieces of a file, not the whole of it.
const READ_TIMEOUT: Duration = Duration::from_secs(30);
/// No file is read past this, whatever the page allows.
const MAX_BYTES: u64 = 400 * 1024 * 1024;
/// Nor unpacked past this.
const MAX_UNPACKED: u64 = 6 * 1024 * 1024 * 1024;
/// A line of either file is some 150 characters.
const MAX_LINE: usize = 1024;
/// The largest orders of a day kept.
const KEPT: usize = 1000;
const FIRST_YEAR: u32 = 2020;
/// Bybit's host refuses a request without one; it says no more than it must.
const USER_AGENT: &str = "trade-archive/1.0";
/// Files read at once, whichever windows ask.
const AT_ONCE: usize = 2;

const UNREADABLE: &str = "the day's trades couldn't be read";

fn unreadable() -> VenueError {
    VenueError::Network(UNREADABLE.into())
}

/// A market order: its trades at one moment on one side, added together.
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub struct DayOrder {
    /// Milliseconds since the epoch.
    time: u64,
    buy: bool,
    /// The average price.
    price: f64,
    size: f64,
}

impl DayOrder {
    fn value(&self) -> f64 {
        self.price * self.size
    }
}

/// Ordered so a heap gives up its smallest first.
struct Ranked(DayOrder);
impl PartialEq for Ranked {
    fn eq(&self, other: &Self) -> bool {
        self.cmp(other) == Ordering::Equal
    }
}
impl Eq for Ranked {}
impl PartialOrd for Ranked {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}
impl Ord for Ranked {
    fn cmp(&self, other: &Self) -> Ordering {
        other.0.value().total_cmp(&self.0.value())
    }
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TradeDay {
    /// The venue has put this day's file up; it does the morning after (UTC).
    published: bool,
    /// The file's size to download.
    bytes: u64,
    /// It was over what the page allowed, and wasn't read.
    too_large: bool,
    orders: Vec<DayOrder>,
    /// What traded each minute, if it was asked for; oldest first.
    minutes: Vec<DayMinute>,
}

/// A minute's trades by price, each price to a step of `PRICE_STEP`.
#[derive(Debug, Default, PartialEq, Serialize)]
pub struct DayMinute {
    /// Milliseconds since the epoch.
    start: u64,
    prices: Vec<f64>,
    buys: Vec<f64>,
    sells: Vec<f64>,
}

/// How fine a day's prices are kept, as a share of the price: finer than a
/// footprint's rows, coarse enough that a day fits in the page.
const PRICE_STEP: f64 = 0.00005;
/// The most rows of a day kept: past it the day is refused, not cut short.
const MAX_ROWS: usize = 600_000;

/// The day's trades added up by minute and price.
#[derive(Default)]
struct Tally {
    /// Set by the day's first trade: 1, 2 or 5 times a power of ten.
    step: f64,
    rows: BTreeMap<(u64, i64), [f64; 2]>,
}

impl Tally {
    fn add(&mut self, time: u64, buy: bool, price: f64, size: f64) {
        if self.step == 0.0 {
            let raw = price * PRICE_STEP;
            let power = 10f64.powf(raw.log10().floor());
            let times = [5.0, 2.0, 1.0].into_iter().find(|m| m * power <= raw);
            self.step = times.unwrap_or(1.0) * power;
        }
        let row = (price / self.step).round() as i64;
        let minute = time - time % 60_000;
        self.rows.entry((minute, row)).or_default()[usize::from(buy)] += size;
    }

    fn minutes(self) -> Vec<DayMinute> {
        // Steps like 0.00002 leave a tail in binary: rounded off to the step's own places.
        let places = 10f64.powi((-self.step.log10().floor()).max(0.0) as i32 + 1);
        let mut out: Vec<DayMinute> = Vec::new();
        for ((start, row), [sell, buy]) in self.rows {
            if out.last().is_none_or(|m| m.start != start) {
                out.push(DayMinute {
                    start,
                    ..Default::default()
                });
            }
            if let Some(m) = out.last_mut() {
                m.prices
                    .push((row as f64 * self.step * places).round() / places);
                m.buys.push(buy);
                m.sells.push(sell);
            }
        }
        out
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
enum Source {
    Binance,
    Bybit,
}

/// One line of a source's file as (time in ms, buyer was the taker, price,
/// size); none for its header or a line that isn't a trade.
fn trade(source: Source, line: &str) -> Option<(u64, bool, f64, f64)> {
    let mut f = line.trim_end().split(',');
    let (time, buy, price, size) = match source {
        // agg_trade_id,price,quantity,first,last,transact_time,is_buyer_maker
        Source::Binance => {
            let price = f.nth(1)?;
            let size = f.next()?;
            let time: u64 = f.nth(2)?.parse().ok()?;
            let maker = f.next()?;
            let buy = match maker.to_ascii_lowercase().as_str() {
                "true" => false,
                "false" => true,
                _ => return None,
            };
            (time, buy, price, size)
        }
        // timestamp (seconds),symbol,side,size,price,...
        Source::Bybit => {
            let seconds: f64 = f.next()?.parse().ok()?;
            let buy = match f.nth(1)? {
                "Buy" => true,
                "Sell" => false,
                _ => return None,
            };
            let size = f.next()?;
            if !(seconds.is_finite() && seconds > 0.0) {
                return None;
            }
            ((seconds * 1000.0) as u64, buy, f.next()?, size)
        }
    };
    let price: f64 = price.parse().ok()?;
    let size: f64 = size.parse().ok()?;
    (price.is_finite() && size.is_finite() && price > 0.0 && size > 0.0)
        .then_some((time, buy, price, size))
}

/// Takes a file's text as it's unpacked and keeps its largest orders.
struct Largest {
    source: Source,
    line: Vec<u8>,
    unpacked: u64,
    trades: u64,
    /// The order being added up on each side: sells, then buys.
    open: [Option<DayOrder>; 2],
    kept: BinaryHeap<Ranked>,
    /// Kept only when it's asked for.
    tally: Option<Tally>,
}

impl Largest {
    fn new(source: Source, flow: bool) -> Self {
        Self {
            source,
            tally: flow.then(Tally::default),
            line: Vec::with_capacity(256),
            unpacked: 0,
            trades: 0,
            open: [None, None],
            kept: BinaryHeap::with_capacity(KEPT + 1),
        }
    }

    fn keep(&mut self, order: DayOrder) {
        if self.kept.len() < KEPT {
            self.kept.push(Ranked(order));
        } else if self
            .kept
            .peek()
            .is_some_and(|s| order.value() > s.0.value())
        {
            self.kept.pop();
            self.kept.push(Ranked(order));
        }
    }

    fn end_line(&mut self) {
        let line = std::mem::take(&mut self.line);
        if let Some((time, buy, price, size)) = std::str::from_utf8(&line)
            .ok()
            .and_then(|l| trade(self.source, l))
        {
            self.trades += 1;
            if let Some(tally) = &mut self.tally {
                tally.add(time, buy, price, size);
            }
            match &mut self.open[usize::from(buy)] {
                Some(o) if o.time == time => {
                    let whole = o.size + size;
                    o.price = (o.price * o.size + price * size) / whole;
                    o.size = whole;
                }
                open => {
                    let done = open.replace(DayOrder {
                        time,
                        buy,
                        price,
                        size,
                    });
                    if let Some(done) = done {
                        self.keep(done);
                    }
                }
            }
        }
        self.line = line;
        self.line.clear();
    }

    /// The orders, oldest first; none if the file held no trade at all.
    fn finish(mut self) -> Option<(Vec<DayOrder>, Vec<DayMinute>)> {
        self.end_line();
        for order in std::mem::take(&mut self.open).into_iter().flatten() {
            self.keep(order);
        }
        let mut orders: Vec<_> = self.kept.into_iter().map(|r| r.0).collect();
        orders.sort_by_key(|o| o.time);
        let minutes = self.tally.map(Tally::minutes).unwrap_or_default();
        (self.trades > 0).then_some((orders, minutes))
    }
}

impl Write for Largest {
    fn write(&mut self, buf: &[u8]) -> std::io::Result<usize> {
        self.unpacked += buf.len() as u64;
        if self.unpacked > MAX_UNPACKED {
            return Err(std::io::Error::other("too large"));
        }
        if self.tally.as_ref().is_some_and(|t| t.rows.len() > MAX_ROWS) {
            return Err(std::io::Error::other("too many prices"));
        }
        for part in buf.split_inclusive(|b| *b == b'\n') {
            if self.line.len() + part.len() > MAX_LINE {
                return Err(std::io::Error::other("not a trade file"));
            }
            self.line.extend_from_slice(part);
            if part.ends_with(b"\n") {
                self.end_line();
            }
        }
        Ok(buf.len())
    }
    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}

/// Unpacks a file a piece at a time: Bybit's gzip, or the one file inside
/// Binance's zip, whose own header comes first.
enum Unpack {
    Gzip(MultiGzDecoder<Largest>),
    ZipHeader(Vec<u8>, Largest),
    Zip(DeflateDecoder<Largest>),
    /// The zip's file has ended; what follows is its index.
    ZipDone(Largest),
}

/// The bytes a zip's first local header takes, once enough of it is in; an
/// error if it isn't one, or the file in it isn't deflated.
fn zip_header(bytes: &[u8]) -> Result<Option<usize>, VenueError> {
    if bytes.len() < 30 {
        return Ok(None);
    }
    let u16_at = |i: usize| usize::from(u16::from_le_bytes([bytes[i], bytes[i + 1]]));
    if &bytes[..4] != b"PK\x03\x04" || u16_at(8) != 8 {
        return Err(unreadable());
    }
    let whole = 30 + u16_at(26) + u16_at(28);
    Ok((bytes.len() >= whole).then_some(whole))
}

impl Unpack {
    fn new(source: Source, flow: bool) -> Self {
        let into = Largest::new(source, flow);
        match source {
            Source::Binance => Self::ZipHeader(Vec::new(), into),
            Source::Bybit => Self::Gzip(MultiGzDecoder::new(into)),
        }
    }

    fn push(self, chunk: &[u8]) -> Result<Self, VenueError> {
        match self {
            Self::Gzip(mut d) => {
                d.write_all(chunk).map_err(|_| unreadable())?;
                Ok(Self::Gzip(d))
            }
            Self::ZipHeader(mut head, into) => {
                head.extend_from_slice(chunk);
                match zip_header(&head)? {
                    None => Ok(Self::ZipHeader(head, into)),
                    Some(end) => Self::Zip(DeflateDecoder::new(into)).push(&head[end..]),
                }
            }
            Self::Zip(mut d) => {
                let mut rest = chunk;
                while !rest.is_empty() {
                    let n = d.write(rest).map_err(|_| unreadable())?;
                    // It takes no more once its stream has ended.
                    if n == 0 {
                        return Ok(Self::ZipDone(d.finish().map_err(|_| unreadable())?));
                    }
                    rest = &rest[n..];
                }
                Ok(Self::Zip(d))
            }
            done @ Self::ZipDone(_) => Ok(done),
        }
    }

    /// The day's orders, if the file came whole.
    fn finish(self) -> Result<(Vec<DayOrder>, Vec<DayMinute>), VenueError> {
        let largest = match self {
            Self::Gzip(d) => d.finish().map_err(|_| unreadable())?,
            Self::ZipDone(l) => l,
            Self::ZipHeader(..) | Self::Zip(_) => return Err(unreadable()),
        };
        largest.finish().ok_or_else(unreadable)
    }
}

/// A date as `YYYY-MM-DD` and nothing else.
fn valid_date(date: &str) -> bool {
    let b = date.as_bytes();
    if b.len() != 10 || b[4] != b'-' || b[7] != b'-' {
        return false;
    }
    let number = |r: std::ops::Range<usize>| -> Option<u32> {
        b[r.clone()]
            .iter()
            .all(u8::is_ascii_digit)
            .then(|| date[r].parse().ok())
            .flatten()
    };
    matches!(
        (number(0..4), number(5..7), number(8..10)),
        (Some(FIRST_YEAR..=2100), Some(1..=12), Some(1..=31))
    )
}

/// A market as the files name it: capitals, digits and a dash.
fn valid_market(market: &str) -> bool {
    (2..=40).contains(&market.len())
        && market
            .bytes()
            .all(|b| b.is_ascii_uppercase() || b.is_ascii_digit() || b == b'-')
}

fn address(venue: VenueId, market: &str, date: &str) -> Option<(Source, String)> {
    if !valid_market(market) || !valid_date(date) {
        return None;
    }
    match venue {
        VenueId::Binance => Some((
            Source::Binance,
            format!("{BINANCE}{market}/{market}-aggTrades-{date}.zip"),
        )),
        VenueId::Bybit => Some((
            Source::Bybit,
            format!("{BYBIT}{market}/{market}{date}.csv.gz"),
        )),
        _ => None,
    }
}

pub struct ArchiveState {
    http: reqwest::Client,
    reading: tokio::sync::Semaphore,
}

impl ArchiveState {
    pub fn new() -> Result<Self, VenueError> {
        let http = reqwest::Client::builder()
            .user_agent(USER_AGENT)
            .connect_timeout(pewterdesk_net::CONNECT_TIMEOUT)
            .read_timeout(READ_TIMEOUT)
            // The files are unpacked here, whatever the host calls them.
            .no_gzip()
            // Never sent anywhere but the host asked for.
            .redirect(reqwest::redirect::Policy::none())
            .build()
            .map_err(|e| VenueError::Network(e.to_string()))?;
        Ok(Self {
            http,
            reading: tokio::sync::Semaphore::new(AT_ONCE),
        })
    }

    async fn day(
        &self,
        source: Source,
        url: &str,
        max: u64,
        flow: bool,
    ) -> Result<TradeDay, VenueError> {
        let max = max.min(MAX_BYTES);
        // Nothing allowed: the size is all that's asked for, not the file.
        let request = if max == 0 {
            self.http.head(url)
        } else {
            self.http.get(url)
        };
        let _turn = self.reading.acquire().await.map_err(|_| unreadable())?;
        let mut response = request.send().await.map_err(|_| unreadable())?;
        let mut day = TradeDay {
            published: true,
            bytes: 0,
            too_large: false,
            orders: Vec::new(),
            minutes: Vec::new(),
        };
        match response.status().as_u16() {
            200 => {}
            404 => {
                day.published = false;
                return Ok(day);
            }
            _ => return Err(unreadable()),
        }
        // Both hosts give it; a file of unknown size isn't started on.
        day.bytes = response
            .headers()
            .get(reqwest::header::CONTENT_LENGTH)
            .and_then(|v| v.to_str().ok()?.parse().ok())
            .ok_or_else(unreadable)?;
        if day.bytes > max {
            day.too_large = true;
            return Ok(day);
        }
        let mut unpack = Unpack::new(source, flow);
        let mut read = 0u64;
        while let Some(chunk) = response.chunk().await.map_err(|_| unreadable())? {
            read += chunk.len() as u64;
            if read > max {
                return Err(unreadable());
            }
            unpack = unpack.push(&chunk)?;
        }
        (day.orders, day.minutes) = unpack.finish()?;
        Ok(day)
    }
}

/// A UTC day's largest orders in a market, from the venue's daily file:
/// Binance and Bybit only. `max_bytes` 0 only asks the file's size; with
/// `flow`, what traded each minute at each price comes too.
#[tauri::command]
pub async fn trade_day(
    state: State<'_, ArchiveState>,
    venue: VenueId,
    market: String,
    date: String,
    max_bytes: u64,
    flow: bool,
) -> Result<TradeDay, VenueError> {
    let (source, url) = address(venue, &market, &date).ok_or_else(unreadable)?;
    state.day(source, &url, max_bytes, flow).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use flate2::write::{DeflateEncoder, GzEncoder};
    use flate2::Compression;

    const BINANCE_CSV: &str =
        "agg_trade_id,price,quantity,first_trade_id,last_trade_id,transact_time,is_buyer_maker\n\
        1,100,1,1,1,1798070400146,true\n\
        2,100,1,2,2,1798070400500,false\n\
        3,99,5,3,3,1798070400500,true\n\
        4,102,3,4,4,1798070400500,false\n";
    const BYBIT_CSV: &str = "timestamp,symbol,side,size,price,tickDirection,trdMatchID,grossValue,homeNotional,foreignNotional,RPI\n\
        1798070402.5615,ADAUSDT,Sell,94,0.5,MinusTick,x,1,94,47,0\n\
        1798070403.2495,ADAUSDT,Buy,41,0.5,PlusTick,y,1,41,20.5,0\n\
        1798070403.2495,ADAUSDT,Buy,2,0.5,ZeroPlusTick,z,1,2,1,0\n";

    fn zipped(text: &str) -> Vec<u8> {
        let mut out = b"PK\x03\x04\x14\x00\x00\x00\x08\x00".to_vec();
        out.extend([0; 16]);
        out.extend([5, 0, 3, 0]);
        out.extend(b"a.csvxyz");
        let mut e = DeflateEncoder::new(Vec::new(), Compression::default());
        e.write_all(text.as_bytes()).unwrap();
        out.extend(e.finish().unwrap());
        out.extend(b"PK\x01\x02 the index");
        out
    }

    fn read(source: Source, file: &[u8], step: usize) -> Result<Vec<DayOrder>, VenueError> {
        let mut unpack = Unpack::new(source, false);
        for chunk in file.chunks(step) {
            unpack = unpack.push(chunk)?;
        }
        unpack.finish().map(|(orders, _)| orders)
    }

    #[test]
    fn adds_up_each_minute_by_price_when_asked() {
        let mut unpack = Unpack::new(Source::Binance, true);
        unpack = unpack.push(&zipped(BINANCE_CSV)).unwrap();
        let (_, minutes) = unpack.finish().unwrap();
        assert_eq!(minutes.len(), 1);
        let m = &minutes[0];
        assert_eq!(m.start, 1798070400000);
        assert_eq!(m.prices, [99.0, 100.0, 102.0]);
        assert_eq!(m.buys, [0.0, 1.0, 3.0]);
        assert_eq!(m.sells, [5.0, 1.0, 0.0]);
        // A small price keeps its places.
        let mut t = Tally::default();
        t.add(0, true, 0.012345, 1.0);
        assert_eq!(t.step, 5e-7);
        assert_eq!(t.minutes()[0].prices, [0.012345]);
    }

    #[test]
    fn reads_binances_zip_in_any_pieces_and_adds_up_an_orders_trades() {
        let file = zipped(BINANCE_CSV);
        for step in [1, 7, 4096] {
            let orders = read(Source::Binance, &file, step).unwrap();
            assert_eq!(orders.len(), 3);
            assert!(orders.contains(&DayOrder {
                time: 1798070400500,
                buy: true,
                price: 101.5,
                size: 4.0
            }));
            assert!(orders.contains(&DayOrder {
                time: 1798070400500,
                buy: false,
                price: 99.0,
                size: 5.0
            }));
        }
    }

    #[test]
    fn reads_bybits_gzip() {
        let mut e = GzEncoder::new(Vec::new(), Compression::default());
        e.write_all(BYBIT_CSV.as_bytes()).unwrap();
        let orders = read(Source::Bybit, &e.finish().unwrap(), 11).unwrap();
        assert_eq!(orders.len(), 2);
        assert_eq!(orders[0].time, 1798070402561);
        assert_eq!((orders[1].buy, orders[1].size), (true, 43.0));
    }

    #[test]
    fn a_file_cut_short_or_not_one_is_refused() {
        let file = zipped(BINANCE_CSV);
        assert!(read(Source::Binance, &file[..60], 16).is_err());
        assert!(read(
            Source::Binance,
            b"<html>not found, with more than thirty bytes</html>",
            9
        )
        .is_err());
        assert!(read(Source::Bybit, b"nonsense", 4).is_err());
        assert!(read(Source::Binance, &zipped(&"x".repeat(5000)), 64).is_err());
    }

    #[test]
    fn keeps_only_the_largest() {
        let mut largest = Largest::new(Source::Binance, false);
        for i in 1..=(KEPT as u64 + 50) {
            writeln!(largest, "{i},1,{i},0,0,{},false", 1000 + i).unwrap();
        }
        let orders = largest.finish().unwrap().0;
        assert_eq!(orders.len(), KEPT);
        assert_eq!(orders[0].size, 51.0);
    }

    #[test]
    fn only_a_checked_market_and_date_make_an_address() {
        assert_eq!(
            address(VenueId::Binance, "BTCUSDT", "2026-12-24").unwrap().1,
            "https://data.binance.vision/data/futures/um/daily/aggTrades/BTCUSDT/BTCUSDT-aggTrades-2026-12-24.zip"
        );
        assert_eq!(
            address(VenueId::Bybit, "BTCUSDT", "2026-12-24").unwrap().1,
            "https://public.bybit.com/trading/BTCUSDT/BTCUSDT2026-12-24.csv.gz"
        );
        for market in ["", "../x", "BTC/USDT", "btcusdt", "BTC USDT", "BTC?x"] {
            assert!(
                address(VenueId::Binance, market, "2026-12-24").is_none(),
                "{market}"
            );
        }
        for date in [
            "",
            "2026-13-01",
            "2026-12-32",
            "2026-1-01",
            "../../../ab",
            "2026-12-2é",
        ] {
            assert!(
                address(VenueId::Binance, "BTCUSDT", date).is_none(),
                "{date}"
            );
        }
        assert!(address(VenueId::Hyperliquid, "BTC", "2026-12-24").is_none());
    }

    #[tokio::test]
    #[ignore = "reads the live files"]
    async fn reads_the_live_files() {
        let state = ArchiveState::new().unwrap();
        for venue in [VenueId::Binance, VenueId::Bybit] {
            let (source, url) = address(venue, "ADAUSDT", "2026-12-24").unwrap();
            let size = state.day(source, &url, 0, false).await.unwrap();
            assert!(size.too_large && size.bytes > 100_000 && size.orders.is_empty());
            let day = state.day(source, &url, 50_000_000, true).await.unwrap();
            assert_eq!(day.orders.len(), KEPT);
            let top = day.orders.iter().map(DayOrder::value).fold(0.0, f64::max);
            // A quiet minute has no trade, and no row.
            assert!((1000..=1440).contains(&day.minutes.len()));
            let rows: usize = day.minutes.iter().map(|m| m.prices.len()).sum();
            println!(
                "{venue:?}: {} bytes, largest {top:.0}, {rows} rows",
                day.bytes
            );
            let (_, future) = address(venue, "ADAUSDT", "2099-12-24").unwrap();
            assert!(
                !state
                    .day(source, &future, 0, false)
                    .await
                    .unwrap()
                    .published
            );
        }
    }
}
