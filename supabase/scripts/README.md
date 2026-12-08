# Migration deploy gate

Prevents the 2026-12-08 incident: V5 code was published to production while its migrations
(`validated_calendar`, `holiday_previous_date`) were never applied to the Supabase project,
so every sync hit a missing table (HTTP 404 `PGRST205`).

## What it does

`preflight_migrations.ps1` compares the forward migration files committed in
`supabase/migrations/` against the migrations actually applied in the Supabase project.

- **Pending** (committed here but not applied in prod) => **exit 1, blocks the release** and writes a report.
- **Drift** (applied in prod but not on this branch) => **warning only** (prod is ahead; e.g. a migration still on an open PR).
- It **never applies anything**. Applying a migration is a separate, explicitly authorized human step.

## How to run

Live (recommended, needs a Supabase personal access token in `SUPABASE_ACCESS_TOKEN`):

```powershell
.\supabase\scripts\preflight_migrations.ps1 -SupabaseRef jmwykvyumdgeebaefmkx
```

Offline (committed snapshot, used when no token is available):

```powershell
.\supabase\scripts\preflight_migrations.ps1
```

The snapshot `supabase/applied_migrations.json` is a point-in-time copy of the project's
applied migrations. Refresh it before a release so the offline check is not stale. To refresh
from the Supabase Console/MCP, list the project's applied migrations and rewrite the file as
`[{ "version": ..., "name": ... }, ...]`.

## Baseline

`init` and `grants` are applied out-of-band (the core tables exist in prod) but predate
migration tracking, so they are absent from the applied list. They are in the default
`-Baseline` and treated as satisfied. Add to `-Baseline` only if a migration is verified
applied but untracked.

## Report

Each run writes `supabase/scripts/migration_gate_report.md`.
