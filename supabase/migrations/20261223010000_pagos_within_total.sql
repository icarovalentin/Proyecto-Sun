-- Sun · V2-3 Pagos parciales: the payments of a batch never add up to more than its total.
-- The app already checks this on the phone, but two phones offline can each record a payment that
-- fits on its own. The total is the sum of the live guardias of the institution in that month, the
-- same rule the app uses.
--
-- A payment that does not fit is stored as deleted instead of raising an error: an error would leave
-- it in the phone's queue and stop every later sync. The phone gets the deleted row back as the
-- answer and keeps its own version in "recuperados", as sync_cobro does for repeated cobros.

-- One write of payments at a time per account, so two phones syncing together see each other.
-- It runs once per statement, before any row is touched (removals included): a request with payments
-- of several institutions takes a single lock, whatever their order, so two requests cannot deadlock.
-- The key is the signed-in account, never a user_id sent by the client. Without a signed-in account
-- (SQL Editor, service role) there is no lock; the sum is still checked.
create function sun_private.pagos_lock_account()
returns trigger language plpgsql set search_path = '' as $$
declare
  account constant uuid := auth.uid();
begin
  if account is not null then
    perform pg_advisory_xact_lock(hashtextextended('sun.pagos:' || account::text, 0));
  end if;
  return null;
end $$;

create trigger pagos_account_lock before insert or update on public.pagos
  for each statement execute function sun_private.pagos_lock_account();

create function sun_private.pagos_within_total()
returns trigger language plpgsql set search_path = '' as $$
declare
  saved public.pagos;
  total numeric;
  paid numeric;
begin
  if new.deleted_at is not null then
    return new;
  end if;

  -- Also covers the insert half of an upsert, where the row may already exist.
  select * into saved from public.pagos where id = new.id and user_id = new.user_id;
  if found and saved.deleted_at is null
    and saved.institution_id = new.institution_id and saved.period = new.period
    and new.amount <= saved.amount then
    return new; -- already accepted and not growing: it stays even if the total dropped later
  end if;

  select coalesce(sum(amount), 0) into total from public.guardias
  where institution_id = new.institution_id and user_id = new.user_id
    and deleted_at is null and to_char(date, 'YYYY-MM') = new.period;
  select coalesce(sum(amount), 0) into paid from public.pagos
  where institution_id = new.institution_id and user_id = new.user_id
    and period = new.period and deleted_at is null and id <> new.id;

  if paid + new.amount > total then
    new.deleted_at := new.updated_at;
  end if;
  return new;
end $$;

-- Triggers run in name order: after pagos_lww (an older copy is dropped first).
create trigger pagos_over_total before insert or update on public.pagos
  for each row execute function sun_private.pagos_within_total();
