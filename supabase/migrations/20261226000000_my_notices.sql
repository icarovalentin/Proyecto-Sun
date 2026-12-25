-- Sun - Avisos de todos mis equipos juntos, para el botón de avisos del app.
-- Solo agrega funciones: lee y marca los avisos que ya existen.

create function public.sun_my_notices() returns jsonb
language plpgsql stable security definer set search_path=pg_catalog,sun_teams_private as $$
declare u uuid:=auth.uid();
begin
 if u is null then raise exception 'UNAUTHENTICATED' using errcode='28000'; end if;
 return jsonb_build_object(
 'teams',coalesce((select jsonb_agg(jsonb_build_object('id',t.id,'name',t.name,'color',t.color,'email',m.email_notices) order by t.created_at,t.id) from sun_teams_private.members m join sun_teams_private.teams t on t.id=m.team_id where m.user_id=u and t.archived_at is null),'[]'::jsonb),
 'unread',(select count(*) from sun_teams_private.notices n join sun_teams_private.members m on m.id=n.member_id join sun_teams_private.teams t on t.id=m.team_id where m.user_id=u and t.archived_at is null and n.read_at is null),
 'notices',coalesce((select jsonb_agg(x.j order by x.created_at desc,x.id) from (select n.id,n.created_at,jsonb_build_object('id',n.id,'teamId',m.team_id,'kind',n.kind,'data',n.data,'createdAt',n.created_at,'read',n.read_at is not null) j
   from sun_teams_private.notices n join sun_teams_private.members m on m.id=n.member_id join sun_teams_private.teams t on t.id=m.team_id where m.user_id=u and t.archived_at is null order by n.created_at desc,n.id limit 100) x),'[]'::jsonb));
end $$;

-- Marca hasta el último aviso que la persona vio: uno que llega mientras tanto sigue nuevo.
create function public.sun_read_my_notices(p_until timestamptz) returns void
language plpgsql security definer set search_path=pg_catalog,sun_teams_private as $$
declare u uuid:=auth.uid();
begin
 if u is null then raise exception 'UNAUTHENTICATED' using errcode='28000'; end if;
 if p_until is null then raise exception 'INVALID_INPUT' using errcode='22023'; end if;
 update sun_teams_private.notices n set read_at=now() from sun_teams_private.members m where m.id=n.member_id and m.user_id=u and n.read_at is null and n.created_at<=p_until;
 delete from sun_teams_private.notices n using sun_teams_private.members m where m.id=n.member_id and m.user_id=u and n.created_at<now()-interval '90 days';
end $$;

revoke all on function public.sun_my_notices(), public.sun_read_my_notices(timestamptz) from public, anon;
grant execute on function public.sun_my_notices(), public.sun_read_my_notices(timestamptz) to authenticated;
