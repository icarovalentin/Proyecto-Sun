-- Límite de personas por turno (20261225230000_turn_limit.sql). Cualquier fallo frena psql.
\set ON_ERROR_STOP on

insert into auth.users (id, email) values
  ('af000000-0000-4000-8000-000000000001', 'uno@sun.test'),
  ('af000000-0000-4000-8000-000000000002', 'dos@sun.test'),
  ('af000000-0000-4000-8000-000000000003', 'tres@sun.test');
select sun_teams_private.extend_plan('af000000-0000-4000-8000-000000000001', 30, 5, 'test');

create function pg_temp.act(p_fn text, p_user text, p_action text, p jsonb) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform set_config('request.jwt.claim.sub', 'af000000-0000-4000-8000-00000000000' || p_user, true);
  set local role authenticated;
  execute format('select public.%I($1,$2)', p_fn) into r using p_action, p || jsonb_build_object('requestId', gen_random_uuid());
  reset role;
  return r;
exception when others then
  return jsonb_build_object('error', sqlerrm);
end $$;

do $$
declare t jsonb; med text; m text[]; r jsonb; s1 text; s2 text; k text := repeat('ef', 32); app text;
  d date := (now() at time zone 'America/Asuncion')::date + 10;
  week jsonb := '[1,1,1,1,1,1,1]';
begin
  t := jsonb_build_object('teamId', pg_temp.act('sun_team_action', '1', 'create_team', '{"name":"Límite"}')->>'teamId');
  for i in 2..3 loop
    perform pg_temp.act('sun_team_action', '1', 'create_invite', t || jsonb_build_object('expiresAt', now() + interval '1 day', 'token', left(k, 62) || '0' || i));
    m[i] := pg_temp.act('sun_team_action', i::text, 'accept_invite', jsonb_build_object('token', left(k, 62) || '0' || i))->>'memberId';
  end loop;
  m[1] := (select id from sun_teams_private.members where team_id = (t->>'teamId')::uuid and role = 'admin');
  med := pg_temp.act('sun_team_admin', '1', 'save_role', t || jsonb_build_object('name', 'Médico/a', 'needDay', week, 'needNight', week, 'rateDay', '[1,1,1]'::jsonb, 'rateNight', '[1,1,1]'::jsonb))->>'roleId';

  -- Two people ask for the same place while it is free; then the admin gives it to somebody else.
  app := pg_temp.act('sun_team_admin', '3', 'apply', t || jsonb_build_object('roleId', med, 'date', d, 'turn', 'day'))->>'applicationId';
  r := t || jsonb_build_object('roleId', med, 'role', 'Médico/a', 'amount', 1, 'startsAt', (d + time '07:00') at time zone 'America/Asuncion', 'endsAt', (d + time '19:00') at time zone 'America/Asuncion');
  s1 := pg_temp.act('sun_team_admin', '1', 'save_shift', r || jsonb_build_object('memberId', m[2]))->>'shiftId';
  assert s1 is not null, 'the first one fits';
  assert pg_temp.act('sun_team_admin', '1', 'save_shift', r || jsonb_build_object('memberId', m[1]))->>'error' = 'TURN_FULL', 'the second one does not';
  assert pg_temp.act('sun_team_admin', '1', 'save_shift', r || jsonb_build_object('memberId', m[1], 'roleId', null, 'role', 'médico/a '))->>'error' = 'TURN_FULL', 'nor by name only';
  assert pg_temp.act('sun_team_action', '1', 'assign_shift', r || jsonb_build_object('memberId', m[1]))->>'error' = 'TURN_FULL', 'nor from the older app';
  assert pg_temp.act('sun_team_admin', '1', 'resolve_application', t || jsonb_build_object('applicationId', app, 'accept', true, 'amount', 1))->>'error' = 'TURN_FULL', 'nor by accepting a request';
  assert pg_temp.act('sun_team_admin', '1', 'save_shift', r || jsonb_build_object('memberId', m[1], 'roleId', null, 'role', 'Chofer'))->>'shiftId' is not null, 'another function has no limit';

  -- Changing person or value keeps the place; moving into a full turn does not.
  assert pg_temp.act('sun_team_admin', '1', 'save_shift', r || jsonb_build_object('shiftId', s1, 'memberId', m[3], 'amount', 5))->>'shiftId' = s1, 'same place, another person';
  s2 := pg_temp.act('sun_team_admin', '1', 'save_shift', r || jsonb_build_object('memberId', m[2], 'startsAt', (d + 1 + time '07:00') at time zone 'America/Asuncion', 'endsAt', (d + 1 + time '19:00') at time zone 'America/Asuncion'))->>'shiftId';
  assert pg_temp.act('sun_team_admin', '1', 'save_shift', r || jsonb_build_object('shiftId', s2, 'memberId', m[2]))->>'error' = 'TURN_FULL', 'moved into a full turn';

  -- A swap keeps the number of people.
  app := pg_temp.act('sun_team_action', '3', 'request_swap', t || jsonb_build_object('shiftId', s1, 'targetMemberId', m[2]))->>'swapId';
  assert pg_temp.act('sun_team_action', '2', 'resolve_swap', t || jsonb_build_object('swapId', app, 'accept', true)) ? 'error' = false, 'a swap still works';

  -- 24 hours fill the day and the night; one more hour does not fill the next turn.
  assert (select string_agg(o.date - d || o.turn, ',' order by o.date, o.turn) from sun_teams_private.turns_of((d + time '07:00') at time zone 'America/Asuncion', (d + 1 + time '07:00') at time zone 'America/Asuncion') o) = '0day,0night', '24 hours';
  assert (select count(*) from sun_teams_private.turns_of((d + time '07:00') at time zone 'America/Asuncion', (d + time '20:00') at time zone 'America/Asuncion')) = 1, '13 hours';
  assert (select string_agg(o.date - d || o.turn, ',' order by o.date, o.turn) from sun_teams_private.turns_of((d + time '19:00') at time zone 'America/Asuncion', (d + 1 + time '19:00') at time zone 'America/Asuncion') o) = '0night,1day', 'from the night on';

  -- A turn already over the limit keeps its guardias, and they can still be corrected.
  perform pg_temp.act('sun_team_admin', '1', 'save_day', t || jsonb_build_object('date', d, 'bonus', 0, 'roles', jsonb_build_array(jsonb_build_object('roleId', med, 'needDay', 0, 'needNight', null, 'amountDay', null, 'amountNight', null))));
  assert pg_temp.act('sun_team_admin', '1', 'save_shift', r || jsonb_build_object('shiftId', s1, 'memberId', m[2], 'amount', 9))->>'shiftId' = s1, 'still editable';
  raise notice 'Turn limit tests passed';
end $$;
