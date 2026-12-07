-- Sun · Rollback: Remove previousDate from holidays (V5 contract)
-- Reverts: 20261204020000_holiday_previous_date.sql

-- Drop index
drop index if exists public.holidays_previous_date_sync;

-- Remove column
alter table public.holidays
drop column if exists previous_date;

-- Note: No data loss for existing rows as column is dropped
-- If data recovery needed, restore from backup