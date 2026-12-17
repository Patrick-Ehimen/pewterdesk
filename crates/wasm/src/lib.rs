//! The venue adapters in a browser, for the web terminal (`apps/terminal`).
//!
//! The same commands, by the same names and with the same JSON, as the
//! desktop shell's (`apps/desktop/src-tauri/src/venues.rs`), so the frontend
//! they share doesn't know which one answers. `apps/terminal` loads this in a
//! Web Worker.
//!
//! Security invariants:
//! - Read-only public market data. The adapters get no `KeySource`, so they
//!   can sign nothing, and no command here places, changes or cancels an
//!   order, reads an account, or takes a key. Adding one is a
//!   security-relevant change: a browser has no keychain
//!   (docs/adr/0006-web-terminal.md).
//! - No command takes a URL or host: adapters connect only to the endpoints
//!   fixed in their own crate, and the page's CSP names the same hosts.
#![cfg(target_arch = "wasm32")]

use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::rc::Rc;

use futures_util::future::{abortable, AbortHandle};
use js_sys::{Function, Promise};
use pewterdesk_core::{
    group_months, CandleInterval, ExchangeAdapter, MonthGroups, VenueError, VenueId,
};
use pewterdesk_exchange_aster::{constants::MAINNET as ASTER_MAINNET, AsterAdapter};
use pewterdesk_exchange_binance::{constants::MAINNET as BINANCE_MAINNET, BinanceAdapter};
use pewterdesk_exchange_blofin::{constants::MAINNET as BLOFIN_MAINNET, BlofinAdapter};
use pewterdesk_exchange_bybit::{constants::MAINNET as BYBIT_MAINNET, BybitAdapter};
use pewterdesk_exchange_hyperliquid::{constants::MAINNET, HyperliquidAdapter};
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use tokio::sync::mpsc;
use wasm_bindgen::prelude::*;
use wasm_bindgen_futures::{future_to_promise, spawn_local};

/// One message on a subscription, as `venues.rs` sends them. `closed` is
/// final: nothing more will arrive.
#[derive(Serialize)]
#[serde(tag = "event", content = "data", rename_all = "camelCase")]
enum StreamEvent<T> {
    Update(T),
    Closed,
}

struct Venues {
    hyperliquid: HyperliquidAdapter,
    aster: AsterAdapter,
    bybit: BybitAdapter,
    binance: BinanceAdapter,
    blofin: BlofinAdapter,
}

impl Venues {
    fn new() -> Result<Self, VenueError> {
        Ok(Self {
            hyperliquid: HyperliquidAdapter::new(&MAINNET)?,
            aster: AsterAdapter::new(&ASTER_MAINNET)?,
            bybit: BybitAdapter::new(&BYBIT_MAINNET)?,
            binance: BinanceAdapter::new(&BINANCE_MAINNET)?,
            blofin: BlofinAdapter::new(&BLOFIN_MAINNET)?,
        })
    }

    fn adapter(&self, venue: VenueId) -> &dyn ExchangeAdapter {
        match venue {
            VenueId::Hyperliquid => &self.hyperliquid,
            VenueId::Aster => &self.aster,
            VenueId::Bybit => &self.bybit,
            VenueId::Binance => &self.binance,
            VenueId::Blofin => &self.blofin,
        }
    }
}

// What the commands take. The page names them in camel case, as Tauri does.

#[derive(Deserialize)]
struct OnVenue {
    venue: VenueId,
}

#[derive(Deserialize)]
struct OnMarket {
    venue: VenueId,
    market: String,
}

#[derive(Deserialize)]
struct Summaries {
    venue: VenueId,
    mainnet: Option<bool>,
}

#[derive(Deserialize)]
struct Candles {
    venue: VenueId,
    market: String,
    interval: CandleInterval,
}

#[derive(Deserialize)]
struct CandlePage {
    venue: VenueId,
    market: String,
    interval: CandleInterval,
    before: u64,
    count: u32,
}

#[derive(Deserialize)]
struct Between {
    venue: VenueId,
    market: String,
    start: u64,
    end: u64,
}

#[derive(Deserialize)]
struct Hours {
    venue: VenueId,
    market: String,
    hours: u32,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Since {
    venue: VenueId,
    market: String,
    start_time: u64,
}

fn parse<T: DeserializeOwned>(args: &str) -> Result<T, VenueError> {
    serde_json::from_str(args).map_err(|e| VenueError::InvalidRequest(e.to_string()))
}

fn json(value: &impl Serialize) -> Result<String, VenueError> {
    serde_json::to_string(value).map_err(|e| VenueError::InvalidRequest(e.to_string()))
}

/// Hands `event` to the page, as JSON. False once the page's handler throws.
fn send(to: &Function, event: &impl Serialize) -> bool {
    json(event).is_ok_and(|text| to.call1(&JsValue::NULL, &text.into()).is_ok())
}

async fn forward<T: Serialize>(mut rx: mpsc::Receiver<T>, to: &Function) {
    while let Some(item) = rx.recv().await {
        if !send(to, &StreamEvent::Update(item)) {
            return;
        }
    }
}

/// The rejection the page gets: a `VenueError`, as JSON.
fn rejection(error: &VenueError) -> JsValue {
    serde_json::to_string(error).unwrap_or_default().into()
}

async fn call(venues: &Venues, command: &str, args: &str) -> Result<String, VenueError> {
    match command {
        "markets" => {
            let a: OnVenue = parse(args)?;
            json(&venues.adapter(a.venue).markets().await?)
        }
        "order_book" => {
            let a: OnMarket = parse(args)?;
            json(&venues.adapter(a.venue).order_book(&a.market).await?)
        }
        "announcements" => {
            let a: OnVenue = parse(args)?;
            json(&venues.adapter(a.venue).announcements().await?)
        }
        "event_odds" => json(&venues.hyperliquid.event_odds().await?),
        "candles" => {
            let a: CandlePage = parse(args)?;
            let adapter = venues.adapter(a.venue);
            let page = match a.interval.grouped() {
                None => {
                    adapter
                        .candles(&a.market, a.interval, a.before, a.count)
                        .await?
                }
                Some((base, months)) => {
                    let count = a.count.saturating_mul(months);
                    let parts = adapter.candles(&a.market, base, a.before, count).await?;
                    group_months(&parts, months, (parts.len() as u32) < count)
                }
            };
            json(&page)
        }
        "trades_between" => {
            let a: Between = parse(args)?;
            let adapter = venues.adapter(a.venue);
            json(&adapter.trades_between(&a.market, a.start, a.end).await?)
        }
        "open_interest_history" => {
            let a: Hours = parse(args)?;
            let adapter = venues.adapter(a.venue);
            json(&adapter.open_interest_history(&a.market, a.hours).await?)
        }
        "long_short_ratio" => {
            let a: Hours = parse(args)?;
            let adapter = venues.adapter(a.venue);
            json(&adapter.long_short_ratio(&a.market, a.hours).await?)
        }
        "funding_history" => {
            let a: Since = parse(args)?;
            let adapter = venues.adapter(a.venue);
            json(&adapter.funding_history(&a.market, a.start_time).await?)
        }
        _ => Err(VenueError::Unsupported("the web terminal")),
    }
}

/// A stream that has been subscribed to, ready to run until it ends.
type Running = std::pin::Pin<Box<dyn std::future::Future<Output = ()>>>;

async fn subscribe(
    venues: &Venues,
    command: &str,
    args: &str,
    to: Function,
) -> Result<Running, VenueError> {
    /// Boxes the forwarding of one stream, whatever it carries.
    fn run<T: Serialize + 'static>(rx: mpsc::Receiver<T>, to: Function) -> Running {
        Box::pin(async move { forward(rx, &to).await })
    }
    Ok(match command {
        "subscribe_order_book" => {
            let a: OnMarket = parse(args)?;
            let adapter = venues.adapter(a.venue);
            run(adapter.subscribe_order_book(&a.market).await?, to)
        }
        "subscribe_trades" => {
            let a: OnMarket = parse(args)?;
            run(
                venues.adapter(a.venue).subscribe_trades(&a.market).await?,
                to,
            )
        }
        "subscribe_market_stats" => {
            let a: OnMarket = parse(args)?;
            let adapter = venues.adapter(a.venue);
            run(adapter.subscribe_market_stats(&a.market).await?, to)
        }
        "subscribe_candles" => {
            let a: Candles = parse(args)?;
            let adapter = venues.adapter(a.venue);
            let Some((base, months)) = a.interval.grouped() else {
                return Ok(run(
                    adapter.subscribe_candles(&a.market, a.interval).await?,
                    to,
                ));
            };
            // Candles of several months, put together from monthly ones.
            let mut parts = adapter.subscribe_candles(&a.market, base).await?;
            Box::pin(async move {
                let Some(history) = parts.recv().await else {
                    return;
                };
                let mut groups = MonthGroups::new(months, &history);
                if !send(
                    &to,
                    &StreamEvent::Update(group_months(&history, months, true)),
                ) {
                    return;
                }
                while let Some(update) = parts.recv().await {
                    if !send(&to, &StreamEvent::Update(groups.update(update))) {
                        return;
                    }
                }
            })
        }
        "subscribe_market_summaries" => {
            let a: Summaries = parse(args)?;
            let mainnet = a.mainnet == Some(true);
            let rx = match a.venue {
                VenueId::Binance if mainnet => venues.binance.subscribe_mainnet_summaries().await?,
                VenueId::Blofin if mainnet => venues.blofin.subscribe_mainnet_summaries().await?,
                venue => venues.adapter(venue).subscribe_market_summaries().await?,
            };
            run(rx, to)
        }
        "subscribe_market_history" => {
            let a: OnVenue = parse(args)?;
            run(
                venues.adapter(a.venue).subscribe_market_history().await?,
                to,
            )
        }
        "subscribe_liquidations" => {
            let a: OnVenue = parse(args)?;
            run(venues.adapter(a.venue).subscribe_liquidations().await?, to)
        }
        _ => return Err(VenueError::Unsupported("the web terminal")),
    })
}

/// The venues, and the streams the page has open.
#[wasm_bindgen]
pub struct Desk {
    venues: Rc<Venues>,
    streams: Rc<RefCell<HashMap<u32, AbortHandle>>>,
    next_id: Cell<u32>,
}

#[wasm_bindgen]
impl Desk {
    #[wasm_bindgen(constructor)]
    pub fn new() -> Result<Desk, JsValue> {
        console_error_panic_hook::set_once();
        Ok(Desk {
            venues: Rc::new(Venues::new().map_err(|e| rejection(&e))?),
            streams: Rc::default(),
            next_id: Cell::new(1),
        })
    }

    /// Runs a command; resolves to its answer and rejects with a
    /// `VenueError`, both as JSON.
    pub fn call(&self, command: String, args: String) -> Promise {
        let venues = Rc::clone(&self.venues);
        future_to_promise(async move {
            match call(&venues, &command, &args).await {
                Ok(answer) => Ok(answer.into()),
                Err(error) => Err(rejection(&error)),
            }
        })
    }

    /// Opens a stream, whose messages go to `on_event` as JSON. Resolves to
    /// the id to pass to `unsubscribe`.
    pub fn subscribe(&self, command: String, args: String, on_event: Function) -> Promise {
        let venues = Rc::clone(&self.venues);
        let streams = Rc::clone(&self.streams);
        let id = self.next_id.get();
        self.next_id.set(id.wrapping_add(1));
        future_to_promise(async move {
            let running = subscribe(&venues, &command, &args, on_event.clone())
                .await
                .map_err(|e| rejection(&e))?;
            let (running, handle) = abortable(running);
            streams.borrow_mut().insert(id, handle);
            spawn_local(async move {
                // Ended by the venue, not by `unsubscribe`.
                if running.await.is_ok() {
                    streams.borrow_mut().remove(&id);
                    send(&on_event, &StreamEvent::<()>::Closed);
                }
            });
            Ok(id.into())
        })
    }

    /// Ends a stream: dropping its receiver closes the venue's connection.
    pub fn unsubscribe(&self, id: u32) {
        if let Some(handle) = self.streams.borrow_mut().remove(&id) {
            handle.abort();
        }
    }
}
