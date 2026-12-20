# 0007 - A read-only Chrome extension over the web terminal's engine

- Status: proposed
- Date: 2026-12-19

## Context

Traders spend most of the day in a browser that isn't PewterDesk: on X, in
research, in a venue's own site. They want a price, a funding rate or a market's book
without switching to the app. 0006 gave us the venue adapters as WebAssembly,
with no keys, so a browser can read the venues on its own.

An extension can do more than a page can, which is the risk: it can run on
other sites, keep running in the background, and reach hosts a page can't.
What it may do has to be fixed before it grows.

## Decision

**1. The web terminal's engine, unchanged.** `apps/extension` runs
`apps/terminal`'s worker over `crates/wasm` in an offscreen document (Chrome's
service worker can't keep sockets open). The popup, the side panel and the
service worker reach it over `chrome.runtime` ports; the offscreen document
relays only the read-only market commands in `ALLOWED`
(`src/engine/protocol.ts`) and refuses anything else before it reaches the
worker. There is no command that trades, reads an account or takes a key, and
none may be added without a decision of its own.

**2. No keys and no accounts, ever in this version.** Nothing asks for a key,
an address or a wallet; there is no order button. Paper trading, when it comes,
is the paper engine (`lib/paper.ts`) on this machine's storage, as in the web
terminal.

**3. Other sites only where the trader turns them on.** Hover cards run as a
content script registered for each site the trader adds in Options, after
Chrome's own permission prompt (`optional_host_permissions`); none is granted
at install. The card is drawn in a closed shadow root from elements and text,
never markup: no links, nothing the page can read. It has buttons (after
mockup 04): Star, Chart (opens the side panel on the market), Open in
PewterDesk (below), and, for a tag that names more than one market or none,
a pick or "ignore here" per site and "hide cards for this tag". Each acts only
on a trusted click (`isTrusted`, so the page's script can't press it) and only
asks the service worker, which checks every field: a ticker, a venue from the
fixed list, a market id, a site the trader added. None of them trades. A
content script never gets an engine port: it asks the service worker for a
coin's quotes, the day's candles and the Stats tab's readings, by a ticker
checked first. Exchange sites are not special-cased and nothing is
injected into a venue's own pages.

**"Open in PewterDesk"** (on the card, the popup's opened watchlist row and
the side panel's market) hands the desktop app one market through a
`pewterdesk://market?venue=&id=` link, built and checked by the service
worker (`app:open`, `src/lib/appLink.ts`) and handed to Chrome, which asks
the trader before it opens an app. It reaches no host and no engine; the app
checks the link again (`deep_link.rs`) and only puts the market on screen.
Options turns the buttons off for a trader without the app, where they'd do
nothing.

**4. The hosts are the terminal's.** The extension pages' CSP names the
venues' mainnet hosts in `connect-src`, exactly as `apps/terminal/vercel.json`
does. No `host_permissions`: the venues allow cross-origin reads (0006).
One more host, for images only: `img-src` names `app.hyperliquid.xyz`, whose
`/coins/<COIN>.svg` are the coin logos the desktop uses. They load as `<img>`
(no referrer), so no page script reads them, and a coin it has no logo for
keeps its letters. A hover card can't load them that way: the page's own CSP
governs a content script's `<img>` (x.com allows its own hosts and `data:`).
So the service worker fetches the logo (Aster's host, which answers with CORS
open and is in `connect-src` for this, or the extension's bundled file),
checks it by its bytes (PNG, JPEG or WebP; SVG only from the extension's own
files; 150 KB at most) and hands the card a `data:` URL, which the card checks
again before drawing it. Hyperliquid's logo host sends no CORS header, so
its logos aren't used on cards.

For coins Hyperliquid doesn't list, the desktop's next source: Aster's logo
list (`www.asterdex.com`, in `connect-src`: one POST of `{}`, answered with
CORS open) and its images (`static.astherus.finance`, in `img-src`). Only
plain paths on that host are kept, as the Aster adapter keeps them. Another
venue's logo is used only where it lists the coin within 20% of the price
here, as the desktop's `sameAsset` checks. Last, the logos in
`assets/tokens` ship inside the extension.

The economic calendar is the one host that isn't a venue's or a logo's:
Forex Factory's public export (`nfs.faireconomy.media`, the app's
`econ_calendar.rs` source), in `connect-src`. It sends no CORS header, so
the Calendar tab asks for it as an optional host permission, on the
trader's click, through Chrome's own prompt (`chrome.permissions.request`
for that origin alone; it is never granted at install and turns on no
content script). One read-only GET to one fixed URL (`FEED` in
`src/lib/econCalendar.ts`): no credentials, no redirects followed, 512 KB
at most, kept an hour in `chrome.storage.local`, tried again after 5
minutes when it fails. Every field is plain bounded text, as the app's
parser makes it, with no links. The tab lists USD releases only, the ones
that move crypto.

**5. Local only.** Settings and the watchlists live in
`chrome.storage.local`; quotes cached for the service worker in
`chrome.storage.session`, where the pages also keep the last market list and
prices they saw, and the Screener the hourly candles that came in, to open on
them at once. Nothing is sent anywhere but the
venues and the logo hosts.

## Consequences

- No alerts: the app has them, and with "always on" `pdd` watches them with
  the app quit. The extension asks for no `notifications` permission, and the
  service worker's 30-second alarm only paints the badge, and only when the
  badge shows a figure.
- The side panel's Screener runs the app's own screens (`packages/ui`'s
  `screens.ts`: presets, columns, filters) over each market's summary and its
  last week of hourly candles from `subscribe_market_history`, which a venue
  sends a market at a time (Hyperliquid one every 2 seconds, busiest first,
  for its rate limits): its readings fill in over a few minutes, and are kept
  for the browser session. CoinGecko's sectors and market caps aren't reached,
  so its chips are the venue's own groups.
- The economic calendar reads Forex Factory's host only once the trader
  has allowed it from the Calendar tab; until then the tab says what it would
  read and from where. Its release warnings (mockups 08d, 08e) aren't built:
  the extension has no alerts or notifications, the app does.
- The service worker's menus are in English: a service
  worker can't load a catalogue with `import()` as a page does.
- Adding a host, a key, an account, a trading command, a site granted at
  install, or a way for a content script to reach the engine is a
  security-relevant change, and the first three need a decision of their own.
- Talking to `pdd` (the app's watchlist and alerts) would
  need the daemon to accept a client with an `Origin`, which it refuses today;
  that is a separate decision.
