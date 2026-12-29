-- El calendario del equipo y el personal nunca coinciden (20261229000000_team_personal_clash.sql).
\set ON_ERROR_STOP on

insert into auth.users (id, email) values
  ('b9100000-0000-4000-8000-000000000001', 'c1@sun.test'),
  ('b9100000-0000-4000-8000-000000000002', 'c2@sun.test'),
  ('b9100000-0000-4000-8000-000000000003', 'c3@sun.test');
select sun_teams_private.extend_plan('b9100000-0000-4000-8000-000000000001', 30, 5, 'test');

create function pg_temp.act(p_fn text, p_user text, p_action text, p jsonb) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform set_config('request.jwt.claim.sub', 'b9100000-0000-4000-8000-00000000000' || p_user, true);
  set local role authenticated;
  execute format('select public.%I($1,$2)', p_fn) into r using p_action, p || jsonb_build_object('requestId', gen_random_uuid());
  reset role;
  return r;
exception when others then
  return jsonb_build_object('error', sqlerrm);
end $$;

do $$
declare t jsonb; m text[]; s text; own uuid := gen_random_uuid(); inst uuid := gen_random_uuid(); k text := repeat('fb', 32); r jsonb;
  d date := (now() at time zone 'America/Asuncion')::date + 10;
begin
  t := jsonb_build_object('teamId', pg_temp.act('sun_team_action', '1', 'create_team', '{"name":"Choques"}')->>'teamId');
  for i in 2..3 loop
    perform pg_temp.act('sun_team_action', '1', 'create_invite', t || jsonb_build_object('expiresAt', now() + interval '1 day', 'token', left(k, 62) || '0' || i));
    m[i] := pg_temp.act('sun_team_action', i::text, 'accept_invite', jsonb_build_object('token', left(k, 62) || '0' || i))->>'memberId';
  end loop;
  insert into public.institutions select (jsonb_populate_record(i, jsonb_build_object('id', inst, 'user_id', 'b9100000-0000-4000-8000-000000000002'))).* from public.institutions i limit 1;
  insert into public.guardias (id, user_id, institution_id, date, start_time, end_time, jornada, tipo_dia, hours, rate, suggested_amount, amount, created_at, updated_at)
  values (own, 'b9100000-0000-4000-8000-000000000002', inst, d, '19:00', '07:00', 'nocturna', 'semana', 12, 1, 1, 1, now(), now());

  r := t || jsonb_build_object('role', 'Guardia', 'amount', 1, 'startsAt', (d + 1 + time '06:00') at time zone 'America/Asuncion', 'endsAt', (d + 1 + time '12:00') at time zone 'America/Asuncion');
  assert pg_temp.act('sun_team_admin', '1', 'save_shift', r || jsonb_build_object('memberId', m[2])) = '{"error":"SHIFT_CONFLICT"}', 'the end of a personal night stops the admin, without saying why';
  s := pg_temp.act('sun_team_admin', '1', 'save_shift', r || jsonb_build_object('memberId', m[3]))->>'shiftId';
  assert s is not null, 'somebody else is free';
  assert pg_temp.act('sun_team_admin', '1', 'save_shift', r || jsonb_build_object('shiftId', s, 'memberId', m[2]))->>'error' = 'SHIFT_CONFLICT', 'an edit does not hand it over either';

  -- Nor a swap between colleagues.
  t := t || jsonb_build_object('swapId', pg_temp.act('sun_team_action', '3', 'request_swap', t || jsonb_build_object('shiftId', s, 'targetMemberId', m[2]))->>'swapId');
  assert pg_temp.act('sun_team_action', '2', 'resolve_swap', t || '{"accept":true}')->>'error' = 'SHIFT_CONFLICT', 'nor a swap';

  -- Back to back is fine, and so is a personal guardia in the trash.
  assert pg_temp.act('sun_team_admin', '1', 'save_shift', r || jsonb_build_object('memberId', m[2], 'startsAt', (d + 1 + time '07:00') at time zone 'America/Asuncion'))->>'shiftId' is not null, 'touching ends';
  update public.guardias set deleted_at = now(), updated_at = now() + interval '1 second' where id = own;
  s := pg_temp.act('sun_team_admin', '1', 'save_shift', r || jsonb_build_object('memberId', m[2], 'startsAt', (d + time '20:00') at time zone 'America/Asuncion', 'endsAt', (d + time '23:00') at time zone 'America/Asuncion'))->>'shiftId';
  assert s is not null, 'the deleted one does not count';

  -- A pair that already exists can still be corrected while person and time stay.
  update public.guardias set deleted_at = null, updated_at = now() + interval '2 seconds' where id = own;
  r := r || jsonb_build_object('shiftId', s, 'memberId', m[2], 'amount', 7, 'startsAt', (d + time '20:00') at time zone 'America/Asuncion', 'endsAt', (d + time '23:00') at time zone 'America/Asuncion');
  assert pg_temp.act('sun_team_admin', '1', 'save_shift', r)->>'shiftId' = s, 'its value can change';
  assert pg_temp.act('sun_team_admin', '1', 'save_shift', r || jsonb_build_object('endsAt', (d + time '22:00') at time zone 'America/Asuncion'))->>'error' = 'SHIFT_CONFLICT', 'its time cannot, inside the clash';
end $$;
select 'Team and personal clash tests passed';
