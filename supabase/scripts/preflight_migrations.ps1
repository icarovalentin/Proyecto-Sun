# Diagnóstico local do gate de migrations (read-only).
#
# O GATE BLOQUEANTE DE RELEASE é o checker Node:
#   pnpm db:check-migrations   (job "database" do CI)
# Este script é uma segunda leitura do MESMO estado versionado, para operadores
# no Windows. Ele não aplica nada e não é uma fonte de verdade concorrente.
#
# Fonte única (compartilhada com o checker):
#   supabase/migrations/state.json   -> migrations já aplicadas, por version_name completo
#   supabase/migrations/live-map.json -> pares explícitos repo -> nome ao vivo
#
# Runtime suportado: Windows PowerShell 5.1 e PowerShell 7 (sem o operador ??).
#
# Uso:
#   .\preflight_migrations.ps1                        # offline (state.json + live-map.json)
#   .\preflight_migrations.ps1 -SupabaseRef REF       # live; exige SUPABASE_ACCESS_TOKEN
#   .\preflight_migrations.ps1 -Live                  # live; exige SUPABASE_ACCESS_TOKEN
param(
  [string]$Repo = "",
  [string]$MigrationsDir = "",
  [string]$StateJson = "",
  [string]$LiveMapJson = "",
  [string]$SupabaseRef = "",
  [string]$SupabaseApiBase = "https://api.supabase.com/v1",
  [string]$ReportPath = "",
  [switch]$Live
)
$ErrorActionPreference = "Stop"

if ([string]::IsNullOrEmpty($Repo)) { $Repo = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path }
if ([string]::IsNullOrEmpty($MigrationsDir)) { $MigrationsDir = Join-Path $Repo "supabase\migrations" }
if ([string]::IsNullOrEmpty($StateJson)) { $StateJson = Join-Path $MigrationsDir "state.json" }
if ([string]::IsNullOrEmpty($LiveMapJson)) { $LiveMapJson = Join-Path $MigrationsDir "live-map.json" }
if ([string]::IsNullOrEmpty($ReportPath)) { $ReportPath = Join-Path $PSScriptRoot "migration_gate_report.md" }

function Write-Report([string]$status, [string[]]$lines) {
  $body = @("# Migration deploy gate (repo vs estado aplicado)", "", "Status: $status", "When: $(Get-Date -Format o)", "") + $lines
  Set-Content -Path $ReportPath -Value ($body -join "`n") -Encoding UTF8
}
function Fail([string]$msg, [string[]]$lines) {
  Write-Report "MIGRATION_PENDING - DO NOT DEPLOY" ($lines + @("", "Reason: $msg"))
  Write-Output "MIGRATION_GATE_FAIL: $msg"
  exit 1
}
function DuplicatesOf([string[]]$names) {
  $counts = @{}
  foreach ($name in $names) {
    if ($counts.ContainsKey($name)) { $counts[$name] = $counts[$name] + 1 } else { $counts[$name] = 1 }
  }
  $dups = @()
  foreach ($kv in $counts.GetEnumerator()) { if ($kv.Value -gt 1) { $dups += $kv.Key } }
  return $dups
}

if (-not (Test-Path $MigrationsDir)) { Fail "migrations dir not found: $MigrationsDir" @() }

# 1) Migrations de forward do repo (rollback fica de fora).
$repoMigrations = @()
Get-ChildItem $MigrationsDir -Filter *.sql | Where-Object { $_.Name -notmatch '\.rollback\.sql$' } | ForEach-Object {
  $repoMigrations += $_.BaseName
}
$repoMigrations = $repoMigrations | Sort-Object

# 2) live-map: pares explícitos e baseline por NOME COMPLETO (allowMissingLive).
#    Sem match por sufixo: um init novo nunca é coberto pelo init antigo.
$liveMap = @{}
$allowMissingLive = @()
if (-not (Test-Path $LiveMapJson)) { Fail "live-map.json não encontrado em $LiveMapJson" @() }
$lm = Get-Content $LiveMapJson -Raw | ConvertFrom-Json
if ($lm.matches) {
  foreach ($kv in $lm.matches.PSObject.Properties) {
    $liveMap[$kv.Name] = $kv.Value
  }
}
if ($lm.allowMissingLive) { $allowMissingLive = @($lm.allowMissingLive) }
$allowDupes = DuplicatesOf $allowMissingLive
if ($allowDupes.Count -gt 0) { Fail "allowMissingLive contém nomes duplicados: $($allowDupes -join ', ')" @() }
foreach ($name in $allowMissingLive) {
  if ($liveMap.ContainsKey($name)) { Fail "'$name' não pode estar em matches e allowMissingLive ao mesmo tempo" @() }
}

# 3) Estado aplicado: mesmo state.json do checker, ou a Management API quando -Live.
$appliedNames = @()
$source = ""
$token = $env:SUPABASE_ACCESS_TOKEN
$isLive = [bool]$Live -or -not [string]::IsNullOrEmpty($SupabaseRef)

if ($isLive) {
  if ([string]::IsNullOrEmpty($SupabaseRef)) { Fail "-Live requer -SupabaseRef <ref de 20 caracteres>" @() }
  if ([string]::IsNullOrEmpty($token)) { Fail "-Live/-SupabaseRef exige SUPABASE_ACCESS_TOKEN; state.json não será usado como fallback" @() }
  $source = "live (Supabase Management API, project $SupabaseRef)"
  try {
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    $resp = Invoke-RestMethod -Uri "$SupabaseApiBase/projects/$SupabaseRef/database/migrations" -Headers @{ Authorization = "Bearer $token" } -Method Get -TimeoutSec 10
    if ($null -eq $resp) { Fail "Management API retornou resposta vazia; state.json não será usado como fallback" @() }
    $appliedNames = @($resp | ForEach-Object {
      if ($_.version -and $_.name) { "$($_.version)_$($_.name)" }
    })
    $dupes = DuplicatesOf $appliedNames
    if ($dupes.Count -gt 0) { Fail "a Management API retornou registros duplicados (um-para-um violado): $($dupes -join ', ')" @() }
  } catch {
    Fail "could not read applied migrations from the Management API: $($_.Exception.Message)" @("- source: $source")
  }
} else {
  if (-not (Test-Path $StateJson)) { Fail "state.json não encontrado em $StateJson; use -Live com -SupabaseRef + SUPABASE_ACCESS_TOKEN" @() }
  $source = "offline ($StateJson + $LiveMapJson)"
  $state = Get-Content $StateJson -Raw | ConvertFrom-Json
  if (-not $state.applied) { Fail "state.json inválido: 'applied' é obrigatório" @() }
  $appliedNames = @($state.applied)
  $dupes = DuplicatesOf $appliedNames
  if ($dupes.Count -gt 0) { Fail "state.json contém migrations duplicadas (um-para-um violado): $($dupes -join ', ')" @() }
}

# 4) Reconciliação um-para-um.
$consumed = @{}
$pending = @()
function Consume([string]$liveName, [string]$repoName) {
  if ($consumed.ContainsKey($liveName)) {
    Fail "reconciliação um-para-um violada: '$liveName' já consumida por '$($consumed[$liveName])' e '$repoName' também a reclama" @()
  }
  $consumed[$liveName] = $repoName
}

foreach ($rm in $repoMigrations) {
  $matched = $false
  if ($isLive -and $liveMap.ContainsKey($rm)) {
    $liveName = $liveMap[$rm]
    if ($appliedNames -contains $liveName) { Consume $liveName $rm; $matched = $true }
  }
  # Match exato no state.json (offline) OU match exato no live (live mode)
  if (-not $matched -and ($appliedNames -contains $rm)) { Consume $rm $rm; $matched = $true }
  # allowMissingLive SÓ no modo live (diagnóstico contra API). No offline, state.json é a verdade.
  if (-not $matched -and $isLive -and ($allowMissingLive -contains $rm)) { $matched = $true }
  if (-not $matched) { $pending += $rm }
}

$drift = @()
foreach ($an in $appliedNames) { if (-not $consumed.ContainsKey($an)) { $drift += $an } }

$lines = @()
$lines += "## Inputs"
$lines += "- repo forward migrations: $($repoMigrations.Count) ($($repoMigrations -join ', '))"
$lines += "- applied source: $source"
$lines += "- applied migrations: $($appliedNames.Count) ($($appliedNames -join ', '))"
$lines += "- live-map pairs: $($liveMap.Count) ($($liveMap.Keys -join ', '))"
$lines += "- allowMissingLive (nomes completos revisados): $($allowMissingLive -join ', ')"
$lines += ""
$lines += "## Pending (commitado mas NÃO aplicado) => BLOQUEIA o deploy"
if ($pending.Count -eq 0) { $lines += "- (none)" } else { foreach ($p in $pending) { $lines += "- $p" } }
$lines += ""
$lines += "## Drift (aplicado mas ausente desta branch) => AVISO"
if ($drift.Count -eq 0) { $lines += "- (none)" } else { foreach ($d in $drift) { $lines += "- $d" } }
$lines += ""
$lines += "## Alcance deste script"
$lines += "- Read-only. Não aplica migration, não altera state.json, não publica."
$lines += "- O gate bloqueante é: pnpm db:check-migrations (job database do CI)."

if ($pending.Count -gt 0) {
  Fail "$($pending.Count) migration(s) commitada(s) sem confirmação no estado aplicado: $($pending -join ', '). Aplicá-las é passo humano e autorizado." $lines
}

Write-Report "MIGRATION_DIAGNOSTIC_OK" $lines
Write-Output "MIGRATION_DIAGNOSTIC_OK report=$ReportPath drift=$($drift.Count)"
exit 0
