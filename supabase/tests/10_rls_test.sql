-- RLS and sync guards. Runs as the `authenticated` role with a fake JWT subject.
-- Any failed check raises and stops psql (ON_ERROR_STOP).
\set ON_ERROR_STOP on

insert into auth.users (id, raw_user_meta_data) values
  ('aaaaaaaa-0000-4000-8000-000000000001', '{"full_name":"Ana"}'),
  ('bbbbbbbb-0000-4000-8000-000000000002', '{}');

do $$ begin
  assert (select count(*) from public.profiles) = 2, 'a profile is created for each new user';
  assert (select count(*) from public.holidays where country_code = 'PY') = 24, 'PY holidays seeded';
end $$;

set role authenticated;

-- Ana writes her data
set request.jwt.claim.sub = 'aaaaaaaa-0000-4000-8000-000000000001';
insert into public.institutions (id, name, color, rates, times, dia_pago, created_at, updated_at)
values ('11111111-1111-4111-8111-111111111111', 'IPS Ingavi', '#0D9488',
  '{"diurna":{"semana":50000,"finde":58000,"feriado":80000},"nocturna":{"semana":60000,"finde":68000,"feriado":90000}}',
  '{"diurna":{"start":"07:00","end":"19:00"},"nocturna":{"start":"19:00","end":"07:00"}}',
  5, '2026-12-01T10:00:00Z', '2026-12-01T10:00:00Z');
insert into public.guardias (id, institution_id, date, start_time, end_time, jornada, tipo_dia,
  holiday_name, hours, rate, suggested_amount, amount, created_at, updated_at)
values ('22222222-2222-4222-8222-222222222222', '11111111-1111-4111-8111-111111111111',
  '2026-12-08', '07:00', '19:00', 'diurna', 'feriado', 'Virgen de Caacupé', 12, 80000, 960000, 960000,
  '2026-12-01T10:00:00Z', '2026-12-01T10:00:00Z');

do $$ begin
  assert (select count(*) from public.guardias) = 1, 'Ana sees her guardia';
  assert (select user_id from public.guardias limit 1) = 'aaaaaaaa-0000-4000-8000-000000000001', 'user_id defaults to auth.uid()';
  assert (select count(*) from public.profiles) = 1, 'Ana sees only her profile';
  assert (select count(*) from public.holidays) = 24, 'users read holidays';
end $$;

-- LWW guard: an older copy arriving late does not overwrite
update public.guardias set amount = 1, updated_at = '2026-11-30T00:00:00Z'
  where id = '22222222-2222-4222-8222-222222222222';
do $$ begin
  assert (select amount from public.guardias) = 960000, 'older update is ignored';
end $$;
update public.guardias set amount = 1000000, updated_at = '2026-12-02T00:00:00Z'
  where id = '22222222-2222-4222-8222-222222222222';
do $$ begin
  assert (select amount from public.guardias) = 1000000, 'newer update applies';
end $$;

-- Bruno cannot see or touch Ana's data
set request.jwt.claim.sub = 'bbbbbbbb-0000-4000-8000-000000000002';
do $$ begin
  assert (select count(*) from public.institutions) = 0, 'Bruno sees no institutions of Ana';
  assert (select count(*) from public.guardias) = 0, 'Bruno sees no guardias of Ana';
end $$;
update public.guardias set amount = 0 where id = '22222222-2222-4222-8222-222222222222';

do $$
begin
  -- Bruno cannot attach a guardia to Ana's institution
  begin
    insert into public.guardias (id, institution_id, date, start_time, end_time, jornada, tipo_dia,
      hours, rate, suggested_amount, amount, created_at, updated_at)
    values (gen_random_uuid(), '11111111-1111-4111-8111-111111111111', '2026-12-09', '07:00', '19:00',
      'diurna', 'semana', 12, 1, 12, 12, now(), now());
    raise exception 'insert into another user''s institution should fail';
  exception when insufficient_privilege then null;
  end;
  -- nor pretend to be Ana
  begin
    insert into public.institutions (id, user_id, name, color, rates, times, dia_pago, created_at, updated_at)
    values (gen_random_uuid(), 'aaaaaaaa-0000-4000-8000-000000000001', 'x', '#000000',
      '{"diurna":{"semana":1}}', '{}', 5, now(), now());
    raise exception 'insert with another user_id should fail';
  exception when insufficient_privilege then null;
  end;
  -- nor write holidays
  begin
    insert into public.holidays (country_code, date, name, kind) values ('PY', '2026-12-31', 'x', 'decree');
    raise exception 'users must not write holidays';
  exception when insufficient_privilege then null;
  end;
end $$;

-- Back as Ana: Bruno's update changed nothing; one live cobro per batch
set request.jwt.claim.sub = 'aaaaaaaa-0000-4000-8000-000000000001';
do $$ begin
  assert (select amount from public.guardias) = 1000000, 'Bruno''s update did not reach Ana''s row';
end $$;
insert into public.cobros (id, institution_id, period, paid_on, created_at, updated_at)
values (gen_random_uuid(), '11111111-1111-4111-8111-111111111111', '2026-12', '2027-01-05', now(), now());
do $$
begin
  begin
    insert into public.cobros (id, institution_id, period, paid_on, created_at, updated_at)
    values (gen_random_uuid(), '11111111-1111-4111-8111-111111111111', '2026-12', '2027-01-06', now(), now());
    raise exception 'second live cobro for the same batch should fail';
  exception when unique_violation then null;
  end;
end $$;

reset role;

-- Anonymous visitors read holidays and nothing else
set role anon;
do $$
begin
  assert (select count(*) from public.holidays) = 24, 'anon reads holidays';
  begin
    perform 1 from public.institutions;
    raise exception 'anon must not read institutions';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.delete_my_account();
    raise exception 'anon must not delete accounts';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

-- Profile/report columns and self-service account deletion (Bruno deletes himself; Ana stays intact)
set role authenticated;
set request.jwt.claim.sub = 'bbbbbbbb-0000-4000-8000-000000000002';
update public.profiles
  set profession = 'Médico', reg_prof = '12.345', ci = '3.456.789',
      updated_at = '2026-12-03T00:00:00Z'
  where id = 'bbbbbbbb-0000-4000-8000-000000000002';
select public.delete_my_account();
reset role;

do $$ begin
  assert (select count(*) from public.profiles) = 1, 'only Ana profile remains after Bruno deletes account';
  assert (select id from public.profiles limit 1) = 'aaaaaaaa-0000-4000-8000-000000000001', 'Ana stays intact';
end $$;
\echo 'RLS tests passed'
