-- Sun · extra profile fields, PDF report metadata per institution, and self-service account deletion (F3)
-- Non-breaking additive migration: existing rows stay valid with NULL in the new columns.

alter table public.profiles
  add column if not exists profession text,
  add column if not exists city text,
  add column if not exists reg_prof text,
  add column if not exists ci text,
  add column if not exists phone text,
  add column if not exists email text;

alter table public.institutions
  add column if not exists report_info jsonb;

-- Self-service account deletion (required by Google Play / screen 43).
-- Deletes auth.users row for auth.uid(), which cascades to profiles, institutions, guardias and cobros.
create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  delete from auth.users where id = uid;
end $$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
