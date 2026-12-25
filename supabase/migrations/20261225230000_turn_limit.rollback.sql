-- Vuelve a la cuenta anterior y deja de frenar las guardias por encima del límite.
drop trigger shift_limit on sun_teams_private.shifts;
drop function sun_teams_private.shift_limit();
drop function sun_teams_private.shift_role(sun_teams_private.shifts);
create or replace function sun_teams_private.turn_free(p_role uuid, p_date date, p_turn text) returns bigint
language sql stable security definer set search_path=pg_catalog,sun_teams_private as $$
 select coalesce(case when p_turn='day' then d.need_day else d.need_night end,(case when p_turn='day' then r.need_day else r.need_night end)[extract(dow from p_date)::integer+1])
  -(select count(*) from sun_teams_private.shifts s where s.team_id=r.team_id and (s.role_id=r.id or (s.role_id is null and lower(trim(s.role))=lower(trim(r.name))))
    and (s.starts_at at time zone 'America/Asuncion')::date=p_date and sun_teams_private.turn_of(s.starts_at)=p_turn)
 from sun_teams_private.roles r left join sun_teams_private.day_roles d on d.role_id=r.id and d.team_id=r.team_id and d.date=p_date where r.id=p_role;
$$;
drop function sun_teams_private.turns_of(timestamptz,timestamptz);
