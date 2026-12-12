# Diagnóstico local do gate de migrations (read-only)

Previne o incidente de 2026-12-08: código V5 foi publicado enquanto as migrations
(`validated_calendar`, `holiday_previous_date`) não tinham sido aplicadas ao Supabase,
travando todo sync com erro 404 `PGRST205`.

## O que este script faz

`preflight_migrations.ps1` compara as migrations de forward em
`supabase/migrations/` contra o estado aplicado **versionado no repo** (`state.json`)
ou, opcionalmente, contra a Management API do Supabase.

- **Pending** (no diretório mas não no state.json / API) => exit 1 + relatório.
- **Drift** (no state.json / API mas ausente do diretório) => aviso.
- **Nunca aplica nada**. Aplicar migration é passo humano, autorizado e separado.

**O GATE BLOQUEANTE DE RELEASE** é o checker Node:

```bash
pnpm db:check-migrations
```

Executado no job `database` do CI (GitHub Actions). Este script PowerShell é um diagnóstico
manual auxiliar, para operadores Windows; não substitui o checker, não protege Vercel nem
branch protection, não garante bloqueio de publicação externa.

## Como rodar

**Offline (padrão)** — usa `supabase/migrations/state.json` + `supabase/migrations/live-map.json`:

```powershell
.\supabase\scripts\preflight_migrations.ps1
```

**Live** — lê da Management API, exige `SUPABASE_ACCESS_TOKEN`:

```powershell
.\supabase\scripts\preflight_migrations.ps1 -SupabaseRef jmwykvyumdgeebaefmkx -Live
```

## Parâmetros

| Parâmetro      | Obrigatório | Descrição                                                                          |
| -------------- | ----------- | ---------------------------------------------------------------------------------- |
| `-SupabaseRef` | Live only   | Ref do projeto de 20 caracteres (ex.: `jmwykvyumdgeebaefmkx`)                      |
| `-Live`        | Não         | Usa API live; sem token falha fechado (nunca cai no offline)                       |
| `-StateJson`   | Não         | Caminho customizado do state.json (padrão: `supabase/migrations/state.json`)       |
| `-LiveMapJson` | Não         | Caminho customizado do live-map.json (padrão: `supabase/migrations/live-map.json`) |
| `-ReportPath`  | Não         | Relatório de saída (padrão: `supabase/scripts/migration_gate_report.md`)           |

## Fonte de verdade (offline)

`supabase/migrations/state.json` — lista de `version_name` já aplicadas.
`supabase/migrations/live-map.json` — pares explícitos repo→live e `allowMissingLive` (nomes completos).

**No modo offline, `allowMissingLive` NÃO é usado**; o state.json é a verdade.
`allowMissingLive` só serve no modo live, para permitir ausências intencionais
na Management API (ex.: `init`/`grants` aplicados antes do tracking).

## Reconciliação um-para-um

- Cada migration do repo casa com exatamente UM registro aplicado (live-map ou match exato).
- Cada registro aplicado é consumido por no máximo UMA migration do repo.
- Duplicatas detectadas ANTES de qualquer dedup (repo e applied).

## Relatório

Cada execução grava `supabase/scripts/migration_gate_report.md`.
