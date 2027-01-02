-- keep_deletion: una guardia eliminada solo vuelve tal como se eliminó.
\set ON_ERROR_STOP on
reset role;
insert into auth.users (id) values ('99999999-0000-4000-8000-000000000001');
set role authenticated;
set request.jwt.claim.sub = '99999999-0000-4000-8000-000000000001';
insert into public.institutions (id, name, color, rates, times, dia_pago, created_at, updated_at)
values ('99999999-1111-4111-8111-111111111111', 'Sanatorio', '#0D9488',
  '{"diurna":{"semana":50000},"nocturna":{"semana":60000}}', '{}', 5, '2026-12-01T10:00:00Z', '2026-12-01T10:00:00Z');
insert into public.guardias (id, institution_id, date, start_time, end_time, jornada, tipo_dia, hours, rate,
  suggested_amount, amount, tipo, created_at, updated_at, deleted_at)
values ('99999999-2222-4222-8222-222222222222', '99999999-1111-4111-8111-111111111111', '2026-12-08', '07:00',
  '19:00', 'diurna', 'semana', 12, 50000, 600000, 600000, null, '2026-12-01T10:00:00Z',
  '2026-12-02T10:00:00Z', '2026-12-02T10:00:00Z');

-- What every version of the app sends: the whole row, through an upsert.
create function pg_temp.upload(nota text, stamp timestamptz, deleted timestamptz default null)
returns integer language plpgsql as $$
declare n integer;
begin
  insert into public.guardias (id, institution_id, date, start_time, end_time, jornada, tipo_dia, hours, rate,
    suggested_amount, amount, note, tipo, created_at, updated_at, deleted_at)
  values ('99999999-2222-4222-8222-222222222222', '99999999-1111-4111-8111-111111111111', '2026-12-08', '07:00',
    '19:00', 'diurna', 'semana', 12.0, 50000, 600000, 600000, nota, 'regular', '2026-12-01T10:00:00Z',
    stamp, deleted)
  on conflict (id) do update set note = excluded.note, tipo = excluded.tipo, hours = excluded.hours,
    updated_at = excluded.updated_at, deleted_at = excluded.deleted_at;
  get diagnostics n = row_count;
  return n;
end $$;

do $$
declare g public.guardias;
begin
  assert pg_temp.upload('editada sin saber', '2026-12-03T10:00:00Z') = 0, 'a stale edit is refused';
  select * into g from public.guardias where id = '99999999-2222-4222-8222-222222222222';
  assert g.deleted_at is not null and g.note = '' and g.updated_at = '2026-12-02T10:00:00Z', 'nothing changed';
  assert pg_temp.upload('', '2026-12-02T10:00:00.000999Z') = 1, 'a restore goes through, also from an older app';
  assert pg_temp.upload('editada', '2026-12-02T10:00:00.001Z') = 1, 'and the edit after it';
  assert pg_temp.upload('editada', '2026-12-04T10:00:00Z', '2026-12-04T10:00:00Z') = 1, 'deleting again works';
  assert pg_temp.upload('otra', '2026-12-05T10:00:00Z', '2026-12-04T10:00:00Z') = 1, 'a deleted one can change while deleted';
  assert pg_temp.upload('otra', '2026-12-03T10:00:00Z') = 0, 'an older restore still loses by date';
end $$;
reset role;
