-- Sun - Equipos: el calendario del equipo y el personal nunca coinciden.
-- En la tabla y no en cada función: vale para asignar, editar, aceptar pedidos y cambios, y para el app anterior.
-- Responde el mismo SHIFT_CONFLICT de dos guardias de equipo: quien administra no se entera de cuál es el motivo.
-- Las guardias personales no se rechazan acá (se crean sin conexión y no se pueden perder): el app las marca.
-- Una guardia que ya coincidía se puede seguir corrigiendo mientras no cambie de persona ni de horario.

create function sun_teams_private.shift_personal_clash() returns trigger
language plpgsql security definer set search_path=pg_catalog,sun_teams_private as $$
begin
 if tg_op='UPDATE' and new.member_id=old.member_id and new.starts_at=old.starts_at and new.ends_at=old.ends_at then return new; end if;
 if exists(select 1 from sun_teams_private.members m where m.id=new.member_id and sun_teams_private.personal_clash(m.user_id,new.starts_at,new.ends_at)) then raise exception 'SHIFT_CONFLICT' using errcode='P0001'; end if;
 return new;
end $$;
revoke all on function sun_teams_private.shift_personal_clash() from public,anon,authenticated;
create trigger shift_personal_clash before insert or update of member_id,starts_at,ends_at on sun_teams_private.shifts for each row execute function sun_teams_private.shift_personal_clash();
