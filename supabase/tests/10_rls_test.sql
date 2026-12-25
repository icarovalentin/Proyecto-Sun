-- RLS and sync guards. Runs as the `authenticated` role with a fake JWT subject.
-- Any failed check raises and stops psql (ON_ERROR_STOP).
\set ON_ERROR_STOP on

insert into auth.users (id, raw_user_meta_data) values
  ('aaaaaaaa-0000-4000-8000-000000000001', '{"full_name":"Ana"}'),
  ('bbbbbbbb-0000-4000-8000-000000000002', '{}');

do $$ begin
  assert (select count(*) from public.profiles) = 2, 'a profile is created for each new user';
  assert (select count(*) from public.holidays where country_code = 'PY') = 26, 'PY holidays seeded';
  assert (select 'search_path=pg_catalog' = any(proconfig)
    from pg_proc where oid = 'sun_private.touch_server_updated_at()'::regprocedure),
    'sync trigger uses a fixed search path';
  assert not has_schema_privilege('anon', 'sun_teams_private', 'USAGE'),
    'anon has no direct access to team storage';
  assert not has_schema_privilege('authenticated', 'sun_teams_private', 'USAGE'),
    'authenticated has no direct access to team storage';
  assert not has_function_privilege('anon', 'public.sun_team_snapshot(uuid)', 'EXECUTE'),
    'team snapshot requires a signed-in user';
  assert not has_function_privilege('anon', 'public.sun_team_action(text,jsonb)', 'EXECUTE'),
    'team actions require a signed-in user';
  assert has_table_privilege('authenticated', 'public.validated_calendars', 'SELECT'),
    'authenticated can read validated calendars';
  assert has_table_privilege('authenticated', 'public.validated_calendars', 'INSERT'),
    'authenticated can insert validated calendars';
  assert has_table_privilege('authenticated', 'public.validated_calendars', 'UPDATE'),
    'authenticated can update validated calendars';
  assert not has_table_privilege('authenticated', 'public.validated_calendars', 'DELETE'),
    'validated calendars are soft-deleted only';
  assert not has_table_privilege('anon', 'public.validated_calendars', 'SELECT'),
    'anonymous visitors cannot read validated calendars';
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
insert into public.validated_calendars (id, country_code, year, version, entries, is_complete,
  created_at, updated_at)
values ('77777777-7777-4777-8777-777777777777', 'PY', 2027, 'v1',
  '[{"date":"2027-01-01","name":"Año Nuevo","kind":"fixed"}]'::jsonb, true,
  '2026-12-01T10:00:00Z', '2026-12-01T10:00:00Z');

do $$ begin
  assert (select count(*) from public.guardias) = 1, 'Ana sees her guardia';
  assert (select user_id from public.guardias limit 1) = 'aaaaaaaa-0000-4000-8000-000000000001', 'user_id defaults to auth.uid()';
  assert (select count(*) from public.profiles) = 1, 'Ana sees only her profile';
  assert (select count(*) from public.holidays) = 26, 'users read holidays';
  assert (select count(*) from public.validated_calendars) = 1, 'Ana sees her validated calendar';
  assert (select user_id from public.validated_calendars limit 1) =
    'aaaaaaaa-0000-4000-8000-000000000001', 'validated calendar user_id defaults to auth.uid()';
end $$;

-- LWW guard on the validated calendar: an older copy does not overwrite
update public.validated_calendars set version = 'stale', updated_at = '2026-11-30T00:00:00Z'
  where id = '77777777-7777-4777-8777-777777777777';
do $$ begin
  assert (select version from public.validated_calendars) = 'v1', 'older calendar update is ignored';
end $$;
update public.validated_calendars set version = 'v2', updated_at = '2026-12-02T00:00:00Z'
  where id = '77777777-7777-4777-8777-777777777777';
do $$ begin
  assert (select version from public.validated_calendars) = 'v2', 'newer calendar update applies';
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

-- Identical timestamps preserve the canonical server copy.
update public.guardias set amount = 2, updated_at = '2026-12-02T00:00:00Z'
  where id = '22222222-2222-4222-8222-222222222222';
do $$ begin
  assert (select amount from public.guardias) = 1000000, 'server wins ties';
end $$;

-- Bruno cannot see or touch Ana's data
set request.jwt.claim.sub = 'bbbbbbbb-0000-4000-8000-000000000002';
do $$ begin
  assert (select count(*) from public.profiles) = 1, 'Bruno sees only his own profile';
  assert not exists (select 1 from public.profiles where id = 'aaaaaaaa-0000-4000-8000-000000000001'),
    'Bruno sees no profile of Ana';
  assert (select count(*) from public.institutions) = 0, 'Bruno sees no institutions of Ana';
  assert (select count(*) from public.guardias) = 0, 'Bruno sees no guardias of Ana';
  assert (select count(*) from public.cobros) = 0, 'Bruno sees no cobros of Ana';
  assert (select count(*) from public.validated_calendars) = 0, 'Bruno sees no calendar of Ana';
end $$;
update public.guardias set amount = 0, holiday_override = 'feriado'
  where id = '22222222-2222-4222-8222-222222222222';
update public.validated_calendars set version = 'bruno' where id = '77777777-7777-4777-8777-777777777777';
update public.profiles set display_name = 'Bruno', updated_at = '2026-12-02T00:00:00Z'
  where id = 'aaaaaaaa-0000-4000-8000-000000000001';
update public.institutions set name = 'Bruno', updated_at = '2026-12-02T00:00:00Z'
  where id = '11111111-1111-4111-8111-111111111111';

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
  -- nor create a profile for another account
  begin
    insert into public.profiles (id, display_name)
    values ('aaaaaaaa-0000-4000-8000-000000000001', 'fake');
    raise exception 'insert profile for another user should fail';
  exception when insufficient_privilege then null;
  end;
  -- nor write holidays
  begin
    insert into public.holidays (country_code, date, name, kind) values ('PY', '2026-12-31', 'x', 'decree');
    raise exception 'users must not write holidays';
  exception when insufficient_privilege then null;
  end;
  -- The RPC must enforce the same tenant boundary as direct table writes.
  begin
    perform public.sync_cobro(jsonb_build_object(
      'id', gen_random_uuid(), 'institution_id', '11111111-1111-4111-8111-111111111111',
      'period', '2027-02', 'paid_on', '2027-03-05',
      'created_at', now(), 'updated_at', now()
    ));
    raise exception 'cross-user sync_cobro should fail';
  exception when insufficient_privilege then null;
  end;
end $$;

-- Back as Ana: Bruno's update changed nothing; one live cobro per batch
set request.jwt.claim.sub = 'aaaaaaaa-0000-4000-8000-000000000001';
do $$ begin
  assert (select amount from public.guardias) = 1000000, 'Bruno''s update did not reach Ana''s row';
  assert (select holiday_override from public.guardias) is null, 'Bruno''s holiday override did not reach Ana''s row';
  assert (select version from public.validated_calendars) = 'v2', 'Bruno''s update did not reach Ana''s calendar';
  assert (select display_name from public.profiles where id = 'aaaaaaaa-0000-4000-8000-000000000001') = 'Ana',
    'Bruno''s update did not reach Ana''s profile';
  assert (select name from public.institutions where id = '11111111-1111-4111-8111-111111111111') = 'IPS Ingavi',
    'Bruno''s update did not reach Ana''s institution';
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


-- Distinct offline payment IDs for one batch converge without breaking retries.
do $$
declare
  first_id uuid := '44444444-4444-4444-8444-444444444444';
  rejected_id uuid := '55555555-5555-4555-8555-555555555555';
  winner_id uuid := '66666666-6666-4666-8666-666666666666';
  input jsonb := jsonb_build_object(
    'institution_id', '11111111-1111-4111-8111-111111111111',
    'period', '2027-01', 'paid_on', '2027-02-05',
    'created_at', '2026-11-01T00:00:00Z', 'updated_at', '2026-11-01T00:00:00Z'
  );
  result public.cobros;
begin
  result := public.sync_cobro(input || jsonb_build_object('id', first_id));
  assert result.deleted_at is null, 'first payment is active';
  result := public.sync_cobro(input || jsonb_build_object('id', rejected_id));
  assert result.id = rejected_id and result.deleted_at is not null, 'server wins a tie across IDs';
  input := input || jsonb_build_object('id', winner_id, 'updated_at', '2026-11-02T00:00:00Z');
  result := public.sync_cobro(input);
  assert result.id = winner_id and result.deleted_at is null, 'newer payment wins';
  assert (select deleted_at is not null from public.cobros where id = first_id),
    'previous payment becomes a tombstone';
  assert (select count(*) from public.cobros where period = '2027-01' and deleted_at is null) = 1,
    'there is exactly one live payment';
  assert (public.sync_cobro(input)).server_updated_at = result.server_updated_at,
    'an acknowledgement retry changes nothing';
  result := public.sync_cobro(input || jsonb_build_object(
    'id', first_id, 'updated_at', '2026-11-04T00:00:00Z', 'deleted_at', '2026-11-04T00:00:00Z'
  ));
  assert result.deleted_at is not null, 'unmark is acknowledged under the submitted ID';
  assert (select count(*) from public.cobros where period = '2027-01' and deleted_at is null) = 0,
    'a newer unmark also clears the other active ID';
  result := public.sync_cobro(input || jsonb_build_object(
    'id', '66666666-6666-4666-8666-666666666667', 'updated_at', '2026-11-03T00:00:00Z'
  ));
  assert result.deleted_at is not null, 'a delayed offline mark cannot resurrect the batch';
  result := public.sync_cobro(input || jsonb_build_object(
    'id', '66666666-6666-4666-8666-666666666668', 'updated_at', '2026-11-05T00:00:00Z'
  ));
  assert result.deleted_at is null, 'a newer explicit mark is allowed';

end $$;

reset role;
set role authenticated;
set request.jwt.claim.sub = 'bbbbbbbb-0000-4000-8000-000000000002';
do $$
begin
  perform public.sync_cobro(jsonb_build_object(
    'id', gen_random_uuid(), 'user_id', 'aaaaaaaa-0000-4000-8000-000000000001',
    'institution_id', '11111111-1111-4111-8111-111111111111'
  ));
  raise exception 'must reject payments for another account';
exception when insufficient_privilege then null;
end $$;

do $$
begin
  perform public.sync_cobro(jsonb_build_object(
    'id', gen_random_uuid(), 'institution_id', '11111111-1111-4111-8111-111111111111',
    'period', '2027-06', 'paid_on', '2027-07-05',
    'created_at', now(), 'updated_at', now()
  ));
  raise exception 'must reject payments on another account''s institution';
exception when insufficient_privilege then null;
end $$;

do $$ begin
  assert (select count(*) from public.profiles) = 1, 'Bruno still sees only his own profile';
  assert (select count(*) from public.institutions) = 0, 'Bruno still sees no institutions of Ana';
  assert (select count(*) from public.guardias) = 0, 'Bruno still sees no guardias of Ana';
  assert (select count(*) from public.cobros) = 0, 'Bruno sees no cobros after Ana''s payments';
  assert (select count(*) from public.validated_calendars) = 0, 'Bruno still sees no calendar of Ana';
end $$;
update public.cobros set note = 'Bruno' where institution_id = '11111111-1111-4111-8111-111111111111';
update public.institutions set name = 'Bruno' where id = '11111111-1111-4111-8111-111111111111';

reset role;

-- Anonymous visitors read holidays and nothing else
set role anon;
do $$
begin
  assert (select count(*) from public.holidays) = 26, 'anon reads holidays';
  begin
    perform 1 from public.institutions;
    raise exception 'anon must not read institutions';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from public.profiles;
    raise exception 'anon must not read profiles';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from public.guardias;
    raise exception 'anon must not read guardias';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from public.cobros;
    raise exception 'anon must not read cobros';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from public.validated_calendars;
    raise exception 'anon must not read validated calendars';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.delete_my_account();
    raise exception 'anon must not delete accounts';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.sync_cobro('{}'::jsonb);
    raise exception 'anon must not sync payments';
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
insert into public.institutions (id, name, color, rates, times, dia_pago, created_at, updated_at)
values ('33333333-3333-4333-8333-333333333333', 'Bruno example', '#0D9488',
  '{"diurna":{"semana":1}}', '{}', 5, now(), now());
insert into public.guardias (id, institution_id, date, start_time, end_time, jornada, tipo_dia,
  hours, rate, suggested_amount, amount, created_at, updated_at, deleted_at)
values (gen_random_uuid(), '33333333-3333-4333-8333-333333333333',
  '2026-12-09', '07:00', '19:00', 'diurna', 'semana', 12, 1, 12, 12, now(), now(), now());
insert into public.cobros (id, institution_id, period, paid_on, created_at, updated_at)
values (gen_random_uuid(), '33333333-3333-4333-8333-333333333333', '2026-12', '2027-01-05', now(), now());

select public.delete_my_account();
select public.delete_my_account(); -- retry after a lost response
do $$ begin
  assert (select count(*) from public.institutions) = 0, 'deleted account has no institutions';
  assert (select count(*) from public.guardias) = 0, 'deleted account has no guardias or tombstones';
  assert (select count(*) from public.cobros) = 0, 'deleted account has no cobros';
  begin
    insert into public.institutions (id, name, color, rates, times, dia_pago, created_at, updated_at)
    values (gen_random_uuid(), 'No account', '#0D9488', '{"diurna":{"semana":1}}', '{}', 5, now(), now());
    raise exception 'stale JWT cannot recreate account data';
  exception when foreign_key_violation then null;
  end;
end $$;
reset role;

do $$ begin
  assert (select count(*) from public.profiles) = 1, 'only Ana profile remains after Bruno deletes account';
  assert (select count(*) from auth.users) = 1, 'only Ana account remains';
  assert (select count(*) from public.institutions) = 1, 'Ana institution remains';
  assert (select count(*) from public.guardias) = 1, 'Ana guardia remains';
  assert (select count(*) from public.cobros) = 6, 'Ana payments and tombstones remain';
  assert (select count(*) from public.validated_calendars) = 1, 'Ana validated calendar remains';
  assert (select id from public.profiles limit 1) = 'aaaaaaaa-0000-4000-8000-000000000001', 'Ana stays intact';
  assert (select display_name from public.profiles limit 1) = 'Ana', 'Ana profile stays intact';
  assert (select name from public.institutions limit 1) = 'IPS Ingavi', 'Ana institution stays intact';
  assert not exists (select 1 from public.cobros where note = 'Bruno'), 'Bruno did not change Ana cobros';
end $$;
-- V2-3 pagos parciales: Ana records partial payments; anonymous visitors see none.
do $$ begin
  assert has_table_privilege('authenticated', 'public.pagos', 'INSERT'), 'authenticated can add pagos';
  assert not has_table_privilege('authenticated', 'public.pagos', 'DELETE'), 'pagos are soft-deleted only';
  assert not has_table_privilege('anon', 'public.pagos', 'SELECT'), 'anon cannot read pagos';
end $$;
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-4000-8000-000000000001';
-- The batch of 2027-02 is worth 3.456.000: the two payments below complete it exactly.
insert into public.guardias (id, institution_id, date, start_time, end_time, jornada, tipo_dia,
  hours, rate, suggested_amount, amount, created_at, updated_at)
values ('99999999-9999-4999-8999-999999999991', '11111111-1111-4111-8111-111111111111',
  '2027-02-28', '07:00', '19:00', 'diurna', 'semana', 12, 288000, 3456000, 3456000, now(), now());
insert into public.pagos (id, institution_id, period, paid_on, amount, created_at, updated_at) values
  ('77777777-7777-4777-8777-777777777771', '11111111-1111-4111-8111-111111111111', '2027-02',
   '2027-03-02', 2000000, now(), now()),
  ('77777777-7777-4777-8777-777777777772', '11111111-1111-4111-8111-111111111111', '2027-02',
   '2027-03-16', 1456000, now(), now());
do $$ begin
  assert (select count(*) from public.pagos) = 2, 'Ana sees her two partial payments';
  begin
    insert into public.pagos (id, institution_id, period, paid_on, amount, created_at, updated_at)
    values (gen_random_uuid(), '11111111-1111-4111-8111-111111111111', '2027-02', '2027-03-20', 0,
            now(), now());
    raise exception 'a partial payment must be more than zero';
  exception when check_violation then null;
  end;
  update public.pagos set amount = 1, updated_at = now() - interval '1 day'
    where id = '77777777-7777-4777-8777-777777777771';
  assert (select amount from public.pagos where id = '77777777-7777-4777-8777-777777777771') = 2000000,
    'an older copy of a payment never overwrites a newer one';
end $$;
reset role;

-- Isolated fictional accounts: ownership and institution checks for partial payments.
insert into auth.users (id, raw_user_meta_data) values ('bbbbbbbb-0000-4000-8000-000000000002', '{}');
set role authenticated;
set request.jwt.claim.sub = 'bbbbbbbb-0000-4000-8000-000000000002';
insert into public.institutions (id,name,color,rates,times,dia_pago,created_at,updated_at)
values ('33333333-3333-4333-8333-333333333333','Bruno','#0D9488','{}','{}',5,now(),now());
insert into public.guardias (id,institution_id,date,start_time,end_time,jornada,tipo_dia,hours,rate,suggested_amount,amount,created_at,updated_at)
values ('99999999-9999-4999-8999-999999999992','33333333-3333-4333-8333-333333333333','2027-02-01','07:00','19:00','diurna','semana',12,4,42,42,now(),now());
insert into public.pagos (id,institution_id,period,paid_on,amount,created_at,updated_at)
values ('88888888-8888-4888-8888-888888888888','33333333-3333-4333-8333-333333333333','2027-02','2027-03-02',42,now(),now());
do $$ begin
  assert (select count(*) from public.pagos)=1, 'Bruno sees only his payment';
  assert not exists (select 1 from public.pagos where id='77777777-7777-4777-8777-777777777771'), 'Bruno cannot read Ana payment';
  update public.pagos set amount=99,updated_at=now()+interval '1 day' where id='77777777-7777-4777-8777-777777777771';
  assert not found, 'Bruno cannot update Ana payment';
  begin
    insert into public.pagos(id,institution_id,period,paid_on,amount,created_at,updated_at)
    values(gen_random_uuid(),'11111111-1111-4111-8111-111111111111','2027-02','2027-03-02',1,now(),now());
    raise exception 'foreign institution insert should fail';
  exception when insufficient_privilege then null; end;
  begin
    update public.pagos set institution_id='11111111-1111-4111-8111-111111111111',updated_at=now()+interval '1 day'
    where id='88888888-8888-4888-8888-888888888888';
    raise exception 'foreign institution update should fail';
  exception when insufficient_privilege then null; end;
end $$;
-- Bruno cannot write rows owned by Ana, nor move his own row to Ana, nor delete anything.
do $$ begin
  begin
    insert into public.pagos(id,user_id,institution_id,period,paid_on,amount,created_at,updated_at)
    values(gen_random_uuid(),'aaaaaaaa-0000-4000-8000-000000000001','33333333-3333-4333-8333-333333333333','2027-02','2027-03-02',1,now(),now());
    raise exception 'insert with foreign user_id should fail';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.pagos(id,user_id,institution_id,period,paid_on,amount,created_at,updated_at)
    values(gen_random_uuid(),'aaaaaaaa-0000-4000-8000-000000000001','11111111-1111-4111-8111-111111111111','2027-02','2027-03-02',1,now(),now());
    raise exception 'insert with foreign user_id and institution should fail';
  exception when insufficient_privilege then null; end;
  begin
    update public.pagos set user_id='aaaaaaaa-0000-4000-8000-000000000001',updated_at=now()+interval '1 day'
    where id='88888888-8888-4888-8888-888888888888';
    raise exception 'moving a payment to another account should fail';
  exception when insufficient_privilege then null; end;
  begin
    delete from public.pagos where id='77777777-7777-4777-8777-777777777771';
    raise exception 'delete of a foreign payment should fail';
  exception when insufficient_privilege then null; end;
  begin
    delete from public.pagos where id='88888888-8888-4888-8888-888888888888';
    raise exception 'delete of an own payment should fail (soft delete only)';
  exception when insufficient_privilege then null; end;
  assert (select count(*) from public.pagos)=1, 'Bruno still has exactly his one payment';
end $$;
set request.jwt.claim.sub = 'aaaaaaaa-0000-4000-8000-000000000001';
do $$ begin
  assert (select count(*) from public.pagos)=2, 'Ana sees only her payments';
  assert (select amount from public.pagos where id='77777777-7777-4777-8777-777777777771')=2000000, 'Ana payment unchanged after Bruno attempts';
  assert not exists (select 1 from public.pagos where id='88888888-8888-4888-8888-888888888888'), 'Ana cannot read Bruno payment';
end $$;

-- Payments of one batch never add up to more than its guardias, even when two phones were offline.
-- The refused payment is kept as deleted, so the phone gets an answer and sync goes on.
insert into public.guardias (id, institution_id, date, start_time, end_time, jornada, tipo_dia,
  hours, rate, suggested_amount, amount, created_at, updated_at, deleted_at)
values
  ('99999999-9999-4999-8999-999999999993', '11111111-1111-4111-8111-111111111111', '2027-04-01',
   '07:00', '19:00', 'diurna', 'semana', 12, 50, 600, 600, now(), now(), null),
  ('99999999-9999-4999-8999-999999999994', '11111111-1111-4111-8111-111111111111', '2027-04-30',
   '19:00', '07:00', 'nocturna', 'semana', 12, 50, 400, 400, now(), now(), null),
  -- Neither a deleted guardia nor the next month counts for April.
  ('99999999-9999-4999-8999-999999999995', '11111111-1111-4111-8111-111111111111', '2027-04-15',
   '07:00', '19:00', 'diurna', 'semana', 12, 50, 5000, 5000, now(), now(), now()),
  ('99999999-9999-4999-8999-999999999996', '11111111-1111-4111-8111-111111111111', '2027-05-01',
   '07:00', '19:00', 'diurna', 'semana', 12, 50, 1000, 1000, now(), now(), null);
do $$
declare
  ips constant uuid := '11111111-1111-4111-8111-111111111111';
  phone_a constant uuid := '66666666-6666-4666-8666-666666666661';
  phone_b constant uuid := '66666666-6666-4666-8666-666666666662';
  fits constant uuid := '66666666-6666-4666-8666-666666666663';
  got public.pagos;
begin
  insert into public.pagos (id, institution_id, period, paid_on, amount, created_at, updated_at)
  values (phone_a, ips, '2027-04', '2027-05-02', 600, now(), '2026-05-02T10:00:00Z') returning * into got;
  assert got.deleted_at is null, 'the first phone payment is accepted';

  insert into public.pagos (id, institution_id, period, paid_on, amount, created_at, updated_at)
  values (phone_b, ips, '2027-04', '2027-05-02', 600, now(), '2026-05-02T11:00:00Z') returning * into got;
  assert got.id = phone_b and got.deleted_at = got.updated_at,
    'the second phone payment goes over the total and comes back deleted';

  -- The first answer was lost: the phone sends the same upsert again.
  insert into public.pagos (id, institution_id, period, paid_on, amount, created_at, updated_at, deleted_at)
  values (phone_b, ips, '2027-04', '2027-05-02', 600, now(), '2026-05-02T11:00:00Z', null)
  on conflict (id) do update set amount = excluded.amount, updated_at = excluded.updated_at,
    deleted_at = excluded.deleted_at;
  assert (select deleted_at is not null from public.pagos where id = phone_b), 'a retry does not revive it';

  insert into public.pagos (id, institution_id, period, paid_on, amount, created_at, updated_at)
  values (fits, ips, '2027-04', '2027-05-03', 400, now(), '2026-05-03T10:00:00Z') returning * into got;
  assert got.deleted_at is null, 'a payment that completes the total exactly is accepted';

  -- Neither a bigger amount nor bringing the refused payment back can go over the total.
  update public.pagos set amount = 401, updated_at = '2026-05-04T10:00:00Z' where id = fits returning * into got;
  assert got.deleted_at is not null, 'raising a payment over the total is refused';
  update public.pagos set amount = 400, deleted_at = null, updated_at = '2026-05-04T11:00:00Z'
    where id = fits returning * into got;
  assert got.deleted_at is null, 'the same payment returns when it fits again';
  update public.pagos set deleted_at = null, updated_at = '2026-05-04T12:00:00Z'
    where id = phone_b returning * into got;
  assert got.deleted_at is not null, 'a refused payment does not return while there is no room';

  -- Raising an accepted payment counts its new amount only, not the old one too.
  insert into public.pagos (id, institution_id, period, paid_on, amount, created_at, updated_at)
  values ('66666666-6666-4666-8666-666666666666', ips, '2027-05', '2027-06-02', 500, now(), '2026-06-02T10:00:00Z');
  update public.pagos set amount = 900, updated_at = '2026-06-02T11:00:00Z'
    where id = '66666666-6666-4666-8666-666666666666' returning * into got;
  assert got.deleted_at is null and got.amount = 900, 'raising a payment that still fits is accepted';

  -- One request that removes a payment first and adds two others after.
  insert into public.pagos (id, institution_id, period, paid_on, amount, created_at, updated_at, deleted_at)
  values
    (phone_a, ips, '2027-04', '2027-05-02', 600, now(), '2026-05-05T10:00:00Z', '2026-05-05T10:00:00Z'),
    ('66666666-6666-4666-8666-666666666664', ips, '2027-04', '2027-05-05', 500, now(), '2026-05-05T10:00:01Z', null),
    ('66666666-6666-4666-8666-666666666665', ips, '2027-04', '2027-05-05', 101, now(), '2026-05-05T10:00:02Z', null)
  on conflict (id) do update set updated_at = excluded.updated_at, deleted_at = excluded.deleted_at;
  assert (select sum(amount) from public.pagos
          where institution_id = ips and period = '2027-04' and deleted_at is null) = 900,
    'payments sent together are counted one after the other';

  -- The total dropped later: payments already accepted stay, even when edited.
  update public.guardias set deleted_at = now(), updated_at = now() + interval '1 day'
    where id = '99999999-9999-4999-8999-999999999993';
  insert into public.pagos (id, institution_id, period, paid_on, amount, note, created_at, updated_at)
  values (fits, ips, '2027-04', '2027-05-03', 400, 'nota', now(), '2026-05-06T10:00:00Z')
  on conflict (id) do update set note = excluded.note, updated_at = excluded.updated_at,
    deleted_at = excluded.deleted_at returning * into got;
  assert got.deleted_at is null and got.note = 'nota', 'editing the note of an accepted payment keeps it';
  -- Moving it to another batch is checked against that batch.
  update public.pagos set period = '2027-06', updated_at = '2026-05-07T10:00:00Z' where id = fits returning * into got;
  assert got.deleted_at is not null, 'a batch with no guardias takes no payment';
end $$;
reset role;
\echo 'RLS tests passed'
