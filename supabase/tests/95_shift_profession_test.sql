-- Cada guardia con alguien de su profesión (20261228000000_shift_profession.sql). Cualquier fallo frena psql.
\set ON_ERROR_STOP on

insert into auth.users (id, email) values
  ('a9100000-0000-4000-8000-000000000001', 'p1@sun.test'),
  ('a9100000-0000-4000-8000-000000000002', 'p2@sun.test'),
  ('a9100000-0000-4000-8000-000000000003', 'p3@sun.test');
select sun_teams_private.extend_plan('a9100000-0000-4000-8000-000000000001', 30, 5, 'test');

create function pg_temp.act(p_fn text, p_user text, p_action text, p jsonb) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform set_config('request.jwt.claim.sub', 'a9100000-0000-4000-8000-00000000000' || p_user, true);
  set local role authenticated;
  execute format('select public.%I($1,$2)', p_fn) into r using p_action, p || jsonb_build_object('requestId', gen_random_uuid());
  reset role;
  return r;
exception when others then
  return jsonb_build_object('error', sqlerrm);
end $$;

do $$
declare t jsonb; med text; enf text; m text[]; r jsonb; s text; k text := repeat('fa', 32);
  d date := (now() at time zone 'America/Asuncion')::date + 10;
  week jsonb := '[3,3,3,3,3,3,3]';
begin
  t := jsonb_build_object('teamId', pg_temp.act('sun_team_action', '1', 'create_team', '{"name":"Profesiones"}')->>'teamId');
  for i in 2..3 loop
    perform pg_temp.act('sun_team_action', '1', 'create_invite', t || jsonb_build_object('expiresAt', now() + interval '1 day', 'token', left(k, 62) || '0' || i));
    m[i] := pg_temp.act('sun_team_action', i::text, 'accept_invite', jsonb_build_object('token', left(k, 62) || '0' || i))->>'memberId';
  end loop;
  r := jsonb_build_object('needDay', week, 'needNight', week, 'rateDay', '[1,1,1]'::jsonb, 'rateNight', '[1,1,1]'::jsonb);
  med := pg_temp.act('sun_team_admin', '1', 'save_role', t || r || '{"name":"Médico/a"}')->>'roleId';
  enf := pg_temp.act('sun_team_admin', '1', 'save_role', t || r || '{"name":"Enfermero/a"}')->>'roleId';
  perform pg_temp.act('sun_team_admin', '1', 'set_member_role', t || jsonb_build_object('memberId', m[2], 'roleId', med));
  r := t || jsonb_build_object('amount', 1, 'startsAt', (d + time '07:00') at time zone 'America/Asuncion', 'endsAt', (d + time '19:00') at time zone 'America/Asuncion');

  assert pg_temp.act('sun_team_admin', '1', 'save_shift', r || jsonb_build_object('memberId', m[2], 'roleId', enf, 'role', 'Enfermero/a'))->>'error' = 'ROLE_MISMATCH', 'a doctor is no nurse';
  assert pg_temp.act('sun_team_admin', '1', 'save_shift', r || jsonb_build_object('memberId', m[2], 'role', ' enfermero/a '))->>'error' = 'ROLE_MISMATCH', 'nor by writing the name';
  assert pg_temp.act('sun_team_admin', '1', 'save_shift', r || jsonb_build_object('memberId', m[2], 'roleId', enf, 'role', 'Enfermero/a', 'extra', true))->>'error' = 'ROLE_MISMATCH', 'nor as an extra';
  s := pg_temp.act('sun_team_admin', '1', 'save_shift', r || jsonb_build_object('memberId', m[2], 'roleId', med, 'role', 'Médico/a'))->>'shiftId';
  assert s is not null, 'their own profession';

  perform pg_temp.act('sun_team_admin', '1', 'set_member_role', t || jsonb_build_object('memberId', m[3], 'roleId', enf));
  assert pg_temp.act('sun_team_admin', '1', 'save_shift', r || jsonb_build_object('shiftId', s, 'memberId', m[3], 'roleId', med, 'role', 'Médico/a'))->>'error' = 'ROLE_MISMATCH', 'an edit cannot hand it to a nurse';

  -- An older guardia out of place can still have its value fixed.
  perform pg_temp.act('sun_team_admin', '1', 'set_member_role', t || jsonb_build_object('memberId', m[2], 'roleId', enf));
  assert pg_temp.act('sun_team_admin', '1', 'save_shift', r || jsonb_build_object('shiftId', s, 'memberId', m[2], 'roleId', med, 'role', 'Médico/a', 'amount', 5))->>'shiftId' = s, 'its value can change';
  assert pg_temp.act('sun_team_admin', '1', 'save_shift', r || jsonb_build_object('shiftId', s, 'memberId', m[2], 'role', 'Traslado'))->>'shiftId' = s, 'another function takes anybody';
end $$;
select 'Shift profession tests passed';
