# Preflight: block a production release when the schema it depends on is not applied.
#
# Why this exists: on 2026-12-08 the Feriados V5 code shipped to production while its
# migrations (validated_calendar, holiday_previous_date) had NOT been applied to the
# Supabase project. Every sync then hit a missing table (404 PGRST205). This gate compares
# the migration files committed in this repo against the migrations actually applied in the
# Supabase project and FAILS the build if any committed migration is still pending in prod.
#
# It never applies anything. Pending migration => exit 1 (block) + report. Applying is a
# separate, explicitly authorized step done by a human.
#
# Usage:
#   .\preflight_migrations.ps1
#   .\preflight_migrations.ps1 -SupabaseRef jmwykvyumdgeebaefmkx   # live, needs SUPABASE_ACCESS_TOKEN
#   .\preflight_migrations.ps1 -AppliedJson path\to\snapshot.json   # offline snapshot
param(
  [string]$Repo = "",
  [string]$MigrationsDir = "",
  [string]$AppliedJson = "",
  [string]$SupabaseRef = "",
  [string]$SupabaseApiBase = "https://api.supabase.com/v1",
  [string[]]$Baseline = @("init", "grants"),
  [string]$ReportPath = ""
)
$ErrorActionPreference = "Stop"

# init/grants were applied before migration tracking started (core tables exist in prod),
# so they are legitimately absent from the tracked list. They are treated as satisfied.
if ([string]::IsNullOrEmpty($Repo)) { $Repo = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path }
if ([string]::IsNullOrEmpty($MigrationsDir)) { $MigrationsDir = Join-Path $Repo "supabase\migrations" }
if ([string]::IsNullOrEmpty($AppliedJson)) { $AppliedJson = Join-Path $Repo "supabase\applied_migrations.json" }
if ([string]::IsNullOrEmpty($ReportPath)) { $ReportPath = Join-Path $PSScriptRoot "migration_gate_report.md" }

function Write-Report([string]$status, [string[]]$lines) {
  $body = @("# Migration deploy gate (repo vs Supabase)", "", "Status: $status", "When: $(Get-Date -Format o)", "") + $lines
  Set-Content -Path $ReportPath -Value ($body -join "`n") -Encoding UTF8
}
function Fail([string]$msg, [string[]]$lines) {
  Write-Report "MIGRATION_PENDING - DO NOT DEPLOY" ($lines + @("", "Reason: $msg"))
  Write-Output "MIGRATION_GATE_FAIL: $msg"
  exit 1
}

if (-not (Test-Path $MigrationsDir)) { Fail "migrations dir not found: $MigrationsDir" @() }

# 1) Committed forward migrations (exclude rollback files). Name = file minus leading timestamp.
$repoNames = @()
Get-ChildItem $MigrationsDir -Filter *.sql | Where-Object { $_.Name -notmatch '\.rollback\.sql$' } | ForEach-Object {
  $n = ($_.BaseName -replace '^\d+_', '')
  $repoNames += $n
}
$repoNames = $repoNames | Sort-Object -Unique

# 2) Applied migrations: live via Management API if ref+token, else committed snapshot.
$appliedNames = @()
$source = ""
$token = $env:SUPABASE_ACCESS_TOKEN
if (-not [string]::IsNullOrEmpty($SupabaseRef) -and -not [string]::IsNullOrEmpty($token)) {
  $source = "live (Supabase Management API, project $SupabaseRef)"
  try {
    $resp = Invoke-RestMethod -Uri "$SupabaseApiBase/projects/$SupabaseRef/database/migrations" -Headers @{ Authorization = "Bearer $token" } -Method Get
    $appliedNames = @($resp | ForEach-Object { $_.name } | Where-Object { $_ } | Sort-Object -Unique)
  } catch {
    Fail "could not read applied migrations from the Management API: $($_.Exception.Message)" @("- source: $source")
  }
} elseif (Test-Path $AppliedJson) {
  $source = "snapshot ($AppliedJson)"
  $data = Get-Content $AppliedJson -Raw | ConvertFrom-Json
  $appliedNames = @($data | ForEach-Object { if ($_.PSObject.Properties.Name -contains 'name') { $_.name } else { $_ } } | Where-Object { $_ } | Sort-Object -Unique)
} else {
  Fail "no applied-migrations source: set -SupabaseRef + SUPABASE_ACCESS_TOKEN, or provide $AppliedJson" @()
}

# 3) Diff.
$pending = @($repoNames | Where-Object { ($appliedNames -notcontains $_) -and ($Baseline -notcontains $_) })
$drift   = @($appliedNames | Where-Object { $repoNames -notcontains $_ })

$lines = @()
$lines += "## Inputs"
$lines += "- repo forward migrations: $($repoNames.Count) ($($repoNames -join ', '))"
$lines += "- applied source: $source"
$lines += "- applied migrations: $($appliedNames.Count) ($($appliedNames -join ', '))"
$lines += "- baseline (applied out-of-band, treated as satisfied): $($Baseline -join ', ')"
$lines += ""
$lines += "## Pending (committed but NOT applied in prod) => BLOCKS deploy"
if ($pending.Count -eq 0) { $lines += "- (none)" } else { foreach ($p in $pending) { $lines += "- $p" } }
$lines += ""
$lines += "## Drift (applied in prod but NOT on this branch) => WARNING only"
if ($drift.Count -eq 0) { $lines += "- (none)" } else { foreach ($d in $drift) { $lines += "- $d" } }

if ($pending.Count -gt 0) {
  Fail "$($pending.Count) committed migration(s) not applied in prod: $($pending -join ', '). A deploy depending on them would hit a missing table/column. Apply them explicitly (authorized human) before releasing." $lines
}

Write-Report "MIGRATION_GATE_OK" $lines
Write-Output "MIGRATION_GATE_OK report=$ReportPath drift=$($drift.Count)"
exit 0
