-- Equipos: nombres en el snapshot, quitar miembro, salir, archivar y deshacer guardia.
-- Runs after 10_rls_test.sql on the same throwaway database. Any failed check stops psql.
\set ON_ERROR_STOP on

insert into auth.users (id, raw_user_meta_data) values
  ('cccccccc-0000-4000-8000-000000000003', '{"full_name":"Carla"}'),
  ('dddddddd-0000-4000-8000-000000000004', '{"full_name":"Dani"}');
create temporary table team_ctx (k text primary key, v uuid);
grant all on team_ctx to authenticated;

set role authenticated;
set request.jwt.claim.sub = 'cccccccc-0000-4000-8000-000000000003';
do $$ declare r jsonb; begin
  r := public.sun_team_action('create_team', jsonb_build_object('requestId', gen_random_uuid(), 'name', 'Guardia Norte'));
  insert into team_ctx values ('team', (r->>'teamId')::uuid), ('carla', (r->>'memberId')::uuid);
  perform public.sun_team_action('create_invite', jsonb_build_object('requestId', gen_random_uuid(),
    'teamId', r->>'teamId', 'expiresAt', now() + interval '1 day', 'token', repeat('a', 64)));
end $$;

set request.jwt.claim.sub = 'dddddddd-0000-4000-8000-000000000004';
do $$ declare r jsonb; begin
  r := public.sun_team_action('accept_invite', jsonb_build_object('requestId', gen_random_uuid(), 'token', repeat('a', 64)));
  insert into team_ctx values ('dani', (r->>'memberId')::uuid);
end $$;

set request.jwt.claim.sub = 'cccccccc-0000-4000-8000-000000000003';
do $$ declare r jsonb; tid uuid := (select v from team_ctx where k = 'team'); begin
  r := public.sun_team_snapshot(tid);
  assert jsonb_array_length(r->'members') = 2, 'both members are listed';
  assert (select count(*) from jsonb_array_elements(r->'members') m where m->>'displayName' = 'Dani') = 1,
    'members carry their profile name';
  r := public.sun_team_action('assign_shift', jsonb_build_object('requestId', gen_random_uuid(), 'teamId', tid,
    'memberId', (select v from team_ctx where k = 'dani'), 'role', 'Clínica',
    'startsAt', now() + interval '2 days', 'endsAt', now() + interval '2 days 12 hours', 'amount', 500000));
  insert into team_ctx values ('shift', (r->>'shiftId')::uuid);
end $$;

set request.jwt.claim.sub = 'dddddddd-0000-4000-8000-000000000004';
do $$ declare tid uuid := (select v from team_ctx where k = 'team'); begin
  begin
    perform public.sun_team_manage('leave_team', jsonb_build_object('requestId', gen_random_uuid(), 'teamId', tid));
    raise exception 'member with future shifts must not leave';
  exception when others then
    assert sqlerrm = 'MEMBER_HAS_SHIFTS', 'leaving with future shifts is refused: ' || sqlerrm;
  end;
  begin
    perform public.sun_team_manage('cancel_shift', jsonb_build_object('requestId', gen_random_uuid(), 'teamId', tid,
      'shiftId', (select v from team_ctx where k = 'shift')));
    raise exception 'members cannot cancel shifts';
  exception when others then
    assert sqlerrm = 'FORBIDDEN', 'only the admin cancels shifts: ' || sqlerrm;
  end;
end $$;

set request.jwt.claim.sub = 'cccccccc-0000-4000-8000-000000000003';
do $$ declare r jsonb; r2 jsonb; rid uuid := gen_random_uuid(); tid uuid := (select v from team_ctx where k = 'team');
  p jsonb; begin
  p := jsonb_build_object('requestId', rid, 'teamId', tid, 'shiftId', (select v from team_ctx where k = 'shift'));
  r := public.sun_team_manage('cancel_shift', p);
  r2 := public.sun_team_manage('cancel_shift', p);
  assert r = r2, 'cancel_shift retries return the first result';
  assert jsonb_array_length(public.sun_team_snapshot(tid)->'shifts') = 0, 'cancelled shift is gone';
  begin
    perform public.sun_team_manage('leave_team', jsonb_build_object('requestId', gen_random_uuid(), 'teamId', tid));
    raise exception 'admin with members must transfer first';
  exception when others then
    assert sqlerrm = 'ADMIN_MUST_TRANSFER', 'admin cannot leave a team with members: ' || sqlerrm;
  end;
  r := public.sun_team_manage('remove_member', jsonb_build_object('requestId', gen_random_uuid(), 'teamId', tid,
    'memberId', (select v from team_ctx where k = 'dani')));
  r := public.sun_team_snapshot(tid);
  assert (select count(*) from jsonb_array_elements(r->'members') m where m->>'removedAt' is not null and m->>'userId' is null) = 1,
    'removed member stays in history without the account link';
end $$;

set request.jwt.claim.sub = 'dddddddd-0000-4000-8000-000000000004';
do $$ declare tid uuid := (select v from team_ctx where k = 'team'); begin
  assert jsonb_array_length(public.sun_team_snapshot(null)->'teams') = 0, 'removed member no longer sees the team';
  begin
    perform public.sun_team_snapshot(tid);
    raise exception 'removed member cannot open the team';
  exception when others then
    assert sqlerrm = 'NOT_FOUND', 'removed member gets NOT_FOUND: ' || sqlerrm;
  end;
end $$;

set request.jwt.claim.sub = 'cccccccc-0000-4000-8000-000000000003';
do $$ declare r jsonb; tid uuid := (select v from team_ctx where k = 'team'); t2 uuid; begin
  perform public.sun_team_manage('leave_team', jsonb_build_object('requestId', gen_random_uuid(), 'teamId', tid));
  assert jsonb_array_length(public.sun_team_snapshot(null)->'teams') = 0, 'a lone admin leaving archives the team';
  r := public.sun_team_action('create_team', jsonb_build_object('requestId', gen_random_uuid(), 'name', 'Guardia Sur'));
  t2 := (r->>'teamId')::uuid;
  perform public.sun_team_action('create_invite', jsonb_build_object('requestId', gen_random_uuid(),
    'teamId', t2, 'expiresAt', now() + interval '1 day', 'token', repeat('b', 64)));
  perform public.sun_team_manage('archive_team', jsonb_build_object('requestId', gen_random_uuid(), 'teamId', t2));
  assert jsonb_array_length(public.sun_team_snapshot(null)->'teams') = 0, 'archived team disappears';
end $$;

set request.jwt.claim.sub = 'dddddddd-0000-4000-8000-000000000004';
do $$ begin
  begin
    perform public.sun_team_action('accept_invite', jsonb_build_object('requestId', gen_random_uuid(), 'token', repeat('b', 64)));
    raise exception 'archived team invite must fail';
  exception when others then
    assert sqlerrm = 'INVALID_INVITE', 'invites of an archived team are revoked: ' || sqlerrm;
  end;
end $$;
reset role;

do $$ begin
  assert not has_function_privilege('anon', 'public.sun_team_manage(text,jsonb)', 'EXECUTE'),
    'team management requires a signed-in user';
  assert not has_function_privilege('authenticated', 'sun_teams_private.release_member(uuid,uuid)', 'EXECUTE'),
    'helpers are not callable directly';
end $$;
\echo 'Teams tests passed'
