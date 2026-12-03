-- Server LWW and canonical acknowledgements for concurrent offline payments.
create or replace function sun_private.lww_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.updated_at <= old.updated_at then
    return null;
  end if;
  return new;
end $$;

create index institutions_user_sync_cursor on public.institutions (user_id, server_updated_at, id);
create index guardias_user_sync_cursor on public.guardias (user_id, server_updated_at, id);
create index cobros_user_sync_cursor on public.cobros (user_id, server_updated_at, id);
create index holidays_sync_cursor on public.holidays (server_updated_at, id);

-- Keep the original UUID of every submission so its device can acknowledge it.
-- Only the winning UUID is live. Losing UUIDs remain soft-deleted for other devices.
create function public.sync_cobro(change jsonb)
returns public.cobros
language plpgsql
security invoker
set search_path = ''
as $$
declare
  owner_id uuid := auth.uid();
  incoming public.cobros := pg_catalog.jsonb_populate_record(null::public.cobros, change);
  saved public.cobros;
  active public.cobros;
  batch_removed_at timestamptz;
begin
  if owner_id is null or (incoming.user_id is not null and incoming.user_id <> owner_id) then
    raise exception 'Payment is outside the current account' using errcode = '42501';
  end if;

  -- Serialize payments for an owned institution, even before any row exists for the batch.
  perform 1 from public.institutions
  where id = incoming.institution_id and user_id = owner_id
  for no key update;
  if not found then
    raise exception 'Payment institution is outside the current account' using errcode = '42501';
  end if;

  select * into saved from public.cobros where id = incoming.id and user_id = owner_id;
  if found then
    if saved.institution_id <> incoming.institution_id or saved.period <> incoming.period then
      raise exception 'Payment batch cannot change' using errcode = '22023';
    end if;
    if incoming.updated_at <= saved.updated_at then
      return saved;
    end if;
  end if;

  select * into active from public.cobros
  where institution_id = incoming.institution_id and period = incoming.period
    and user_id = owner_id and deleted_at is null and id <> incoming.id
  for update;

  if found then
    if incoming.updated_at > active.updated_at then
      -- A newer mark or explicit unmark supersedes the other offline UUID.
      update public.cobros set deleted_at = coalesce(incoming.deleted_at, incoming.updated_at),
        updated_at = incoming.updated_at
      where id = active.id and user_id = owner_id;
    elsif incoming.deleted_at is null then
      incoming.deleted_at := active.updated_at;
    end if;
  elsif incoming.deleted_at is null then
    -- A delayed mark with a new UUID must not undo a more recent unmark.
    select max(updated_at) into batch_removed_at from public.cobros
    where institution_id = incoming.institution_id and period = incoming.period
      and user_id = owner_id and deleted_at is not null and id <> incoming.id;
    if incoming.updated_at <= batch_removed_at then
      incoming.deleted_at := batch_removed_at;
    end if;
  end if;

  insert into public.cobros (id, user_id, institution_id, period, paid_on, amount_received, note,
                             created_at, updated_at, deleted_at)
  values (incoming.id, owner_id, incoming.institution_id, incoming.period, incoming.paid_on,
          incoming.amount_received, coalesce(incoming.note, ''),
          incoming.created_at, incoming.updated_at, incoming.deleted_at)
  on conflict (id) do update set
    paid_on = excluded.paid_on,
    amount_received = excluded.amount_received,
    note = excluded.note,
    updated_at = excluded.updated_at,
    deleted_at = excluded.deleted_at
  where cobros.user_id = owner_id and cobros.institution_id = incoming.institution_id
    and cobros.period = incoming.period
  returning * into saved;

  if not found then
    select * into strict saved from public.cobros
    where id = incoming.id and user_id = owner_id and institution_id = incoming.institution_id
      and period = incoming.period;
  end if;
  return saved;
end $$;

revoke all on function public.sync_cobro(jsonb) from public, anon;
grant execute on function public.sync_cobro(jsonb) to authenticated;
