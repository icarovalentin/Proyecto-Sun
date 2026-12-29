-- Color del equipo y choque de horario (20261225210000_team_color.sql).
\set ON_ERROR_STOP on

insert into auth.users (id, email, raw_user_meta_data) values
  ('ae000000-0000-4000-8000-000000000001', 'eva@sun.test', '{"full_name":"Eva"}'),
  ('ae000000-0000-4000-8000-000000000002', 'fede@sun.test', '{"full_name":"Fede"}');
select sun_teams_private.extend_plan('ae000000-0000-4000-8000-000000000001', 30, 5, 'test');

create function pg_temp.call(p_user text, p_sql text) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform set_config('request.jwt.claim.sub', 'ae000000-0000-4000-8000-00000000000' || p_user, true);
  set local role authenticated;
  execute 'select to_jsonb(' || p_sql || ')' into r;
  reset role;
  return r;
exception when others then
  return to_jsonb(sqlerrm);
end $$;

do $$
declare tid text; m2 text; d date := (now() at time zone 'America/Asuncion')::date + 3; r jsonb; inst uuid := gen_random_uuid(); mail jsonb;
begin
  tid := pg_temp.call('1', format('public.sun_team_action(''create_team'',%L)', jsonb_build_object('requestId', gen_random_uuid(), 'name', 'Color')))->>'teamId';
  perform pg_temp.call('1', format('public.sun_team_action(''create_invite'',%L)', jsonb_build_object('requestId', gen_random_uuid(), 'teamId', tid, 'token', repeat('ae1a', 16), 'expiresAt', now() + interval '1 day')));
  m2 := pg_temp.call('2', format('public.sun_team_action(''accept_invite'',%L)', jsonb_build_object('requestId', gen_random_uuid(), 'token', repeat('ae1a', 16))))->>'memberId';
  assert m2 is not null, 'joined';

  perform pg_temp.call('1', format('public.sun_team_set_color(%L,''#D6336C'')', tid));
  assert pg_temp.call('2', format('public.sun_team_snapshot(%L)', tid))->'team'->>'color' = '#D6336C', 'the member sees the color';
  perform pg_temp.call('2', format('public.sun_team_set_color(%L,''#2F6FED'')', tid));
  perform pg_temp.call('1', format('public.sun_team_set_color(%L,''red'')', tid));
  assert (select color from sun_teams_private.teams where id = tid::uuid) = '#D6336C', 'only the admin, only a color';

  insert into public.institutions select (jsonb_populate_record(i, jsonb_build_object('id', inst, 'user_id', 'ae000000-0000-4000-8000-000000000002'))).* from public.institutions i limit 1;
  if not found then
    raise exception 'this test needs an institution from the earlier files';
  end if;
  update sun_teams_private.notices set emailed_at = now() where emailed_at is null;
  for i in 0..1 loop
    r := pg_temp.call('1', format('public.sun_team_admin(''save_shift'',%L)', jsonb_build_object('requestId', gen_random_uuid(), 'teamId', tid, 'memberId', m2, 'role', 'Guardia',
      'startsAt', ((d + 1) + make_interval(hours => 1 + 6 * i)) at time zone 'America/Asuncion', 'endsAt', ((d + 1) + make_interval(hours => 7 + 6 * i)) at time zone 'America/Asuncion', 'amount', 1)));
    assert r ? 'shiftId', 'assigned: ' || r;
  end loop;
  -- La guardia personal llega después (por ejemplo, creada sin conexión): se guarda igual y el correo avisa.
  insert into public.guardias (id, user_id, institution_id, date, start_time, end_time, jornada, tipo_dia, hours, rate, suggested_amount, amount, created_at, updated_at)
  values (gen_random_uuid(), 'ae000000-0000-4000-8000-000000000002', inst, d, '19:00', '07:00', 'nocturna', 'semana', 12, 1, 1, 1, now(), now());
  assert pg_temp.call('2', 'public.sun_my_team_shifts()')->0->>'teamColor' = '#D6336C', 'the calendar gets the color';
  mail := public.sun_team_mail_claim()->0;
  assert (select jsonb_agg(n->'clash' order by n->'data'->>'startsAt') from jsonb_array_elements(mail->'notices') n) = '[true,false]', 'the mail warns about 01-07 and not about 07-13: ' || mail;
end $$;
\echo 'Team color tests passed'
