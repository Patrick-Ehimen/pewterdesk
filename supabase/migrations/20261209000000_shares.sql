-- Shared charts: a picture of a chart, with its drawings, that anyone with
-- the link can see (`pewterdesk.vercel.app/x/<id>`), as TradingView's chart
-- images are shared. The first thing in PewterDesk Cloud readable without
-- signing in, and only this way:
--
-- - The table is its owner's alone, as every other table is (Row Level
--   Security, forced; nothing granted to anon). The public page reads one
--   share through `shared_chart(id)`, by its exact id - ten random letters
--   and digits Rust picked - so shares can't be listed or searched.
-- - The image is in the public `shares` bucket under `<id>.png`. Anyone
--   with the address can fetch it (that's what a link preview needs); a
--   bucket that's public still lists nothing to anon. Only the owner of the
--   share named by the file can upload or delete it.
-- - A share holds the picture and plain labels (venue, market, symbol,
--   interval, the picture's size): never an account, a position or a key.
--   The app draws the picture without the account's lines.

create table public.shares (
  id text primary key check (id ~ '^[A-Za-z0-9]{10}$'),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  data jsonb not null check (jsonb_typeof(data) = 'object' and octet_length(data::text) <= 4096),
  created_at timestamptz not null default now()
);

create index shares_by_owner on public.shares (user_id, created_at desc);

alter table public.shares enable row level security;
alter table public.shares force row level security;
create policy "own rows" on public.shares for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
revoke all on public.shares from anon;
grant select, insert, delete on public.shares to authenticated;

-- One share, by its exact id, for the public page. Nothing else of the
-- table is reachable without signing in.
create function public.shared_chart(share_id text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('id', s.id, 'data', s.data, 'created_at', s.created_at)
  from public.shares s
  where s.id = share_id and share_id ~ '^[A-Za-z0-9]{10}$'
$$;
revoke all on function public.shared_chart(text) from public;
grant execute on function public.shared_chart(text) to anon, authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('shares', 'shares', true, 5242880, array['image/png'])
on conflict (id) do nothing;

-- `<id>.png`, where `<id>` is a share of the signed-in user's own.
create policy "own share images: write" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'shares'
    and name ~ '^[A-Za-z0-9]{10}\.png$'
    and exists (
      select 1 from public.shares s
      where s.id = split_part(name, '.', 1) and s.user_id = auth.uid()
    )
  );
create policy "own share images: delete" on storage.objects for delete to authenticated
  using (
    bucket_id = 'shares'
    and exists (
      select 1 from public.shares s
      where s.id = split_part(name, '.', 1) and s.user_id = auth.uid()
    )
  );
-- Removing a file reads it first: the owner may, through the API (the
-- public address needs no policy).
create policy "own share images: read" on storage.objects for select to authenticated
  using (
    bucket_id = 'shares'
    and exists (
      select 1 from public.shares s
      where s.id = split_part(name, '.', 1) and s.user_id = auth.uid()
    )
  );
