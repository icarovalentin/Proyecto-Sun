-- Quita las dos funciones; los avisos quedan como estaban.
drop function if exists public.sun_my_notices();
drop function if exists public.sun_read_my_notices(timestamptz);
