-- Sun - Rollback: Equipos completion + plan
-- Reverts: 20261225000000_teams_completion_plan.sql

drop trigger if exists require_seat on sun_teams_private.members;
drop trigger if exists require_seat on sun_teams_private.invites;
drop trigger if exists require_plan on sun_teams_private.teams;
drop trigger if exists require_plan on sun_teams_private.invites;
drop trigger if exists require_plan on sun_teams_private.shifts;
drop trigger if exists require_plan on sun_teams_private.closings;
drop function if exists public.sun_my_team_shifts();
drop function if exists public.sun_team_plan_order(integer,text);
drop function if exists sun_teams_private.confirm_order(text,text);
drop function if exists public.sun_team_manage(text,jsonb);
drop function if exists sun_teams_private.release_member(uuid,uuid);
drop function if exists sun_teams_private.archive_team(uuid);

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
 'members',coalesce((select jsonb_agg(jsonb_build_object('id',x.id,'userId',x.user_id,'role',x.role,'createdAt',x.created_at) order by x.created_at,x.id) from sun_teams_private.members x where x.team_id=p_team_id),'[]'::jsonb),
 'invites',case when a then coalesce((select jsonb_agg(jsonb_build_object('id',i.id,'expiresAt',i.expires_at,'createdAt',i.created_at) order by i.created_at,i.id) from sun_teams_private.invites i where i.team_id=p_team_id and i.revoked_at is null and i.accepted_at is null and i.expires_at>now()),'[]'::jsonb) else '[]'::jsonb end,
 'shifts',coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'memberId',s.member_id,'role',s.role,'startsAt',s.starts_at,'endsAt',s.ends_at,'amount',case when a or s.member_id=m then s.amount else null end) order by s.starts_at,s.id) from sun_teams_private.shifts s where s.team_id=p_team_id),'[]'::jsonb),
 'swaps',coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'shiftId',s.shift_id,'fromMemberId',s.from_member_id,'targetMemberId',s.target_member_id,'status',s.status,'createdAt',s.created_at,'resolvedAt',s.resolved_at) order by s.created_at,s.id) from sun_teams_private.swaps s where s.team_id=p_team_id),'[]'::jsonb),
 'closings',coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'month',to_char(c.month,'YYYY-MM'),'createdAt',c.created_at) order by c.month,c.id) from sun_teams_private.closings c where c.team_id=p_team_id),'[]'::jsonb),
 'paymentOrders',coalesce((select jsonb_agg(jsonb_build_object('id',o.id,'closingId',o.closing_id,'memberId',o.member_id,'amount',o.amount,'createdAt',o.created_at) order by o.created_at,o.id) from sun_teams_private.payment_orders o where o.team_id=p_team_id and (a or o.member_id=m)),'[]'::jsonb));
end $$;

alter table sun_teams_private.members drop column if exists removed_at;
drop function if exists sun_teams_private.require_plan();
drop function if exists sun_teams_private.extend_plan(uuid,integer,integer,text);
drop function if exists sun_teams_private.require_seat();
drop function if exists sun_teams_private.seats_used(uuid);
drop function if exists sun_teams_private.has_plan(uuid);
drop function if exists sun_teams_private.team_has_plan(uuid);
drop table if exists sun_teams_private.plan_orders;
drop table if exists sun_teams_private.plans;
drop table if exists sun_teams_private.plan_offer;
