# Roadmap

What's left to build on `main` (as of December 30, 2026; v0.7.0). Roughly in priority
order within each section.

## 1. Trading

Orders can be placed on all five venues: Bybit and Binance (Demo Trading
accounts, and live accounts with live trading turned on), BloFin (Demo
Trading accounts only), and Hyperliquid and Aster (the connected API wallet,
once live trading is turned on for it). The engine enforces the switch
(`crates/engine/src/live.rs`) and the trader's rules (`rules.rs`) for every
order, whatever sent it.

Every venue implements all six trading operations (place, cancel and
change orders, a position's exits, leverage, margin mode), but for a
trailing stop on Hyperliquid, Aster and Binance, and the trading rules check
all five (Hyperliquid's and Aster's closed trades are built from their fills).

- **Try each venue with a real, small order.** None has placed a live
  mainnet order from the app yet: not Bybit with a live key, not Hyperliquid,
  not Aster. Hyperliquid's signing is checked against the official Python
  SDK's vectors (its leverage and order-change actions too) and Aster's
  against `eth_account` and its live API, but on each: a place and a
  cancel, changing an order's price, setting and removing a stop-loss, and
  changing leverage.
- **Aster's signed reads** (fills, closed trades, order history, funding)
  follow its docs but haven't run against Aster: check them with a
  connected account, and whether its trade fees come signed as the docs
  show.
- **Trailing stops on Hyperliquid, Aster and Binance.** Hyperliquid has
  none; Aster's and Binance's move by a percentage, which the app's price
  distance doesn't map onto exactly. Either offer the percentage there or
  leave it.
- **Aster can't attach a TP / SL to a new order**; it's set on the position
  once it's open.
- **Binance against a real account.** Its public data is checked live
  (`make rust-live`), and a made-up key is refused as it should be, but no
  key has connected yet. With a Demo Trading key first: that the UID comes
  back from Demo Trading's spot host (`/api/v3/account` on
  `demo-api.binance.com`), the account and history reads, a place and a
  cancel, a trigger order and a position's TP / SL through the Algo Service
  (`/fapi/v1/algoOrder`, whose open-order list is read whether it answers
  with the list or under `orders`), changing a limit order, leverage and
  margin mode. Then a live key with Enable Futures only, and one with
  withdrawals on (it must be refused).
- **Binance's account is polled**, every 10 seconds (about 95 request
  weight a time), not streamed: its user data stream (a listen key on the
  `/private` route) would cut that to near nothing.
- **Binance in Hedge Mode** refuses pewterdesk's orders (they're one-way);
  the key's details say so. Orders could send `positionSide` instead.
- **Live trading on BloFin.** Only Demo Trading keys connect: BloFin's
  permissions are Read, Trade and Transfer, and the one request that
  describes a key (`/api/v1/user/query-apikey`) says only whether it's
  read-only, so a live key can't be shown to have Transfer off. If BloFin
  starts saying which permissions a key has, live keys can be taken the way
  Bybit's and Binance's are (an allowlist), behind the live-trading switch.
- **BloFin against a real account.** Its public data is checked live
  (`make rust-live`), and a made-up Demo Trading key is refused as it
  should be (152401, so the signed request reaches BloFin in its shape),
  but no key has connected yet. With a Demo Trading key: the signature
  itself, the key check, the account and history reads (sizes in contracts,
  turned into base units), a place and a cancel, an IOC market order read
  back from `order-detail`, a trigger order, a position's TP / SL (one
  whole-position `order-tpsl`, changed with `amend-tpsl`) and trailing stop
  (`callbackSpread`), changing a limit order, leverage and margin mode.
- **BloFin in Hedge Mode** places nothing: BloFin ignores `reduceOnly`
  there, so an exit could open a position. The key's details say so.
- **BloFin's fills** don't say whether they opened or closed a position;
  one that realised P&L is taken to have closed. They don't say maker or
  taker either, and its funding bills name no rate.
- **Paper trading** (Hyperliquid and Aster, on the Trade page) only moves
  while the app runs and the venue is on screen, and fills at the best bid
  and ask only; trading rules aren't checked on paper orders.

## 2. Designed screens not built yet

From the local design mockups (`design/screens/`, gitignored).

- **Funding arbitrage** (20), **smart order routing** (38), **spread
  trading** (39) - possible now that five venues trade (the multi-venue
  ticket is a first step).
- **Venue health** (42), **chain switcher** (44, 45).
- **To check against the designs:** order ladder / DOM (06, now built as
  the price ladder), scaled and TWAP orders (15, now algos), hotkeys (16),
  liquidation heatmap (19). Some related
  code exists for each; how far it matches the designs hasn't been checked.
- **Not to be built as designed:** Transfer (41) and Gas top-up (47) move
  funds. The signing surface must never include withdraw or transfer
  (`CLAUDE.md`).

Built since the first version of this list: the command palette (17), the
CLI panel, Multi-chart (22), the price ladder and merged book, the order
flow tools and marked levels on the charts, the multi-venue ticket, Top
traders, Ideas, notes, PewterDesk AI, Plan & journal (in PewterDesk Cloud,
ADR 0004), the redesigned Trading rules, Backtest & Bots, and the app tour.

## 3. The price chart

The price chart is OpenAlgo Charts (`openalgo-charts`, `OpenAlgoChart`) on the
Trade page, every multi-chart cell and popped-out charts.

- **Untried in the running app:** the snapshot button in the Tauri webview,
  "Fill the workspace", popped-out chart windows, and drawings syncing
  between two charts of one market.
- **The library's own dialogs** (indicator settings, chart settings, the
  indicator picker) are English only; it takes a translation callback.

## 4. Desktop features (Rust side)

From `.claude/prd-rust-desktop-features.md`. Built: keychain storage
(with the macOS vault), native notifications, the tray, single instance,
the floating windows' global shortcuts, auto-update
(`tauri-plugin-updater`, signed, installed only from the About dialog), and
deep links (`pewterdesk://market`, which only shows a market).

- **Local persistence** - watchlists and settings in SQLite rather than
  browser storage. The engine's event log is there already (`crates/store`,
  `rusqlite`).
- **Autostart on login** (`tauri-plugin-autostart`).

## 5. Open questions and loose ends

- **Limit orders priced through the market** fill at once, as the exchange
  executes them; the ticket only warns. Pick one: offer "place as a stop
  order", drop the warning, or add post-only, which the price ladder and the
  algos have and the ticket doesn't.
- **Share card dates.** The footer shows one date. A closed trade can now
  carry its opening time (`opened_at`, where it's known), so its card could
  show "Start | End"; an open position still has none.
- **Bybit logo list** (`/v5/asset/exchange/query-coin-list`) is unverified
  with a demo key and with a contract-trading-only key.
- **Untested in the running app:** the float window (stays on top, Spaces,
  full screen, dragging, snapping, hotkey, hidden from screen sharing),
  native notifications, the liquidation notice's placement, TP/SL on a new
  Bybit demo order, and the share buttons.
- **Translations.** The newer pages (Top traders, Ideas, the Plan page's,
  notes, the tour, the multi-venue ticket) show in English in the other
  seven languages.
- **CI doesn't check Rust.** Formatting and clippy had drifted by v0.7.0 and
  were cleared just after it; run `make check-all`, or add it to CI.
- **Housekeeping:** three open Dependabot PRs (#67, #84, #85), and the lite
  edition (#76), open since early December. The local `feat/tealchart`
  branch, a trial OpenAlgo Charts replaced, can go.

## 6. Algos and the `pd` command line

The engine (routing and the trading gate), algo orders (chaser, TWAP,
scaled, iceberg, swarm), native venue algos and venue-side protection, the
`pdd` daemon with the `pd` command line, and bots with the backtester are
built (`docs/bots/plan.md`, Phases 0 to 4, ADR 0003). Each phase still
awaits its exit check in the running app; Phases 5 and 6 (strategy
scripts, remote `pdd`, multi-venue strategies) aren't started.

## 7. Web terminal

`apps/terminal` (ADR 0006) has market data and paper trading, no keys.
Trading from the browser would need a decision of its own: where the key
lives and how it signs.

## 8. Chrome extension, tablet and watch server

- **The Chrome extension** (`apps/extension`, ADR 0007) is read-only and
  loaded unpacked from a local build; CI doesn't build it.
- **The Android tablet app** builds from the desktop's tree
  (`make android-apk`). Releases don't include it.
- **The watch server** (ADR 0005, proposed) isn't started. Until it is,
  alerts on followed traders stop when the app quits, and nothing goes to
  Telegram.

## Suggested next steps

1. A small live order on each venue, from the app: place, change, cancel,
   a stop-loss set and removed, and a leverage change.
