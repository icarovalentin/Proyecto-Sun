-- Sun · Add previousDate to holidays for transfer tracking (V5 contract)
-- Enables bilateral confirmation of holiday transfers (tombstone + active with cross-referenced previousDate)

alter table public.holidays
add column if not exists previous_date date;

-- Index for sync cursor queries that filter by previous_date
create index if not exists holidays_previous_date_sync on public.holidays (server_updated_at)
where previous_date is not null;

-- Comment for documentation
comment on column public.holidays.previous_date is 'Cross-referenced date for holiday transfers (V5). Tombstone references new date; new entry references old date. Both must exist for confirmed transfer.';