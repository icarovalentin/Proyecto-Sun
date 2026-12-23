-- Sun · V2-3 Pagos parciales
-- A lote (institution + month) can receive more than one payment before it is fully paid.
-- Each partial payment is its own row; the cobro row is still created only when the lote closes.
-- Additive only: a new table with the same sync columns, triggers, RLS and grants as cobros.

create table public.pagos (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  institution_id uuid not null references public.institutions (id) on delete cascade,
  period text not null check (period ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  paid_on date not null,
  amount bigint not null check (amount > 0),
  note text not null default '',
  created_at timestamptz not null,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  server_updated_at timestamptz not null default now()
);
create index pagos_user_sync_cursor on public.pagos (user_id, server_updated_at, id);
create index pagos_batch on public.pagos (institution_id, period);

create trigger pagos_lww before update on public.pagos
  for each row execute function sun_private.lww_guard();
create trigger pagos_server_ts before insert or update on public.pagos
  for each row execute function sun_private.touch_server_updated_at();

alter table public.pagos enable row level security;

create policy "own pagos: read" on public.pagos for select to authenticated
  using (user_id = (select auth.uid()));
create policy "own pagos: insert" on public.pagos for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.institutions i
                where i.id = institution_id and i.user_id = (select auth.uid()))
  );
create policy "own pagos: update" on public.pagos for update to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.institutions i
                where i.id = institution_id and i.user_id = (select auth.uid()))
  );

-- No DELETE: deletes are soft, via deleted_at.
grant select, insert, update on public.pagos to authenticated;
