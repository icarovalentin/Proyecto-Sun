-- Vuelve al Equipos anterior. BORRA profesiones, días especiales, pedidos y avisos.
-- Después hay que volver a crear public.sun_team_snapshot como está en 20261225000000_teams_completion_plan.sql.
drop function if exists public.sun_team_admin(text,jsonb);
drop function if exists public.sun_team_mail_claim();
drop function if exists public.sun_team_mail_release(uuid[]);
drop trigger if exists shift_notices on sun_teams_private.shifts;
drop trigger if exists swap_notices on sun_teams_private.swaps;
drop trigger if exists swap_same_role on sun_teams_private.swaps;
drop trigger if exists member_left on sun_teams_private.members;
drop trigger if exists month_closed_applications on sun_teams_private.closings;
drop table if exists sun_teams_private.notices, sun_teams_private.applications, sun_teams_private.day_roles, sun_teams_private.days;
drop function if exists sun_teams_private.shift_notices(), sun_teams_private.swap_notices(), sun_teams_private.swap_same_role(), sun_teams_private.application_notices(), sun_teams_private.member_left(), sun_teams_private.month_closed_applications(), sun_teams_private.shift_data(sun_teams_private.shifts), sun_teams_private.member_name(uuid), sun_teams_private.notify(uuid,text,jsonb), sun_teams_private.is_busy(uuid,timestamptz,timestamptz,uuid), sun_teams_private.month_closed(uuid,date), sun_teams_private.turn_free(uuid,date,text), sun_teams_private.turn_of(timestamptz), sun_teams_private.int_list(jsonb,integer,bigint,boolean);
alter table sun_teams_private.members drop constraint if exists members_role, drop column if exists role_id, drop column if exists email_notices;
alter table sun_teams_private.shifts drop constraint if exists shifts_role, drop constraint if exists shifts_bonus, drop column if exists role_id, drop column if exists bonus;
drop table if exists sun_teams_private.roles;
