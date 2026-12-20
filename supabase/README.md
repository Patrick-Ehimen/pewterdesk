# PewterDesk Cloud (Supabase)

The hosted store for what the trader writes: the Plan page (trading plan,
playbooks, the journal, trade notes and their screenshots), the Ideas page,
the notes panel (and its pictures), PewterDesk AI's chats, the notification
centre, the Backtest page's runs, and shared charts. It is never on the
trading path and never holds key material - no venue key, signature, signed
payload or keychain reference. Why it's Supabase and what it may hold:
[ADR 0004](../docs/adr/0004-hosted-journal.md). The app reaches it from Rust
only (`apps/desktop/src-tauri/src/cloud.rs`).

## What the migrations create

| Migration | Tables / buckets |
| --- | --- |
| `20261104000000_journal.sql` | `plans`, `playbooks`, `journal_days`, `trade_notes`; the private `journal` bucket (PNG / JPEG) |
| `20261106000000_ai_chats.sql` | `ai_chats` |
| `20261107000000_notifications.sql` | `notifications` |
| `20261114000000_ideas.sql` | `ideas` |
| `20261116000000_notes.sql` | `notes` (pictures go in `journal`) |
| `20261202000000_backtest_runs.sql` | `backtest_runs` (each strategy's last run) |
| `20261207000000_backtest_history.sql` | `backtest_history` (every run in brief, for Compare) |
| `20261209000000_shares.sql` | `shares`, the public `shares` bucket, and `shared_chart(id)` |

Every table has Row Level Security enabled and forced, each row readable and
writable by its owner only, and nothing granted to `anon`. The one
exception is a shared chart: anyone with its link can read that one share,
through `shared_chart`, which takes an exact id (shares can't be listed).

## Set up a project

1. Create a project at [supabase.com](https://supabase.com) (or self-host).
2. Apply the schema, either with the CLI:

   ```sh
   supabase link --project-ref <ref>
   supabase db push
   ```

   or by pasting `migrations/*.sql`, in order, into the SQL editor. This
   creates the ten tables and two buckets above. An existing project only
   needs the migrations it hasn't had yet: `supabase db push` works that
   out; by hand, apply the newer files in order.
3. **Authentication → Providers → Email**: on. Turn "Confirm email" on.
4. **Authentication → Email Templates → Magic Link** (and **Confirm
   signup**): the app signs in with a code, not a link, so the template must
   include the code, for example:

   ```html
   <h2>Your PewterDesk sign-in code</h2>
   <p>{{ .Token }}</p>
   ```

5. **Authentication → URL Configuration**: nothing is needed; no link is
   followed.
6. Project Settings → API: copy the project URL and the `anon` public key.

## Build the app against it

The project is fixed at build time. Put the two values in `.env.cloud` at
the repo root (gitignored; see `.env.cloud.example`), which every `make`
target passes on to cargo and Tauri:

```sh
PEWTERDESK_CLOUD_URL=https://<ref>.supabase.co
PEWTERDESK_CLOUD_KEY=<anon key>
```

or export them in the shell before `cargo` / `tauri` builds. Release builds
need them as CI variables. A build without them runs normally, and the Plan
page says there's no cloud.

The anon key is public by design: it identifies the project, and every table
refuses it (`revoke all ... from anon`). What protects the data is Row Level
Security, with each user's own session.

## Changing the schema

Add a new file under `migrations/` (never edit an applied one). If the page
gets a new collection or column, `cloud.rs`'s `Collection` and `row` must
allow it explicitly - and that is a security-relevant change (CLAUDE.md).

## Shared charts' page (Vercel)

A shared chart's link is `https://pewterdesk.vercel.app/x/<id>`, served by
the landing site's function (`apps/web/api/x.ts`; `apps/web/vercel.json`
rewrites `/x/<id>` to it). On the Vercel project (its root directory
`apps/web`), set **Environment Variables** `PEWTERDESK_CLOUD_URL` and
`PEWTERDESK_CLOUD_KEY` to the same project URL and `anon` key as
`.env.cloud`, then redeploy. Without them every link says the chart isn't
shared.
