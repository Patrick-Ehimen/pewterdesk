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

use std::future::Future;
use std::io;
use std::net::SocketAddr;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;

use futures_util::stream::{FuturesUnordered, StreamExt};
use tokio::net::{lookup_host, TcpStream};
use tokio::time::{sleep_until, Instant};
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::error::UrlError;
use tokio_tungstenite::tungstenite::handshake::client::Response;
use tokio_tungstenite::tungstenite::protocol::WebSocketConfig;
use tokio_tungstenite::tungstenite::Error;
use tokio_tungstenite::{client_async_tls_with_config, MaybeTlsStream, WebSocketStream};

/// For reqwest's `connect_timeout`: shared among a host's addresses of one
/// family, so a dead one is left after its share rather than holding the
/// request until it times out. Under the clients' request timeouts (10s and
/// up), so a request still has time once connected.
pub const CONNECT_TIMEOUT: Duration = Duration::from_secs(6);

/// How long an attempt has to connect before the next address is tried too
/// (RFC 8305 recommends 250ms).
const CONNECT_DELAY: Duration = Duration::from_millis(250);
/// How long a connected attempt has to finish its handshake before the next
/// address is tried too. A handshake is several round trips, over a second
/// on a slow mobile network, so this is well past a normal one.
const HANDSHAKE_DELAY: Duration = Duration::from_millis(2500);

pub type Socket = WebSocketStream<MaybeTlsStream<TcpStream>>;

/// `tokio_tungstenite::connect_async_with_config`, but over whichever of the
/// host's addresses completes the handshake first. The caller keeps its own
/// overall timeout.
pub async fn connect_ws(
    url: &str,
    config: Option<WebSocketConfig>,
) -> Result<(Socket, Response), Error> {
    let request = url.into_client_request()?;
    let uri = request.uri();
    let host = uri
        .host()
        .ok_or(Error::Url(UrlError::NoHostName))?
        // An IPv6 literal comes bracketed.
        .trim_start_matches('[')
        .trim_end_matches(']')
        .to_owned();
    let port = uri
        .port_u16()
        .or(match uri.scheme_str() {
            Some("wss") => Some(443),
            Some("ws") => Some(80),
            _ => None,
        })
        .ok_or(Error::Url(UrlError::UnsupportedUrlScheme))?;
    let addrs: Vec<SocketAddr> = lookup_host((host.as_str(), port))
        .await
        .map_err(Error::Io)?
        .collect();
    race(interleave(addrs), |stream| async move {
        client_async_tls_with_config(url.into_client_request()?, stream, config, None).await
    })
    .await
}

/// Runs `handshake` over a connection to each address in turn, started as
/// the module describes, and keeps the first to succeed; the rest are
/// dropped, which closes them.
async fn race<T, H, F>(addrs: Vec<SocketAddr>, handshake: H) -> Result<T, Error>
where
    H: Fn(TcpStream) -> F,
    F: Future<Output = Result<T, Error>>,
{
    let mut pending = addrs.into_iter();
    let mut attempts = FuturesUnordered::new();
    let mut last_error = None;
    // When the last attempt started, and whether it has connected.
    let mut latest: Option<(Instant, Arc<AtomicBool>)> = None;
    loop {
        if let Some(addr) = pending.next() {
            let connected = Arc::new(AtomicBool::new(false));
            latest = Some((Instant::now(), connected.clone()));
            let handshake = &handshake;
            attempts.push(async move {
                let stream = TcpStream::connect(addr).await.map_err(Error::Io)?;
                connected.store(true, Ordering::Relaxed);
                handshake(stream).await
            });
        } else if attempts.is_empty() {
            return Err(last_error.unwrap_or_else(|| {
                Error::Io(io::Error::new(
                    io::ErrorKind::NotFound,
                    "the host has no addresses",
                ))
            }));
        }
        let more = pending.len() > 0;
        tokio::select! {
            Some(result) = attempts.next() => match result {
                Ok(done) => return Ok(done),
                Err(error) => last_error = Some(error),
            },
            _ = next_due(latest.as_ref()), if more => {}
        }
    }
}

/// When the next address is due, going by the last attempt.
async fn next_due(latest: Option<&(Instant, Arc<AtomicBool>)>) {
    let Some((started, connected)) = latest else {
        return;
    };
    sleep_until(*started + CONNECT_DELAY).await;
    if connected.load(Ordering::Relaxed) {
        sleep_until(*started + HANDSHAKE_DELAY).await;
    }
}

/// The addresses in the resolver's order, but alternating IPv6 and IPv4
/// from whichever family it put first, so one family that doesn't work
/// costs only every other attempt.
fn interleave(addrs: Vec<SocketAddr>) -> Vec<SocketAddr> {
    let first_v6 = addrs.first().is_some_and(SocketAddr::is_ipv6);
    let (v6, v4): (Vec<_>, Vec<_>) = addrs.into_iter().partition(SocketAddr::is_ipv6);
    let (mut first, mut second) = if first_v6 {
        (v6.into_iter(), v4.into_iter())
    } else {
        (v4.into_iter(), v6.into_iter())
    };
    let mut out = Vec::with_capacity(first.len() + second.len());
    loop {
        match (first.next(), second.next()) {
            (None, None) => return out,
            (a, b) => out.extend(a.into_iter().chain(b)),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Instant as StdInstant;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    fn addr(s: &str) -> SocketAddr {
        s.parse().unwrap()
    }

    /// Stands in for a handshake: done once the server says one byte.
    async fn hello(mut stream: TcpStream) -> Result<SocketAddr, Error> {
        stream.read_u8().await.map_err(Error::Io)?;
        stream.peer_addr().map_err(Error::Io)
    }

    /// A server that accepts and greets, or accepts and says nothing.
    async fn server(greets: bool) -> SocketAddr {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let at = listener.local_addr().unwrap();
        tokio::spawn(async move {
            let mut held = Vec::new();
            while let Ok((mut stream, _)) = listener.accept().await {
                if greets {
                    let _ = stream.write_u8(1).await;
                }
                held.push(stream);
            }
        });
        at
    }

    #[test]
    fn interleaves_from_the_first_family() {
        let v4a = addr("1.1.1.1:443");
        let v4b = addr("1.1.1.2:443");
        let v4c = addr("1.1.1.3:443");
        let v6a = addr("[2001:db8::1]:443");
        let v6b = addr("[2001:db8::2]:443");
        assert_eq!(
            interleave(vec![v6a, v6b, v4a, v4b, v4c]),
            vec![v6a, v4a, v6b, v4b, v4c]
        );
        assert_eq!(interleave(vec![v4a, v4b, v6a]), vec![v4a, v6a, v4b]);
        assert_eq!(interleave(vec![v4a, v4b]), vec![v4a, v4b]);
        assert!(interleave(vec![]).is_empty());
    }

    #[tokio::test]
    async fn an_address_that_never_connects_does_not_hold_up_a_live_one() {
        let live = server(true).await;
        // TEST-NET-1 (RFC 5737): routed nowhere, so the attempt hangs, as a
        // blackholed CDN edge does - or fails at once where there's no route.
        let dead = addr("192.0.2.1:443");
        let started = StdInstant::now();
        let reached = race(vec![dead, dead, live], hello).await.unwrap();
        assert_eq!(reached, live);
        assert!(started.elapsed() < Duration::from_secs(2));
    }

    #[tokio::test]
    async fn an_address_whose_handshake_stalls_does_not_hold_up_a_live_one() {
        let stalls = server(false).await;
        let live = server(true).await;
        let started = StdInstant::now();
        let reached = race(vec![stalls, live], hello).await.unwrap();
        assert_eq!(reached, live);
        let took = started.elapsed();
        assert!(took >= HANDSHAKE_DELAY && took < HANDSHAKE_DELAY + Duration::from_secs(1));
    }

    #[tokio::test]
    async fn a_live_address_first_is_used_alone() {
        let live = server(true).await;
        let other = server(true).await;
        assert_eq!(race(vec![live, other], hello).await.unwrap(), live);
    }

    #[tokio::test]
    async fn every_address_failing_is_an_error() {
        // A port nothing listens on refuses at once.
        let closed = {
            let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
            listener.local_addr().unwrap()
        };
        assert!(race(vec![closed, closed], hello).await.is_err());
        assert!(race(vec![], hello).await.is_err());
    }
}
