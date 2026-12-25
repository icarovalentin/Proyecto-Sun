-- Panel de quien administra (20261225190000_team_admin.sql).
-- Runs last on the same throwaway database. Any failed check stops psql.
\set ON_ERROR_STOP on

insert into auth.users (id, email, raw_user_meta_data) values
  ('ad000000-0000-4000-8000-000000000001', 'ada@sun.test', '{"full_name":"Ada"}'),
  ('ad000000-0000-4000-8000-000000000002', 'beto@sun.test', '{"full_name":"Beto"}'),
  ('ad000000-0000-4000-8000-000000000003', 'caro@sun.test', '{"full_name":"Caro"}');
select sun_teams_private.extend_plan('ad000000-0000-4000-8000-000000000001', 30, 5, 'test');

-- Every call goes through the same role and claims as the app.
create function pg_temp.call(p_fn text, p_user text, p_action text, p jsonb) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform set_config('request.jwt.claim.sub', 'ad000000-0000-4000-8000-00000000000' || p_user, true);
  set local role authenticated;
  execute format('select public.%I($1,$2)', p_fn) into r using p_action, p || jsonb_build_object('requestId', gen_random_uuid());
  reset role;
  return r;
end $$;
create function pg_temp.refused(p_fn text, p_user text, p_action text, p jsonb) returns text language plpgsql as $$
begin
  perform pg_temp.call(p_fn, p_user, p_action, p);
  return 'ALLOWED';
exception when others then
  return sqlerrm;
end $$;
create function pg_temp.snap(p_user text, p_team jsonb) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform set_config('request.jwt.claim.sub', 'ad000000-0000-4000-8000-00000000000' || p_user, true);
  set local role authenticated;
  r := public.sun_team_snapshot((p_team->>'teamId')::uuid);
  reset role;
  return r;
end $$;
create function pg_temp.kinds(p_user text, p_team jsonb) returns text language sql as $$
  select coalesce(string_agg(n->>'kind', ',' order by n->>'kind'), '') from jsonb_array_elements(pg_temp.snap(p_user, p_team)->'notices') n where not (n->>'read')::boolean;
$$;

do $$
declare t jsonb; m1 text; m2 text; m3 text; med text; enf text; s jsonb; a jsonb; sh jsonb; k text;
  -- A Thursday some weeks ahead, inside one month with the days around it.
  d date := (date_trunc('month', now() at time zone 'America/Asuncion') + interval '1 month')::date + 7;
  week jsonb := '[1,1,1,1,1,1,1]'; none jsonb := '[null,null,null]';
begin
  while extract(dow from d) <> 4 loop d := d + 1; end loop;
  s := pg_temp.call('sun_team_action', '1', 'create_team', '{"name":"Urgencias"}');
  t := jsonb_build_object('teamId', s->>'teamId'); m1 := s->>'memberId';
  perform pg_temp.call('sun_team_action', '1', 'create_invite', t || jsonb_build_object('expiresAt', now() + interval '1 day', 'token', repeat('ad1a', 16)));
  perform pg_temp.call('sun_team_action', '1', 'create_invite', t || jsonb_build_object('expiresAt', now() + interval '1 day', 'token', repeat('ad2a', 16)));
  m2 := pg_temp.call('sun_team_action', '2', 'accept_invite', jsonb_build_object('token', repeat('ad1a', 16)))->>'memberId';
  m3 := pg_temp.call('sun_team_action', '3', 'accept_invite', jsonb_build_object('token', repeat('ad2a', 16)))->>'memberId';

  -- Professions: one doctor per turn, two on Thursdays by day; one nurse by day.
  a := t || jsonb_build_object('name', 'Médico/a', 'needDay', '[1,1,1,1,2,1,1]'::jsonb, 'needNight', week, 'rateDay', '[600000,700000,900000]'::jsonb, 'rateNight', none);
  foreach k in array array['save_role', 'rename_team', 'set_member_role', 'save_day', 'save_shift', 'resolve_application', 'remove_role'] loop
    assert pg_temp.refused('sun_team_admin', '2', k, a) = 'FORBIDDEN', 'members cannot ' || k;
  end loop;
  med := pg_temp.call('sun_team_admin', '1', 'save_role', a)->>'roleId';
  assert pg_temp.refused('sun_team_admin', '1', 'save_role', a || '{"name":" médico/a "}') = 'ROLE_EXISTS', 'one profession per name';
  assert pg_temp.refused('sun_team_admin', '1', 'save_role', a || '{"name":"X","needDay":[1,2]}') = 'INVALID_INPUT', 'seven days';
  assert pg_temp.refused('sun_team_admin', '1', 'save_role', a || '{"name":"X","rateDay":[-1,null,null]}') = 'INVALID_INPUT', 'no negative values';
  enf := pg_temp.call('sun_team_admin', '1', 'save_role', a || jsonb_build_object('name', 'Enfermero/a', 'needDay', week, 'needNight', '[0,0,0,0,0,0,0]'::jsonb, 'rateDay', '[300000,null,null]'::jsonb))->>'roleId';
  perform pg_temp.call('sun_team_admin', '1', 'set_member_role', t || jsonb_build_object('memberId', m2, 'roleId', med));
  perform pg_temp.call('sun_team_admin', '1', 'set_member_role', t || jsonb_build_object('memberId', m3, 'roleId', enf));

  s := pg_temp.snap('2', t);
  assert (select x->'rateDay'->>0 from jsonb_array_elements(s->'roles') x where x->>'id' = med) = '600000', 'my profession shows what it pays';
  assert (select jsonb_typeof(x->'rateDay') from jsonb_array_elements(s->'roles') x where x->>'id' = enf) = 'null', 'another profession does not';

  -- A special day: its own value and bonus, announced to the team.
  perform pg_temp.call('sun_team_admin', '1', 'save_day', t || jsonb_build_object('date', d + 1, 'label', 'Navidad', 'bonus', 100000, 'announce', true,
    'roles', jsonb_build_array(jsonb_build_object('roleId', med, 'needDay', 0, 'needNight', null, 'amountDay', null, 'amountNight', 1500000))));
  assert pg_temp.kinds('2', t) = 'special_day' and pg_temp.kinds('1', t) = '', 'everybody but the author hears about it';
  s := pg_temp.snap('3', t)->'days'->0;
  assert s->>'label' = 'Navidad' and s->'roles'->0->>'amountNight' is null, 'the value of another profession stays private';

  -- Asking for a guardia.
  a := t || jsonb_build_object('roleId', med, 'date', d, 'turn', 'day');
  assert pg_temp.refused('sun_team_admin', '3', 'apply', a) = 'ROLE_MISMATCH', 'a nurse does not ask for a doctor turn';
  assert pg_temp.refused('sun_team_admin', '2', 'apply', a || jsonb_build_object('date', d + 1)) = 'TURN_FULL', 'the special day asks for no doctor by day';
  assert pg_temp.refused('sun_team_admin', '2', 'apply', a || '{"date":"2026-01-01"}') = 'INVALID_INPUT', 'not in the past';
  sh := pg_temp.call('sun_team_admin', '2', 'apply', a);
  assert pg_temp.refused('sun_team_admin', '2', 'apply', a) = 'INVALID_STATE', 'asked once';
  assert pg_temp.kinds('1', t) = 'application_new', 'the admin hears about it';
  assert jsonb_array_length(pg_temp.snap('3', t)->'applications') = 0, 'colleagues do not see it';
  assert pg_temp.refused('sun_team_admin', '3', 'cancel_application', t || sh) = 'NOT_FOUND', 'nor withdraw it';
  assert pg_temp.refused('sun_team_admin', '1', 'resolve_application', t || sh || '{"accept":true,"amount":5,"bonus":6}') = 'INVALID_INPUT', 'the bonus is part of the total';
  perform pg_temp.call('sun_team_admin', '1', 'resolve_application', t || sh || '{"accept":true,"amount":650000,"bonus":50000}');
  assert pg_temp.kinds('2', t) = 'application_accepted,special_day', 'the person hears it was accepted, once';
  s := pg_temp.snap('2', t)->'shifts'->0;
  assert s->>'amount' = '650000' and s->>'bonus' = '50000' and s->>'roleId' = med
    and (s->>'startsAt')::timestamptz = (d + time '07:00') at time zone 'America/Asuncion', 'the guardia is the one that was asked: ' || s::text;
  assert pg_temp.snap('3', t)->'shifts'->0->>'bonus' is null, 'amounts of others stay private';

  -- Thursday has two doctors: the admin takes the second one and the turn is full.
  perform pg_temp.call('sun_team_action', '1', 'assign_shift', t || jsonb_build_object('memberId', m1, 'role', 'médico/a ',
    'startsAt', (d + time '08:00') at time zone 'America/Asuncion', 'endsAt', (d + time '18:00') at time zone 'America/Asuncion', 'amount', 1));
  assert sun_teams_private.turn_free(med::uuid, d, 'day') = 0 and sun_teams_private.turn_free(med::uuid, d, 'night') = 1, 'guardias of the older app count too';
  assert sun_teams_private.turn_free(med::uuid, d + 7, 'day') = 2 and sun_teams_private.turn_free(med::uuid, d - 1, 'day') = 1, 'only Thursdays ask for two';

  -- Changing and removing a guardia tells whoever had it.
  perform pg_temp.call('sun_team_admin', '2', 'read_notices', t);
  assert pg_temp.kinds('2', t) = '', 'read';
  sh := t || jsonb_build_object('shiftId', s->>'id', 'memberId', m2, 'roleId', med, 'role', 'Médico/a', 'startsAt', s->>'startsAt', 'endsAt', s->>'endsAt', 'amount', 650000, 'bonus', 50000);
  perform pg_temp.call('sun_team_admin', '1', 'save_shift', sh);
  assert pg_temp.kinds('2', t) = '', 'saving without changes says nothing';
  perform pg_temp.call('sun_team_admin', '1', 'save_shift', sh || '{"amount":700000}');
  assert pg_temp.kinds('2', t) = 'shift_changed', 'a change does';
  assert pg_temp.refused('sun_team_action', '2', 'request_swap', t || jsonb_build_object('shiftId', s->>'id', 'targetMemberId', m3)) = 'ROLE_MISMATCH', 'a nurse does not take a doctor turn';
  assert pg_temp.refused('sun_team_admin', '1', 'save_shift', sh || jsonb_build_object('memberId', m1)) = 'SHIFT_CONFLICT', 'nobody is in two places';

  -- A swap accepted between colleagues: whoever asked hears about it, and so does the admin.
  perform pg_temp.call('sun_team_admin', '1', 'set_member_role', t || jsonb_build_object('memberId', m3, 'roleId', null));
  a := t || jsonb_build_object('swapId', pg_temp.call('sun_team_action', '2', 'request_swap', t || jsonb_build_object('shiftId', s->>'id', 'targetMemberId', m3))->>'swapId');
  perform pg_temp.call('sun_team_action', '3', 'resolve_swap', a || '{"accept":true}');
  assert pg_temp.kinds('2', t) = 'shift_changed,swap_accepted', 'no "your guardia was removed" for a swap';
  assert pg_temp.kinds('1', t) = 'application_new,swap_done', 'the admin sees who works now';
  a := t || jsonb_build_object('swapId', pg_temp.call('sun_team_action', '3', 'request_swap', t || jsonb_build_object('shiftId', s->>'id', 'targetMemberId', m2))->>'swapId');
  perform pg_temp.call('sun_team_admin', '1', 'save_shift', sh);
  assert pg_temp.refused('sun_team_action', '2', 'resolve_swap', a || '{"accept":true}') = 'INVALID_STATE', 'a guardia the admin moved has no open swap';
  perform pg_temp.call('sun_team_manage', '1', 'cancel_shift', t || jsonb_build_object('shiftId', s->>'id'));
  assert pg_temp.kinds('2', t) like '%shift_removed%', 'removing it tells the person';

  -- Mail: once per notice, grouped by person, only to who wants it.
  perform pg_temp.call('sun_team_admin', '3', 'set_email', t || '{"enabled":false}');
  s := public.sun_team_mail_claim();
  assert (select string_agg(x->>'email', ',' order by x->>'email') from jsonb_array_elements(s) x) = 'ada@sun.test,beto@sun.test', 'recipients: ' || s::text;
  assert public.sun_team_mail_claim() = '[]', 'not twice';
  perform public.sun_team_mail_release(array[(s->0->'notices'->0->>'id')::uuid]);
  assert jsonb_array_length(public.sun_team_mail_claim()) = 1, 'what failed goes again';

  -- Closing the month and leaving the team leave no open requests; a removed profession neither.
  a := t || jsonb_build_object('roleId', med, 'date', d, 'turn', 'night');
  perform pg_temp.call('sun_team_admin', '2', 'apply', a);
  perform pg_temp.call('sun_team_manage', '2', 'leave_team', t);
  assert not exists (select 1 from sun_teams_private.applications where status = 'pending'), 'leaving withdraws';
  assert not exists (select 1 from sun_teams_private.notices where member_id = m2::uuid), 'and forgets the notices';
  perform pg_temp.call('sun_team_admin', '3', 'apply', a);
  perform pg_temp.call('sun_team_action', '1', 'close_month', t || jsonb_build_object('month', to_char(d, 'YYYY-MM')));
  assert not exists (select 1 from sun_teams_private.applications where status = 'pending'), 'closing withdraws';
  assert pg_temp.refused('sun_team_admin', '3', 'apply', a) = 'MONTH_CLOSED', 'a closed month takes no requests';
  assert pg_temp.refused('sun_team_admin', '1', 'save_day', t || jsonb_build_object('date', d, 'roles', '[]'::jsonb)) = 'MONTH_CLOSED', 'nor changes';
  perform pg_temp.call('sun_team_admin', '1', 'remove_role', t || jsonb_build_object('roleId', med));
  assert not exists (select 1 from sun_teams_private.day_roles where role_id = med::uuid), 'its special days go too';
  perform pg_temp.call('sun_team_admin', '1', 'rename_team', t || '{"name":"Urgencias Ingavi"}');
  assert pg_temp.snap('1', t)->'team'->>'name' = 'Urgencias Ingavi', 'renamed';
end $$;

do $$ declare f text; begin
  assert not has_function_privilege('anon', 'public.sun_team_admin(text,jsonb)', 'EXECUTE'), 'signed-in only';
  foreach f in array array['public.sun_team_mail_claim()', 'public.sun_team_mail_release(uuid[])', 'sun_teams_private.notify(uuid,text,jsonb)'] loop
    assert not has_function_privilege('authenticated', f, 'EXECUTE'), f || ' is only for the server';
  end loop;
  select string_agg(c.conrelid::regclass || ' ' || c.conname, ', ') into f from pg_constraint c
  where c.contype = 'f' and c.connamespace = 'sun_teams_private'::regnamespace and not exists (
    select 1 from pg_index i where i.indrelid = c.conrelid and i.indpred is null
      and (i.indkey::int2[])[0:cardinality(c.conkey) - 1] = c.conkey);
  assert f is null, 'foreign keys without index: ' || f;
  select string_agg(relname, ', ') into f from pg_class where relnamespace = 'sun_teams_private'::regnamespace and relkind = 'r' and not relrowsecurity;
  assert f is null, 'tables without RLS: ' || f;
end $$;
\echo 'Team admin tests passed'
