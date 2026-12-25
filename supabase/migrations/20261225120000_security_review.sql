-- Sun - Revisión de seguridad y datos (25/12/2026).
-- Permisos de tabla exactos, relojes adelantados, topes por cuenta, dueño de la institución original
-- y casos de Equipos que trababan el cierre del mes o el plan. No cambia ni borra datos de las personas.

-- ------------------------------------------------------------------ privileges

-- The project's defaults left TRUNCATE, REFERENCES, TRIGGER and MAINTAIN on every table. TRUNCATE
-- ignores RLS. The Data API cannot send it, but nobody needs it: each role gets only what it uses.
revoke all on all tables in schema public from anon, authenticated;
alter default privileges in schema public revoke all on tables from anon, authenticated;
grant select on public.holidays to anon, authenticated;
grant select, insert, update on public.profiles, public.institutions, public.guardias, public.cobros,
  public.pagos, public.validated_calendars to authenticated;

-- ------------------------------------------------------------------ clocks

-- A device whose clock is years ahead must not freeze a record: last write wins, so every later
-- change would lose against its stamp. More than a day ahead counts as now.
create or replace function sun_private.touch_server_updated_at()
returns trigger language plpgsql set search_path = pg_catalog as $$
declare
  latest constant timestamptz := clock_timestamp() + interval '1 day';
begin
  if new.updated_at > latest then
    new.updated_at := clock_timestamp();
    -- Still after the version it changes, or the other devices would keep the old one.
    if tg_op = 'UPDATE' then
      new.updated_at := greatest(new.updated_at, old.updated_at + interval '1 millisecond');
    end if;
  end if;
  if new.created_at > latest then new.created_at := new.updated_at; end if;
  if new.deleted_at > latest then new.deleted_at := new.updated_at; end if;
  new.server_updated_at := clock_timestamp();
  return new;
end $$;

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

  if incoming.updated_at > clock_timestamp() + interval '1 day' then
    if incoming.deleted_at is not null then incoming.deleted_at := clock_timestamp(); end if;
    incoming.updated_at := clock_timestamp();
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

-- ------------------------------------------------------------------ limits

-- Sign-up is open and the anon key is public, so one account must not be able to fill the database.
-- Far above real use: 40.000 guardias are two a day for more than 50 years.
create function sun_private.row_limit()
returns trigger language plpgsql set search_path = '' as $$
declare
  account constant uuid := auth.uid();
  total bigint;
begin
  if account is null or not exists (select 1 from added) then return null; end if;
  execute format('select count(*) from public.%I where user_id = $1', tg_table_name)
    into total using account;
  if total > tg_argv[0]::bigint then
    raise exception 'ROW_LIMIT' using errcode = '54000';
  end if;
  return null;
end $$;

create trigger institutions_row_limit after insert on public.institutions
  referencing new table as added for each statement execute function sun_private.row_limit(1000);
create trigger guardias_row_limit after insert on public.guardias
  referencing new table as added for each statement execute function sun_private.row_limit(40000);
create trigger cobros_row_limit after insert on public.cobros
  referencing new table as added for each statement execute function sun_private.row_limit(20000);
create trigger pagos_row_limit after insert on public.pagos
  referencing new table as added for each statement execute function sun_private.row_limit(40000);
create trigger validated_calendars_row_limit after insert on public.validated_calendars
  referencing new table as added for each statement execute function sun_private.row_limit(500);

alter table public.profiles add constraint profiles_size check (
  length(coalesce(display_name, '')) <= 500 and length(coalesce(profession, '')) <= 500
  and length(coalesce(city, '')) <= 500 and length(coalesce(reg_prof, '')) <= 500
  and length(coalesce(ci, '')) <= 500 and length(coalesce(phone, '')) <= 500
  and length(coalesce(email, '')) <= 500);
alter table public.institutions add constraint institutions_size check (
  length(name) <= 500 and length(rates::text) <= 4000 and length(times::text) <= 4000
  and length(coalesce(report_info::text, '')) <= 20000);
alter table public.guardias add constraint guardias_size check (
  length(note) <= 10000 and length(coalesce(holiday_name, '')) <= 1000
  and length(coalesce(cobertura_de, '')) <= 500);
alter table public.cobros add constraint cobros_size check (length(note) <= 10000);
alter table public.pagos add constraint pagos_size check (length(note) <= 10000);
alter table public.validated_calendars add constraint validated_calendars_size check (
  length(version) <= 200 and length(entries::text) <= 200000);

-- A name longer than the limit must not make the sign-up fail.
create or replace function sun_private.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, left(coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name'), 200))
  on conflict (id) do nothing;
  return new;
end $$;

-- ------------------------------------------------------------------ ownership

-- The institution that prices a coverage must also belong to the person.
alter policy "own guardias: insert" on public.guardias
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.institutions i
                where i.id = institution_id and i.user_id = (select auth.uid()))
    and (institucion_original_id is null or exists (
      select 1 from public.institutions i
      where i.id = institucion_original_id and i.user_id = (select auth.uid())))
  );
alter policy "own guardias: update" on public.guardias
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.institutions i
                where i.id = institution_id and i.user_id = (select auth.uid()))
    and (institucion_original_id is null or exists (
      select 1 from public.institutions i
      where i.id = institucion_original_id and i.user_id = (select auth.uid())))
  );

-- Every name inside is already qualified, so nothing depends on the caller's path.
create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  delete from auth.users where id = uid;
end $$;

-- ------------------------------------------------------------------ Equipos

-- Claves foráneas sin índice: cada borrado de cuenta y cada lectura del equipo recorría la tabla.
create index if not exists members_user on sun_teams_private.members (user_id);
create index if not exists invites_team on sun_teams_private.invites (team_id);
create index if not exists invites_accepted_by on sun_teams_private.invites (accepted_by);
create index if not exists shifts_team_member on sun_teams_private.shifts (team_id, member_id);
create index if not exists swaps_team_from on sun_teams_private.swaps (team_id, from_member_id);
create index if not exists swaps_team_target on sun_teams_private.swaps (team_id, target_member_id);
create index if not exists swaps_shift on sun_teams_private.swaps (shift_id);
create index if not exists payment_orders_team_member on sun_teams_private.payment_orders (team_id, member_id);
create index if not exists plan_orders_user on sun_teams_private.plan_orders (user_id);

alter table sun_teams_private.requests add column if not exists created_at timestamptz not null default now();

-- Al borrar una cuenta: el equipo pasa a otra persona (o se archiva) y sus pedidos de cambio se retiran.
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
 -- Sus cambios pendientes quedarían sin nadie que los responda y trabarían el cierre del mes.
 update sun_teams_private.swaps s set status='cancelled',resolved_at=now() from sun_teams_private.members m
  where m.user_id=old.id and s.team_id=m.team_id and s.status='pending' and m.id in (s.from_member_id,s.target_member_id);
 update sun_teams_private.members set removed_at=coalesce(removed_at,now()) where user_id=old.id;
 return old;
end $$;

create or replace function sun_teams_private.confirm_order(p_code text, p_reference text default null) returns timestamptz
language plpgsql security definer set search_path=pg_catalog,sun_teams_private as $$
declare o sun_teams_private.plan_orders%rowtype; p sun_teams_private.plans%rowtype;
begin
 perform pg_advisory_xact_lock(1937075301,20261203);
 select * into o from sun_teams_private.plan_orders where code=upper(trim(p_code));
 if o.id is null or o.user_id is null then raise exception 'NOT_FOUND' using errcode='P0002'; end if;
 if o.status='paid' then return (select active_until from sun_teams_private.plans where user_id=o.user_id); end if;
 -- Sumar personas (0 días) no renueva: con el plan vencido no daría nada a cambio del pago.
 if o.days=0 then
  select * into p from sun_teams_private.plans where user_id=o.user_id and active_until>now();
  if p.user_id is null then raise exception 'PLAN_REQUIRED' using errcode='P0001',hint='El plan venció: cobrá un período completo.'; end if;
  o.seats:=greatest(o.seats,p.seats);
 end if;
 update sun_teams_private.plan_orders set status='paid',paid_at=now(),reference=p_reference where id=o.id;
 return sun_teams_private.extend_plan(o.user_id,o.days,o.seats,o.method);
end $$;

create or replace function public.sun_team_action(p_action text,p_payload jsonb) returns jsonb
language plpgsql security definer set search_path=pg_catalog,sun_teams_private as $$
declare u uuid:=auth.uid(); rid uuid; tid uuid; mid uuid; admin boolean; outj jsonb; prior sun_teams_private.requests%rowtype; iid uuid; token text; sh sun_teams_private.shifts%rowtype; sw sun_teams_private.swaps%rowtype; start_at timestamptz; end_at timestamptz; target uuid; month_start date; cid uuid; amt bigint; inv sun_teams_private.invites%rowtype; target_user uuid;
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
  select i.* into inv from sun_teams_private.invites i join sun_teams_private.teams t on t.id=i.team_id and t.archived_at is null
   where i.token_hash=encode(extensions.digest(token,'sha256'),'hex') and i.revoked_at is null and i.expires_at>now();
  tid:=inv.team_id;
  -- Quien ya es del equipo entra sin gastar la invitación, que sigue sirviendo para otra persona.
  select id into mid from sun_teams_private.members where team_id=tid and user_id=u;
  if mid is null then
   if inv.id is null or inv.accepted_at is not null then raise exception 'INVALID_INVITE' using errcode='22023'; end if;
   update sun_teams_private.invites set accepted_by=u,accepted_at=now() where id=inv.id;
   insert into sun_teams_private.members(team_id,user_id,role) values(tid,u,'member') returning id into mid;
  end if;
  outj:=jsonb_build_object('teamId',tid,'memberId',mid);
 elsif p_action='transfer_admin' then
  if not admin then raise exception 'FORBIDDEN' using errcode='42501'; end if;
  target:=(p_payload->>'memberId')::uuid;
  if target=mid or not exists(select 1 from sun_teams_private.members where id=target and team_id=tid and user_id is not null) then raise exception 'INVALID_INPUT' using errcode='22023'; end if;
  update sun_teams_private.members set role='admin' where id=target and team_id=tid;
  update sun_teams_private.members set role='member' where id=mid;
  -- Quien recibe el equipo con un plan vigente necesita lugares para todas sus personas.
  select user_id into target_user from sun_teams_private.members where id=target;
  if sun_teams_private.seats_used(target_user)>(select p.seats from sun_teams_private.plans p where p.user_id=target_user and p.active_until>now()) then raise exception 'SEATS_FULL' using errcode='P0001'; end if;
  outj:=jsonb_build_object('teamId',tid,'memberId',target);
 elsif p_action='assign_shift' then
  if not admin then raise exception 'FORBIDDEN' using errcode='42501'; end if;
  target:=(p_payload->>'memberId')::uuid; start_at:=(p_payload->>'startsAt')::timestamptz; end_at:=(p_payload->>'endsAt')::timestamptz; amt:=(p_payload->>'amount')::bigint;
  if target is null or start_at is null or end_at is null or end_at<=start_at or amt is null or amt<0 or not exists(select 1 from sun_teams_private.members where team_id=tid and id=target and user_id is not null) then raise exception 'INVALID_INPUT' using errcode='22023'; end if;
  -- El app arma guardias de hasta 24 h; sin tope, una de años bloquea a la persona en todos sus equipos.
  if end_at>start_at+interval '48 hours' or start_at not between now()-interval '5 years' and now()+interval '5 years' or amt>1000000000000 then raise exception 'INVALID_INPUT' using errcode='22023'; end if;
  if exists(select 1 from sun_teams_private.closings where team_id=tid and month=date_trunc('month',start_at at time zone 'America/Asuncion')::date) then raise exception 'MONTH_CLOSED' using errcode='P0001'; end if;
  if exists(select 1 from sun_teams_private.shifts s join sun_teams_private.members sm on sm.id=s.member_id join sun_teams_private.members tm on tm.id=target where sm.user_id=tm.user_id and s.starts_at<end_at and start_at<s.ends_at) then raise exception 'SHIFT_CONFLICT' using errcode='P0001'; end if;
  insert into sun_teams_private.shifts(team_id,member_id,role,starts_at,ends_at,amount) values(tid,target,trim(p_payload->>'role'),start_at,end_at,amt) returning id into iid;
  outj:=jsonb_build_object('shiftId',iid);
 elsif p_action='request_swap' then
  select * into sh from sun_teams_private.shifts where id=(p_payload->>'shiftId')::uuid and team_id=tid;
  target:=(p_payload->>'targetMemberId')::uuid;
  if sh.id is null or sh.member_id<>mid or target is null or target=mid or not exists(select 1 from sun_teams_private.members where team_id=tid and id=target and user_id is not null) then raise exception 'FORBIDDEN' using errcode='42501'; end if;
  if exists(select 1 from sun_teams_private.closings where team_id=tid and month=date_trunc('month',sh.starts_at at time zone 'America/Asuncion')::date) then raise exception 'MONTH_CLOSED' using errcode='P0001'; end if;
  if exists(select 1 from sun_teams_private.swaps where shift_id=sh.id and status='pending') then raise exception 'INVALID_STATE' using errcode='P0001'; end if;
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
  if exists(select 1 from sun_teams_private.closings where team_id=tid and month=month_start) then raise exception 'MONTH_CLOSED' using errcode='P0001'; end if;
  if exists(select 1 from sun_teams_private.swaps s join sun_teams_private.shifts x on x.id=s.shift_id where s.team_id=tid and s.status='pending' and date_trunc('month',x.starts_at at time zone 'America/Asuncion')::date=month_start) then raise exception 'PENDING_SWAPS' using errcode='P0001'; end if;
  insert into sun_teams_private.closings(team_id,month) values(tid,month_start) returning id into cid;
  insert into sun_teams_private.payment_orders(team_id,closing_id,member_id,amount) select tid,cid,member_id,sum(amount)::bigint from sun_teams_private.shifts where team_id=tid and date_trunc('month',starts_at at time zone 'America/Asuncion')::date=month_start group by member_id;
  outj:=jsonb_build_object('closingId',cid,'month',p_payload->>'month');
 else raise exception 'UNKNOWN_ACTION' using errcode='22023'; end if;
 -- Las respuestas guardadas solo sirven para reintentos cercanos.
 delete from sun_teams_private.requests where user_id=u and created_at<now()-interval '30 days';
 insert into sun_teams_private.requests(user_id,request_id,action,payload_hash,result) values(u,rid,p_action,encode(extensions.digest(p_payload::text,'sha256'),'hex'),outj);
 return outj;
end $$;

create or replace function public.sun_team_manage(p_action text,p_payload jsonb) returns jsonb
language plpgsql security definer set search_path=pg_catalog,sun_teams_private as $$
declare u uuid:=auth.uid(); rid uuid; tid uuid; mid uuid; admin boolean; outj jsonb; prior sun_teams_private.requests%rowtype; target uuid; target_admin boolean; sh sun_teams_private.shifts%rowtype; sw sun_teams_private.swaps%rowtype;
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
 elsif p_action='cancel_swap' then
  -- Un pedido sin respuesta no puede trabar el cierre del mes: lo retira quien lo pidió o el admin.
  select * into sw from sun_teams_private.swaps where id=(p_payload->>'swapId')::uuid and team_id=tid;
  if sw.id is null then raise exception 'NOT_FOUND' using errcode='P0002'; end if;
  if not admin and sw.from_member_id<>mid then raise exception 'FORBIDDEN' using errcode='42501'; end if;
  if sw.status<>'pending' then raise exception 'INVALID_STATE' using errcode='P0001'; end if;
  update sun_teams_private.swaps set status='cancelled',resolved_at=now() where id=sw.id;
  outj:=jsonb_build_object('swapId',sw.id,'status','cancelled');
 else raise exception 'UNKNOWN_ACTION' using errcode='22023'; end if;
 -- Las respuestas guardadas solo sirven para reintentos cercanos.
 delete from sun_teams_private.requests where user_id=u and created_at<now()-interval '30 days';
 insert into sun_teams_private.requests(user_id,request_id,action,payload_hash,result) values(u,rid,p_action,encode(extensions.digest(p_payload::text,'sha256'),'hex'),outj);
 return outj;
end $$;
