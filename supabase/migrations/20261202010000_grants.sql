-- Table privileges for the Data API. Newer Supabase projects do not grant them by default,
-- so each role gets exactly what it needs; RLS still decides which rows.
grant usage on schema public to anon, authenticated;

-- Holidays: everyone reads, nobody writes through the API.
grant select on public.holidays to anon, authenticated;

-- User data: signed-in users only. No DELETE (deletes are soft, via deleted_at).
grant select, insert, update on public.profiles, public.institutions, public.guardias, public.cobros
  to authenticated;
