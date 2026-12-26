-- Sun - Equipos: una persona de más en un turno completo, solo si la agrega quien administra.
-- `extra` autoriza a pasar el límite; la guardia cuenta igual, así ocupa el lugar si alguien sale.

alter table sun_teams_private.shifts add column extra boolean not null default false;

create or replace function sun_teams_private.shift_limit() returns trigger
language plpgsql security definer set search_path=pg_catalog,sun_teams_private as $$
declare rol uuid:=sun_teams_private.shift_role(new); o record; was boolean;
begin
 if rol is null or new.extra then return new; end if;
 for o in select n.date,n.turn from sun_teams_private.turns_of(new.starts_at,new.ends_at) n loop
  was:=false;
  if tg_op='UPDATE' then
   was:=sun_teams_private.shift_role(old)=rol and exists(select 1 from sun_teams_private.turns_of(old.starts_at,old.ends_at) b where b.date=o.date and b.turn=o.turn);
   continue when was and not old.extra;
  end if;
  -- Una extra que pasa a común ya está contada: alcanza con que nadie sobre.
  if sun_teams_private.turn_free(rol,o.date,o.turn)<(case when was then 0 else 1 end) then raise exception 'TURN_FULL' using errcode='P0001'; end if;
 end loop;
 return new;
end $$;
drop trigger shift_limit on sun_teams_private.shifts;
create trigger shift_limit before insert or update of role,role_id,extra,starts_at,ends_at on sun_teams_private.shifts for each row execute function sun_teams_private.shift_limit();

create or replace function public.sun_team_admin(p_action text,p_payload jsonb) returns jsonb
language plpgsql security definer set search_path=pg_catalog,sun_teams_private as $$
declare u uuid:=auth.uid(); rid uuid; tid uuid; mid uuid; my_role uuid; admin boolean; outj jsonb; prior sun_teams_private.requests%rowtype;
 target uuid; rol uuid; nm text; nd bigint[]; nn bigint[]; rd bigint[]; rn bigint[]; d date; bon bigint; amt bigint; ext boolean; x jsonb; sh sun_teams_private.shifts%rowtype; ap sun_teams_private.applications%rowtype;
 start_at timestamptz; end_at timestamptz; today date:=(now() at time zone 'America/Asuncion')::date;
begin
 if u is null then raise exception 'UNAUTHENTICATED' using errcode='28000'; end if;
 if jsonb_typeof(p_payload) is distinct from 'object' or length(p_payload::text)>8192 then raise exception 'INVALID_INPUT' using errcode='22023'; end if;
 rid:=(p_payload->>'requestId')::uuid; if rid is null then raise exception 'INVALID_INPUT' using errcode='22023'; end if;
 -- El mismo candado de sun_team_action: nada de esto se cruza con asignaciones ni cambios.
 perform pg_advisory_xact_lock(1937075301,20261203);
 select * into prior from sun_teams_private.requests where user_id=u and request_id=rid;
 if found then if prior.action<>p_action or prior.payload_hash<>encode(extensions.digest(p_payload::text,'sha256'),'hex') then raise exception 'IDEMPOTENCY_KEY_REUSED' using errcode='22023'; end if; return prior.result; end if;
 tid:=(p_payload->>'teamId')::uuid;
 select id,role='admin',role_id into mid,admin,my_role from sun_teams_private.members where team_id=tid and user_id=u and exists(select 1 from sun_teams_private.teams where id=tid and archived_at is null);
 if mid is null then raise exception 'NOT_FOUND' using errcode='P0002'; end if;
 if not admin and p_action not in ('apply','cancel_application','read_notices','set_email') then raise exception 'FORBIDDEN' using errcode='42501'; end if;

 if p_action='rename_team' then
  nm:=trim(p_payload->>'name');
  if nm is null or length(nm) not between 1 and 120 then raise exception 'INVALID_INPUT' using errcode='22023'; end if;
  update sun_teams_private.teams set name=nm where id=tid;
  outj:=jsonb_build_object('teamId',tid);

 elsif p_action='save_role' then
  rol:=(p_payload->>'roleId')::uuid; nm:=trim(p_payload->>'name');
  if nm is null or length(nm) not between 1 and 60 then raise exception 'INVALID_INPUT' using errcode='22023'; end if;
  nd:=sun_teams_private.int_list(p_payload->'needDay',7,20,false); nn:=sun_teams_private.int_list(p_payload->'needNight',7,20,false);
  rd:=sun_teams_private.int_list(p_payload->'rateDay',3,1000000000000,true); rn:=sun_teams_private.int_list(p_payload->'rateNight',3,1000000000000,true);
  if exists(select 1 from sun_teams_private.roles where team_id=tid and archived_at is null and lower(trim(name))=lower(nm) and id is distinct from rol) then raise exception 'ROLE_EXISTS' using errcode='P0001'; end if;
  if rol is null then
   if (select count(*) from sun_teams_private.roles where team_id=tid and archived_at is null)>=20 then raise exception 'INVALID_INPUT' using errcode='22023'; end if;
   insert into sun_teams_private.roles(team_id,name,need_day,need_night,rate_day,rate_night) values(tid,nm,nd,nn,rd,rn) returning id into rol;
  else
   update sun_teams_private.roles set name=nm,need_day=nd,need_night=nn,rate_day=rd,rate_night=rn where id=rol and team_id=tid and archived_at is null returning id into rol;
   if rol is null then raise exception 'NOT_FOUND' using errcode='P0002'; end if;
  end if;
  outj:=jsonb_build_object('roleId',rol);

 elsif p_action='remove_role' then
  update sun_teams_private.roles set archived_at=now() where id=(p_payload->>'roleId')::uuid and team_id=tid and archived_at is null returning id into rol;
  if rol is null then raise exception 'NOT_FOUND' using errcode='P0002'; end if;
  update sun_teams_private.members set role_id=null where team_id=tid and role_id=rol;
  delete from sun_teams_private.day_roles where team_id=tid and role_id=rol;
  update sun_teams_private.applications set status='cancelled',resolved_at=now() where team_id=tid and role_id=rol and status='pending';
  outj:=jsonb_build_object('roleId',rol,'removed',true);

 elsif p_action='set_member_role' then
  rol:=(p_payload->>'roleId')::uuid;
  if rol is not null and not exists(select 1 from sun_teams_private.roles where id=rol and team_id=tid and archived_at is null) then raise exception 'INVALID_INPUT' using errcode='22023'; end if;
  update sun_teams_private.members set role_id=rol where id=(p_payload->>'memberId')::uuid and team_id=tid and user_id is not null returning id into target;
  if target is null then raise exception 'NOT_FOUND' using errcode='P0002'; end if;
  outj:=jsonb_build_object('memberId',target);

 elsif p_action in ('save_day','clear_day') then
  d:=(p_payload->>'date')::date;
  if d is null or d not between today-interval '5 years' and today+interval '5 years' then raise exception 'INVALID_INPUT' using errcode='22023'; end if;
  if sun_teams_private.month_closed(tid,d) then raise exception 'MONTH_CLOSED' using errcode='P0001'; end if;
  delete from sun_teams_private.days where team_id=tid and date=d;
  if p_action='save_day' then
   nm:=nullif(trim(p_payload->>'label'),''); bon:=coalesce((p_payload->>'bonus')::bigint,0);
   if length(nm)>80 or bon not between 0 and 1000000000000 or jsonb_typeof(p_payload->'roles') is distinct from 'array' or jsonb_array_length(p_payload->'roles')>20 then raise exception 'INVALID_INPUT' using errcode='22023'; end if;
   insert into sun_teams_private.days(team_id,date,label,bonus) values(tid,d,nm,bon);
   for x in select value from jsonb_array_elements(p_payload->'roles') loop
    rol:=(x->>'roleId')::uuid;
    if not exists(select 1 from sun_teams_private.roles where id=rol and team_id=tid and archived_at is null) then raise exception 'INVALID_INPUT' using errcode='22023'; end if;
    nd:=sun_teams_private.int_list(jsonb_build_array(x->'needDay',x->'needNight'),2,20,true); rd:=sun_teams_private.int_list(jsonb_build_array(x->'amountDay',x->'amountNight'),2,1000000000000,true);
    insert into sun_teams_private.day_roles(team_id,date,role_id,need_day,need_night,amount_day,amount_night) values(tid,d,rol,nd[1],nd[2],rd[1],rd[2]);
   end loop;
   if (p_payload->>'announce')::boolean and d>=today then
    perform sun_teams_private.notify(m.id,'special_day',jsonb_build_object('date',d,'label',nm,'bonus',bon)) from sun_teams_private.members m where m.team_id=tid;
   end if;
  end if;
  outj:=jsonb_build_object('date',d);

 elsif p_action='save_shift' then
  target:=(p_payload->>'memberId')::uuid; rol:=(p_payload->>'roleId')::uuid; nm:=trim(p_payload->>'role'); start_at:=(p_payload->>'startsAt')::timestamptz; end_at:=(p_payload->>'endsAt')::timestamptz; amt:=(p_payload->>'amount')::bigint; bon:=coalesce((p_payload->>'bonus')::bigint,0);
  if target is null or nm is null or length(nm) not between 1 and 120 or start_at is null or end_at is null or end_at<=start_at or end_at>start_at+interval '48 hours' or start_at not between now()-interval '5 years' and now()+interval '5 years'
   or amt is null or amt not between 0 and 1000000000000 or bon<0 or bon>amt or not exists(select 1 from sun_teams_private.members where team_id=tid and id=target and user_id is not null)
   or (rol is not null and not exists(select 1 from sun_teams_private.roles where id=rol and team_id=tid)) then raise exception 'INVALID_INPUT' using errcode='22023'; end if;
  if p_payload->>'shiftId' is not null then
   select * into sh from sun_teams_private.shifts where id=(p_payload->>'shiftId')::uuid and team_id=tid;
   if sh.id is null then raise exception 'NOT_FOUND' using errcode='P0002'; end if;
   if sun_teams_private.month_closed(tid,(sh.starts_at at time zone 'America/Asuncion')::date) then raise exception 'MONTH_CLOSED' using errcode='P0001'; end if;
  end if;
  if sun_teams_private.month_closed(tid,(start_at at time zone 'America/Asuncion')::date) then raise exception 'MONTH_CLOSED' using errcode='P0001'; end if;
  if sun_teams_private.is_busy(target,start_at,end_at,sh.id) then raise exception 'SHIFT_CONFLICT' using errcode='P0001'; end if;
  -- El app anterior no manda `extra`: la guardia queda como estaba.
  ext:=coalesce((p_payload->>'extra')::boolean,sh.extra,false);
  if sh.id is null then
   insert into sun_teams_private.shifts(team_id,member_id,role,role_id,starts_at,ends_at,amount,bonus,extra) values(tid,target,nm,rol,start_at,end_at,amt,bon,ext) returning * into sh;
  else
   -- El cambio que un colega todavía no respondió ya no vale si la guardia cambió de persona u horario.
   if (sh.member_id,sh.starts_at,sh.ends_at) is distinct from (target,start_at,end_at) then update sun_teams_private.swaps set status='cancelled',resolved_at=now() where shift_id=sh.id and status='pending'; end if;
   update sun_teams_private.shifts set member_id=target,role=nm,role_id=rol,starts_at=start_at,ends_at=end_at,amount=amt,bonus=bon,extra=ext where id=sh.id;
  end if;
  outj:=jsonb_build_object('shiftId',sh.id);

 elsif p_action='apply' then
  rol:=(p_payload->>'roleId')::uuid; d:=(p_payload->>'date')::date; nm:=p_payload->>'turn';
  if d is null or d<today or d>today+interval '1 year' or nm is null or nm not in ('day','night') or not exists(select 1 from sun_teams_private.roles where id=rol and team_id=tid and archived_at is null) then raise exception 'INVALID_INPUT' using errcode='22023'; end if;
  if my_role<>rol then raise exception 'ROLE_MISMATCH' using errcode='P0001'; end if;
  if sun_teams_private.month_closed(tid,d) then raise exception 'MONTH_CLOSED' using errcode='P0001'; end if;
  start_at:=(d+case when nm='day' then time '07:00' else time '19:00' end) at time zone 'America/Asuncion'; end_at:=start_at+interval '12 hours';
  if exists(select 1 from sun_teams_private.applications where member_id=mid and date=d and turn=nm and status='pending') then raise exception 'INVALID_STATE' using errcode='P0001'; end if;
  if sun_teams_private.is_busy(mid,start_at,end_at,null) then raise exception 'SHIFT_CONFLICT' using errcode='P0001'; end if;
  if sun_teams_private.turn_free(rol,d,nm)<1 then raise exception 'TURN_FULL' using errcode='P0001'; end if;
  insert into sun_teams_private.applications(team_id,member_id,role_id,date,turn) values(tid,mid,rol,d,nm) returning id into target;
  outj:=jsonb_build_object('applicationId',target,'status','pending');

 elsif p_action in ('cancel_application','resolve_application') then
  select * into ap from sun_teams_private.applications where id=(p_payload->>'applicationId')::uuid and team_id=tid;
  if ap.id is null or (p_action='cancel_application' and ap.member_id<>mid) then raise exception 'NOT_FOUND' using errcode='P0002'; end if;
  if ap.status<>'pending' then raise exception 'INVALID_STATE' using errcode='P0001'; end if;
  if p_action='cancel_application' then nm:='cancelled';
  elsif jsonb_typeof(p_payload->'accept') is distinct from 'boolean' then raise exception 'INVALID_INPUT' using errcode='22023';
  elsif not (p_payload->>'accept')::boolean then nm:='rejected';
  else
   nm:='accepted'; amt:=(p_payload->>'amount')::bigint; bon:=coalesce((p_payload->>'bonus')::bigint,0);
   if amt is null or amt not between 0 and 1000000000000 or bon<0 or bon>amt then raise exception 'INVALID_INPUT' using errcode='22023'; end if;
   if sun_teams_private.month_closed(tid,ap.date) then raise exception 'MONTH_CLOSED' using errcode='P0001'; end if;
   start_at:=(ap.date+case when ap.turn='day' then time '07:00' else time '19:00' end) at time zone 'America/Asuncion'; end_at:=start_at+interval '12 hours';
   if sun_teams_private.is_busy(ap.member_id,start_at,end_at,null) then raise exception 'SHIFT_CONFLICT' using errcode='P0001'; end if;
   if sun_teams_private.turn_free(ap.role_id,ap.date,ap.turn)<1 then raise exception 'TURN_FULL' using errcode='P0001'; end if;
   perform set_config('sun.application','1',true);
   insert into sun_teams_private.shifts(team_id,member_id,role,role_id,starts_at,ends_at,amount,bonus) select tid,ap.member_id,r.name,r.id,start_at,end_at,amt,bon from sun_teams_private.roles r where r.id=ap.role_id returning * into sh;
   perform set_config('sun.application','',true);
  end if;
  update sun_teams_private.applications set status=nm,resolved_at=now(),shift_id=sh.id where id=ap.id;
  outj:=jsonb_build_object('applicationId',ap.id,'status',nm);

 elsif p_action='read_notices' then
  update sun_teams_private.notices set read_at=now() where member_id=mid and read_at is null;
  delete from sun_teams_private.notices where member_id=mid and created_at<now()-interval '90 days';
  outj:=jsonb_build_object('read',true);

 elsif p_action='set_email' then
  if jsonb_typeof(p_payload->'enabled') is distinct from 'boolean' then raise exception 'INVALID_INPUT' using errcode='22023'; end if;
  update sun_teams_private.members set email_notices=(p_payload->>'enabled')::boolean where id=mid;
  outj:=jsonb_build_object('enabled',p_payload->'enabled');
 else raise exception 'UNKNOWN_ACTION' using errcode='22023'; end if;

 delete from sun_teams_private.requests where user_id=u and created_at<now()-interval '30 days';
 insert into sun_teams_private.requests(user_id,request_id,action,payload_hash,result) values(u,rid,p_action,encode(extensions.digest(p_payload::text,'sha256'),'hex'),outj);
 return outj;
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
 'shifts',coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'memberId',s.member_id,'role',s.role,'roleId',s.role_id,'extra',s.extra,'startsAt',s.starts_at,'endsAt',s.ends_at,'amount',case when a or s.member_id=m then s.amount else null end,'bonus',case when a or s.member_id=m then s.bonus else null end) order by s.starts_at,s.id) from sun_teams_private.shifts s where s.team_id=p_team_id),'[]'::jsonb),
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
