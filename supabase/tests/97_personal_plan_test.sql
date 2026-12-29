-- Plan personal con Google Play (20261229100000_personal_plan.sql). Cualquier fallo frena psql.
\set ON_ERROR_STOP on

insert into auth.users (id, email) values
  ('a9700000-0000-4000-8000-000000000001', 'plan1@sun.test'),
  ('a9700000-0000-4000-8000-000000000002', 'plan2@sun.test');

do $$
declare
  a constant uuid := 'a9700000-0000-4000-8000-000000000001';
  b constant uuid := 'a9700000-0000-4000-8000-000000000002';
  p jsonb; f text; refused boolean;
begin
  perform set_config('request.jwt.claim.sub', a::text, true);
  p := public.sun_personal_plan();
  assert not (p->>'limitAndroid')::boolean and not (p->>'limitWeb')::boolean, 'the limit starts off';
  assert not (p->>'active')::boolean and not (p->>'check')::boolean and p->>'userId' = a::text, 'no plan yet';

  update sun_private.personal_offer set testers = array['plan1@sun.test'];
  assert (public.sun_personal_plan()->>'limitAndroid')::boolean, 'a tester sees it first';
  perform set_config('request.jwt.claim.sub', b::text, true);
  assert not (public.sun_personal_plan()->>'limitAndroid')::boolean, 'and nobody else';
  perform set_config('request.jwt.claim.sub', a::text, true);

  perform public.sun_play_subscription_save(a, 'token-aaaaaaaa', 'sun_personal', 'PENDING', null, false, false, false, null, true);
  assert not (public.sun_personal_plan()->>'active')::boolean, 'a payment still pending gives nothing';
  perform public.sun_play_subscription_save(a, 'token-aaaaaaaa', 'sun_personal', 'ACTIVE', now() + interval '30 days', true, false, false, null, true);
  p := public.sun_personal_plan();
  assert (p->>'active')::boolean and (p->>'autoRenewing')::boolean, 'active';
  assert (p->>'check')::boolean, 'not confirmed to Google yet: ask again';
  perform public.sun_play_subscription_save(a, 'token-aaaaaaaa', 'sun_personal', 'ACTIVE', now() + interval '30 days', true, false, true, null, true);
  assert not (public.sun_personal_plan()->>'check')::boolean, 'confirmed';

  update sun_private.play_subscriptions set checked_at = now() - interval '25 hours' where token = 'token-aaaaaaaa';
  assert (public.sun_personal_plan()->>'check')::boolean, 'asked again once a day';
  assert (select count(*) from public.sun_play_subscription_due(a)) = 1 and (select count(*) from public.sun_play_subscription_due(b)) = 0, 'only its own';

  perform public.sun_play_subscription_save(a, 'token-aaaaaaaa', 'sun_personal', 'CANCELED', now() + interval '3 days', false, false, true, null, true);
  assert (public.sun_personal_plan()->>'active')::boolean, 'cancelled lasts until the paid month ends';
  perform public.sun_play_subscription_save(a, 'token-aaaaaaaa', 'sun_personal', 'ON_HOLD', now() - interval '1 day', true, false, true, null, true);
  assert not (public.sun_personal_plan()->>'active')::boolean, 'a payment that failed';
  perform public.sun_play_subscription_save(a, 'token-aaaaaaaa', 'sun_personal', 'EXPIRED', now() + interval '1 day', false, false, true, null, true);
  p := public.sun_personal_plan();
  assert not (p->>'active')::boolean and not (p->>'check')::boolean, 'refunded or expired';

  refused := false;
  begin
    perform public.sun_play_subscription_save(b, 'token-aaaaaaaa', 'sun_personal', 'ACTIVE', now() + interval '30 days', true, false, true, null, true);
  exception when insufficient_privilege then refused := true; end;
  assert refused, 'a purchase belongs to one account';
  refused := false;
  begin
    perform public.sun_play_subscription_save(b, 'token-bbbbbbbb', 'sun_personal', 'ACTIVE', now() + interval '30 days', true, false, true, 'token-aaaaaaaa', false);
  exception when insufficient_privilege then refused := true; end;
  assert refused, 'nor what follows from it';
  perform public.sun_play_subscription_save(a, 'token-cccccccc', 'sun_personal', 'ACTIVE', now() + interval '30 days', true, false, true, 'token-aaaaaaaa', false);
  assert (public.sun_personal_plan()->>'active')::boolean, 'subscribed again';
  assert (select replaced from sun_private.play_subscriptions where token = 'token-aaaaaaaa'), 'the old one is replaced';

  perform public.sun_play_subscription_save(a, 'token-dddddddd', 'sun_personal', 'EXPIRED', now() + interval '60 days', false, false, true, null, true);
  assert (public.sun_personal_plan()->>'active')::boolean, 'a refunded one does not hide the one that is paid';

  delete from auth.users where id = a;
  assert not exists (select 1 from sun_private.play_subscriptions where user_id = a), 'gone with the account';

  assert not has_table_privilege('authenticated', 'sun_private.play_subscriptions', 'select'), 'tokens stay on the server';
  assert has_function_privilege('authenticated', 'public.sun_personal_plan()', 'execute') and not has_function_privilege('anon', 'public.sun_personal_plan()', 'execute'), 'signed in only';
  foreach f in array array['public.sun_play_subscription_due(uuid)', 'public.sun_play_subscription_save(uuid,text,text,text,timestamptz,boolean,boolean,boolean,text,boolean)'] loop
    assert not has_function_privilege('anon', f, 'execute') and not has_function_privilege('authenticated', f, 'execute') and has_function_privilege('service_role', f, 'execute'), f || ' is only for the server';
  end loop;
end $$;
delete from auth.users where id = 'a9700000-0000-4000-8000-000000000002';
update sun_private.personal_offer set testers = '{}';
select 'Personal plan tests passed';
