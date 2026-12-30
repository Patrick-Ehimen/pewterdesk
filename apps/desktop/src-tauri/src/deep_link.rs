//! `pewterdesk://` links: "Open in PewterDesk" from the Chrome extension
//! (`apps/extension`), or from anywhere else that names a market.
//!
//! Security-relevant - review against `.claude/commands/security-review.md`:
//! a link comes from outside the app, from any page the browser has open,
//! so it is taken as untrusted input. One form is accepted:
//!
//! ```text
//! pewterdesk://market?venue=<venue>&id=<market id>
//! ```
//!
//! The venue has to be one of the domain's `VenueId`s and the market id has
//! to pass `chart_window::market_ok`; anything else (another host, a path,
//! extra or repeated parameters, an id too long) is dropped without a word.
//! A link does one thing: it puts that market on screen on the Trade page
//! and brings the main window forward. It can't place, cancel or change an
//! order, switch an account, turn paper or live trading on or off, or change
//! a setting, and the page says where the market came from (a toast), so a
//! market switched under the trader doesn't go unnoticed. A link arriving
//! within `SPACING` of the last one taken is dropped, so a page can't keep
//! switching the market on screen.
//!
//! The page asks for the link (`take_deep_link`) when it mounts and on each
//! `deep-link` event, so a link that started the app waits until the page is
//! up (and past the keychain note, which holds the page back) and is taken
//! once. Only the newest waits; an older one not yet taken is replaced.
#![cfg_attr(mobile, allow(dead_code, unused_imports))]

use std::sync::Mutex;
use std::time::{Duration, Instant};

use pewterdesk_core::VenueId;
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, Runtime, Url};

use crate::chart_window::market_ok;

/// The URL scheme, as `tauri.conf.json`'s `deep-link` plugin registers it.
pub const SCHEME: &str = "pewterdesk";
/// Told to the page that a link is waiting. It carries nothing: the page
/// takes the link with `take_deep_link`.
const EVENT: &str = "deep-link";
/// The least time between two links taken.
const SPACING: Duration = Duration::from_secs(1);
/// The longest link read at all.
const LINK_MAX: usize = 256;

/// What a link asks for: a market, on a venue, put on screen.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MarketLink {
    pub venue: VenueId,
    pub market_id: String,
}

/// The link waiting for the page, and when the last one was taken.
#[derive(Default)]
pub struct DeepLinks {
    inner: Mutex<State>,
}

#[derive(Default)]
struct State {
    pending: Option<MarketLink>,
    last: Option<Instant>,
}

impl DeepLinks {
    /// Keeps `link` for the page unless one was taken under `SPACING` ago.
    fn offer(&self, link: MarketLink, now: Instant) -> bool {
        let mut state = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        if state
            .last
            .is_some_and(|last| now.duration_since(last) < SPACING)
        {
            return false;
        }
        state.last = Some(now);
        state.pending = Some(link);
        true
    }

    fn take(&self) -> Option<MarketLink> {
        self.inner
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .pending
            .take()
    }
}

/// A venue's wire name (`"bybit"`) back to the domain's type.
fn venue_named(name: &str) -> Option<VenueId> {
    serde_json::from_value(serde_json::Value::String(name.to_owned())).ok()
}

/// The market a link names, or `None` for anything but the one form taken.
pub fn parse(url: &Url) -> Option<MarketLink> {
    if url.as_str().len() > LINK_MAX
        || url.scheme() != SCHEME
        || url.host_str() != Some("market")
        || !(url.path().is_empty() || url.path() == "/")
        || url.fragment().is_some()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.port().is_some()
    {
        return None;
    }
    let (mut venue, mut id) = (None, None);
    for (key, value) in url.query_pairs() {
        let slot = match key.as_ref() {
            "venue" => &mut venue,
            "id" => &mut id,
            _ => return None,
        };
        if slot.replace(value.into_owned()).is_some() {
            return None;
        }
    }
    let venue = venue_named(&venue?)?;
    let market_id = id?;
    market_ok(&market_id).then_some(MarketLink { venue, market_id })
}

/// What the OS handed the app: each link checked, the last good one kept.
pub fn receive<R: Runtime>(app: &AppHandle<R>, urls: &[Url]) {
    let Some(link) = urls.iter().rev().find_map(parse) else {
        return;
    };
    if app.state::<DeepLinks>().offer(link, Instant::now()) {
        #[cfg(desktop)]
        crate::splash::bring_forward(app);
        let _ = app.emit(EVENT, ());
    }
}

/// Registers the handler. On macOS links come as open-URL events; on
/// Windows and Linux as a second launch's arguments, which the
/// single-instance plugin hands to the deep-link plugin (its `deep-link`
/// feature), or as this launch's own.
#[cfg(desktop)]
pub fn install(app: &tauri::App) {
    use tauri_plugin_deep_link::DeepLinkExt;

    let links = app.deep_link();
    // A development build isn't installed, so nothing has told Windows or
    // Linux which program opens the scheme; an installer does that itself.
    #[cfg(all(debug_assertions, any(target_os = "linux", target_os = "windows")))]
    let _ = links.register_all();
    if let Ok(Some(urls)) = links.get_current() {
        receive(app.handle(), &urls);
    }
    let handle = app.handle().clone();
    links.on_open_url(move |event| receive(&handle, &event.urls()));
}

/// The page: the link waiting, if any, now taken.
#[tauri::command]
pub fn take_deep_link(links: tauri::State<'_, DeepLinks>) -> Option<MarketLink> {
    links.take()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn link(s: &str) -> Option<MarketLink> {
        parse(&Url::parse(s).ok()?)
    }

    #[test]
    fn reads_a_market_link() {
        assert_eq!(
            link("pewterdesk://market?venue=bybit&id=BTCUSDT"),
            Some(MarketLink {
                venue: VenueId::Bybit,
                market_id: "BTCUSDT".into()
            })
        );
        assert_eq!(
            link("pewterdesk://market/?id=xyz%3ATSLA&venue=hyperliquid"),
            Some(MarketLink {
                venue: VenueId::Hyperliquid,
                market_id: "xyz:TSLA".into()
            })
        );
    }

    #[test]
    fn refuses_anything_else() {
        for bad in [
            "https://market?venue=bybit&id=BTCUSDT",
            "pewterdesk://order?venue=bybit&id=BTCUSDT",
            "pewterdesk://market/buy?venue=bybit&id=BTCUSDT",
            "pewterdesk://market?venue=okx&id=BTCUSDT",
            "pewterdesk://market?venue=bybit",
            "pewterdesk://market?id=BTCUSDT",
            "pewterdesk://market?venue=bybit&id=BTCUSDT&side=buy",
            "pewterdesk://market?venue=bybit&id=BTCUSDT&id=ETHUSDT",
            "pewterdesk://market?venue=bybit&id=BTC%20USDT",
            "pewterdesk://market?venue=bybit&id=%3Cscript%3E",
            "pewterdesk://market?venue=bybit&id=BTCUSDT#x",
            "pewterdesk://user@market?venue=bybit&id=BTCUSDT",
            "pewterdesk://market:9?venue=bybit&id=BTCUSDT",
        ] {
            assert_eq!(link(bad), None, "{bad}");
        }
        let long = format!("pewterdesk://market?venue=bybit&id={}", "A".repeat(300));
        assert_eq!(link(&long), None);
    }

    #[test]
    fn keeps_the_newest_and_spaces_them() {
        let links = DeepLinks::default();
        let at = Instant::now();
        let btc = MarketLink {
            venue: VenueId::Bybit,
            market_id: "BTCUSDT".into(),
        };
        let eth = MarketLink {
            venue: VenueId::Bybit,
            market_id: "ETHUSDT".into(),
        };
        assert!(links.offer(btc.clone(), at));
        assert!(!links.offer(eth.clone(), at + Duration::from_millis(300)));
        assert_eq!(links.take(), Some(btc));
        assert_eq!(links.take(), None);
        assert!(links.offer(eth.clone(), at + SPACING));
        assert_eq!(links.take(), Some(eth));
    }
}
