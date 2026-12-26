# Desenvolvimento

Como o código está organizado, como rodar e como publicar. A apresentação do produto fica no [README](../README.md) e o contexto completo do projeto, no [AGENTS.md](../AGENTS.md).

## Estrutura

| Pasta           | O que é                                                                                                                                                                                                                                                                                      |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/core` | Regras de negócio em TypeScript puro, sem tela e sem rede: jornada, tipo de dia, as 6 tarifas, blocos de 12 h, feriados do Paraguai, lotes mensais, vencimento, bloqueio, conflitos, metadados de sync (UUID, soft delete, última escrita ganha). Todas as regras R1–R13 do plano têm teste. |
| `packages/i18n` | Catálogos de texto (es-PY, pt-BR, en) e formatação de moeda e data a partir da tabela de países.                                                                                                                                                                                             |
| `packages/data` | Banco no aparelho (IndexedDB via Dexie) com fila de mudanças, e sincronização com o Supabase.                                                                                                                                                                                                |
| `apps/web`      | O app (Vite + React), publicado na web e empacotado para Android com o Capacitor.                                                                                                                                                                                                            |
| `supabase/`     | Migração do banco (tabelas, RLS, gatilhos), feriados iniciais e testes do RLS.                                                                                                                                                                                                               |

## Comandos

Use Node 26.15.1 (fixado em `.nvmrc` para desenvolvimento e CI) e instale o pnpm com `npm install -g pnpm@10.28.0`. A Vercel usa a versão 26.x mais recente disponível na plataforma, conforme `engines.node`.

```bash
pnpm install
pnpm dev        # abre o app em http://localhost:5173
pnpm test       # testes de todos os pacotes
pnpm check      # lint + formatação + tipos + testes + build (o mesmo que o CI)
```

Testes do banco (precisa de um Postgres local): `PGHOST=... PGUSER=postgres supabase/tests/run.sh`.

## Supabase

1. Criar o projeto no Supabase (plano grátis, região São Paulo).
2. Aplicar `supabase/migrations/*.sql` em ordem e depois `supabase/seed/holidays_py.sql` (SQL Editor ou `supabase db push`).
3. Ativar e-mail e senha com confirmação em Authentication. Configure o envio SMTP para confirmação e recuperação públicas. O login com Google fica para uma etapa posterior.
4. Copiar `.env.example` para `apps/web/.env.local` com a URL e a chave anon.

Os feriados ficam na tabela `holidays`: quando um ano tem linhas lá, o app usa essas linhas; senão usa as regras embutidas. Todo dezembro, conferir os decretos do ano seguinte (tarefa F3-6).

O gate bloqueante de migrations é offline: `pnpm db:check-migrations`. O modo
`pnpm db:check-migrations --live` é somente um diagnóstico de leitura da Management API e
**não bloqueia release**. O contrato explícito de timestamps e baselines fica em
`supabase/migrations/live-map.json`; detalhes em [`docs/migrations-gate.md`](migrations-gate.md).

## Vercel

Endereço: https://sunguardias.vercel.app. Importar o repositório na Vercel deixando o Root Directory na raiz (`.`). O `vercel.json` da raiz já define instalação (pnpm), build do `apps/web` e a pasta de saída.
