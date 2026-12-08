# Gate de migrations (parte repositório)

O gate impede que um PR use tabelas/colunas novas sem a migration correspondente já
aplicada em produção. O CI falha quando o schema do diretório `supabase/migrations`
diverge do estado **aplicado** no projeto Sun.

## Como funciona

- `supabase/migrations/*.sql` — as migrations que o código desta branch espera.
- `supabase/migrations/state.json` — o estado versionado das migrations **já
  aplicadas** no banco do projeto Sun. É a fonte da verdade manual: só é atualizada
  depois que a migration é aplicada no SQL Editor (ou `supabase db push`).
- O checker compara os dois:
  - **`not_applied`** — existe migration no diretório que não está em `state.json`:
    a branch referencia schema que ainda não existe em produção. **Falha o CI.**
  - **`missing_file`** — `state.json` aponta uma migration sem arquivo no diretório:
    rollback/remoção acidental. **Falha o CI.**

Arquivos `.rollback.sql` não contam (não aplicam schema).

## Como rodar

```sh
pnpm db:check-migrations                 # verifica diretório vs estado aplicado
pnpm db:check-migrations --fix           # sincroniza state.json com o diretório
pnpm db:check-migrations --apply=20261208000000_guardia_cobertura.sql
```

`--apply=<arquivo>` registra uma migration **depois** de aplicá-la no banco. `--fix` só
é permitido quando não há migration nova não aplicada (nunca "resolve" schema novo).

## O que fazer se divergir

### CI falhou com "NÃO foi aplicada"

A branch usa schema que ainda não está em produção. Passos:

1. Aplique a migration no SQL Editor do Supabase (ou `supabase db push`).
2. Rode `pnpm db:check-migrations --apply=<arquivo>.sql`.
3. Commit o `state.json` atualizado junto com o código que usa o schema novo.

Nunca remova a migration do diretório nem rode `--fix` para "passar" o CI: o banco
real continuaria sem o schema que o código espera.

### CI falhou com "não existe no diretório"

`state.json` aponta uma migration que não tem arquivo:

- Se a migration foi realmente removida do schema: `pnpm db:check-migrations --fix`.
- Se o arquivo foi apagado por engano: restaure-o antes de aplicar.

## Regras

- Não aplicar migration em produção sem revisão do Batman.
- Nenhum token/segredo no código: o checker só lê arquivos locais, não toca no banco.
- O estado de produção é declarado por quem aplica (via `--apply`), nunca inferido.
