-- Sun - Equipos: nadie entra en un turno que ya tiene a todas las personas que pide.
-- No toca las guardias que ya existen, aunque pasen el límite: solo frena las nuevas.

-- Turnos que ocupa una guardia: en el que empieza y cada uno siguiente del que cubre la mitad o más.
-- Una de 24 horas ocupa el día y la noche; quedarse una hora de más no ocupa el turno que sigue.
create function sun_teams_private.turns_of(p_start timestamptz, p_end timestamptz) returns table(date date, turn text)
language sql stable set search_path=pg_catalog as $$
 with l as (select p_start at time zone 'America/Asuncion' a,p_end at time zone 'America/Asuncion' b)
 select l.a::date,sun_teams_private.turn_of(p_start) from l
 union all
 select x::date,case when x::time='07:00' then 'day' else 'night' end from l,
  generate_series(date_trunc('day',l.a)+case when l.a::time<'07:00' then interval '7 hours' when l.a::time<'19:00' then interval '19 hours' else interval '31 hours' end,l.b-interval '6 hours',interval '12 hours') x;
$$;

create or replace function sun_teams_private.turn_free(p_role uuid, p_date date, p_turn text) returns bigint
language sql stable security definer set search_path=pg_catalog,sun_teams_private as $$
 select coalesce(case when p_turn='day' then d.need_day else d.need_night end,(case when p_turn='day' then r.need_day else r.need_night end)[extract(dow from p_date)::integer+1])
  -(select count(*) from sun_teams_private.shifts s where s.team_id=r.team_id and (s.role_id=r.id or (s.role_id is null and lower(trim(s.role))=lower(trim(r.name))))
    and s.starts_at between p_date-interval '3 days' and p_date+interval '2 days'
    and exists(select 1 from sun_teams_private.turns_of(s.starts_at,s.ends_at) o where o.date=p_date and o.turn=p_turn))
 from sun_teams_private.roles r left join sun_teams_private.day_roles d on d.role_id=r.id and d.team_id=r.team_id and d.date=p_date where r.id=p_role;
$$;

create function sun_teams_private.shift_role(s sun_teams_private.shifts) returns uuid
language sql stable security definer set search_path=pg_catalog,sun_teams_private as $$
 select coalesce(s.role_id,(select r.id from sun_teams_private.roles r where r.team_id=s.team_id and r.archived_at is null and lower(trim(r.name))=lower(trim(s.role))));
$$;

-- En la tabla y no en cada función: vale para asignar, editar, aceptar pedidos y el app anterior. Solo mira
-- los turnos que la guardia pasa a ocupar, así un turno que ya estaba pasado se puede seguir corrigiendo.
create function sun_teams_private.shift_limit() returns trigger
language plpgsql security definer set search_path=pg_catalog,sun_teams_private as $$
declare rol uuid:=sun_teams_private.shift_role(new); o record;
begin
 if rol is null then return new; end if;
 for o in select n.date,n.turn from sun_teams_private.turns_of(new.starts_at,new.ends_at) n loop
  if tg_op='UPDATE' then
   continue when sun_teams_private.shift_role(old)=rol and exists(select 1 from sun_teams_private.turns_of(old.starts_at,old.ends_at) b where b.date=o.date and b.turn=o.turn);
  end if;
  if sun_teams_private.turn_free(rol,o.date,o.turn)<1 then raise exception 'TURN_FULL' using errcode='P0001'; end if;
 end loop;
 return new;
end $$;
create trigger shift_limit before insert or update of role,role_id,starts_at,ends_at on sun_teams_private.shifts for each row execute function sun_teams_private.shift_limit();

revoke all on function sun_teams_private.turns_of(timestamptz,timestamptz), sun_teams_private.shift_role(sun_teams_private.shifts), sun_teams_private.shift_limit() from public, anon, authenticated;
