-- Deshace 20261229200000_team_push.sql. Los avisos quedan en el app; se pierde qué celulares los recibían.
drop function if exists public.sun_push_device(text);
drop function if exists public.sun_team_push_claim();
drop function if exists public.sun_team_push_release(uuid[]);
drop function if exists public.sun_push_device_gone(text);
drop table if exists sun_teams_private.push_devices;
drop index if exists sun_teams_private.notices_unpushed;
alter table sun_teams_private.notices drop column if exists pushed_at;
