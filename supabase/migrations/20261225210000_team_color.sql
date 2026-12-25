-- Sun - Equipos: color del equipo y aviso de choque de horario en el correo.
-- Solo agrega: el app anterior ignora los campos nuevos.

alter table sun_teams_private.teams add column color text check(color ~ '^#[0-9A-F]{6}$');

create function public.sun_team_set_color(p_team_id uuid, p_color text) returns void
language plpgsql security definer set search_path=pg_catalog,sun_teams_private as $$
begin
 if auth.uid() is null then raise exception 'UNAUTHENTICATED' using errcode='28000'; end if;
 if p_color is null or p_color !~ '^#[0-9A-F]{6}$' then raise exception 'INVALID_INPUT' using errcode='22023'; end if;
 update sun_teams_private.teams t set color=p_color where t.id=p_team_id and t.archived_at is null
  and exists(select 1 from sun_teams_private.members m where m.team_id=t.id and m.user_id=auth.uid() and m.role='admin');
 if not found then raise exception 'FORBIDDEN' using errcode='42501'; end if;
end $$;
revoke all on function public.sun_team_set_color(uuid,text) from public, anon;
grant execute on function public.sun_team_set_color(uuid,text) to authenticated;

create or replace function public.sun_my_team_shifts() returns jsonb
language plpgsql stable security definer set search_path=pg_catalog,sun_teams_private as $$
declare u uuid:=auth.uid();
begin
 if u is null then raise exception 'UNAUTHENTICATED' using errcode='28000'; end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'teamId',t.id,'teamName',t.name,'teamColor',t.color,'role',s.role,'startsAt',s.starts_at,'endsAt',s.ends_at,'amount',s.amount) order by s.starts_at,s.id)
  from sun_teams_private.shifts s join sun_teams_private.members m on m.id=s.member_id join sun_teams_private.teams t on t.id=s.team_id
  where m.user_id=u and t.archived_at is null),'[]'::jsonb);
end $$;

create or replace function public.sun_team_snapshot(p_team_id uuid default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, sun_teams_private as $$
declare u uuid:=auth.uid(); m uuid; a boolean; mr uuid;
begin
 if u is null then raise exception 'UNAUTHENTICATED' using errcode='28000'; end if;
 if p_team_id is not null then
  select id,role='admin',role_id into m,a,mr from sun_teams_private.members where team_id=p_team_id and user_id=u and exists (select 1 from sun_teams_private.teams where id=p_team_id and archived_at is null);
  if m is null then raise exception 'NOT_FOUND' using errcode='P0002'; end if;
 end if;
 return jsonb_build_object(
 'plan',(select jsonb_build_object('active',sun_teams_private.has_plan(u),'activeUntil',(select pl.active_until from sun_teams_private.plans pl where pl.user_id=u),'seats',coalesce((select pl.seats from sun_teams_private.plans pl where pl.user_id=u),0),'seatsUsed',sun_teams_private.seats_used(u))),
 'planOffer',(select jsonb_build_object('currency',o.currency,'base',o.base,'perSeatMonth',o.per_seat_month,'days',o.days,'transferInfo',o.transfer_info) from sun_teams_private.plan_offer o),
 'planOrder',(select jsonb_build_object('code',o.code,'amount',o.amount,'seats',o.seats,'method',o.method) from sun_teams_private.plan_orders o where o.user_id=u and o.status='pending' order by o.created_at desc limit 1),
 'teamPlanActive',case when p_team_id is null then null else sun_teams_private.team_has_plan(p_team_id) end,
 'teams',coalesce((select jsonb_agg(jsonb_build_object('id',t.id,'name',t.name,'role',x.role,'color',t.color) order by t.created_at,t.id) from sun_teams_private.teams t join sun_teams_private.members x on x.team_id=t.id where x.user_id=u and t.archived_at is null),'[]'::jsonb),
 'team',(select jsonb_build_object('id',t.id,'name',t.name,'createdAt',t.created_at,'color',t.color) from sun_teams_private.teams t where t.id=p_team_id),
 'members',coalesce((select jsonb_agg(jsonb_build_object('id',x.id,'userId',x.user_id,'role',x.role,'createdAt',x.created_at,'removedAt',x.removed_at,'roleId',x.role_id,'displayName',(select nullif(left(trim(p.display_name),60),'') from public.profiles p where p.id=x.user_id and p.deleted_at is null)) order by x.created_at,x.id) from sun_teams_private.members x where x.team_id=p_team_id),'[]'::jsonb),
 'invites',case when a then coalesce((select jsonb_agg(jsonb_build_object('id',i.id,'expiresAt',i.expires_at,'createdAt',i.created_at) order by i.created_at,i.id) from sun_teams_private.invites i where i.team_id=p_team_id and i.revoked_at is null and i.accepted_at is null and i.expires_at>now()),'[]'::jsonb) else '[]'::jsonb end,
 'shifts',coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'memberId',s.member_id,'role',s.role,'roleId',s.role_id,'startsAt',s.starts_at,'endsAt',s.ends_at,'amount',case when a or s.member_id=m then s.amount else null end,'bonus',case when a or s.member_id=m then s.bonus else null end) order by s.starts_at,s.id) from sun_teams_private.shifts s where s.team_id=p_team_id),'[]'::jsonb),
 'swaps',coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'shiftId',s.shift_id,'fromMemberId',s.from_member_id,'targetMemberId',s.target_member_id,'status',s.status,'createdAt',s.created_at,'resolvedAt',s.resolved_at) order by s.created_at,s.id) from sun_teams_private.swaps s where s.team_id=p_team_id),'[]'::jsonb),
 'closings',coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'month',to_char(c.month,'YYYY-MM'),'createdAt',c.created_at) order by c.month,c.id) from sun_teams_private.closings c where c.team_id=p_team_id),'[]'::jsonb),
 'paymentOrders',coalesce((select jsonb_agg(jsonb_build_object('id',o.id,'closingId',o.closing_id,'memberId',o.member_id,'amount',o.amount,'createdAt',o.created_at) order by o.created_at,o.id) from sun_teams_private.payment_orders o where o.team_id=p_team_id and (a or o.member_id=m)),'[]'::jsonb),
 -- Lo que se paga por profesión lo ven quien administra y quien tiene esa profesión.
 'roles',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'name',r.name,'archived',r.archived_at is not null,'needDay',r.need_day,'needNight',r.need_night,'rateDay',case when a or r.id=mr then to_jsonb(r.rate_day) end,'rateNight',case when a or r.id=mr then to_jsonb(r.rate_night) end) order by r.created_at,r.id) from sun_teams_private.roles r where r.team_id=p_team_id),'[]'::jsonb),
 'days',coalesce((select jsonb_agg(jsonb_build_object('date',d.date,'label',d.label,'bonus',d.bonus,'roles',coalesce((select jsonb_agg(jsonb_build_object('roleId',x.role_id,'needDay',x.need_day,'needNight',x.need_night,'amountDay',case when a or x.role_id=mr then x.amount_day end,'amountNight',case when a or x.role_id=mr then x.amount_night end) order by x.role_id) from sun_teams_private.day_roles x where x.team_id=d.team_id and x.date=d.date),'[]'::jsonb)) order by d.date) from sun_teams_private.days d where d.team_id=p_team_id),'[]'::jsonb),
 'applications',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'memberId',p.member_id,'roleId',p.role_id,'date',p.date,'turn',p.turn,'status',p.status,'createdAt',p.created_at,'resolvedAt',p.resolved_at) order by p.created_at,p.id) from sun_teams_private.applications p where p.team_id=p_team_id and (a or p.member_id=m) and (p.status='pending' or p.created_at>now()-interval '90 days')),'[]'::jsonb),
 'notices',coalesce((select jsonb_agg(n.j order by n.created_at desc,n.id) from (select id,created_at,jsonb_build_object('id',id,'kind',kind,'data',data,'createdAt',created_at,'read',read_at is not null) j from sun_teams_private.notices where member_id=m order by created_at desc,id limit 50) n),'[]'::jsonb),
 'emailNotices',(select x.email_notices from sun_teams_private.members x where x.id=m));
end $$;

-- Si la persona ya tiene una guardia personal en ese horario. Va solo en su propio correo: quien
-- administra el equipo nunca lo ve.
create function sun_teams_private.personal_clash(p_user uuid, p_start timestamptz, p_end timestamptz) returns boolean
language sql stable security definer set search_path=pg_catalog as $$
 select exists(select 1 from public.guardias g where g.user_id=p_user and g.deleted_at is null
  and g.date between (p_start at time zone 'America/Asuncion')::date-1 and (p_end at time zone 'America/Asuncion')::date
  and (g.date+g.start_time::time) at time zone 'America/Asuncion'<p_end
  and p_start<(g.date+case when g.end_time<=g.start_time then 1 else 0 end+g.end_time::time) at time zone 'America/Asuncion');
$$;
revoke all on function sun_teams_private.personal_clash(uuid,timestamptz,timestamptz) from public, anon, authenticated;

create or replace function public.sun_team_mail_claim() returns jsonb
language plpgsql security definer set search_path=pg_catalog,sun_teams_private as $$
declare r jsonb;
begin
 with due as (
   select n.id from sun_teams_private.notices n join sun_teams_private.members m on m.id=n.member_id and m.email_notices join sun_teams_private.teams t on t.id=m.team_id and t.archived_at is null join auth.users a on a.id=m.user_id and a.email<>''
   where n.emailed_at is null and n.read_at is null and n.created_at>now()-interval '1 day' order by n.created_at limit 100 for update of n skip locked
  ), sent as (update sun_teams_private.notices n set emailed_at=now() from due where n.id=due.id returning n.*)
  select coalesce(jsonb_agg(g.j),'[]'::jsonb) into r from (
   select jsonb_build_object('email',a.email,'team',t.name,'notices',jsonb_agg(jsonb_build_object('id',s.id,'kind',s.kind,'data',s.data,'clash',s.kind in ('shift_assigned','shift_changed','application_accepted','swap_requested') and sun_teams_private.personal_clash(a.id,(s.data->>'startsAt')::timestamptz,(s.data->>'endsAt')::timestamptz)) order by s.created_at,s.id)) j
   from sent s join sun_teams_private.members m on m.id=s.member_id join sun_teams_private.teams t on t.id=m.team_id join auth.users a on a.id=m.user_id group by m.id,a.email,t.name) g;
 return r;
end $$;
