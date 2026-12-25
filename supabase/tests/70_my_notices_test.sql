-- Avisos de todos mis equipos (20261226000000_my_notices.sql). Cualquier fallo frena psql.
\set ON_ERROR_STOP on

insert into auth.users (id, email) values
  ('b1000000-0000-4000-8000-000000000001', 'eva@sun.test'),
  ('b1000000-0000-4000-8000-000000000002', 'leo@sun.test'),
  ('b1000000-0000-4000-8000-000000000003', 'admin2@sun.test');
select sun_teams_private.extend_plan('b1000000-0000-4000-8000-000000000003', 30, 9, 'test');

create function pg_temp.mine(p_user text) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform set_config('request.jwt.claim.sub', 'b1000000-0000-4000-8000-00000000000' || p_user, true);
  set local role authenticated;
  r := public.sun_my_notices();
  reset role;
  return r;
end $$;

do $$
declare t1 uuid; t2 uuid; m1 uuid; m2 uuid; other uuid; r jsonb;
begin
  perform set_config('request.jwt.claim.sub', 'b1000000-0000-4000-8000-000000000003', true);
  insert into sun_teams_private.teams (name) values ('Uno') returning id into t1;
  insert into sun_teams_private.teams (name) values ('Dos') returning id into t2;
  insert into sun_teams_private.members (team_id, user_id, role) values (t1, 'b1000000-0000-4000-8000-000000000003', 'admin'), (t2, 'b1000000-0000-4000-8000-000000000003', 'admin');
  insert into sun_teams_private.members (team_id, user_id, role) values (t1, 'b1000000-0000-4000-8000-000000000001', 'member') returning id into m1;
  insert into sun_teams_private.members (team_id, user_id, role) values (t2, 'b1000000-0000-4000-8000-000000000001', 'member') returning id into m2;
  insert into sun_teams_private.members (team_id, user_id, role) values (t2, 'b1000000-0000-4000-8000-000000000002', 'member') returning id into other;
  insert into sun_teams_private.notices (member_id, kind, data, created_at) values
    (m1, 'special_day', '{"date":"2026-12-25"}', now() - interval '2 hours'),
    (m2, 'shift_assigned', '{}', now() - interval '1 hour'),
    (m2, 'shift_removed', '{}', now()),
    (m1, 'special_day', '{}', now() - interval '91 days'),
    (other, 'shift_assigned', '{}', now());

  r := pg_temp.mine('1');
  assert (r->>'unread')::int = 4 and jsonb_array_length(r->'notices') = 4 and jsonb_array_length(r->'teams') = 2, 'both teams, nobody else';
  assert r->'notices'->0->>'kind' = 'shift_removed' and r->'notices'->0->>'teamId' = t2::text, 'newest first, with its team';

  -- Reading what was on screen leaves a newer one unread, and drops what is older than 90 days.
  perform set_config('request.jwt.claim.sub', 'b1000000-0000-4000-8000-000000000001', true);
  set local role authenticated;
  perform public.sun_read_my_notices(now() - interval '1 minute');
  reset role;
  r := pg_temp.mine('1');
  assert (r->>'unread')::int = 1 and jsonb_array_length(r->'notices') = 3, 'the history stays';
  assert (pg_temp.mine('2')->>'unread')::int = 1, 'other people keep theirs';

  update sun_teams_private.teams set archived_at = now() where id = t2;
  assert (pg_temp.mine('1')->>'unread')::int = 0, 'an archived team is not shown';
  assert not has_function_privilege('anon', 'public.sun_my_notices()', 'execute') and not has_function_privilege('anon', 'public.sun_read_my_notices(timestamptz)', 'execute'), 'signed in only';
  raise notice 'My notices tests passed';
end $$;
