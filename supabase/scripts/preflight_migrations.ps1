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
#   .\preflight_migrations.ps1                        # offline (snapshot + live-map), default
#   .\preflight_migrations.ps1 -SupabaseRef REF -Live # live, requires SUPABASE_ACCESS_TOKEN
#   .\preflight_migrations.ps1 -AppliedJson path\to\snapshot.json   # offline with custom snapshot
param(
  [string]$Repo = "",
  [string]$MigrationsDir = "",
  [string]$AppliedJson = "",
  [string]$LiveMapJson = "",
  [string]$SupabaseRef = "",
  [string]$SupabaseApiBase = "https://api.supabase.com/v1",
  [string[]]$Baseline = @("init", "grants"),
  [string]$ReportPath = "",
  [switch]$Live
)
$ErrorActionPreference = "Stop"

# init/grants were applied before migration tracking started (core tables exist in prod),
# so they are legitimately absent from the tracked list. They are treated as satisfied.
if ([string]::IsNullOrEmpty($Repo)) { $Repo = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path }
if ([string]::IsNullOrEmpty($MigrationsDir)) { $MigrationsDir = Join-Path $Repo "supabase\migrations" }
if ([string]::IsNullOrEmpty($AppliedJson)) { $AppliedJson = Join-Path $Repo "supabase\applied_migrations.json" }
if ([string]::IsNullOrEmpty($LiveMapJson)) { $LiveMapJson = Join-Path $Repo "supabase\migrations\live-map.json" }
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

function getSuffix([string]$fullName) {
  return $fullName -replace '^\d+_', ''
}

# 1) Committed forward migrations (exclude rollback files).
$repoMigrations = @()
Get-ChildItem $MigrationsDir -Filter *.sql | Where-Object { $_.Name -notmatch '\.rollback\.sql$' } | ForEach-Object {
  $repoMigrations += $_.BaseName  # full version_name, e.g. "20261208000000_validated_calendar"
}
$repoMigrations = $repoMigrations | Sort-Object -Unique

# Check for duplicate version_name in repo
$repoCount = @{}
foreach ($rm in $repoMigrations) {
  $repoCount[$rm] = ($repoCount[$rm] ?? 0) + 1
}
$dupRepo = $repoCount.GetEnumerator() | Where-Object { $_.Value -gt 1 }
if ($dupRepo) {
  Fail "diretório de migrations contém arquivos duplicados (mesmo version_name): $($dupRepo | ForEach-Object { $_.Key })" @()
}

# 2) Live-map (offline or live mode) - maps repo file (version_name) -> live record (version_name)
$liveMap = @{}
$allowMissingLive = @()

if (Test-Path $LiveMapJson) {
  $lm = Get-Content $LiveMapJson -Raw | ConvertFrom-Json
  if ($lm.matches) {
    foreach ($kv in $lm.matches.PSObject.Properties) {
      $liveMap[$kv.Name] = $kv.Value
    }
  }
  if ($lm.allowMissingLive) {
    $allowMissingLive = @($lm.allowMissingLive)
  }
}

# 3) Applied migrations: live via Management API if -Live + ref+token, else committed snapshot + live-map.
$appliedFullNames = @()  # array of live version_name strings
$source = ""
$token = $env:SUPABASE_ACCESS_TOKEN

if ($Live) {
  if ([string]::IsNullOrEmpty($SupabaseRef)) {
    Fail "-Live requer -SupabaseRef <20-char project ref>" @()
  }
  if ([string]::IsNullOrEmpty($token)) {
    Fail "-Live exige SUPABASE_ACCESS_TOKEN no ambiente; state.json não será usado como fallback" @()
  }
  $source = "live (Supabase Management API, project $SupabaseRef)"
  try {
    $resp = Invoke-RestMethod -Uri "$SupabaseApiBase/projects/$SupabaseRef/database/migrations" -Headers @{ Authorization = "Bearer $token" } -Method Get
    $appliedFullNames = @($resp | ForEach-Object {
      if ($_.version -and $_.name) { "$($_.version)_$($_.name)" }
    } | Where-Object { $_ })

    # Check for duplicates in live response (one-to-one requirement) BEFORE unique
    $appliedCount = @{}
    foreach ($an in $appliedFullNames) {
      $appliedCount[$an] = ($appliedCount[$an] ?? 0) + 1
    }
    $dupApplied = $appliedCount.GetEnumerator() | Where-Object { $_.Value -gt 1 }
    if ($dupApplied) {
      Fail "Management API response contains duplicate records (um-para-um violado): $($dupApplied | ForEach-Object { $_.Key })" @()
    }

    $appliedFullNames = $appliedFullNames | Sort-Object -Unique
  } catch {
    Fail "could not read applied migrations from the Management API: $($_.Exception.Message)" @("- source: $source")
  }
} elseif (Test-Path $AppliedJson) {
  $source = "snapshot ($AppliedJson) + live-map ($LiveMapJson)"
  $data = Get-Content $AppliedJson -Raw | ConvertFrom-Json
  $appliedFullNames = @($data | ForEach-Object {
    $n = if ($_.PSObject.Properties.Name -contains 'name') { $_.name } else { $_ }
    $v = if ($_.PSObject.Properties.Name -contains 'version') { $_.version } else { $n -replace '^(\d+)_(.+)$', '$1' }
    "${v}_${n}"
  } | Where-Object { $_ })

  # Check for duplicates in applied snapshot (one-to-one requirement) BEFORE unique
  $appliedCount = @{}
  foreach ($an in $appliedFullNames) {
    $appliedCount[$an] = ($appliedCount[$an] ?? 0) + 1
  }
  $dupApplied = $appliedCount.GetEnumerator() | Where-Object { $_.Value -gt 1 }
  if ($dupApplied) {
    Fail "applied snapshot contém registros duplicados (um-para-um violado): $($dupApplied | ForEach-Object { $_.Key })" @()
  }

  $appliedFullNames = $appliedFullNames | Sort-Object -Unique
} else {
  Fail "no applied-migrations source: use -Live with -SupabaseRef + SUPABASE_ACCESS_TOKEN, or provide -AppliedJson" @()
}

# 4) One-to-one reconciliation using live-map:
# - Each repo migration must map to exactly ONE applied record (via live-map or direct version_name match).
# - Each applied record can be consumed by at most ONE repo migration.
# - Baseline entries (init, grants) are explicitly allowed to be missing from live.
$consumedApplied = @{}
$pending = @()

function consumeApplied([string]$appliedName, [string]$repoName) {
  if ($consumedApplied[$appliedName]) {
    Fail "reconciliação um-para-um violada: o registro ao vivo '$appliedName' já foi consumido por '$($consumedApplied[$appliedName])' e agora '$repoName' também tenta usá-lo" @()
  }
  $consumedApplied[$appliedName] = $repoName
}

foreach ($rm in $repoMigrations) {
  $matched = $false

  # Try live-map explicit match first
  if ($liveMap[$rm]) {
    $liveName = $liveMap[$rm]
    if ($appliedFullNames -contains $liveName) {
      consumeApplied $liveName $rm
      $matched = $true
    }
    # else: live-map points to a record not in the applied snapshot - will show as pending
  }

  if (-not $matched) {
    # Try direct version_name match
    if ($appliedFullNames -contains $rm) {
      consumeApplied $rm $rm
      $matched = $true
    }
  }

  if (-not $matched -and ($Baseline -contains $rm -or $Baseline -contains (getSuffix $rm))) {
    $matched = $true
  }

  if (-not $matched) {
    $pending += $rm
  }
}

# Drift: applied records not consumed by any repo migration
$drift = @()
foreach ($an in $appliedFullNames) {
  if (-not $consumedApplied[$an]) {
    $drift += $an
  }
}

$lines = @()
$lines += "## Inputs"
$lines += "- repo forward migrations: $($repoMigrations.Count) ($($repoMigrations -join ', '))"
$lines += "- applied source: $source"
$lines += "- applied migrations: $($appliedFullNames.Count) ($($appliedFullNames -join ', '))"
$lines += "- live-map pairs: $($liveMap.Count) ($($liveMap.Keys -join ', '))"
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