-- Sun · initial schema (F0-4 data model, F3-1 RLS)
-- Every user table: device UUID, created_at/updated_at from the device (last write wins),
-- deleted_at for soft delete, server_updated_at set by the server (sync cursor).

create schema if not exists sun_private;

-- ------------------------------------------------------------------ helpers

-- Sync cursor: always the server clock, so a device with a wrong clock never hides changes.
create or replace function sun_private.touch_server_updated_at()
returns trigger language plpgsql as $$
begin
  new.server_updated_at := clock_timestamp();
  return new;
end $$;

-- Last write wins on the server too: an older copy arriving late never overwrites a newer one.
create or replace function sun_private.lww_guard()
returns trigger language plpgsql as $$
begin
  if new.updated_at < old.updated_at then
    return null; -- skip this row's update
  end if;
  return new;
end $$;

-- ------------------------------------------------------------------ profiles (Usuario)

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text,
  country_code text not null default 'PY' check (country_code in ('PY', 'BR', 'AR')),
  locale text not null default 'es-PY' check (locale in ('es-PY', 'pt-BR', 'es-AR', 'en')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  server_updated_at timestamptz not null default now()
);

-- ------------------------------------------------------------------ institutions (Institución)

create table public.institutions (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  color text not null check (color ~ '^#[0-9A-Fa-f]{6}$'),
  -- {"diurna":{"semana":50000,"finde":58000|null,"feriado":80000|null},"nocturna":{...}}
  rates jsonb not null check ((rates -> 'diurna' ->> 'semana')::bigint > 0),
  -- {"diurna":{"start":"07:00","end":"19:00"},"nocturna":{"start":"19:00","end":"07:00"}}
  times jsonb not null,
  dia_pago smallint not null check (dia_pago between 1 and 28),
  created_at timestamptz not null,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  server_updated_at timestamptz not null default now()
);
create index institutions_user_sync on public.institutions (user_id, server_updated_at);

-- ------------------------------------------------------------------ guardias

create table public.guardias (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  institution_id uuid not null references public.institutions (id) on delete cascade,
  date date not null,
  start_time text not null check (start_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  end_time text not null check (end_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  -- snapshot ("la foto") taken when registered
  jornada text not null check (jornada in ('diurna', 'nocturna')),
  tipo_dia text not null check (tipo_dia in ('semana', 'finde', 'feriado')),
  holiday_name text,
  hours numeric(5, 2) not null check (hours > 0 and hours <= 24),
  rate bigint not null check (rate >= 0),
  suggested_amount bigint not null check (suggested_amount >= 0),
  amount bigint not null check (amount >= 0),
  amount_is_manual boolean not null default false,
  note text not null default '',
  created_at timestamptz not null,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  server_updated_at timestamptz not null default now()
);
create index guardias_user_sync on public.guardias (user_id, server_updated_at);
create index guardias_user_date on public.guardias (user_id, date);
create index guardias_institution on public.guardias (institution_id);

-- ------------------------------------------------------------------ cobros

create table public.cobros (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  institution_id uuid not null references public.institutions (id) on delete cascade,
  period text not null check (period ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  paid_on date not null,
  amount_received bigint check (amount_received >= 0),
  note text not null default '',
  created_at timestamptz not null,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  server_updated_at timestamptz not null default now()
);
create index cobros_user_sync on public.cobros (user_id, server_updated_at);
create index cobros_institution on public.cobros (institution_id);
-- One live cobro per batch (institution + month).
create unique index cobros_one_per_batch on public.cobros (institution_id, period) where deleted_at is null;

-- ------------------------------------------------------------------ holidays (Feriado)
-- Editable per country and year. Users only read; edits go through the dashboard / service role.
-- When a year has any row here, the app uses these rows for that year instead of its built-in rules.

create table public.holidays (
  id uuid primary key default gen_random_uuid(),
  country_code text not null check (country_code in ('PY', 'BR', 'AR')),
  date date not null,
  name text not null,
  kind text not null check (kind in ('fixed', 'movable', 'decree')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  server_updated_at timestamptz not null default now()
);
create unique index holidays_country_date_name on public.holidays (country_code, date, name);
create index holidays_sync on public.holidays (server_updated_at);

-- ------------------------------------------------------------------ triggers

do $$
declare t text;
begin
  foreach t in array array['profiles', 'institutions', 'guardias', 'cobros', 'holidays'] loop
    execute format(
      'create trigger %1$s_lww before update on public.%1$s
         for each row execute function sun_private.lww_guard()', t);
    execute format(
      'create trigger %1$s_server_ts before insert or update on public.%1$s
         for each row execute function sun_private.touch_server_updated_at()', t);
  end loop;
end $$;

-- ------------------------------------------------------------------ row level security

alter table public.profiles enable row level security;
alter table public.institutions enable row level security;
alter table public.guardias enable row level security;
alter table public.cobros enable row level security;
alter table public.holidays enable row level security;

-- A user only ever sees and writes their own rows. No DELETE policy: deletes are soft
-- (deleted_at), and deleting the account cascades from auth.users.
create policy "own profile: read" on public.profiles for select to authenticated
  using (id = (select auth.uid()));
create policy "own profile: insert" on public.profiles for insert to authenticated
  with check (id = (select auth.uid()));
create policy "own profile: update" on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy "own institutions: read" on public.institutions for select to authenticated
  using (user_id = (select auth.uid()));
create policy "own institutions: insert" on public.institutions for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy "own institutions: update" on public.institutions for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy "own guardias: read" on public.guardias for select to authenticated
  using (user_id = (select auth.uid()));
create policy "own guardias: insert" on public.guardias for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.institutions i
                where i.id = institution_id and i.user_id = (select auth.uid()))
  );
create policy "own guardias: update" on public.guardias for update to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.institutions i
                where i.id = institution_id and i.user_id = (select auth.uid()))
  );

create policy "own cobros: read" on public.cobros for select to authenticated
  using (user_id = (select auth.uid()));
create policy "own cobros: insert" on public.cobros for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.institutions i
                where i.id = institution_id and i.user_id = (select auth.uid()))
  );
create policy "own cobros: update" on public.cobros for update to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.institutions i
                where i.id = institution_id and i.user_id = (select auth.uid()))
  );

create policy "holidays: everyone reads" on public.holidays for select to anon, authenticated
  using (true);

-- ------------------------------------------------------------------ new user → profile

create or replace function sun_private.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name'))
  on conflict (id) do nothing;
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function sun_private.handle_new_user();
