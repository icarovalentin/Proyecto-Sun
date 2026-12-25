-- Persona extra en un turno completo (20261227000000_team_extra.sql). Cualquier fallo frena psql.
\set ON_ERROR_STOP on

insert into auth.users (id, email) values
  ('a8000000-0000-4000-8000-000000000001', 'x1@sun.test'),
  ('a8000000-0000-4000-8000-000000000002', 'x2@sun.test'),
  ('a8000000-0000-4000-8000-000000000003', 'x3@sun.test');
select sun_teams_private.extend_plan('a8000000-0000-4000-8000-000000000001', 30, 5, 'test');

create function pg_temp.act(p_fn text, p_user text, p_action text, p jsonb) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform set_config('request.jwt.claim.sub', 'a8000000-0000-4000-8000-00000000000' || p_user, true);
  set local role authenticated;
  execute format('select public.%I($1,$2)', p_fn) into r using p_action, p || jsonb_build_object('requestId', gen_random_uuid());
  reset role;
  return r;
exception when others then
  return jsonb_build_object('error', sqlerrm);
end $$;

do $$
declare t jsonb; med text; m text[]; r jsonb; s1 text; s2 text; k text := repeat('ed', 32); snap jsonb;
  d date := (now() at time zone 'America/Asuncion')::date + 10;
  week jsonb := '[1,1,1,1,1,1,1]';
begin
  t := jsonb_build_object('teamId', pg_temp.act('sun_team_action', '1', 'create_team', '{"name":"Extra"}')->>'teamId');
  for i in 2..3 loop
    perform pg_temp.act('sun_team_action', '1', 'create_invite', t || jsonb_build_object('expiresAt', now() + interval '1 day', 'token', left(k, 62) || '0' || i));
    m[i] := pg_temp.act('sun_team_action', i::text, 'accept_invite', jsonb_build_object('token', left(k, 62) || '0' || i))->>'memberId';
  end loop;
  m[1] := (select id from sun_teams_private.members where team_id = (t->>'teamId')::uuid and role = 'admin');
  med := pg_temp.act('sun_team_admin', '1', 'save_role', t || jsonb_build_object('name', 'Médico/a', 'needDay', week, 'needNight', week, 'rateDay', '[1,1,1]'::jsonb, 'rateNight', '[1,1,1]'::jsonb))->>'roleId';
  r := t || jsonb_build_object('roleId', med, 'role', 'Médico/a', 'amount', 1, 'startsAt', (d + time '07:00') at time zone 'America/Asuncion', 'endsAt', (d + time '19:00') at time zone 'America/Asuncion');
  s1 := pg_temp.act('sun_team_admin', '1', 'save_shift', r || jsonb_build_object('memberId', m[2]))->>'shiftId';

  assert pg_temp.act('sun_team_admin', '1', 'save_shift', r || jsonb_build_object('memberId', m[3], 'extra', false))->>'error' = 'TURN_FULL', 'full without asking for an extra';
  assert pg_temp.act('sun_team_admin', '2', 'save_shift', r || jsonb_build_object('memberId', m[3], 'extra', true))->>'error' = 'FORBIDDEN', 'only the admin adds an extra';
  s2 := pg_temp.act('sun_team_admin', '1', 'save_shift', r || jsonb_build_object('memberId', m[3], 'extra', true))->>'shiftId';
  assert s2 is not null, 'the admin adds an extra';
  assert pg_temp.act('sun_team_admin', '3', 'apply', t || jsonb_build_object('roleId', med, 'date', d, 'turn', 'day')) ? 'error', 'nobody can ask for a full turn';

  -- The older app does not send the flag: changing the value keeps it.
  assert pg_temp.act('sun_team_admin', '1', 'save_shift', r || jsonb_build_object('shiftId', s2, 'memberId', m[3], 'amount', 7))->>'shiftId' = s2, 'an extra can be edited';
  assert (select extra from sun_teams_private.shifts where id = s2::uuid), 'and stays an extra';
  assert pg_temp.act('sun_team_admin', '1', 'save_shift', r || jsonb_build_object('shiftId', s2, 'memberId', m[3], 'extra', false))->>'error' = 'TURN_FULL', 'it is no usual place while the turn is full';

  perform set_config('request.jwt.claim.sub', 'a8000000-0000-4000-8000-000000000002', true);
  snap := public.sun_team_snapshot((t->>'teamId')::uuid);
  assert (select count(*) from jsonb_array_elements(snap->'shifts') x where (x->>'extra')::boolean) = 1, 'the team sees who is the extra';

  -- When the other person leaves, the extra covers the place.
  assert pg_temp.act('sun_team_manage', '1', 'cancel_shift', t || jsonb_build_object('shiftId', s1)) ? 'error' = false, 'the first one leaves';
  assert sun_teams_private.turn_free(med::uuid, d, 'day') = 0, 'the place is covered';
  assert pg_temp.act('sun_team_admin', '1', 'save_shift', r || jsonb_build_object('shiftId', s2, 'memberId', m[3], 'extra', false))->>'shiftId' = s2, 'and it becomes a usual one';
end $$;
select 'Team extra tests passed';
