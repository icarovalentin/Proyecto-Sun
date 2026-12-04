-- Resolve the timestamp function through pg_catalog regardless of caller settings.
alter function sun_private.touch_server_updated_at() set search_path = pg_catalog;
