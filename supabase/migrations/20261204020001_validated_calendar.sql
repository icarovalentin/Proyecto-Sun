-- Sun · Validated Calendar storage (V5 contract)
-- Stores operator-validated complete holiday calendars for atomic swap

create table if not exists public.validated_calendars (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  country_code text not null check (country_code in ('PY', 'BR', 'AR')),
  year smallint not null check (year between 2020 and 2100),
  version text not null,               -- version identifier (hash, timestamp, etc.)
  entries jsonb not null,              -- array of {date, name, kind}
  is_complete boolean not null default false,  -- true when operator reviewed full year
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  server_updated_at timestamptz not null default now(),
  unique (user_id, country_code, year, version)
);

create index if not exists validated_calendars_sync on public.validated_calendars (server_updated_at);
create index if not exists validated_calendars_lookup on public.validated_calendars (user_id, country_code, year, is_complete desc);

-- Trigger for server_updated_at
create trigger validated_calendars_server_ts before insert or update on public.validated_calendars
  for each row execute function sun_private.touch_server_updated_at();

-- Last write wins, like every other synced table.
create trigger validated_calendars_lww before update on public.validated_calendars
  for each row execute function sun_private.lww_guard();

-- RLS
alter table public.validated_calendars enable row level security;

-- Data API privileges: RLS still decides the rows. Newer Supabase projects do not
-- grant table access by default, so the signed-in role needs it explicitly.
grant select, insert, update on public.validated_calendars to authenticated;

create policy "own validated_calendars: read" on public.validated_calendars for select to authenticated
  using (user_id = (select auth.uid()));
create policy "own validated_calendars: insert" on public.validated_calendars for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy "own validated_calendars: update" on public.validated_calendars for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Comment
comment on table public.validated_calendars is 'Operator-validated holiday calendars for atomic swap (V5 contract). When is_complete=true, replaces all table rows for that year atomically.';