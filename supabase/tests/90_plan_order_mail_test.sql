-- Aviso por correo de cada pedido del plan (20261227100000_plan_order_mail.sql). Cualquier fallo frena psql.
\set ON_ERROR_STOP on

insert into auth.users (id, email) values ('a9000000-0000-4000-8000-000000000001', 'y1@sun.test');
update sun_teams_private.plan_offer set transfer_info = 'Banco de prueba';
update sun_teams_private.plan_orders set mailed_at = now();

do $$
declare o jsonb; c jsonb; f text; n int := 0;
begin
  perform set_config('request.jwt.claim.sub', 'a9000000-0000-4000-8000-000000000001', true);
  o := public.sun_team_plan_order(5, 'transfer');
  c := public.sun_plan_order_mail_claim();
  assert jsonb_array_length(c) = 1, 'one new order';
  assert c->0->>'code' = o->>'code' and (c->0->>'amount')::int = 1100000 and c->0->>'email' = 'y1@sun.test', 'with what the owner needs';
  assert public.sun_plan_order_mail_claim() = '[]', 'not twice';
  perform public.sun_team_plan_order(5, 'transfer');
  assert public.sun_plan_order_mail_claim() = '[]', 'the same order is no news';

  perform public.sun_plan_order_mail_release((c->0->>'id')::uuid);
  assert jsonb_array_length(public.sun_plan_order_mail_claim()) = 1, 'what failed goes again';

  for i in 6..15 loop
    perform public.sun_team_plan_order(i, 'transfer');
    n := n + jsonb_array_length(public.sun_plan_order_mail_claim());
  end loop;
  assert n = 4, 'five mails a day per account at most';

  foreach f in array array['public.sun_plan_order_mail_claim()', 'public.sun_plan_order_mail_release(uuid)'] loop
    assert not has_function_privilege('anon', f, 'execute') and not has_function_privilege('authenticated', f, 'execute'), f || ' is only for the server';
    assert has_function_privilege('service_role', f, 'execute'), f || ' runs from team-mail';
  end loop;
end $$;
select 'Plan order mail tests passed';
