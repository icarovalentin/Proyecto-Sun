-- Sun - Plan personal: más de una institución con una suscripción de Google Play (EX-47).
-- Solo agrega: no cambia ni borra datos existentes. El límite nace apagado.

-- Dónde se pide el plan. "testers" ya lo ven con el límite apagado, para probar la compra.
create table sun_private.personal_offer (
  id boolean primary key default true check (id),
  limit_android boolean not null default false,
  limit_web boolean not null default false,
  testers text[] not null default '{}'
);
insert into sun_private.personal_offer default values;

-- Lo que Google Play respondió sobre cada compra. Solo escribe la función play-billing.
create table sun_private.play_subscriptions (
  token text primary key check (length(token) between 10 and 2000),
  user_id uuid not null references auth.users (id) on delete cascade,
  product_id text not null,
  state text not null,
  expires_at timestamptz,
  auto_renewing boolean not null default false,
  test boolean not null default false,
  acknowledged boolean not null default false,
  -- Otra compra ocupó su lugar (linkedPurchaseToken).
  replaced boolean not null default false,
  created_at timestamptz not null default now(),
  checked_at timestamptz not null default now()
);
create index play_subscriptions_user on sun_private.play_subscriptions (user_id);

alter table sun_private.personal_offer enable row level security;
alter table sun_private.play_subscriptions enable row level security;
revoke all on sun_private.personal_offer, sun_private.play_subscriptions from public, anon, authenticated;

-- Compras que hay que volver a preguntar: una vez por día, o apenas vence el mes ya pagado. Así se
-- ven la renovación, la cancelación y el reembolso. Una vencida (EXPIRED) no vuelve.
create function sun_private.play_subscription_is_due(s sun_private.play_subscriptions)
returns boolean language sql stable set search_path = '' as $$
  select not s.replaced and s.state <> 'EXPIRED' and (
    not s.acknowledged
    or s.checked_at < now() - interval '1 day'
    or (s.expires_at <= now() and s.checked_at < now() - interval '5 minutes'));
$$;

-- El plan de la cuenta que pregunta. No depende de lo que diga el teléfono.
create function public.sun_personal_plan()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  u constant uuid := auth.uid();
  o sun_private.personal_offer%rowtype;
  s sun_private.play_subscriptions%rowtype;
  tester boolean;
begin
  if u is null then raise exception 'UNAUTHENTICATED' using errcode = '28000'; end if;
  select * into o from sun_private.personal_offer;
  select exists (select 1 from auth.users a where a.id = u and lower(a.email) = any (o.testers)) into tester;
  select * into s from sun_private.play_subscriptions p
    where p.user_id = u and not p.replaced
    order by (p.state in ('ACTIVE', 'IN_GRACE_PERIOD', 'CANCELED') and p.expires_at > now()) desc nulls last,
      p.expires_at desc nulls last, p.created_at desc limit 1;
  return jsonb_build_object(
    'userId', u,
    'limitAndroid', coalesce(o.limit_android, false) or tester,
    'limitWeb', coalesce(o.limit_web, false) or tester,
    'active', coalesce(s.state in ('ACTIVE', 'IN_GRACE_PERIOD', 'CANCELED') and s.expires_at > now(), false),
    'state', s.state,
    'expiresAt', s.expires_at,
    'autoRenewing', coalesce(s.auto_renewing, false),
    'check', exists (select 1 from sun_private.play_subscriptions p
                     where p.user_id = u and sun_private.play_subscription_is_due(p)));
end $$;

create function public.sun_play_subscription_due(p_user uuid)
returns setof text language sql stable security definer set search_path = '' as $$
  select p.token from sun_private.play_subscriptions p
  where p.user_id = p_user and sun_private.play_subscription_is_due(p)
  order by p.created_at desc limit 5;
$$;

-- Guarda la respuesta de Google. Una compra pertenece a una sola cuenta de Sun; p_verified dice que
-- Google confirmó que la compra se hizo desde esta cuenta.
create function public.sun_play_subscription_save(
  p_user uuid, p_token text, p_product text, p_state text, p_expires timestamptz,
  p_auto boolean, p_test boolean, p_acknowledged boolean, p_linked text, p_verified boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from sun_private.play_subscriptions p where p.token = p_token and p.user_id <> p_user)
     or (not p_verified and exists (select 1 from sun_private.play_subscriptions p
                                    where p.token = p_linked and p.user_id <> p_user)) then
    raise exception 'OTHER_ACCOUNT' using errcode = '42501';
  end if;
  insert into sun_private.play_subscriptions as p
    (token, user_id, product_id, state, expires_at, auto_renewing, test, acknowledged)
  values (p_token, p_user, p_product, p_state, p_expires, p_auto, p_test, p_acknowledged)
  on conflict (token) do update set
    state = excluded.state, expires_at = excluded.expires_at, auto_renewing = excluded.auto_renewing,
    test = excluded.test, acknowledged = excluded.acknowledged, checked_at = now()
  where p.user_id = excluded.user_id;
  if not found then raise exception 'OTHER_ACCOUNT' using errcode = '42501'; end if;
  update sun_private.play_subscriptions set replaced = true where token = p_linked and token <> p_token;
end $$;

revoke all on function sun_private.play_subscription_is_due(sun_private.play_subscriptions) from public, anon, authenticated;
revoke all on function public.sun_personal_plan() from public, anon;
revoke all on function public.sun_play_subscription_due(uuid) from public, anon, authenticated;
revoke all on function public.sun_play_subscription_save(uuid, text, text, text, timestamptz, boolean, boolean, boolean, text, boolean) from public, anon, authenticated;
grant execute on function public.sun_personal_plan() to authenticated;
grant execute on function public.sun_play_subscription_due(uuid) to service_role;
grant execute on function public.sun_play_subscription_save(uuid, text, text, text, timestamptz, boolean, boolean, boolean, text, boolean) to service_role;
