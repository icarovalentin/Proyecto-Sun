-- Sun · Rollback: V2-3 Pagos parciales
-- Reverts: 20261223000000_pagos_parciales.sql (drops the partial payments; cobros are untouched)
drop table if exists public.pagos;
