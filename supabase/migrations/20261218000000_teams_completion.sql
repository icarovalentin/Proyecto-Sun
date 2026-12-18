-- Sun - Equipos (V2-1): nombre de los miembros, quitar miembro, salir y archivar equipo, deshacer guardia.
-- Equipos sigue apagado en el app (VITE_SUN_EQUIPOS_V2 desligada); esto solo deja el backend listo.

alter table sun_teams_private.members add column if not exists removed_at timestamptz;

create or replace function public.sun_team_snapshot(p_team_id uuid default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, sun_teams_private as $$
declare u uuid:=auth.uid(); m uuid; a boolean;
begin
 if u is null then raise exception 'UNAUTHENTICATED' using errcode='28000'; end if;
 if p_team_id is not null then
  select id,role='admin' into m,a from sun_teams_private.members where team_id=p_team_id and user_id=u and exists (select 1 from sun_teams_private.teams where id=p_team_id and archived_at is null);
  if m is null then raise exception 'NOT_FOUND' using errcode='P0002'; end if;
 end if;
 return jsonb_build_object(
 'teams',coalesce((select jsonb_agg(jsonb_build_object('id',t.id,'name',t.name,'role',x.role) order by t.created_at,t.id) from sun_teams_private.teams t join sun_teams_private.members x on x.team_id=t.id where x.user_id=u and t.archived_at is null),'[]'::jsonb),
 'team',(select jsonb_build_object('id',t.id,'name',t.name,'createdAt',t.created_at) from sun_teams_private.teams t where t.id=p_team_id),
 'members',coalesce((select jsonb_agg(jsonb_build_object('id',x.id,'userId',x.user_id,'role',x.role,'createdAt',x.created_at,'removedAt',x.removed_at,'displayName',(select nullif(left(trim(p.display_name),60),'') from public.profiles p where p.id=x.user_id and p.deleted_at is null)) order by x.created_at,x.id) from sun_teams_private.members x where x.team_id=p_team_id),'[]'::jsonb),
 'invites',case when a then coalesce((select jsonb_agg(jsonb_build_object('id',i.id,'expiresAt',i.expires_at,'createdAt',i.created_at) order by i.created_at,i.id) from sun_teams_private.invites i where i.team_id=p_team_id and i.revoked_at is null and i.accepted_at is null and i.expires_at>now()),'[]'::jsonb) else '[]'::jsonb end,
 'shifts',coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'memberId',s.member_id,'role',s.role,'startsAt',s.starts_at,'endsAt',s.ends_at,'amount',case when a or s.member_id=m then s.amount else null end) order by s.starts_at,s.id) from sun_teams_private.shifts s where s.team_id=p_team_id),'[]'::jsonb),
 'swaps',coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'shiftId',s.shift_id,'fromMemberId',s.from_member_id,'targetMemberId',s.target_member_id,'status',s.status,'createdAt',s.created_at,'resolvedAt',s.resolved_at) order by s.created_at,s.id) from sun_teams_private.swaps s where s.team_id=p_team_id),'[]'::jsonb),
 'closings',coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'month',to_char(c.month,'YYYY-MM'),'createdAt',c.created_at) order by c.month,c.id) from sun_teams_private.closings c where c.team_id=p_team_id),'[]'::jsonb),
 'paymentOrders',coalesce((select jsonb_agg(jsonb_build_object('id',o.id,'closingId',o.closing_id,'memberId',o.member_id,'amount',o.amount,'createdAt',o.created_at) order by o.created_at,o.id) from sun_teams_private.payment_orders o where o.team_id=p_team_id and (a or o.member_id=m)),'[]'::jsonb));
end $$;

-- Libera a un miembro: cancela sus cambios pendientes y lo desvincula, manteniendo el historial de guardias y órdenes.
create or replace function sun_teams_private.release_member(p_team uuid, p_member uuid) returns void
language plpgsql security definer set search_path=pg_catalog,sun_teams_private as $$
begin
 if exists(select 1 from sun_teams_private.shifts s where s.team_id=p_team and s.member_id=p_member and s.ends_at>now()
   and not exists(select 1 from sun_teams_private.closings c where c.team_id=p_team and c.month=date_trunc('month',s.starts_at at time zone 'America/Asuncion')::date)) then
  raise exception 'MEMBER_HAS_SHIFTS' using errcode='P0001';
 end if;
 update sun_teams_private.swaps set status='cancelled',resolved_at=now() where team_id=p_team and status='pending' and (from_member_id=p_member or target_member_id=p_member);
 update sun_teams_private.members set user_id=null,removed_at=now() where id=p_member and team_id=p_team;
end $$;

create or replace function sun_teams_private.archive_team(p_team uuid) returns void
language plpgsql security definer set search_path=pg_catalog,sun_teams_private as $$
begin
 update sun_teams_private.teams set archived_at=coalesce(archived_at,now()) where id=p_team;
 update sun_teams_private.invites set revoked_at=coalesce(revoked_at,now()) where team_id=p_team and accepted_at is null;
 update sun_teams_private.swaps set status='cancelled',resolved_at=now() where team_id=p_team and status='pending';
end $$;

revoke all on function sun_teams_private.release_member(uuid,uuid) from public,anon,authenticated;
revoke all on function sun_teams_private.archive_team(uuid) from public,anon,authenticated;

create or replace function public.sun_team_manage(p_action text,p_payload jsonb) returns jsonb
language plpgsql security definer set search_path=pg_catalog,sun_teams_private as $$
declare u uuid:=auth.uid(); rid uuid; tid uuid; mid uuid; admin boolean; outj jsonb; prior sun_teams_private.requests%rowtype; target uuid; target_admin boolean; sh sun_teams_private.shifts%rowtype;
begin
 if u is null then raise exception 'UNAUTHENTICATED' using errcode='28000'; end if;
 if jsonb_typeof(p_payload) is distinct from 'object' or length(p_payload::text)>8192 then raise exception 'INVALID_INPUT' using errcode='22023'; end if;
 rid:=(p_payload->>'requestId')::uuid; if rid is null then raise exception 'INVALID_INPUT' using errcode='22023'; end if;
 -- Same global lock as sun_team_action, so these never interleave with assignments or swaps.
 perform pg_advisory_xact_lock(1937075301,20261203);
 select * into prior from sun_teams_private.requests where user_id=u and request_id=rid;
 if found then if prior.action<>p_action or prior.payload_hash<>encode(extensions.digest(p_payload::text,'sha256'),'hex') then raise exception 'IDEMPOTENCY_KEY_REUSED' using errcode='22023'; end if; return prior.result; end if;
 tid:=(p_payload->>'teamId')::uuid;
 select id,role='admin' into mid,admin from sun_teams_private.members where team_id=tid and user_id=u and exists(select 1 from sun_teams_private.teams where id=tid and archived_at is null);
 if mid is null then raise exception 'NOT_FOUND' using errcode='P0002'; end if;
 if p_action='remove_member' then
  if not admin then raise exception 'FORBIDDEN' using errcode='42501'; end if;
  target:=(p_payload->>'memberId')::uuid;
  select role='admin' into target_admin from sun_teams_private.members where id=target and team_id=tid and user_id is not null;
  if target_admin is null or target=mid then raise exception 'INVALID_INPUT' using errcode='22023'; end if;
  if target_admin then raise exception 'FORBIDDEN' using errcode='42501'; end if;
  perform sun_teams_private.release_member(tid,target);
  outj:=jsonb_build_object('memberId',target,'removed',true);
 elsif p_action='leave_team' then
  if admin then
   if exists(select 1 from sun_teams_private.members where team_id=tid and user_id is not null and id<>mid) then raise exception 'ADMIN_MUST_TRANSFER' using errcode='P0001'; end if;
   perform sun_teams_private.archive_team(tid);
  else
   perform sun_teams_private.release_member(tid,mid);
  end if;
  outj:=jsonb_build_object('teamId',tid,'left',true);
 elsif p_action='archive_team' then
  if not admin then raise exception 'FORBIDDEN' using errcode='42501'; end if;
  perform sun_teams_private.archive_team(tid);
  outj:=jsonb_build_object('teamId',tid,'archived',true);
 elsif p_action='cancel_shift' then
  if not admin then raise exception 'FORBIDDEN' using errcode='42501'; end if;
  select * into sh from sun_teams_private.shifts where id=(p_payload->>'shiftId')::uuid and team_id=tid;
  if sh.id is null then raise exception 'NOT_FOUND' using errcode='P0002'; end if;
  if exists(select 1 from sun_teams_private.closings where team_id=tid and month=date_trunc('month',sh.starts_at at time zone 'America/Asuncion')::date) then raise exception 'MONTH_CLOSED' using errcode='P0001'; end if;
  delete from sun_teams_private.swaps where shift_id=sh.id;
  delete from sun_teams_private.shifts where id=sh.id;
  outj:=jsonb_build_object('shiftId',sh.id,'cancelled',true);
 else raise exception 'UNKNOWN_ACTION' using errcode='22023'; end if;
 insert into sun_teams_private.requests(user_id,request_id,action,payload_hash,result) values(u,rid,p_action,encode(extensions.digest(p_payload::text,'sha256'),'hex'),outj);
 return outj;
end $$;
revoke all on function public.sun_team_manage(text,jsonb) from public, anon;
grant execute on function public.sun_team_manage(text,jsonb) to authenticated;
