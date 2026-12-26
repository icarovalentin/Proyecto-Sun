-- Sun - Equipos: aviso por correo al Sun cuando alguien pide el plan por transferencia.
-- La función team-mail toma los pedidos sin avisar y los devuelve si el correo falla.
-- Solo agrega: no cambia ni borra datos existentes.

alter table sun_teams_private.plan_orders add column if not exists mailed_at timestamptz;

-- Un pedido se avisa una sola vez. Cambiar la cantidad de personas crea otro pedido, así que hay un
-- tope de 5 avisos por cuenta y por día para no gastar el límite de envíos del correo.
create function public.sun_plan_order_mail_claim() returns jsonb
language plpgsql security definer set search_path=pg_catalog,sun_teams_private as $$
declare r jsonb;
begin
 with due as (
   select o.id from sun_teams_private.plan_orders o join auth.users a on a.id=o.user_id
   where o.status='pending' and o.method='transfer' and o.mailed_at is null
    and (select count(*) from sun_teams_private.plan_orders x where x.user_id=o.user_id and x.mailed_at>now()-interval '1 day')<5
   order by o.created_at limit 20 for update of o skip locked
  ), sent as (update sun_teams_private.plan_orders o set mailed_at=now() from due where o.id=due.id returning o.*)
  select coalesce(jsonb_agg(jsonb_build_object('id',s.id,'code',s.code,'seats',s.seats,'days',s.days,'amount',s.amount,'currency',s.currency,'createdAt',s.created_at,'email',a.email,
   'name',(select nullif(left(trim(p.display_name),60),'') from public.profiles p where p.id=s.user_id and p.deleted_at is null)) order by s.created_at,s.id),'[]'::jsonb) into r
  from sent s join auth.users a on a.id=s.user_id;
 return r;
end $$;

create function public.sun_plan_order_mail_release(p_id uuid) returns void
language sql security definer set search_path=pg_catalog,sun_teams_private as $$
 update sun_teams_private.plan_orders set mailed_at=null where id=p_id;
$$;

revoke all on function public.sun_plan_order_mail_claim() from public, anon, authenticated;
revoke all on function public.sun_plan_order_mail_release(uuid) from public, anon, authenticated;
grant execute on function public.sun_plan_order_mail_claim() to service_role;
grant execute on function public.sun_plan_order_mail_release(uuid) to service_role;
