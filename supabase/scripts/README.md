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

**Live (recommended)** — reads directly from the Supabase Management API, requires a Supabase personal access token in `SUPABASE_ACCESS_TOKEN`:

```powershell
.\supabase\scripts\preflight_migrations.ps1 -SupabaseRef jmwykvyumdgeebaefmkx -Live
```

**Offline** (committed snapshot, used when no token is available):

```powershell
.\supabase\scripts\preflight_migrations.ps1
```

The snapshot `supabase/applied_migrations.json` is a point-in-time copy of the project's
applied migrations. Refresh it before a release so the offline check is not stale. To refresh
from the Supabase Console/MCP, list the project's applied migrations and rewrite the file as
`[{ "version": ..., "name": ... }, ...]`.

## Parameters

| Parameter      | Required  | Description                                                                  |
| -------------- | --------- | ---------------------------------------------------------------------------- |
| `-SupabaseRef` | Live only | 20-char project ref (e.g. `jmwykvyumdgeebaefmkx`)                            |
| `-Live`        | No        | Use live API; without token fails closed, never falls back to snapshot       |
| `-AppliedJson` | No        | Custom snapshot path (default: `supabase/applied_migrations.json`)           |
| `-LiveMapJson` | No        | Custom live-map path (default: `supabase/migrations/live-map.json`)          |
| `-Baseline`    | No        | Migrations treated as satisfied without tracking (default: `init`, `grants`) |
| `-ReportPath`  | No        | Output report path (default: `supabase/scripts/migration_gate_report.md`)    |

## Baseline

`init` and `grants` are applied out-of-band (the core tables exist in prod) but predate
migration tracking, so they are absent from the applied list. They are in the default
`-Baseline` and treated as satisfied. Add to `-Baseline` only if a migration is verified
applied but untracked.

## Live-map (offline mode)

`supabase/migrations/live-map.json` maps repo `version_name` to live `version_name` when
timestamps differ (rebase, squash, timestamp changes). Format:

```json
{
  "matches": { "repo_version_name": "live_version_name", ... },
  "allowMissingLive": ["init", "grants"]
}
```

## One-to-one reconciliation

- Each repo migration maps to exactly ONE applied record (via live-map or direct match).
- Each applied record is consumed by at most ONE repo migration.
- Duplicate detection happens BEFORE deduplication (both repo and applied sides).

## Report

Each run writes `supabase/scripts/migration_gate_report.md`.
