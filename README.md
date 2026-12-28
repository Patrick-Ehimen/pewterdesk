# pewterdesk

A non-custodial, multi-venue crypto derivatives trading terminal. Desktop
first (macOS, Windows, Linux, and Android tablets), with a read-only web
terminal beside it.

There is no backend on the trading path. The app talks straight to each
exchange's API from your own machine. Keys stay in your OS keychain and are
only ever handled in Rust. The one hosted piece is **PewterDesk Cloud**, an
optional Supabase project that keeps what you *write*: your trading plan,
journal, ideas, notes and AI chats. It never holds a key, a signature or an
order (see [PewterDesk Cloud](#pewterdesk-cloud-supabase) below).

Rust venue adapters, signing and key handling, with a TypeScript/React UI and
Tauri 2 in between.

> **Status: v0.6.0, pre-1.0.** Orders work on all five venues, but this is
> young software that moves money. Start on a Demo Trading account (Bybit,
> Binance, BloFin) or in paper mode (Hyperliquid, Aster), and keep live sizes
> small. What's still unverified against real accounts is listed in
> [docs/roadmap.md](docs/roadmap.md).

## Contents

- [Venues](#venues)
- [What's in the app](#whats-in-the-app)
- [Why it's built this way](#why-its-built-this-way)
- [Architecture](#architecture)
- [Repository layout](#repository-layout)
- [Download](#download)
- [Getting started](#getting-started)
- [PewterDesk Cloud (Supabase)](#pewterdesk-cloud-supabase)
- [Running things](#running-things)
- [Checks, tests and CI](#checks-tests-and-ci)
- [Security](#security)
- [Documentation](#documentation)
- [License](#license)

## Venues

| Venue | Market data | Account and orders | How you connect |
| --- | --- | --- | --- |
| **Hyperliquid** | perps, HIP-3 builder perps, HIP-4 outcome odds | live (switch on per account), or paper | an API (agent) wallet your main wallet approves |
| **Aster** | perps | live (switch on per account), or paper | an API wallet Rust creates, perps only, withdrawals off |
| **Bybit** | linear perps | Demo Trading, and live with the switch on | an API key that can't move funds |
| **Binance** | USDⓈ-M perps, crypto and TradFi | Demo Trading, and live with the switch on | an HMAC API key, futures on, nothing that moves funds |
| **BloFin** | USDT-M and USDC-M perps | Demo Trading only | a Demo Trading API key |

Every venue does all six trading operations: place, cancel and amend orders,
set a position's TP / SL / trailing stop, leverage, and margin mode.
Hyperliquid, Aster and Binance have no trailing stop. Nothing in the app can
withdraw, transfer, or approve a key.

Read-only data sources sit beside the venues: CoinGecko, OKX (liquidations
and lead traders), Hyperliquid's leaderboard, news RSS feeds, Tree News and
Phoenix News, Forex Factory's calendar, Alternative.me's Fear & Greed index,
exchange listing notices and FX rates. Each one is reached from Rust only, on
fixed hosts.

## What's in the app

**Trading**
- A dockable workspace with presets (Default, Order flow, Fundamental,
  Multi-venue, Tablet) and saved layouts: markets, chart, order book, trade
  tape, order ticket, positions, orders and history, and the account (one
  venue, or every venue's balances together).
- OpenAlgo Charts with the app's own toolbar, drawing tools (price action
  tools, templates, timeframe visibility), a volume profile, footprint
  candles, an order book heatmap, news badges, prices in another currency,
  bar replay with a practice account, and shareable chart links.
- A multi-chart page with linked colour groups, plus pop-out chart windows.
- Order flow: a price ladder (click to trade, off by default), a merged
  book across venues, and a recorder that keeps six hours of books and
  trades.
- A multi-venue ticket that places one coin's order on several venues,
  each sized to its own account.
- Algo orders, run by the engine: chaser, TWAP (on this machine, or
  Hyperliquid's own), scaled ladder, iceberg and swarm.
- A command palette (`buy 100 hype at 38.2`, `twap sell 10 eth over 30m`,
  function codes like `BTC GP`), a CLI panel, and a floating always-on-top
  window. Every order is previewed and confirmed.
- Paper trading on Hyperliquid and Aster, which have no demo.

**Guard rails**
- A per-account live-trading switch, enforced in Rust. It's off by default,
  and turning it on re-checks that the stored key is trade-only.
- Trading rules per account: daily loss, drawdown, risk per trade, position
  size, trades a day, trading hours, a news blackout, a cool-off after
  losses, and "no bots". Loosening a rule waits until 00:00 UTC.
- An append-only event log of every routed command, gate decision and venue
  answer.

**Research**
- Screener with a technical rating, saved screens, sentiment, trending
  sectors and token details.
- Maps: views in nine groups (RSI and market heatmaps,
  liquidations, open interest, funding across venues, breadth, scanners,
  regime, a pump / dump watch, and your own edge by hour and market).
- News (RSS, Bybit announcements, a calendar view), a live news wire, the
  economic calendar, event odds, and a macro monitor.
- Top traders: Hyperliquid's and OKX's leaderboards, trader pages, and
  following with alerts. It only watches and never copies a trade.
- **PewterDesk AI**: a market analyst on Claude, Gemini, ChatGPT, Mistral or
  OpenRouter's free models, using your own API key. It reads market data and news through read-only
  tools and marks its levels on the chart. It reads your account only with
  account access switched on.

**Strategies and bots**
- Backtest & Bots: strategies drawn as a graph of nodes (or ready-made
  ones), backtested on the venue's candles, with analytics, optimisation,
  robustness / overfitting checks, run comparison and report export.
- Bots made from a backtest. A bot paper trades for 7 days before it can go
  live (straight away on a Demo Trading account). It has its own limits,
  limits across all bots, and a drift guard. Its orders go through the same
  router, switch and rules as the ticket.

**Your own records** (in PewterDesk Cloud once you sign in)
- Plan & journal: trading plan and playbook builders, a daily check-in, a
  journal with per-trade pages, insights and review.
- Ideas: theses with key levels, level alerts and a track record.
- Notes: a block editor, also in a floating window, with pictures and
  `[[links]]`.

**Desktop extras**
- A menu-bar (tray) item with today's P&L, desktop notifications with a
  sound per kind, and on-device dictation (macOS, hold right Option).
- An app tour, eight interface languages, themes, a display currency, and
  signed auto-updates.
- `pdd`, an "always on" daemon that keeps algos, bots and market alerts
  running with the app quit, and `pd`, a command line that trades through
  it.

## Why it's built this way

- **No backend for trading.** Requests go from your machine to the
  exchange. There is no pewterdesk server between you and the venue to
  trust, breach, or go down. The optional cloud store is off the trading
  path entirely (ADR 0004).
- **No custody, and keys stay in Rust.** Keys live in the OS keychain,
  never on disk, in env vars or in logs. The adapters, signing included, are
  Rust, so the webview never holds a key. What's stored is a venue's
  trade-only delegated key, not your main wallet key
  ([ADR 0001](docs/adr/0001-venues-in-rust.md)).
- **One gate for every order.** The ticket, palette, ladder, floating
  window, algos, bots, `pd` and the daemon all send through the engine's
  router. It checks the live-trading switch and your trading rules, logs
  the command, and gives the order a client id before anything is signed
  (ADR 0003 and `docs/bots/safety.md`).

## Architecture

```
                 ┌──────────── apps/desktop (Tauri 2) ────────────┐
 React frontend ─┤ Tauri commands ─→ crates/engine (router + gate) │──→ crates/exchange-<venue> ──→ venue APIs
 (packages/ui,   │                     │         └─ crates/store   │         │
  packages/core) │                     └─ algos, bots (strategy)   │         └─ crates/net (sockets, HTTP, clock)
                 │ crates/keychain (KeychainKeySource)             │
                 │ cloud.rs ─────────────────────────────────────────────→ PewterDesk Cloud (Supabase)
                 └─────────────────────────────────────────────────┘
 apps/daemon (pdd) ── the same engine, headless, on a Unix socket + 127.0.0.1 WebSocket ←── apps/cli (pd), the app
 apps/terminal ───── the same frontend over crates/wasm (adapters as WebAssembly, read-only, no keys)
```

**The one rule:** `crates/core` owns the cross-cutting contracts, the
`ExchangeAdapter` trait, the domain types (`Order`, `Position`, `Market`,
…) and `KeySource`. Every venue crate implements the trait and depends on
`core`, never the reverse. The frontend reaches venues only through Tauri
commands, and its TypeScript types are generated from Rust by ts-rs
(`make rust-bindings`), so the two sides can't disagree about the wire
format. Adding a venue is a new crate, not a rewrite of the UI. To start
one, use the [`add-exchange-adapter`](.claude/commands/add-exchange-adapter.md)
scaffold.

## Repository layout

```
crates/core                  domain types, ExchangeAdapter, KeySource, account naming
crates/engine                router and trading gate (live switch, rules), algos, bots
crates/strategy              strategies (templates and node graphs), indicators, backtester
crates/store                 the event log and candle recorder (SQLite)
crates/sim                   SimVenue, an adapter fed order books, for testing algos
crates/protocol              pdd's JSON-RPC protocol and the command language
crates/link                  pd's and the app's connection to pdd; the LaunchAgent
crates/keychain              the OS keychain bridge and KeychainKeySource
crates/net                   how venue clients connect, natively or in a browser
crates/calendar              the economic calendar
crates/traders               Hyperliquid's and OKX's top traders (read-only)
crates/wasm                  the venue adapters as WebAssembly, for the web terminal
crates/exchange-<venue>      hyperliquid, aster, bybit, binance, blofin
packages/core                generated TS domain types, the SecretStore contract
packages/ui                  shared React components, i18n, chart wrapper
apps/desktop                 the shipped app: Tauri shell (src-tauri/) and React frontend
apps/daemon                  pdd, the engine headless
apps/cli                     pd, the command line
apps/terminal                the web terminal (market data and paper trading only)
apps/web                     the landing site (home, Features, Security, Download) and /x/<id> shared charts
supabase                     PewterDesk Cloud's schema (migrations/) and setup guide
docs                         ADRs, the engine / algo / bot design, roadmap
```

The root `Cargo.toml` is a workspace over `crates/*`, `apps/daemon`,
`apps/cli` and `apps/desktop/src-tauri`. Build output goes to the root
`target/`. JS packages are consumed from source (`main` / `types` point at
`./src/index.ts`), and the tsconfigs deliberately have no `references`.

## Download

Installers are on the
[releases page](https://github.com/Patrick-Ehimen/pewterdesk/releases):
`.dmg` (Apple Silicon and Intel), `.exe` / `.msi`, and `.AppImage` / `.deb` /
`.rpm`. They need macOS 13 (Ventura) or later, Windows 10 or later, or Linux
with WebKitGTK 4.1 (Ubuntu 22.04 or newer). Installed builds update
themselves: a new version downloads in the background, and it installs only
when you click Restart in the About dialog, once its signature checks out.

## Getting started

You need:

- **Node ≥ 22.12** and **pnpm 9** (`corepack enable`; the repo pins
  `pnpm@9.15.9`).
- **A Rust toolchain** from [rustup](https://rustup.rs) for the desktop app,
  `pd` / `pdd`, the web terminal's WebAssembly, and anything under `crates/`.
- Optionally, a **Supabase project** for PewterDesk Cloud (below). Without
  one the app runs fully, and the cloud-backed pages say there's no cloud.

```sh
make install   # resolve the workspace and enable the git hooks
make doctor    # check node, pnpm, cargo and tauri all work
make dev       # the desktop app in a native window
```

The first `make dev` compiles the whole Rust dependency tree, which takes a
few minutes. Later runs start in seconds. On macOS, run `make dev-cert`
once per machine. It creates a local "PewterDesk Dev" signing certificate,
so the keychain's "Always Allow" survives rebuilds instead of prompting on
every one.

Run `make` on its own for the full menu. The Makefile is a thin wrapper over
pnpm and cargo, so it can't drift from the underlying scripts.

## PewterDesk Cloud (Supabase)

PewterDesk Cloud is a Supabase project (Postgres behind PostgREST, with its
Auth and Storage). It holds:

| Table | What it holds |
| --- | --- |
| `plans`, `playbooks`, `journal_days`, `trade_notes` | the Plan & journal page |
| `ideas` | the Ideas page |
| `notes` | the notes panel |
| `ai_chats` | PewterDesk AI's chats and transcripts |
| `notifications` | the notification centre |
| `backtest_runs`, `backtest_history` | each strategy's last backtest, and every run in brief |
| `shares` | shared charts, the one thing anyone with a link can read |

There are also two storage buckets: a private `journal` bucket (screenshots
and note pictures) and a public `shares` bucket (chart images).

How it's protected:

- Sign-in is a code sent by email. The refresh token is kept in the
  keychain, and the access token only in memory.
- The app reaches the cloud from Rust only (`cloud.rs`), at one URL fixed
  when the app is built. Rust builds every request, from a fixed list of
  tables and columns.
- Every row is its owner's alone, by forced Row Level Security, with
  nothing granted to `anon`.
- Venue keys, signatures and orders never go to the cloud.

To set up your own project, follow [supabase/README.md](supabase/README.md).
In short:

```sh
supabase link --project-ref <ref>
supabase db push                        # applies supabase/migrations/*.sql
cp .env.cloud.example .env.cloud        # then fill in the URL and anon key
```

`.env.cloud` is gitignored. Every `make` target exports it to cargo and
Tauri, so the project is fixed at build time. Release builds take the same
two values (`PEWTERDESK_CLOUD_URL`, `PEWTERDESK_CLOUD_KEY`) as CI variables,
and so does the landing site's Vercel project, for `/x/<id>`.

## Running things

| Command | What it runs |
| --- | --- |
| `make dev` | the desktop app in a native window (needs Rust) |
| `make dev-ui` | the desktop frontend in a browser on port 1420, no Rust. Anything that needs Tauri IPC won't work there |
| `make dev-terminal` | the web terminal on port 5180 (builds `crates/wasm` first; `make wasm` alone after changing Rust) |
| `make dev-web` | the landing site, linking to the local terminal |
| `make daemon` | builds `pd` and `pdd` (release). Then run `target/release/pd daemon install` and `pd pair` |
| `make bundle` | a distributable desktop build (`.app` / `.dmg` on macOS) |
| `make android-dev` / `android-apk` | the Android tablet app (`make android-init` once first) |
| `make stop` | kills a stray Vite server holding port 1420 |

**Stopping.** Closing the window keeps the app in the menu bar on macOS and
Windows. Quit from the tray or app menu to stop it, and `tauri dev`'s Vite
server goes with it. Vite uses `strictPort`, so an orphaned server makes the
next start fail rather than pick another port: `make stop` clears it.

**Always on.** With `pdd` installed and paired, set Settings › Advanced ›
Always on. The app's trading and algo commands then go to `pdd`, which
keeps algos, bots and market alerts running after you quit. Use
`PEWTERDESK_HOME=<dir>` to keep a development daemon's files apart.

**Web terminal.** `apps/terminal` runs the desktop frontend over the Rust
adapters compiled to WebAssembly, in a Web Worker that reaches the venues
from the browser. It has market data and paper trading only, works on
screens 1024px and wider, and takes no keys
([ADR 0006](docs/adr/0006-web-terminal.md)). The landing site's "Open
terminal" links to it at `VITE_APP_URL`.

## Checks, tests and CI

| Command | What it does |
| --- | --- |
| `make check` | what CI runs, in CI's order: lint (Biome), typecheck, test (Vitest), build |
| `make check-all` | `check`, plus `cargo fmt --check`, clippy with warnings as errors, `cargo test`, and a check that the generated TS types aren't stale |
| `make rust-bindings` | regenerates `packages/core/src/generated/` after changing `crates/core`, `protocol` or `strategy`. Never edit those files by hand |
| `make rust-live` | read-only tests against all five venues' mainnets and the top-traders sources (needs the network, no key) |
| `cargo test -p pewterdesk-keychain -- --ignored` | the keychain tests that touch the real OS store |

CI ([ci.yml](.github/workflows/ci.yml)) covers the TypeScript side only, so
run `make check-all` before a PR that touches Rust. Pushing a `v*` tag runs
[release.yml](.github/workflows/release.yml). It builds signed installers
for every platform and the updater's `latest.json`.

**Git hooks.** `make install` points `core.hooksPath` at
[.githooks/](.githooks). The one hook, `pre-commit`, runs `pnpm lint` and
the workspace typecheck. `make hooks-off` turns it off, and `--no-verify`
skips it once. It is not a substitute for CI. `pnpm fix` and
`make rust-fmt` fix formatting.

## Security

Some code needs a review against
[.claude/commands/security-review.md](.claude/commands/security-review.md),
and a "Security-relevant changes" section in the PR description:

- the keychain bridge
- onboarding and every venue's signing code
- the `ExchangeAdapter` trait, the router, and the Tauri trading commands
- the live-trading switch and trading rules
- the daemon and its protocol
- every data source and the cloud store
- the updater
- the webview CSP

[CLAUDE.md](CLAUDE.md) lists each area and its rules. The reasoning is in
[ADR 0001](docs/adr/0001-venues-in-rust.md), and the engine's binding rules
are in `docs/bots/safety.md`. The landing site's
Security page restates the key rules, so a change to key handling may mean
a change there too.

If you find a vulnerability, report it privately to the maintainer rather
than in a public issue.

## Documentation

- [CONTRIBUTING.md](CONTRIBUTING.md): setup, rules and PR conventions
- [docs/adr/](docs/adr/README.md): architecture decisions (venues in Rust,
  launch venues, the web terminal; the engine and daemon, the hosted store
  and the watch server are kept locally for now)
- `docs/bots/` (local, not in the repo): the engine, algos, bots,
  `pd` / `pdd`, the build plan and the safety rules
- [docs/roadmap.md](docs/roadmap.md): what's left, and what's unverified
- [supabase/README.md](supabase/README.md): setting up PewterDesk Cloud
- [.claude/brand/BRAND.md](.claude/brand/BRAND.md): colours, type and the
  brand's rules

## License

MIT - see [LICENSE](LICENSE).
