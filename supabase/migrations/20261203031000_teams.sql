-- CANDIDATE ONLY: local proof required before integration.
create schema if not exists sun_teams_private;
revoke all on schema sun_teams_private from public, anon, authenticated;

create table sun_teams_private.teams (id uuid primary key default gen_random_uuid(), name text not null check(length(trim(name)) between 1 and 120), created_at timestamptz not null default now(), archived_at timestamptz);
create table sun_teams_private.members (id uuid primary key default gen_random_uuid(), team_id uuid not null references sun_teams_private.teams(id), user_id uuid references auth.users(id) on delete set null, role text not null check(role in ('admin','member')), created_at timestamptz not null default now(), unique(team_id,user_id), unique(team_id,id));
create table sun_teams_private.invites (id uuid primary key default gen_random_uuid(), team_id uuid not null references sun_teams_private.teams(id), token_hash text not null unique, expires_at timestamptz not null, revoked_at timestamptz, accepted_at timestamptz, accepted_by uuid references auth.users(id) on delete set null, created_at timestamptz not null default now());
create table sun_teams_private.shifts (id uuid primary key default gen_random_uuid(), team_id uuid not null references sun_teams_private.teams(id), member_id uuid not null, role text not null check(length(trim(role)) between 1 and 120), starts_at timestamptz not null, ends_at timestamptz not null, amount bigint not null check(amount>=0), created_at timestamptz not null default now(), check(ends_at>starts_at), foreign key(team_id,member_id) references sun_teams_private.members(team_id,id));
create table sun_teams_private.swaps (id uuid primary key default gen_random_uuid(), team_id uuid not null references sun_teams_private.teams(id), shift_id uuid not null references sun_teams_private.shifts(id), from_member_id uuid not null, target_member_id uuid not null, status text not null default 'pending' check(status in ('pending','accepted','rejected','cancelled')), created_at timestamptz not null default now(), resolved_at timestamptz, foreign key(team_id,from_member_id) references sun_teams_private.members(team_id,id), foreign key(team_id,target_member_id) references sun_teams_private.members(team_id,id), check(from_member_id<>target_member_id));
create unique index one_pending_swap_per_shift on sun_teams_private.swaps(shift_id) where status='pending';
create table sun_teams_private.closings (id uuid primary key default gen_random_uuid(), team_id uuid not null references sun_teams_private.teams(id), month date not null check(extract(day from month)=1), created_at timestamptz not null default now(), unique(team_id,month));
create table sun_teams_private.payment_orders (id uuid primary key default gen_random_uuid(), team_id uuid not null references sun_teams_private.teams(id), closing_id uuid not null references sun_teams_private.closings(id), member_id uuid not null, amount bigint not null check(amount>=0), created_at timestamptz not null default now(), unique(closing_id,member_id), foreign key(team_id,member_id) references sun_teams_private.members(team_id,id));
create table sun_teams_private.requests (user_id uuid not null references auth.users(id) on delete cascade, request_id uuid not null, action text not null, payload_hash text not null, result jsonb not null, primary key(user_id,request_id));
alter table sun_teams_private.teams enable row level security;
alter table sun_teams_private.members enable row level security;
alter table sun_teams_private.invites enable row level security;
alter table sun_teams_private.shifts enable row level security;
alter table sun_teams_private.swaps enable row level security;
alter table sun_teams_private.closings enable row level security;
alter table sun_teams_private.payment_orders enable row level security;
alter table sun_teams_private.requests enable row level security;
revoke all on all tables in schema sun_teams_private from public, anon, authenticated;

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

create or replace function public.sun_team_action(p_action text,p_payload jsonb) returns jsonb
language plpgsql security definer set search_path=pg_catalog,sun_teams_private as $$
declare u uuid:=auth.uid(); rid uuid; tid uuid; mid uuid; admin boolean; outj jsonb; prior sun_teams_private.requests%rowtype; iid uuid; token text; sh sun_teams_private.shifts%rowtype; sw sun_teams_private.swaps%rowtype; start_at timestamptz; end_at timestamptz; target uuid; month_start date; cid uuid; amt bigint;
begin
 if u is null then raise exception 'UNAUTHENTICATED' using errcode='28000'; end if;
 if jsonb_typeof(p_payload) is distinct from 'object' or length(p_payload::text)>8192 then raise exception 'INVALID_INPUT' using errcode='22023'; end if;
 rid:=(p_payload->>'requestId')::uuid; if rid is null then raise exception 'INVALID_INPUT' using errcode='22023'; end if;
 -- Global transaction lock serializes assignment and swaps across teams and retries.
 perform pg_advisory_xact_lock(1937075301,20261203);
 select * into prior from sun_teams_private.requests where user_id=u and request_id=rid;
 if found then if prior.action<>p_action or prior.payload_hash<>encode(extensions.digest(p_payload::text,'sha256'),'hex') then raise exception 'IDEMPOTENCY_KEY_REUSED' using errcode='22023'; end if; return prior.result; end if;
 if p_action not in ('create_team','accept_invite') then
  tid:=(p_payload->>'teamId')::uuid;
  select id,role='admin' into mid,admin from sun_teams_private.members where team_id=tid and user_id=u and exists(select 1 from sun_teams_private.teams where id=tid and archived_at is null);
  if mid is null then raise exception 'NOT_FOUND' using errcode='P0002'; end if;
 end if;
 if p_action='create_team' then
  insert into sun_teams_private.teams(name) values(trim(p_payload->>'name')) returning id into tid;
  insert into sun_teams_private.members(team_id,user_id,role) values(tid,u,'admin') returning id into mid;
  outj:=jsonb_build_object('teamId',tid,'memberId',mid);
 elsif p_action='create_invite' then
  if not admin then raise exception 'FORBIDDEN' using errcode='42501'; end if;
  end_at:=(p_payload->>'expiresAt')::timestamptz;
  if end_at is null or end_at<=now() or end_at>now()+interval '30 days' then raise exception 'INVALID_INPUT' using errcode='22023'; end if;
  token:=p_payload->>'token';
  if coalesce(token,'') !~ '^[0-9a-f]{64}$' then raise exception 'INVALID_INPUT' using errcode='22023'; end if;
  insert into sun_teams_private.invites(team_id,token_hash,expires_at) values(tid,encode(extensions.digest(token,'sha256'),'hex'),end_at) returning id into iid;
  outj:=jsonb_build_object('inviteId',iid,'expiresAt',end_at);
 elsif p_action='revoke_invite' then
  if not admin then raise exception 'FORBIDDEN' using errcode='42501'; end if;
  update sun_teams_private.invites set revoked_at=coalesce(revoked_at,now()) where id=(p_payload->>'inviteId')::uuid and team_id=tid and accepted_at is null returning id into iid;
  if iid is null then raise exception 'NOT_FOUND' using errcode='P0002'; end if;
  outj:=jsonb_build_object('inviteId',iid,'revoked',true);
 elsif p_action='accept_invite' then
  token:=p_payload->>'token';
  update sun_teams_private.invites set accepted_by=u,accepted_at=now() where token_hash=encode(extensions.digest(token,'sha256'),'hex') and revoked_at is null and accepted_at is null and expires_at>now() and exists(select 1 from sun_teams_private.teams t where t.id=team_id and t.archived_at is null) returning team_id into tid;
  if tid is null then raise exception 'INVALID_INVITE' using errcode='22023'; end if;
  insert into sun_teams_private.members(team_id,user_id,role) values(tid,u,'member') on conflict(team_id,user_id) do update set user_id=excluded.user_id returning id into mid;
  outj:=jsonb_build_object('teamId',tid,'memberId',mid);
 elsif p_action='transfer_admin' then
  if not admin then raise exception 'FORBIDDEN' using errcode='42501'; end if;
  target:=(p_payload->>'memberId')::uuid;
  if target=mid or not exists(select 1 from sun_teams_private.members where id=target and team_id=tid and user_id is not null) then raise exception 'INVALID_INPUT' using errcode='22023'; end if;
  update sun_teams_private.members set role='admin' where id=target and team_id=tid;
  update sun_teams_private.members set role='member' where id=mid;
  outj:=jsonb_build_object('teamId',tid,'memberId',target);
 elsif p_action='assign_shift' then
  if not admin then raise exception 'FORBIDDEN' using errcode='42501'; end if;
  target:=(p_payload->>'memberId')::uuid; start_at:=(p_payload->>'startsAt')::timestamptz; end_at:=(p_payload->>'endsAt')::timestamptz; amt:=(p_payload->>'amount')::bigint;
  if target is null or start_at is null or end_at is null or end_at<=start_at or amt is null or amt<0 or not exists(select 1 from sun_teams_private.members where team_id=tid and id=target and user_id is not null) then raise exception 'INVALID_INPUT' using errcode='22023'; end if;
  if exists(select 1 from sun_teams_private.closings where team_id=tid and month=date_trunc('month',start_at at time zone 'America/Asuncion')::date) then raise exception 'MONTH_CLOSED' using errcode='P0001'; end if;
  if exists(select 1 from sun_teams_private.shifts s join sun_teams_private.members sm on sm.id=s.member_id join sun_teams_private.members tm on tm.id=target where sm.user_id=tm.user_id and s.starts_at<end_at and start_at<s.ends_at) then raise exception 'SHIFT_CONFLICT' using errcode='P0001'; end if;
  insert into sun_teams_private.shifts(team_id,member_id,role,starts_at,ends_at,amount) values(tid,target,trim(p_payload->>'role'),start_at,end_at,amt) returning id into iid;
  outj:=jsonb_build_object('shiftId',iid);
 elsif p_action='request_swap' then
  select * into sh from sun_teams_private.shifts where id=(p_payload->>'shiftId')::uuid and team_id=tid;
  target:=(p_payload->>'targetMemberId')::uuid;
  if sh.id is null or sh.member_id<>mid or target is null or target=mid or not exists(select 1 from sun_teams_private.members where team_id=tid and id=target and user_id is not null) then raise exception 'FORBIDDEN' using errcode='42501'; end if;
  if exists(select 1 from sun_teams_private.closings where team_id=tid and month=date_trunc('month',sh.starts_at at time zone 'America/Asuncion')::date) then raise exception 'MONTH_CLOSED' using errcode='P0001'; end if;
  insert into sun_teams_private.swaps(team_id,shift_id,from_member_id,target_member_id) values(tid,sh.id,mid,target) returning id into iid;
  outj:=jsonb_build_object('swapId',iid,'status','pending');
 elsif p_action='resolve_swap' then
  select * into sw from sun_teams_private.swaps where id=(p_payload->>'swapId')::uuid and team_id=tid;
  if sw.id is null or sw.target_member_id<>mid then raise exception 'FORBIDDEN' using errcode='42501'; end if;
  if sw.status<>'pending' or jsonb_typeof(p_payload->'accept') is distinct from 'boolean' then raise exception 'INVALID_STATE' using errcode='22023'; end if;
  select * into sh from sun_teams_private.shifts where id=sw.shift_id;
  if exists(select 1 from sun_teams_private.closings where team_id=tid and month=date_trunc('month',sh.starts_at at time zone 'America/Asuncion')::date) then raise exception 'MONTH_CLOSED' using errcode='P0001'; end if;
  if (p_payload->>'accept')::boolean then
   if sh.member_id<>sw.from_member_id then raise exception 'INVALID_STATE' using errcode='P0001'; end if;
   if exists(select 1 from sun_teams_private.shifts s join sun_teams_private.members sm on sm.id=s.member_id where sm.user_id=u and s.id<>sh.id and s.starts_at<sh.ends_at and sh.starts_at<s.ends_at) then raise exception 'SHIFT_CONFLICT' using errcode='P0001'; end if;
   update sun_teams_private.shifts set member_id=mid where id=sh.id;
  end if;
  update sun_teams_private.swaps set status=case when (p_payload->>'accept')::boolean then 'accepted' else 'rejected' end,resolved_at=now() where id=sw.id returning status into token;
  outj:=jsonb_build_object('swapId',sw.id,'status',token);
 elsif p_action='close_month' then
  if not admin then raise exception 'FORBIDDEN' using errcode='42501'; end if;
  if coalesce(p_payload->>'month','') !~ '^\d{4}-(0[1-9]|1[0-2])$' then raise exception 'INVALID_INPUT' using errcode='22023'; end if;
  month_start:=((p_payload->>'month')||'-01')::date;
  if exists(select 1 from sun_teams_private.swaps s join sun_teams_private.shifts x on x.id=s.shift_id where s.team_id=tid and s.status='pending' and date_trunc('month',x.starts_at at time zone 'America/Asuncion')::date=month_start) then raise exception 'PENDING_SWAPS' using errcode='P0001'; end if;
  insert into sun_teams_private.closings(team_id,month) values(tid,month_start) returning id into cid;
  insert into sun_teams_private.payment_orders(team_id,closing_id,member_id,amount) select tid,cid,member_id,sum(amount)::bigint from sun_teams_private.shifts where team_id=tid and date_trunc('month',starts_at at time zone 'America/Asuncion')::date=month_start group by member_id;
  outj:=jsonb_build_object('closingId',cid,'month',p_payload->>'month');
 else raise exception 'UNKNOWN_ACTION' using errcode='22023'; end if;
 insert into sun_teams_private.requests(user_id,request_id,action,payload_hash,result) values(u,rid,p_action,encode(extensions.digest(p_payload::text,'sha256'),'hex'),outj);
 return outj;
end $$;
revoke all on function public.sun_team_snapshot(uuid) from public, anon;
revoke all on function public.sun_team_action(text,jsonb) from public, anon;
grant execute on function public.sun_team_snapshot(uuid) to authenticated;
grant execute on function public.sun_team_action(text,jsonb) to authenticated;

create function sun_teams_private.before_user_delete() returns trigger
language plpgsql security definer set search_path=pg_catalog,sun_teams_private as $$
declare t record; successor uuid;
begin
 perform pg_advisory_xact_lock(1937075301,20261203);
 for t in select m.team_id from sun_teams_private.members m join sun_teams_private.teams x on x.id=m.team_id where m.user_id=old.id and m.role='admin' and x.archived_at is null order by m.team_id loop
  if not exists(select 1 from sun_teams_private.members where team_id=t.team_id and role='admin' and user_id is not null and user_id<>old.id) then
   select id into successor from sun_teams_private.members where team_id=t.team_id and user_id is not null and user_id<>old.id order by created_at,id limit 1;
   if successor is null then
    update sun_teams_private.teams set archived_at=now() where id=t.team_id;
    update sun_teams_private.invites set revoked_at=coalesce(revoked_at,now()) where team_id=t.team_id and accepted_at is null;
   else update sun_teams_private.members set role='admin' where id=successor; end if;
  end if;
 end loop;
 return old;
end $$;
revoke all on function sun_teams_private.before_user_delete() from public,anon,authenticated;
create trigger sun_teams_before_user_delete before delete on auth.users for each row execute function sun_teams_private.before_user_delete();
