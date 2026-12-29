-- Sun - Equipos: los avisos del equipo llegan también como notificación del celular (Android).
-- El celular se anota con el código que le da Firebase; la función team-mail toma los avisos sin
-- mandar y los entrega. Solo agrega: no cambia ni borra datos existentes.

alter table sun_teams_private.notices add column pushed_at timestamptz;
create index notices_unpushed on sun_teams_private.notices(created_at) where pushed_at is null;

-- Un celular por sesión abierta. Vale mientras la sesión exista: cerrar sesión, cambiar la clave o
-- borrar la cuenta la terminan en el servidor, y desde ahí el celular no recibe nada más.
create table sun_teams_private.push_devices (session_id uuid primary key, device text not null unique, created_at timestamptz not null default now());
alter table sun_teams_private.push_devices enable row level security;
revoke all on sun_teams_private.push_devices from public, anon, authenticated;

-- Anota este celular para la cuenta abierta; sin código, lo saca.
create function public.sun_push_device(p_device text) returns void
language plpgsql security definer set search_path=pg_catalog,sun_teams_private as $$
declare s uuid;
begin
 if auth.uid() is null then raise exception 'UNAUTHENTICATED' using errcode='28000'; end if;
 select x.id into s from auth.sessions x where x.id=(auth.jwt()->>'session_id')::uuid and x.user_id=auth.uid();
 if s is null then raise exception 'UNAUTHENTICATED' using errcode='28000'; end if;
 if p_device is null then delete from push_devices where session_id=s; return; end if;
 if length(p_device) not between 10 and 300 or p_device !~ '^[A-Za-z0-9_:-]+$' then raise exception 'INVALID_INPUT' using errcode='22023'; end if;
 -- El mismo celular con otra cuenta deja la anterior.
 delete from push_devices where device=p_device and session_id<>s;
 insert into push_devices(session_id,device) values(s,p_device) on conflict(session_id) do update set device=excluded.device;
end $$;

-- Avisos por entregar, juntos por persona y equipo, con los celulares donde esa cuenta está abierta.
-- Lo que pasó antes de anotar el celular, lo leído y lo de más de un día queda solo en el app.
create function public.sun_team_push_claim() returns jsonb
language plpgsql security definer set search_path=pg_catalog,sun_teams_private as $$
declare r jsonb;
begin
 delete from push_devices d where not exists(select 1 from auth.sessions x where x.id=d.session_id);
 with due as (
   select n.id from notices n join members m on m.id=n.member_id join teams t on t.id=m.team_id and t.archived_at is null
   where n.pushed_at is null and n.read_at is null and n.created_at>now()-interval '1 day'
    and exists(select 1 from push_devices d join auth.sessions x on x.id=d.session_id where x.user_id=m.user_id and (x.not_after is null or x.not_after>now()) and d.created_at<=n.created_at)
   order by n.created_at limit 100 for update of n skip locked
  ), sent as (update notices n set pushed_at=now() from due where n.id=due.id returning n.*)
  select coalesce(jsonb_agg(g.j),'[]'::jsonb) into r from (
   select jsonb_build_object('owner',m.user_id,'teamId',t.id,'team',t.name,
    'devices',(select jsonb_agg(d.device order by d.created_at) from push_devices d join auth.sessions x on x.id=d.session_id where x.user_id=m.user_id and (x.not_after is null or x.not_after>now())),
    'notices',jsonb_agg(jsonb_build_object('id',s.id,'kind',s.kind,'data',s.data,'clash',s.kind in ('shift_assigned','shift_changed','application_accepted','swap_requested') and personal_clash(m.user_id,(s.data->>'startsAt')::timestamptz,(s.data->>'endsAt')::timestamptz)) order by s.created_at,s.id)) j
   from sent s join members m on m.id=s.member_id join teams t on t.id=m.team_id group by m.id,t.id) g;
 return r;
end $$;

-- Si Firebase no respondió, los avisos vuelven a la lista; un celular que ya no tiene el app, sale.
create function public.sun_team_push_release(p_ids uuid[]) returns void
language sql security definer set search_path=pg_catalog,sun_teams_private as $$
 update notices set pushed_at=null where id=any(p_ids);
$$;
create function public.sun_push_device_gone(p_device text) returns void
language sql security definer set search_path=pg_catalog,sun_teams_private as $$
 delete from push_devices where device=p_device;
$$;

revoke all on function public.sun_push_device(text), public.sun_team_push_claim(), public.sun_team_push_release(uuid[]), public.sun_push_device_gone(text) from public, anon, authenticated;
grant execute on function public.sun_push_device(text) to authenticated;
grant execute on function public.sun_team_push_claim(), public.sun_team_push_release(uuid[]), public.sun_push_device_gone(text) to service_role;
