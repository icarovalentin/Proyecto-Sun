-- Deshace 20261227100000_plan_order_mail.sql. Los pedidos quedan; solo se pierde cuándo se avisaron.
drop function if exists public.sun_plan_order_mail_claim();
drop function if exists public.sun_plan_order_mail_release(uuid);
alter table sun_teams_private.plan_orders drop column if exists mailed_at;
