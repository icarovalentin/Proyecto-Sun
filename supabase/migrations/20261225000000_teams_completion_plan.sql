-- Sun - Equipos (V2-1): nombre de los miembros, quitar miembro, salir y archivar equipo, deshacer guardia,
-- y el plan pago de quien administra el equipo. Los miembros nunca pagan.
-- Solo agrega: no cambia ni borra datos existentes.

alter table sun_teams_private.members add column if not exists removed_at timestamptz;

-- Plan pago: lo paga quien administra. Solo el servidor escribe esta tabla (cobro o activación manual).
create table if not exists sun_teams_private.plans (user_id uuid primary key references auth.users(id) on delete cascade, active_until timestamptz not null, seats integer not null default 0 check(seats between 0 and 1000), source text not null check(length(trim(source)) between 1 and 40), updated_at timestamptz not null default now());
alter table sun_teams_private.plans enable row level security;
revoke all on sun_teams_private.plans from public, anon, authenticated;

create or replace function sun_teams_private.has_plan(p_user uuid) returns boolean
language sql stable security definer set search_path=pg_catalog,sun_teams_private as $$
 select exists(select 1 from sun_teams_private.plans where user_id=p_user and active_until>now());
$$;
create or replace function sun_teams_private.team_has_plan(p_team uuid) returns boolean
language sql stable security definer set search_path=pg_catalog,sun_teams_private as $$
 select exists(select 1 from sun_teams_private.members m join sun_teams_private.plans p on p.user_id=m.user_id where m.team_id=p_team and m.role='admin' and p.active_until>now());
$$;

-- Precio vigente: base por período + un monto por mes por cada persona invitada, todo junto en un pago. Se cambia con un update, sin tocar el app.
create table if not exists sun_teams_private.plan_offer (id boolean primary key default true check(id), currency text not null, base bigint not null check(base>=0), per_seat_month bigint not null check(per_seat_month>=0), days integer not null check(days between 1 and 800), transfer_info text);
alter table sun_teams_private.plan_offer enable row level security;
revoke all on sun_teams_private.plan_offer from public, anon, authenticated;
insert into sun_teams_private.plan_offer(currency,base,per_seat_month,days) values('PYG',500000,10000,365) on conflict(id) do nothing;

-- Personas que ocupan lugar en el plan: los miembros activos de los equipos que administra la cuenta.
create or replace function sun_teams_private.seats_used(p_user uuid) returns integer
language sql stable security definer set search_path=pg_catalog,sun_teams_private as $$
 select count(*)::integer from sun_teams_private.members x join sun_teams_private.members a on a.team_id=x.team_id and a.user_id=p_user and a.role='admin'
  join sun_teams_private.teams t on t.id=x.team_id and t.archived_at is null where x.role='member' and x.user_id is not null;
$$;

-- Suma días al plan de una cuenta y fija sus lugares. Solo para el servidor o el SQL Editor; nunca desde el app.
create or replace function sun_teams_private.extend_plan(p_user uuid, p_days integer, p_seats integer, p_source text) returns timestamptz
language plpgsql security definer set search_path=pg_catalog,sun_teams_private as $$
declare r timestamptz;
begin
 if p_user is null or p_days is null or p_days not between 0 and 800 or p_seats is null or p_seats not between 0 and 1000 then raise exception 'INVALID_INPUT' using errcode='22023'; end if;
 insert into sun_teams_private.plans as p (user_id,active_until,seats,source) values(p_user,now()+make_interval(days=>p_days),p_seats,p_source)
 on conflict(user_id) do update set active_until=greatest(p.active_until,now())+make_interval(days=>p_days),seats=excluded.seats,source=excluded.source,updated_at=now()
 returning active_until into r;
 return r;
end $$;

-- Sin plan no se crea equipo, ni se invita, asigna o cierra el mes. Lo demás (ver, cambios entre
-- colegas, salir, quitar, archivar) sigue andando, para que nadie pierda sus guardias.
create or replace function sun_teams_private.require_plan() returns trigger
language plpgsql security definer set search_path=pg_catalog,sun_teams_private as $$
declare ok boolean;
begin
 if tg_table_name='teams' then ok:=sun_teams_private.has_plan(auth.uid());
 else ok:=sun_teams_private.team_has_plan(new.team_id); end if;
 if not ok then raise exception 'PLAN_REQUIRED' using errcode='P0001'; end if;
 return new;
end $$;
drop trigger if exists require_plan on sun_teams_private.teams;
create trigger require_plan before insert on sun_teams_private.teams for each row execute function sun_teams_private.require_plan();
drop trigger if exists require_plan on sun_teams_private.invites;
create trigger require_plan before insert on sun_teams_private.invites for each row execute function sun_teams_private.require_plan();
drop trigger if exists require_plan on sun_teams_private.shifts;
create trigger require_plan before insert on sun_teams_private.shifts for each row execute function sun_teams_private.require_plan();
drop trigger if exists require_plan on sun_teams_private.closings;
create trigger require_plan before insert on sun_teams_private.closings for each row execute function sun_teams_private.require_plan();

-- Cada persona invitada ocupa un lugar pagado. Las invitaciones abiertas también cuentan al crear otra.
create or replace function sun_teams_private.require_seat() returns trigger
language plpgsql security definer set search_path=pg_catalog,sun_teams_private as $$
declare payer uuid; free integer;
begin
 if tg_table_name='members' then
  if new.role<>'member' or exists(select 1 from sun_teams_private.members where team_id=new.team_id and user_id=new.user_id) then return new; end if;
 end if;
 select user_id into payer from sun_teams_private.members where team_id=new.team_id and role='admin' and user_id is not null order by created_at,id limit 1;
 select coalesce((select seats from sun_teams_private.plans where user_id=payer and active_until>now()),0)-sun_teams_private.seats_used(payer) into free;
 if tg_table_name='invites' then
  free:=free-(select count(*) from sun_teams_private.invites i join sun_teams_private.members a on a.team_id=i.team_id and a.role='admin' and a.user_id=payer where i.revoked_at is null and i.accepted_at is null and i.expires_at>now());
 end if;
 if free<1 then raise exception 'SEATS_FULL' using errcode='P0001'; end if;
 return new;
end $$;
drop trigger if exists require_seat on sun_teams_private.members;
create trigger require_seat before insert on sun_teams_private.members for each row execute function sun_teams_private.require_seat();
drop trigger if exists require_seat on sun_teams_private.invites;
create trigger require_seat before insert on sun_teams_private.invites for each row execute function sun_teams_private.require_seat();

-- Pedidos de pago del plan. El monto lo calcula siempre el servidor.
create table if not exists sun_teams_private.plan_orders (id uuid primary key default gen_random_uuid(), user_id uuid references auth.users(id) on delete set null, code text not null unique, method text not null check(method in ('transfer','web','google_play')), seats integer not null check(seats between 1 and 1000), days integer not null check(days between 0 and 800), amount bigint not null check(amount>=0), currency text not null, status text not null default 'pending' check(status in ('pending','paid','cancelled')), reference text, created_at timestamptz not null default now(), paid_at timestamptz);
create unique index if not exists one_pending_plan_order on sun_teams_private.plan_orders(user_id) where status='pending';
alter table sun_teams_private.plan_orders enable row level security;
revoke all on sun_teams_private.plan_orders from public, anon, authenticated;

-- Contratar o renovar paga el período completo. Con más de 60 días por delante, sumar personas
-- paga solo los meses que faltan de las personas nuevas y no mueve el vencimiento.
create or replace function public.sun_team_plan_order(p_seats integer, p_method text) returns jsonb
language plpgsql security definer set search_path=pg_catalog,sun_teams_private as $$
declare u uuid:=auth.uid(); f sun_teams_private.plan_offer%rowtype; p sun_teams_private.plans%rowtype; o sun_teams_private.plan_orders%rowtype; d integer; amt bigint; months integer;
begin
 if u is null then raise exception 'UNAUTHENTICATED' using errcode='28000'; end if;
 perform pg_advisory_xact_lock(1937075301,20261203);
 select * into f from sun_teams_private.plan_offer;
 if p_method is distinct from 'transfer' or f.transfer_info is null or p_seats is null or p_seats not between 1 and 1000 or p_seats<sun_teams_private.seats_used(u) then raise exception 'INVALID_INPUT' using errcode='22023'; end if;
 select * into p from sun_teams_private.plans where user_id=u;
 if p.active_until>now()+interval '60 days' and p_seats>p.seats then
  d:=0; months:=ceil(extract(epoch from p.active_until-now())/86400/30.4); amt:=f.per_seat_month*months*(p_seats-p.seats);
 else
  d:=f.days; months:=greatest(1,round(f.days/30.4)); amt:=f.base+f.per_seat_month*months*p_seats;
 end if;
 select * into o from sun_teams_private.plan_orders where user_id=u and status='pending';
 if o.id is null or o.seats<>p_seats or o.amount<>amt or o.method<>p_method then
  update sun_teams_private.plan_orders set status='cancelled' where id=o.id;
  insert into sun_teams_private.plan_orders(user_id,code,method,seats,days,amount,currency) values(u,'SUN-'||upper(encode(extensions.gen_random_bytes(4),'hex')),p_method,p_seats,d,amt,f.currency) returning * into o;
 end if;
 return jsonb_build_object('code',o.code,'amount',o.amount,'seats',o.seats,'method',o.method);
end $$;
revoke all on function public.sun_team_plan_order(integer,text) from public, anon;
grant execute on function public.sun_team_plan_order(integer,text) to authenticated;

-- Activa el plan de un pedido ya cobrado. Repetirla no suma dos veces. Acepta un pedido reemplazado
-- por otro (cancelado), porque la persona pudo haber transferido con el código anterior.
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
revoke all on function sun_teams_private.confirm_order(text,text) from public,anon,authenticated;

revoke all on function sun_teams_private.seats_used(uuid) from public,anon,authenticated;
revoke all on function sun_teams_private.require_seat() from public,anon,authenticated;
revoke all on function sun_teams_private.has_plan(uuid) from public,anon,authenticated;
revoke all on function sun_teams_private.team_has_plan(uuid) from public,anon,authenticated;
revoke all on function sun_teams_private.extend_plan(uuid,integer,integer,text) from public,anon,authenticated;
revoke all on function sun_teams_private.require_plan() from public,anon,authenticated;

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
 'plan',(select jsonb_build_object('active',sun_teams_private.has_plan(u),'activeUntil',(select pl.active_until from sun_teams_private.plans pl where pl.user_id=u),'seats',coalesce((select pl.seats from sun_teams_private.plans pl where pl.user_id=u),0),'seatsUsed',sun_teams_private.seats_used(u))),
 'planOffer',(select jsonb_build_object('currency',o.currency,'base',o.base,'perSeatMonth',o.per_seat_month,'days',o.days,'transferInfo',o.transfer_info) from sun_teams_private.plan_offer o),
 'planOrder',(select jsonb_build_object('code',o.code,'amount',o.amount,'seats',o.seats,'method',o.method) from sun_teams_private.plan_orders o where o.user_id=u and o.status='pending' order by o.created_at desc limit 1),
 'teamPlanActive',case when p_team_id is null then null else sun_teams_private.team_has_plan(p_team_id) end,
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

-- Mis guardias de todos mis equipos, para mostrarlas en mi calendario personal.
create or replace function public.sun_my_team_shifts() returns jsonb
language plpgsql stable security definer set search_path=pg_catalog,sun_teams_private as $$
declare u uuid:=auth.uid();
begin
 if u is null then raise exception 'UNAUTHENTICATED' using errcode='28000'; end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'teamId',t.id,'teamName',t.name,'role',s.role,'startsAt',s.starts_at,'endsAt',s.ends_at,'amount',s.amount) order by s.starts_at,s.id)
  from sun_teams_private.shifts s join sun_teams_private.members m on m.id=s.member_id join sun_teams_private.teams t on t.id=s.team_id
  where m.user_id=u and t.archived_at is null),'[]'::jsonb);
end $$;
revoke all on function public.sun_my_team_shifts() from public, anon;
grant execute on function public.sun_my_team_shifts() to authenticated;
