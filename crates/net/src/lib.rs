//! How the venue and data clients open connections. Nothing here chooses a
//! host, reads what is sent or touches TLS: it only picks which of a host's
//! addresses the connection goes over.
//!
//! A host behind a CDN resolves to several addresses, and on some networks
//! a few of them can't be reached at all - the connection attempt just hangs
//! (seen on Airtel and Glo in Nigeria with CloudFront's edges, which serve
//! Hyperliquid, Aster and Bybit). A browser races the addresses ("Happy
//! Eyeballs", RFC 8305) and never notices. Tried one at a time, as
//! tokio-tungstenite's `connect_async` does, the first dead address uses up
//! the whole connect timeout and the feed never comes up.
//!
//! - [`connect_ws`] is `connect_async` with the addresses raced, the whole
//!   handshake each (TCP, TLS, the websocket upgrade): some edges take the
//!   TCP connection and then stall the TLS handshake, so the first to
//!   connect isn't always one that works. A new address is tried while the
//!   others go on: after 250ms if the last one hasn't connected, after 2.5s
//!   if its handshake hasn't finished, or at once if it failed; IPv6 and IPv4
//!   alternate, and the first to finish is kept. The TLS handshake and its
//!   certificate checks are tokio-tungstenite's own, exactly as before.
//! - [`CONNECT_TIMEOUT`] goes on every reqwest client. hyper already races
//!   IPv6 against IPv4, but within one family it moves to the next address
//!   only when the current one fails, and without a connect timeout a dead
//!   one never does. With it, each address gets its share of this time.
//!
//! It is also the one place that knows whether the code runs on a machine
//! (`native`) or in a browser (`web`, the web terminal's WebAssembly build):
//! sockets, HTTP clients, timers, clocks and background tasks come from here,
//! so a venue crate is written once. In a browser the page's own network
//! stack opens the connections: it races the addresses itself, checks the
//! certificates itself, and the page's CSP is what bounds the hosts.

#[cfg(not(target_arch = "wasm32"))]
mod native;
#[cfg(not(target_arch = "wasm32"))]
pub use native::*;

#[cfg(target_arch = "wasm32")]
mod web;
#[cfg(target_arch = "wasm32")]
pub use web::*;

use std::future::Future;
use std::time::Duration;

/// For reqwest's `connect_timeout`: shared among a host's addresses of one
/// family, so a dead one is left after its share rather than holding the
/// request until it times out. Under the clients' request timeouts (10s and
/// up), so a request still has time once connected.
pub const CONNECT_TIMEOUT: Duration = Duration::from_secs(6);

/// Whether an HTTP client follows a redirect. A browser always does, and the
/// page's CSP `connect-src` is checked again for where it leads.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Redirects {
    Follow,
    Refuse,
}

/// Sends a request, with a time limit wherever it runs: a browser's HTTP
/// client has none of its own, so `send` there could wait for good.
pub trait Dispatch {
    #[cfg(not(target_arch = "wasm32"))]
    fn dispatch(self) -> impl Future<Output = reqwest::Result<reqwest::Response>> + Send;
    #[cfg(target_arch = "wasm32")]
    fn dispatch(self) -> impl Future<Output = reqwest::Result<reqwest::Response>>;
}
