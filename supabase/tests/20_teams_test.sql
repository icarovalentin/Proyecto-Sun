-- Equipos: nombres en el snapshot, quitar miembro, salir, archivar y deshacer guardia.
-- Runs after 10_rls_test.sql on the same throwaway database. Any failed check stops psql.
\set ON_ERROR_STOP on

insert into auth.users (id, raw_user_meta_data) values
  ('cccccccc-0000-4000-8000-000000000003', '{"full_name":"Carla"}'),
  ('dddddddd-0000-4000-8000-000000000004', '{"full_name":"Dani"}');
create temporary table team_ctx (k text primary key, v uuid);
grant all on team_ctx to authenticated;

-- Plan: creating a team needs a paid plan; only the server can grant it.
set role authenticated;
set request.jwt.claim.sub = 'cccccccc-0000-4000-8000-000000000003';
do $$ begin
  assert (public.sun_team_snapshot(null)->'plan'->>'active')::boolean = false, 'no plan by default';
  begin
    perform public.sun_team_action('create_team', jsonb_build_object('requestId', gen_random_uuid(), 'name', 'Sin plan'));
    raise exception 'a team without a plan must fail';
  exception when others then
    assert sqlerrm = 'PLAN_REQUIRED', 'creating without a plan: ' || sqlerrm;
  end;
end $$;
reset role;
select sun_teams_private.extend_plan('cccccccc-0000-4000-8000-000000000003', 30, 1, 'test');

set role authenticated;
set request.jwt.claim.sub = 'cccccccc-0000-4000-8000-000000000003';
do $$ declare r jsonb; begin
  r := public.sun_team_action('create_team', jsonb_build_object('requestId', gen_random_uuid(), 'name', 'Guardia Norte'));
  insert into team_ctx values ('team', (r->>'teamId')::uuid), ('carla', (r->>'memberId')::uuid);
  perform public.sun_team_action('create_invite', jsonb_build_object('requestId', gen_random_uuid(),
    'teamId', r->>'teamId', 'expiresAt', now() + interval '1 day', 'token', repeat('a', 64)));
end $$;

-- One paid seat: the open invitation takes it, so a second one is refused.
do $$ begin
  perform public.sun_team_action('create_invite', jsonb_build_object('requestId', gen_random_uuid(),
    'teamId', (select v from team_ctx where k = 'team'), 'expiresAt', now() + interval '1 day', 'token', repeat('d', 64)));
  raise exception 'inviting past the paid seats must fail';
exception when others then
  assert sqlerrm = 'SEATS_FULL', 'inviting past the paid seats: ' || sqlerrm;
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
  assert (public.sun_team_snapshot(tid)->>'teamPlanActive')::boolean, 'the admin plan covers the team';
  assert (public.sun_team_snapshot(tid)->'plan'->>'seatsUsed')::int = 1, 'only invited people take a seat';
  assert (public.sun_team_snapshot(tid)->'planOffer'->>'base')::bigint = 500000, 'the price comes from the server';
  assert jsonb_array_length(public.sun_my_team_shifts()) = 0, 'the admin does not get other people shifts';
end $$;

-- A member never pays: Dani has no plan and still sees the team and gets their guardia.
set request.jwt.claim.sub = 'dddddddd-0000-4000-8000-000000000004';
do $$ declare r jsonb; begin
  r := public.sun_my_team_shifts();
  assert jsonb_array_length(r) = 1 and r->0->>'teamName' = 'Guardia Norte', 'my team shifts reach my calendar';
end $$;

-- Expired plan: the team stays readable, the admin cannot add anything new.
reset role;
update sun_teams_private.plans set active_until = now() - interval '1 minute';
set role authenticated;
set request.jwt.claim.sub = 'cccccccc-0000-4000-8000-000000000003';
do $$ declare tid uuid := (select v from team_ctx where k = 'team'); begin
  assert not (public.sun_team_snapshot(tid)->>'teamPlanActive')::boolean, 'expired plan is reported';
  begin
    perform public.sun_team_action('create_invite', jsonb_build_object('requestId', gen_random_uuid(),
      'teamId', tid, 'expiresAt', now() + interval '1 day', 'token', repeat('c', 64)));
    raise exception 'inviting with an expired plan must fail';
  exception when others then
    assert sqlerrm = 'PLAN_REQUIRED', 'inviting with an expired plan: ' || sqlerrm;
  end;
  begin
    perform public.sun_team_action('close_month', jsonb_build_object('requestId', gen_random_uuid(),
      'teamId', tid, 'month', '2026-01'));
    raise exception 'closing with an expired plan must fail';
  exception when others then
    assert sqlerrm = 'PLAN_REQUIRED', 'closing with an expired plan: ' || sqlerrm;
  end;
end $$;
reset role;
do $$ begin
  assert sun_teams_private.extend_plan('cccccccc-0000-4000-8000-000000000003', 30, 1, 'test') > now() + interval '29 days',
    'renewing an expired plan counts from today';
  assert sun_teams_private.extend_plan('cccccccc-0000-4000-8000-000000000003', 30, 1, 'test') > now() + interval '59 days',
    'renewing early adds to the time left';
end $$;
set role authenticated;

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
  assert not has_function_privilege('authenticated', 'sun_teams_private.extend_plan(uuid,integer,integer,text)', 'EXECUTE'),
    'nobody grants a plan to themselves';
  assert not has_function_privilege('anon', 'public.sun_my_team_shifts()', 'EXECUTE'),
    'team shifts require a signed-in user';
end $$;
-- Bank transfer: the server prices the order, and confirming it twice adds the time once.
insert into auth.users (id) values ('eeeeeeee-0000-4000-8000-000000000005');
set role authenticated;
set request.jwt.claim.sub = 'eeeeeeee-0000-4000-8000-000000000005';
do $$ begin
  perform public.sun_team_plan_order(10, 'transfer');
  raise exception 'transfer must be closed until the bank details are set';
exception when others then
  assert sqlerrm = 'INVALID_INPUT', 'transfer without bank details: ' || sqlerrm;
end $$;
reset role;
update sun_teams_private.plan_offer set transfer_info = 'Banco de prueba';
set role authenticated;
do $$ declare a jsonb; b jsonb; begin
  a := public.sun_team_plan_order(10, 'transfer');
  assert (a->>'amount')::bigint = 1700000, 'base plus 10 people for 12 months: ' || a::text;
  assert public.sun_team_plan_order(10, 'transfer') = a, 'asking again keeps the same code';
  b := public.sun_team_plan_order(3, 'transfer');
  assert b->>'code' <> a->>'code', 'another number of people is another order';
  assert public.sun_team_snapshot(null)->'planOrder'->>'code' = b->>'code', 'the pending order is shown';
  assert (public.sun_team_snapshot(null)->'plan'->>'active')::boolean = false, 'ordering does not activate';
end $$;
reset role;
do $$ declare c text; x timestamptz; r jsonb; begin
  select code into c from sun_teams_private.plan_orders
    where user_id = 'eeeeeeee-0000-4000-8000-000000000005' and status = 'pending';
  x := sun_teams_private.confirm_order(c, 'recibo 1');
  assert x = sun_teams_private.confirm_order(c), 'confirming twice adds the time once';
  assert x between now() + interval '364 days' and now() + interval '366 days', 'one year';
  perform set_config('request.jwt.claim.sub', 'eeeeeeee-0000-4000-8000-000000000005', true);
  r := public.sun_team_plan_order(5, 'transfer');
  assert (r->>'amount')::bigint between 240000 and 260000, 'two more people pay only the months left: ' || r::text;
  assert sun_teams_private.confirm_order(r->>'code') = x, 'adding people does not move the end date';
  assert (select seats from sun_teams_private.plans where user_id = 'eeeeeeee-0000-4000-8000-000000000005') = 5, 'seats grow';
  assert not has_function_privilege('authenticated', 'sun_teams_private.confirm_order(text,text)', 'EXECUTE'),
    'nobody confirms their own payment';
end $$;
\echo 'Teams tests passed'
