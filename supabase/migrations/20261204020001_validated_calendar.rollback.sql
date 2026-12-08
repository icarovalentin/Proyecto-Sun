-- Sun · Rollback: Drop validated_calendars table (V5 contract)
-- Reverts: 20261204020001_validated_calendar.sql

-- Drop policies (must drop before table)
drop policy if exists "own validated_calendars: update" on public.validated_calendars;
drop policy if exists "own validated_calendars: insert" on public.validated_calendars;
drop policy if exists "own validated_calendars: read" on public.validated_calendars;

-- Drop trigger
drop trigger if exists validated_calendars_lww on public.validated_calendars;
drop trigger if exists validated_calendars_server_ts on public.validated_calendars;

-- Drop indexes
drop index if exists public.validated_calendars_sync;
drop index if exists public.validated_calendars_lookup;

-- Drop table (cascades to policies, triggers, indexes)
drop table if exists public.validated_calendars;

-- Note: This removes all validated calendar data
-- If data recovery needed, restore from backup