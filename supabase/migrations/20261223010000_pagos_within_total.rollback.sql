-- Sun · Rollback: V2-3 Pagos parciales within the batch total
-- Reverts: 20261223010000_pagos_within_total.sql (payments already stored are untouched)
drop trigger if exists pagos_over_total on public.pagos;
drop function if exists sun_private.pagos_within_total();
drop trigger if exists pagos_account_lock on public.pagos;
drop function if exists sun_private.pagos_lock_account();
