# 0006 - The web terminal runs the Rust adapters as WebAssembly

- Status: accepted
- Date: 2026-12-17

## Context

0001 left the web version open: the Rust adapters couldn't run there as they
were, and it named three things in the way - a WASM build or a second
implementation, a browser-wallet signer, and a proxy for CORS.

We checked the last one first. Hyperliquid, Aster, Bybit, Binance and BloFin
all answer a browser's cross-origin requests (December 2026), so market data
needs no proxy.

## Decision

**1. One implementation.** `crates/wasm` builds the same venue crates for the
browser. What differs between a machine and a browser (sockets, HTTP clients,
timers, clocks, background tasks) is in `crates/net` alone, so a venue crate
is written once. The frontend is the desktop's too: `apps/terminal` installs
a backend behind `apps/desktop/src/api/shell.ts` that answers the same
commands with the same JSON.

**2. No server between the page and the venue.** The adapters run in a Web
Worker in the trader's own tab. One exception carries no trading data:
Hyperliquid's coin logos come through the site's own `/logos` path, because
their host doesn't let other sites read them.

**3. No keys, for now.** The adapters get no `KeySource`, and `crates/wasm`
has no command that trades, reads an account or takes a key. Orders go to the
paper account. A browser has no keychain, so how (and whether) a web page may
hold a trade-only key is a decision of its own, to be made before any of that
is added.

**4. A site of its own.** The terminal is served from its own origin
(`app.` under the domain), apart from the landing site, so nothing on one can
read the other's storage.

## Consequences

- The page's CSP has to name the venues' hosts in `connect-src`, where the
  desktop's names none. It is also what stops a redirect to another host: a
  browser follows redirects by itself.
- A venue that stops allowing cross-origin requests stops working on the web,
  though not on the desktop.
- A browser doesn't say whether a failed request reached the venue, so
  `never_sent` is always false there.
- What the desktop's shell reads from other sources (news, the calendar,
  CoinGecko, PewterDesk Cloud, the analyst) isn't on the web yet.
- Big screens only: under 1024px the page says so instead.
