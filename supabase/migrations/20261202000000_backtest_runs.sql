-- The Backtest page's last run of each strategy, so its results are there
-- after a restart and on another machine. One row per strategy (the app's
-- own key for it), replaced by each new run and deleted with the strategy.
-- A run is each market's candles, equity curve and trades: public market
-- data and the engine's arithmetic over it. It names no account, and
-- nothing here is key material: no venue key, signature, signed payload or
-- keychain reference ever goes in.
--
-- Reached from Rust only (`apps/desktop/src-tauri/src/cloud.rs`), which caps
-- `parts` at 8 MB as it sends it; the check here allows for Postgres
-- printing jsonb with spaces.

create table public.backtest_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  strategy_key text not null check (strategy_key ~ '^[a-z0-9-]{1,64}$'),
  -- When it ran, ms since the epoch.
  ran_at bigint not null check (ran_at > 0),
  -- The strategy's version it ran.
  version integer not null check (version >= 0),
  parts jsonb not null check (jsonb_typeof(parts) = 'array' and octet_length(parts::text) <= 12582912),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, strategy_key)
);

create trigger touch before update on public.backtest_runs
  for each row execute function public.touch_updated_at();
alter table public.backtest_runs enable row level security;
alter table public.backtest_runs force row level security;
create policy "own rows" on public.backtest_runs for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
-- No access at all without a signed-in user.
revoke all on public.backtest_runs from anon;
grant select, insert, update, delete on public.backtest_runs to authenticated;
