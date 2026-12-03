-- Sun · manual per-guardia holiday override (allows marking a weekday as holiday or unmarking an official holiday).
-- Non-breaking additive migration: existing rows stay valid with NULL (= automatic by date/calendar).

alter table public.guardias
  add column if not exists holiday_override text
    check (holiday_override is null or holiday_override in ('feriado', 'no_feriado'));
