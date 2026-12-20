# Contributing to pewterdesk

Thanks for taking a look. pewterdesk is a non-custodial trading terminal
that places real orders on five venues, so the rules below are mostly about
keeping keys safe, keeping every order behind one gate, and keeping the
Rust/TypeScript boundary clean. Read the [README](README.md) and
[ADR 0001](docs/adr/0001-venues-in-rust.md) first; they explain why the code
is shaped the way it is.

## Setup

You need Node >= 22.12, pnpm 9 (`corepack enable`), and a Rust toolchain from
[rustup](https://rustup.rs) for anything under `crates/`, `apps/desktop`,
`apps/daemon`, `apps/cli` or the web terminal. PewterDesk Cloud is optional:
copy `.env.cloud.example` to `.env.cloud` and point it at your own Supabase
project ([supabase/README.md](supabase/README.md)), or leave it out and the
cloud-backed pages say there's no cloud.

```sh
make install   # install the workspace and enable the git hooks
make doctor    # confirm node, pnpm, cargo and tauri all work
make dev       # run the desktop app in a native window
make dev-ui    # or: the desktop frontend in a browser, no Rust needed
make dev-cert  # macOS, once: stops keychain prompts on every rebuild
```

Run `make` on its own for every target. The Makefile only wraps pnpm and
cargo, so either works.

## Before you open a PR

```sh
make check-all
```

`make check` is what CI runs: lint (Biome), typecheck, test, build. CI does
not build or test the Rust side yet, so `check-all` adds `cargo fmt --check`,
`clippy -D warnings`, `cargo test`, and a check that the generated TS types
are up to date. If you touched `crates/`, `apps/daemon`, `apps/cli` or
`src-tauri/`, run it: nothing else will catch a broken Rust build.

The pre-commit hook runs lint and typecheck. `pnpm fix` and `make rust-fmt`
fix formatting.

Some tests are skipped by default because they touch real systems:

```sh
cargo test -p pewterdesk-keychain -- --ignored   # the real OS keychain
make rust-live                                   # every venue's mainnet, read-only
```

## Architecture rules

- **`crates/core` owns the contracts.** The `ExchangeAdapter` trait, the
  domain types and `KeySource` live there and nowhere else. Venue crates
  depend on `core`, never the other way round.
- **Adding a venue means adding a crate.** It goes in
  `crates/exchange-<venue>`, implements `ExchangeAdapter`, and connects only
  to its own hosts and explicitly configured RPC endpoints.
- **The frontend reaches venues only through Tauri commands.** `packages/ui`
  and `apps/*` never import a venue crate or call a venue's API.
- **Every order goes through the engine's router.** `crates/engine` is the
  only caller of an adapter's trading methods: the ticket, palette, ladder,
  algos, bots, `pd` and the daemon all reach a venue through it, so the
  live-trading switch, the trading rules and the event log always apply.
  Rules for the engine, daemon and `pd` are in
  `docs/bots/safety.md` and are binding.
- **Venue crates take the network from `crates/net`**, never from tokio or
  std directly, so the same adapters build for the web terminal
  (`crates/wasm`).
- **Generated types are never edited by hand.** `packages/core/src/generated/`
  comes from ts-rs. Change the Rust, run `make rust-bindings`, and commit the
  result. The serde attributes are the IPC wire format, so renaming a field
  breaks the frontend.
- **No tsconfig `references`.** Packages are consumed from source
  (`main`/`types` point at `./src/index.ts`). Project references make a clean
  checkout fail to typecheck.

## Security-sensitive code

These areas need a review against the
[security checklist](.claude/commands/security-review.md), and the PR
description must call them out under a **Security-relevant changes** heading.
[CLAUDE.md](CLAUDE.md) lists every one with its rules; the main ones:

- `crates/keychain` (and the app's commands over it, `keychain.rs`): the only
  place key material is stored. Keys never touch disk, env vars or logs, and
  nothing reads a key back to JS.
- Onboarding (`wallet.rs`, `bybit_key.rs`, `binance_key.rs`, `blofin_key.rs`,
  `browser_connect.rs`) and the signing code in any `crates/exchange-<venue>`.
  Hold keys only as `Zeroizing`, and only for the signing call. Test
  signatures against known vectors from the venue's official SDK.
- The `ExchangeAdapter` trait, the engine's router and gate (`live.rs`,
  `rules.rs`), algos and bots, and the Tauri trading commands. Together they
  are the whole signing surface: place, cancel and amend orders, set a
  position's exits, leverage and margin mode. Never add withdraw, transfer,
  key approval, or anything that signs caller-supplied bytes or typed data.
- `pdd`, its protocol, `crates/link` and `pd`: a new protocol method,
  listener or way to pair.
- Every data source (CoinGecko, news, the news wire, the calendar, top
  traders, AI providers...), PewterDesk Cloud (`cloud.rs` and
  `supabase/migrations/`), the updater, and the web terminal's CSP.
- The webview CSP in `apps/desktop/src-tauri/tauri.conf.json`. `connect-src`
  stays `'self'`, IPC and WalletConnect's relay and verify hosts - never a
  venue.

Onboarding stores a venue's trade-only delegated key (a Hyperliquid agent
wallet, an Aster API wallet with withdrawals off, a Bybit or Binance API key
that can't move funds, a BloFin Demo Trading key), never a user's main
wallet key.

If you find a vulnerability, please report it privately to the maintainer
rather than opening a public issue.

## UI conventions

- **Strings:** every user-facing string goes through `t("key")` from
  `@pewterdesk/ui`. Add the key to `packages/ui/src/i18n/locales/en.ts` and to
  all seven other locales; the typecheck fails until every language has it.
  Never call `t` at module scope.
- **Colors:** use only the `--pd-*` variables from
  `.claude/brand/pewterdesk-tokens.css`, never raw hex. Brass is the accent
  and never means buy, sell or PnL; green and red are for market data only.
  See `.claude/brand/BRAND.md`.

## Commits and PRs

- Branch off `main` (`feat/…`, `fix/…`, `chore/…`) and open a PR.
- Commit messages follow Conventional Commits with a scope:
  `feat(hyperliquid): trade tape and market stats streams`,
  `fix(desktop): …`, `chore: …`.
- Keep PRs to one concern, and say in the description what you ran to test it.
- Keep the docs in step: a change to what the app does may need the README,
  `CLAUDE.md`, `docs/` or the landing site's Security page changed in the
  same PR, and a new cloud table needs `supabase/README.md`.

## License

By contributing you agree that your contributions are licensed under the
[MIT License](LICENSE).
