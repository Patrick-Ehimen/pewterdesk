//! The browser: its WebSocket, `fetch`, timers and clock. Everything runs on
//! the one thread of the worker the module is loaded in.

use std::fmt;
use std::future::Future;
use std::pin::Pin;
use std::task::{Context, Poll};
use std::time::Duration;

use futures_util::{Sink, SinkExt, Stream, StreamExt};
use gloo_net::websocket::futures::WebSocket;
use gloo_net::websocket::{Message as Frame, State};

use crate::{Dispatch, Redirects};

/// Timers, on the browser's `setTimeout`.
pub mod time {
    pub use wasmtimer::std::Instant;
    pub use wasmtimer::tokio::{interval, sleep, timeout, MissedTickBehavior};
}

/// The browser's clocks: std's panic there.
pub mod clock {
    pub use wasmtimer::std::{Instant, SystemTime, UNIX_EPOCH};
}

/// Runs `future` in the background until it finishes.
pub fn spawn<F>(future: F)
where
    F: Future<Output = ()> + 'static,
{
    wasm_bindgen_futures::spawn_local(future);
}

/// How long a request may take: a little over the venue crates' own limits,
/// which their native clients carry.
const REQUEST_TIMEOUT: Duration = Duration::from_secs(20);

/// The browser's `fetch`. It decides about connecting and redirects itself;
/// [`Dispatch`] sets the time limit.
pub fn http_client(_timeout: Duration, _redirects: Redirects) -> reqwest::Result<reqwest::Client> {
    reqwest::Client::builder().build()
}

/// Whether a failed request surely never reached the host. A browser doesn't
/// tell a page how a request failed, so never sure: the host may have acted
/// on it.
pub fn never_sent(_error: &reqwest::Error) -> bool {
    false
}

impl Dispatch for reqwest::RequestBuilder {
    fn dispatch(self) -> impl Future<Output = reqwest::Result<reqwest::Response>> {
        self.timeout(REQUEST_TIMEOUT).send()
    }
}

/// A websocket message. A browser answers pings by itself and shows a page
/// neither them nor a way to send one, so those variants never arrive; they
/// are here for code written for both.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Message {
    Text(String),
    Binary(Vec<u8>),
    Ping(Vec<u8>),
    Pong(Vec<u8>),
    Close(Option<()>),
}

impl Message {
    pub fn text(text: impl Into<String>) -> Self {
        Self::Text(text.into())
    }
}

/// Why a socket failed, as far as a browser says (it keeps the reason to
/// itself, beyond the close code).
#[derive(Clone, Debug)]
pub struct Error(String);

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

impl std::error::Error for Error {}

fn failed(error: impl fmt::Display) -> Error {
    Error(error.to_string())
}

/// An open websocket. Dropping it closes it.
pub struct Socket(WebSocket);

impl Socket {
    /// Closes the socket. Nothing is left to wait for: the browser finishes
    /// the closing handshake by itself.
    pub async fn close(&mut self, _frame: Option<()>) -> Result<(), Error> {
        SinkExt::close(&mut self.0).await.map_err(failed)
    }
}

impl Stream for Socket {
    type Item = Result<Message, Error>;

    fn poll_next(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<Option<Self::Item>> {
        self.0.poll_next_unpin(cx).map(|frame| {
            frame.map(|frame| match frame {
                Ok(Frame::Text(text)) => Ok(Message::Text(text)),
                Ok(Frame::Bytes(bytes)) => Ok(Message::Binary(bytes)),
                Err(error) => Err(failed(error)),
            })
        })
    }
}

impl Sink<Message> for Socket {
    type Error = Error;

    fn poll_ready(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<Result<(), Error>> {
        self.0.poll_ready_unpin(cx).map_err(failed)
    }

    fn start_send(mut self: Pin<&mut Self>, message: Message) -> Result<(), Error> {
        let frame = match message {
            Message::Text(text) => Frame::Text(text),
            Message::Binary(bytes) => Frame::Bytes(bytes),
            // Nothing a page can send.
            Message::Ping(_) | Message::Pong(_) | Message::Close(_) => return Ok(()),
        };
        self.0.start_send_unpin(frame).map_err(failed)
    }

    fn poll_flush(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<Result<(), Error>> {
        self.0.poll_flush_unpin(cx).map_err(failed)
    }

    fn poll_close(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<Result<(), Error>> {
        self.0.poll_close_unpin(cx).map_err(failed)
    }
}

/// Opens a websocket, and returns once it is open. The caller keeps its own
/// overall timeout.
pub async fn connect_ws(url: &str, _config: Option<()>) -> Result<(Socket, ()), Error> {
    let mut socket = WebSocket::open(url).map_err(failed)?;
    // Ready to send is open; one that failed is ready too, so look.
    std::future::poll_fn(|cx| socket.poll_ready_unpin(cx))
        .await
        .map_err(failed)?;
    if !matches!(socket.state(), State::Open) {
        return Err(Error("the connection failed".into()));
    }
    Ok((Socket(socket), ()))
}
