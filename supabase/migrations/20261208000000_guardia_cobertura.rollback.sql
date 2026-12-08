-- Sun - Rollback: Remove guardias esporádicas/coberturas fields
-- Reverts: 20261208000000_guardia_cobertura.sql

-- Drop indexes
drop index if exists public.guardias_tipo_idx;
drop index if exists public.guardias_cobertura_inst_idx;

-- Remove columns (no data loss for other rows; cobertura metadata is discarded)
alter table public.guardias
  drop column if exists tipo,
  drop column if exists cobertura_de,
  drop column if exists institucion_original_id;
