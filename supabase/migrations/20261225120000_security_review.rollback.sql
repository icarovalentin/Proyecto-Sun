-- Sun - Rollback: revisión de seguridad y datos
-- Reverts: 20261225120000_security_review.sql
-- The extra table privileges (TRUNCATE, REFERENCES, TRIGGER, MAINTAIN) are not given back: nothing used them.

drop trigger if exists institutions_row_limit on public.institutions;
drop trigger if exists guardias_row_limit on public.guardias;
drop trigger if exists cobros_row_limit on public.cobros;
drop trigger if exists pagos_row_limit on public.pagos;
drop trigger if exists validated_calendars_row_limit on public.validated_calendars;
drop function if exists sun_private.row_limit();
alter table public.profiles drop constraint if exists profiles_size;
alter table public.institutions drop constraint if exists institutions_size;
alter table public.guardias drop constraint if exists guardias_size;
alter table public.cobros drop constraint if exists cobros_size;
alter table public.pagos drop constraint if exists pagos_size;
alter table public.validated_calendars drop constraint if exists validated_calendars_size;
alter policy "own guardias: insert" on public.guardias
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.institutions i
                where i.id = institution_id and i.user_id = (select auth.uid()))
  );
alter policy "own guardias: update" on public.guardias
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.institutions i
                where i.id = institution_id and i.user_id = (select auth.uid()))
  );

create or replace function sun_private.touch_server_updated_at()
returns trigger language plpgsql as $$
begin
  new.server_updated_at := clock_timestamp();
  return new;
end $$;
alter function sun_private.touch_server_updated_at() set search_path = pg_catalog;

create or replace function public.sync_cobro(change jsonb)
returns public.cobros
language plpgsql
security invoker
set search_path = ''
as $$
declare
  owner_id uuid := auth.uid();
  incoming public.cobros := pg_catalog.jsonb_populate_record(null::public.cobros, change);
  saved public.cobros;
  active public.cobros;
  batch_removed_at timestamptz;
begin
  if owner_id is null or (incoming.user_id is not null and incoming.user_id <> owner_id) then
    raise exception 'Payment is outside the current account' using errcode = '42501';
  end if;

  -- Serialize payments for an owned institution, even before any row exists for the batch.
  perform 1 from public.institutions
  where id = incoming.institution_id and user_id = owner_id
  for no key update;
  if not found then
    raise exception 'Payment institution is outside the current account' using errcode = '42501';
  end if;

  select * into saved from public.cobros where id = incoming.id and user_id = owner_id;
  if found then
    if saved.institution_id <> incoming.institution_id or saved.period <> incoming.period then
      raise exception 'Payment batch cannot change' using errcode = '22023';
    end if;
    if incoming.updated_at <= saved.updated_at then
      return saved;
    end if;
  end if;

  select * into active from public.cobros
  where institution_id = incoming.institution_id and period = incoming.period
    and user_id = owner_id and deleted_at is null and id <> incoming.id
  for update;

  if found then
    if incoming.updated_at > active.updated_at then
      -- A newer mark or explicit unmark supersedes the other offline UUID.
      update public.cobros set deleted_at = coalesce(incoming.deleted_at, incoming.updated_at),
        updated_at = incoming.updated_at
      where id = active.id and user_id = owner_id;
    elsif incoming.deleted_at is null then
      incoming.deleted_at := active.updated_at;
    end if;
  elsif incoming.deleted_at is null then
    -- A delayed mark with a new UUID must not undo a more recent unmark.
    select max(updated_at) into batch_removed_at from public.cobros
    where institution_id = incoming.institution_id and period = incoming.period
      and user_id = owner_id and deleted_at is not null and id <> incoming.id;
    if incoming.updated_at <= batch_removed_at then
      incoming.deleted_at := batch_removed_at;
    end if;
  end if;

  insert into public.cobros (id, user_id, institution_id, period, paid_on, amount_received, note,
                             created_at, updated_at, deleted_at)
  values (incoming.id, owner_id, incoming.institution_id, incoming.period, incoming.paid_on,
          incoming.amount_received, coalesce(incoming.note, ''),
          incoming.created_at, incoming.updated_at, incoming.deleted_at)
  on conflict (id) do update set
    paid_on = excluded.paid_on,
    amount_received = excluded.amount_received,
    note = excluded.note,
    updated_at = excluded.updated_at,
    deleted_at = excluded.deleted_at
  where cobros.user_id = owner_id and cobros.institution_id = incoming.institution_id
    and cobros.period = incoming.period
  returning * into saved;

  if not found then
    select * into strict saved from public.cobros
    where id = incoming.id and user_id = owner_id and institution_id = incoming.institution_id
      and period = incoming.period;
  end if;
  return saved;
end $$;

create or replace function sun_private.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name'))
  on conflict (id) do nothing;
  return new;
end $$;

create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  delete from auth.users where id = uid;
end $$;

create or replace function sun_teams_private.before_user_delete() returns trigger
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

create or replace function sun_teams_private.confirm_order(p_code text, p_reference text default null) returns timestamptz
language plpgsql security definer set search_path=pg_catalog,sun_teams_private as $$
declare o sun_teams_private.plan_orders%rowtype;
begin
 perform pg_advisory_xact_lock(1937075301,20261203);
 select * into o from sun_teams_private.plan_orders where code=upper(trim(p_code));
 if o.id is null or o.user_id is null then raise exception 'NOT_FOUND' using errcode='P0002'; end if;
 if o.status='paid' then return (select active_until from sun_teams_private.plans where user_id=o.user_id); end if;
 update sun_teams_private.plan_orders set status='paid',paid_at=now(),reference=p_reference where id=o.id;
 return sun_teams_private.extend_plan(o.user_id,o.days,o.seats,o.method);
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

alter table sun_teams_private.requests drop column if exists created_at;
drop index if exists sun_teams_private.members_user;
drop index if exists sun_teams_private.invites_team;
drop index if exists sun_teams_private.invites_accepted_by;
drop index if exists sun_teams_private.shifts_team_member;
drop index if exists sun_teams_private.swaps_team_from;
drop index if exists sun_teams_private.swaps_team_target;
drop index if exists sun_teams_private.swaps_shift;
drop index if exists sun_teams_private.payment_orders_team_member;
drop index if exists sun_teams_private.plan_orders_user;
