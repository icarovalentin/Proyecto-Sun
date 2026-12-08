-- Guardias esporádicas / coberturas
-- Adds optional fields to guardias for one-off shifts and coverages.
-- Existing records default to 'regular' (no breaking change).

alter table public.guardias
  add column if not exists tipo text
    check (tipo in ('regular', 'esporadica', 'cobertura'))
    default 'regular',
  add column if not exists cobertura_de text,
  add column if not exists institucion_original_id uuid
    references public.institutions (id) on delete set null;

-- Index for filtering coberturas (used by dashboard toggle)
create index if not exists guardias_tipo_idx on public.guardias (user_id, tipo);
create index if not exists guardias_cobertura_inst_idx on public.guardias (institucion_original_id);

-- No new GRANTs: table-level grants to `authenticated` from 20261202010000_grants.sql
-- already cover the new columns, and RLS still decides which rows are visible.
