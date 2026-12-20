# Architecture decision records

One file per decision, numbered in order. A later record can amend an earlier
one; both say so at the top.

| ADR | Decision | Status |
| --- | --- | --- |
| [0001](0001-venues-in-rust.md) | Venue adapters run in Rust, with trade-only keys | accepted, amended by 0002 |
| [0002](0002-launch-venues.md) | Launch with Hyperliquid and Aster only | accepted |
| [0003](0003-bot-engine-daemon.md) | A Rust trading engine, run headless as a daemon, for algos and bots | proposed |
| [0004](0004-hosted-journal.md) | A hosted store (Supabase) for the plan and journal; trading keeps no backend | accepted |
| [0005](0005-watch-server.md) | A watch server, always on and free, for alerts, trader tracking and Telegram | proposed |
| [0006](0006-web-terminal.md) | The web terminal runs the Rust adapters as WebAssembly, with no keys for now | accepted |
| [0007](0007-chrome-extension.md) | A read-only Chrome extension over the web terminal's engine | proposed |
