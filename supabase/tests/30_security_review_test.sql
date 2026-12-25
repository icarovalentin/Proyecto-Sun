-- Revisión de seguridad y datos (20261225120000_security_review.sql).
-- Runs last on the same throwaway database. Any failed check stops psql.
\set ON_ERROR_STOP on

-- ------------------------------------------------------------------ privileges
do $$ declare t text; r text; p text; begin
  foreach t in array array['profiles','institutions','guardias','cobros','pagos','holidays','validated_calendars'] loop
    foreach r in array array['anon','authenticated'] loop
      foreach p in array array['TRUNCATE','REFERENCES','TRIGGER','DELETE'] loop
        assert not has_table_privilege(r, 'public.' || t, p), format('%s must not have %s on %s', r, p, t);
      end loop;
      assert has_table_privilege(r, 'public.' || t, 'SELECT') = (r = 'authenticated' or t = 'holidays'),
        format('%s reading %s', r, t);
      assert has_table_privilege(r, 'public.' || t, 'UPDATE') = (r = 'authenticated' and t <> 'holidays'),
        format('%s writing %s', r, t);
    end loop;
  end loop;
end $$;
create table public.future_table (id int);
do $$ begin
  assert not has_table_privilege('authenticated', 'public.future_table', 'TRUNCATE'),
    'new tables start without privileges';
end $$;
drop table public.future_table;

-- ------------------------------------------------------------------ people
insert into auth.users (id, raw_user_meta_data) values
  ('f0000000-0000-4000-8000-000000000001', jsonb_build_object('full_name', repeat('F', 900))),
  ('f0000000-0000-4000-8000-000000000002', '{"full_name":"Gabi"}'),
  ('f0000000-0000-4000-8000-000000000003', '{"full_name":"Hugo"}');
do $$ begin
  assert (select length(display_name) from public.profiles where id = 'f0000000-0000-4000-8000-000000000001') = 200,
    'a very long name is cut, not refused, at sign-up';
end $$;

set role authenticated;
set request.jwt.claim.sub = 'f0000000-0000-4000-8000-000000000002';
insert into public.institutions (id, name, color, rates, times, dia_pago, created_at, updated_at) values
  ('f1000000-0000-4000-8000-000000000002', 'De Gabi', '#0D9488', '{"diurna":{"semana":50000}}', '{}', 5, now(), now());

-- ------------------------------------------------------------------ clocks, ownership and limits
set request.jwt.claim.sub = 'f0000000-0000-4000-8000-000000000001';
do $$
declare
  inst uuid := 'f1000000-0000-4000-8000-000000000001';
  g uuid := 'f2000000-0000-4000-8000-000000000001';
  c public.cobros;
  stamp timestamptz;
begin
  insert into public.institutions (id, name, color, rates, times, dia_pago, created_at, updated_at)
  values (inst, 'Reloj', '#0D9488', '{"diurna":{"semana":50000}}', '{}', 5, '2099-01-01', '2099-01-01');
  select updated_at into stamp from public.institutions where id = inst;
  assert stamp <= clock_timestamp(), 'a stamp years ahead counts as now';
  assert (select created_at from public.institutions where id = inst) = stamp, 'so does its creation';

  update public.institutions set name = 'Otra vez', updated_at = '2099-01-01' where id = inst;
  assert (select updated_at from public.institutions where id = inst) between stamp + interval '1 millisecond' and clock_timestamp() + interval '1 second',
    'the next edit of that device still counts, after the version it changes';
  update public.institutions set name = 'Reloj bien', updated_at = clock_timestamp() + interval '1 second' where id = inst;
  assert (select name from public.institutions where id = inst) = 'Reloj bien', 'and other devices can edit it';
  update public.institutions set updated_at = clock_timestamp() + interval '20 hours' where id = inst;
  assert (select updated_at from public.institutions where id = inst) > clock_timestamp() + interval '19 hours',
    'a clock less than a day ahead is kept';

  c := public.sync_cobro(jsonb_build_object('id', gen_random_uuid(), 'institution_id', inst, 'period', '2026-11',
    'paid_on', '2026-12-05', 'created_at', '2099-01-01', 'updated_at', '2099-01-01'));
  assert c.deleted_at is null and c.updated_at <= clock_timestamp(), 'a payment stamp is brought back too';
  c := public.sync_cobro(to_jsonb(c) || jsonb_build_object('updated_at', '2099-01-02', 'deleted_at', '2099-01-02'));
  assert c.deleted_at <= clock_timestamp(), 'and so is its removal';
  c := public.sync_cobro(jsonb_build_object('id', gen_random_uuid(), 'institution_id', inst, 'period', '2026-11',
    'paid_on', '2026-12-05', 'created_at', clock_timestamp(), 'updated_at', clock_timestamp()));
  assert c.deleted_at is null, 'the batch can be marked again from a device with the right time';

  insert into public.guardias (id, institution_id, date, start_time, end_time, jornada, tipo_dia, hours, rate,
    suggested_amount, amount, created_at, updated_at, institucion_original_id)
  values (g, inst, '2026-11-03', '07:00', '19:00', 'diurna', 'semana', 12, 1, 12, 12, now(), now(), inst);
  begin
    update public.guardias set institucion_original_id = 'f1000000-0000-4000-8000-000000000002',
      updated_at = clock_timestamp() where id = g;
    raise exception 'pricing with the institution of another person must fail';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.guardias set note = repeat('x', 10001), updated_at = clock_timestamp() where id = g;
    raise exception 'a huge note must fail';
  exception when check_violation then null;
  end;
  update public.guardias set note = repeat('x', 10000), updated_at = clock_timestamp() where id = g;

  insert into public.validated_calendars (country_code, year, version, entries)
  select 'PY', 2027, 'v' || n, '[]' from generate_series(1, 500) n;
  begin
    insert into public.validated_calendars (country_code, year, version, entries) values ('PY', 2027, 'v501', '[]');
    raise exception 'the row limit must stop one more';
  exception when program_limit_exceeded then
    assert sqlerrm = 'ROW_LIMIT', sqlerrm;
  end;
  insert into public.validated_calendars (country_code, year, version, entries) values ('PY', 2027, 'v1', '[1]')
    on conflict (user_id, country_code, year, version) do update set entries = excluded.entries, updated_at = clock_timestamp();
end $$;

-- ------------------------------------------------------------------ Equipos
reset role;
select sun_teams_private.extend_plan('f0000000-0000-4000-8000-000000000001', 30, 3, 'test');
create function pg_temp.act(p_user text, p_action text, p jsonb) returns jsonb language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', 'f0000000-0000-4000-8000-00000000000' || p_user, false);
  p := jsonb_build_object('requestId', gen_random_uuid()) || p;
  if p_action in ('cancel_swap','leave_team','archive_team','cancel_shift','remove_member') then
    return public.sun_team_manage(p_action, p);
  end if;
  return public.sun_team_action(p_action, p);
end $$;
create function pg_temp.refused(p_user text, p_action text, p jsonb) returns text language plpgsql as $$
begin
  perform pg_temp.act(p_user, p_action, p);
  return 'accepted';
exception when others then return sqlerrm;
end $$;

do $$
declare
  t jsonb; m2 text; m3 text; s jsonb; sw jsonb; w jsonb; day timestamptz := date_trunc('month', now()) + interval '10 days 12 hours';
  mon text := to_char((date_trunc('month', now()) + interval '10 days') , 'YYYY-MM');
begin
  t := jsonb_build_object('teamId', pg_temp.act('1', 'create_team', '{"name":"Revisión"}')->>'teamId');
  perform pg_temp.act('1', 'create_invite', t || jsonb_build_object('expiresAt', now() + interval '1 day', 'token', repeat('1', 64)));
  perform pg_temp.act('1', 'create_invite', t || jsonb_build_object('expiresAt', now() + interval '1 day', 'token', repeat('2', 64)));

  -- The admin opening their own invite link does not use it up.
  assert pg_temp.act('1', 'accept_invite', jsonb_build_object('token', repeat('1', 64)))->>'teamId' = t->>'teamId', 'a member opens the link';
  m2 := pg_temp.act('2', 'accept_invite', jsonb_build_object('token', repeat('1', 64)))->>'memberId';
  assert m2 is not null, 'and it still works for the person invited';
  assert pg_temp.act('2', 'accept_invite', jsonb_build_object('token', repeat('1', 64)))->>'memberId' = m2, 'opening it twice is harmless';
  assert pg_temp.refused('3', 'accept_invite', jsonb_build_object('token', repeat('1', 64))) = 'INVALID_INVITE', 'one invite, one person';
  m3 := pg_temp.act('3', 'accept_invite', jsonb_build_object('token', repeat('2', 64)))->>'memberId';

  s := t || jsonb_build_object('memberId', m2, 'role', 'Guardia', 'amount', 100);
  assert pg_temp.refused('1', 'assign_shift', s || jsonb_build_object('startsAt', day, 'endsAt', day + interval '49 hours')) = 'INVALID_INPUT', 'too long';
  assert pg_temp.refused('1', 'assign_shift', s || jsonb_build_object('startsAt', day + interval '6 years', 'endsAt', day + interval '6 years 12 hours')) = 'INVALID_INPUT', 'too far';
  assert pg_temp.refused('1', 'assign_shift', s || jsonb_build_object('startsAt', day, 'endsAt', day + interval '12 hours', 'amount', 1000000000001)) = 'INVALID_INPUT', 'too much';
  s := pg_temp.act('1', 'assign_shift', s || jsonb_build_object('startsAt', day, 'endsAt', day + interval '24 hours'));

  -- A swap nobody answers can be withdrawn by whoever asked or by the admin, once.
  w := t || jsonb_build_object('shiftId', s->>'shiftId', 'targetMemberId', m3);
  sw := t || jsonb_build_object('swapId', pg_temp.act('2', 'request_swap', w)->>'swapId');
  assert pg_temp.refused('2', 'request_swap', w) = 'INVALID_STATE', 'one pending swap per shift';
  assert pg_temp.refused('1', 'close_month', t || jsonb_build_object('month', mon)) = 'PENDING_SWAPS', 'the month waits for it';
  assert pg_temp.refused('3', 'cancel_swap', sw) = 'FORBIDDEN', 'the other person answers, does not withdraw';
  assert pg_temp.act('2', 'cancel_swap', sw)->>'status' = 'cancelled', 'whoever asked withdraws';
  assert pg_temp.refused('2', 'cancel_swap', sw) = 'INVALID_STATE', 'only once';
  assert pg_temp.refused('2', 'cancel_swap', t || jsonb_build_object('swapId', gen_random_uuid())) = 'NOT_FOUND', 'unknown swap';
  sw := t || jsonb_build_object('swapId', pg_temp.act('2', 'request_swap', w)->>'swapId');
  assert pg_temp.act('1', 'cancel_swap', sw)->>'status' = 'cancelled', 'the admin withdraws';

  -- Deleting the account of the person asked withdraws the request instead of blocking the month.
  perform pg_temp.act('2', 'request_swap', w);
  perform public.delete_my_account() from (select set_config('request.jwt.claim.sub', 'f0000000-0000-4000-8000-000000000003', false)) x;
  assert not exists (select 1 from auth.users where id = 'f0000000-0000-4000-8000-000000000003'), 'the account is gone';
  assert (select removed_at is not null and user_id is null from sun_teams_private.members where id = m3::uuid), 'it left the team';
  assert pg_temp.act('1', 'close_month', t || jsonb_build_object('month', mon))->>'month' = mon, 'the month closes';
  assert pg_temp.refused('1', 'close_month', t || jsonb_build_object('month', mon)) = 'MONTH_CLOSED', 'once';

  -- Receiving a team needs seats in a running plan; without a plan the team just stays read-only.
  perform sun_teams_private.extend_plan('f0000000-0000-4000-8000-000000000002', 30, 0, 'test');
  assert pg_temp.refused('1', 'transfer_admin', t || jsonb_build_object('memberId', m2)) = 'SEATS_FULL', 'no seats for the team';
  perform sun_teams_private.extend_plan('f0000000-0000-4000-8000-000000000002', 0, 1, 'test');
  assert pg_temp.act('1', 'transfer_admin', t || jsonb_build_object('memberId', m2))->>'memberId' = m2, 'with a seat it moves';

  -- Saved answers do not pile up for ever.
  update sun_teams_private.requests set created_at = now() - interval '31 days' where user_id = 'f0000000-0000-4000-8000-000000000002';
  perform pg_temp.act('2', 'create_team', '{"name":"Otro"}');
  assert (select count(*) from sun_teams_private.requests where user_id = 'f0000000-0000-4000-8000-000000000002') = 1, 'old answers are pruned';
end $$;

-- An order that only adds people gives nothing once the plan ended, and never takes seats away.
do $$ declare u uuid := 'f0000000-0000-4000-8000-000000000001'; begin
  update sun_teams_private.plans set active_until = now() + interval '100 days', seats = 8 where user_id = u;
  insert into sun_teams_private.plan_orders (user_id, code, method, seats, days, amount, currency, status) values
    (u, 'SUN-ADD00005', 'transfer', 5, 0, 1, 'PYG', 'cancelled'), (u, 'SUN-ADD00009', 'transfer', 9, 0, 1, 'PYG', 'pending');
  perform sun_teams_private.confirm_order('SUN-ADD00005');
  assert (select seats from sun_teams_private.plans where user_id = u) = 8, 'an older order does not lower the seats';
  update sun_teams_private.plans set active_until = now() - interval '1 day' where user_id = u;
  begin
    perform sun_teams_private.confirm_order('SUN-ADD00009');
    raise exception 'must not take the payment for nothing';
  exception when others then
    assert sqlerrm = 'PLAN_REQUIRED', sqlerrm;
  end;
  assert (select status from sun_teams_private.plan_orders where code = 'SUN-ADD00009') = 'pending', 'the order stays open';
end $$;

-- Every foreign key of the team tables has an index.
do $$ declare missing text; begin
  select string_agg(c.conrelid::regclass || ' ' || c.conname, ', ') into missing from pg_constraint c
  where c.contype = 'f' and c.connamespace = 'sun_teams_private'::regnamespace and not exists (
    select 1 from pg_index i where i.indrelid = c.conrelid and i.indpred is null
      and (i.indkey::int2[])[0:cardinality(c.conkey) - 1] = c.conkey);
  assert missing is null, 'foreign keys without index: ' || missing;
end $$;
\echo 'Security review tests passed'
