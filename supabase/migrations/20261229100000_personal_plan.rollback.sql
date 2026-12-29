drop function public.sun_personal_plan();
drop function public.sun_play_subscription_due(uuid);
drop function public.sun_play_subscription_save(uuid, text, text, text, timestamptz, boolean, boolean, boolean, text, boolean);
drop function sun_private.play_subscription_is_due(sun_private.play_subscriptions);
drop table sun_private.play_subscriptions;
drop table sun_private.personal_offer;
