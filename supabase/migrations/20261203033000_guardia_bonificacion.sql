-- Additive migration: optional per-guardia bonificación in whole minor units (0 when disabled).
alter table public.guardias
  add column if not exists bonificacion bigint not null default 0 check (bonificacion >= 0);
