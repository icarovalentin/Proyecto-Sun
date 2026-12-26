-- Sun - Equipos: una guardia de una profesión no se asigna a alguien de otra.
-- En la tabla y no en cada función: vale para asignar, editar, aceptar pedidos y cambios, y para el app anterior.
-- Quien todavía no tiene profesión pasa, igual que en pedidos y cambios; el app no lo ofrece. Una guardia que
-- ya estaba cruzada se puede seguir corrigiendo mientras no cambie de persona ni de profesión.

create function sun_teams_private.shift_profession() returns trigger
language plpgsql security definer set search_path=pg_catalog,sun_teams_private as $$
declare rol uuid:=sun_teams_private.shift_role(new);
begin
 if rol is null or (tg_op='UPDATE' and new.member_id=old.member_id and sun_teams_private.shift_role(old)=rol) then return new; end if;
 if exists(select 1 from sun_teams_private.members where id=new.member_id and role_id<>rol) then raise exception 'ROLE_MISMATCH' using errcode='P0001'; end if;
 return new;
end $$;
revoke all on function sun_teams_private.shift_profession() from public,anon,authenticated;
create trigger shift_profession before insert or update of member_id,role,role_id on sun_teams_private.shifts for each row execute function sun_teams_private.shift_profession();
