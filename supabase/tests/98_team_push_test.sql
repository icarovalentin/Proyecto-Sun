-- Avisos del equipo en el celular (20261229200000_team_push.sql). Cualquier fallo frena psql.
\set ON_ERROR_STOP on

insert into auth.users (id, email) values
  ('c7000000-0000-4000-8000-000000000001', 'push1@sun.test'),
  ('c7000000-0000-4000-8000-000000000002', 'push2@sun.test');
insert into auth.sessions (id, user_id) values
  ('c7000000-0000-4000-8000-0000000000a1', 'c7000000-0000-4000-8000-000000000001'),
  ('c7000000-0000-4000-8000-0000000000a2', 'c7000000-0000-4000-8000-000000000001'),
  ('c7000000-0000-4000-8000-0000000000b1', 'c7000000-0000-4000-8000-000000000002');
select sun_teams_private.extend_plan('c7000000-0000-4000-8000-000000000001', 30, 9, 'test');

create function pg_temp.device(p_user text, p_session text, p_device text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', 'c7000000-0000-4000-8000-00000000000' || p_user, true);
  perform set_config('request.jwt.claims', jsonb_build_object('session_id', 'c7000000-0000-4000-8000-0000000000' || p_session)::text, true);
  set local role authenticated;
  perform public.sun_push_device(p_device);
  reset role;
end $$;

do $$
declare t uuid; m1 uuid; m2 uuid; old_one uuid; n uuid; c jsonb; f text; failed boolean;
begin
  perform set_config('request.jwt.claim.sub', 'c7000000-0000-4000-8000-000000000001', true);
  insert into sun_teams_private.teams (name) values ('Push') returning id into t;
  insert into sun_teams_private.members (team_id, user_id, role) values (t, 'c7000000-0000-4000-8000-000000000001', 'admin') returning id into m1;
  insert into sun_teams_private.members (team_id, user_id, role) values (t, 'c7000000-0000-4000-8000-000000000002', 'member') returning id into m2;
  insert into sun_teams_private.notices (member_id, kind, data, created_at) values (m1, 'special_day', '{}', now() - interval '1 hour') returning id into old_one;
  assert public.sun_team_push_claim() = '[]', 'nobody has a phone yet';

  perform pg_temp.device('1', 'a1', 'device-aaaaaaaaaa');
  perform pg_temp.device('1', 'a2', 'device-bbbbbbbbbb');
  assert public.sun_team_push_claim() = '[]', 'what happened before the phone joined is not sent';

  insert into sun_teams_private.notices (member_id, kind, data) values (m1, 'swap_requested', '{"from":"Beto"}'), (m1, 'special_day', '{}'), (m2, 'special_day', '{}');
  c := public.sun_team_push_claim();
  assert jsonb_array_length(c) = 1 and c->0->>'owner' = 'c7000000-0000-4000-8000-000000000001' and c->0->>'teamId' = t::text, 'only who has a phone';
  assert jsonb_array_length(c->0->'notices') = 2 and c->0->'devices' = '["device-aaaaaaaaaa","device-bbbbbbbbbb"]', 'together, for each phone';
  assert public.sun_team_push_claim() = '[]', 'not twice';
  assert (select count(*) from sun_teams_private.notices where member_id = m1 and emailed_at is not null) = 0, 'the mail is counted apart';

  n := (c->0->'notices'->0->>'id')::uuid;
  perform public.sun_team_push_release(array[n]);
  assert public.sun_team_push_claim()->0->'notices'->0->>'id' = n::text, 'what failed goes again';

  -- Signing out ends the sessions on the server.
  delete from auth.sessions where id = 'c7000000-0000-4000-8000-0000000000a1';
  insert into sun_teams_private.notices (member_id, kind, data) values (m1, 'special_day', '{}');
  assert public.sun_team_push_claim()->0->'devices' = '["device-bbbbbbbbbb"]', 'a phone without session gets nothing';
  assert (select count(*) from sun_teams_private.push_devices) = 1, 'and is forgotten';

  -- The same phone with another account leaves the first one.
  perform pg_temp.device('2', 'b1', 'device-bbbbbbbbbb');
  insert into sun_teams_private.notices (member_id, kind, data) values (m1, 'special_day', '{}'), (m2, 'special_day', '{}');
  c := public.sun_team_push_claim();
  assert jsonb_array_length(c) = 1 and c->0->>'owner' = 'c7000000-0000-4000-8000-000000000002', 'a phone has one account';

  perform pg_temp.device('2', 'b1', 'device-cccccccccc');
  assert (select array_agg(device) from sun_teams_private.push_devices) = '{device-cccccccccc}', 'a new code replaces the old one';
  perform pg_temp.device('2', 'b1', null);
  assert not exists (select 1 from sun_teams_private.push_devices), 'turned off by the person';
  perform pg_temp.device('2', 'b1', 'device-cccccccccc');
  perform public.sun_push_device_gone('device-cccccccccc');
  assert not exists (select 1 from sun_teams_private.push_devices), 'the app was uninstalled';

  perform pg_temp.device('2', 'b1', 'device-cccccccccc');
  delete from auth.sessions where user_id = 'c7000000-0000-4000-8000-000000000002';
  failed := false;
  begin perform pg_temp.device('2', 'b1', 'device-cccccccccc'); exception when others then failed := true; end;
  reset role;
  assert failed, 'a session that ended cannot join again';
  failed := false;
  begin perform pg_temp.device('1', 'a2', 'no spaces here'); exception when others then failed := true; end;
  reset role;
  assert failed, 'only a code';

  foreach f in array array['public.sun_team_push_claim()', 'public.sun_team_push_release(uuid[])', 'public.sun_push_device_gone(text)'] loop
    assert not has_function_privilege('anon', f, 'execute') and not has_function_privilege('authenticated', f, 'execute'), f || ' is only for the server';
    assert has_function_privilege('service_role', f, 'execute'), f || ' runs from team-mail';
  end loop;
  assert not has_function_privilege('anon', 'public.sun_push_device(text)', 'execute'), 'needs an account';
end $$;
select 'Team push tests passed';
