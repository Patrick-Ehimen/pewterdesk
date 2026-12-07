-- The Backtest page's run history: every run of a strategy, in brief - its
-- figures, a thinned equity line and the settings it ran with - so runs of
-- the same strategy can be compared (Compare) after the full run is gone
-- (`backtest_runs` keeps only each strategy's last). Each is an id and its
-- `data` (jsonb, written whole by the app), like a note. A run is market
-- data and the engine's arithmetic: it names no account, places nothing.
-- Nothing here is key material: no venue key, signature, signed payload or
-- keychain reference ever goes in.
--
-- Reached from Rust only (`apps/desktop/src-tauri/src/cloud.rs`).

create table public.backtest_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  data jsonb not null default '{}'::jsonb check (octet_length(data::text) <= 262144),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index backtest_history_by_time on public.backtest_history (user_id, updated_at desc);

create trigger touch before update on public.backtest_history
  for each row execute function public.touch_updated_at();
alter table public.backtest_history enable row level security;
alter table public.backtest_history force row level security;
create policy "own rows" on public.backtest_history for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
-- No access at all without a signed-in user.
revoke all on public.backtest_history from anon;
grant select, insert, update, delete on public.backtest_history to authenticated;
