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

## Conferência ao vivo no Supabase

Para uma verificação de release, o modo `--live` substitui o `state.json` pela resposta
da Management API (`GET /v1/projects/{ref}/database/migrations`), sem alterar o banco:

```sh
# SUPABASE_ACCESS_TOKEN deve existir apenas no ambiente, nunca no código ou no comando.
pnpm db:check-migrations --live
pnpm db:check-migrations --live --supabase-ref=<ref-de-20-caracteres>
pnpm db:check-migrations --supabase-ref=<ref-de-20-caracteres>  # também ativa o modo live
```

Sem `--supabase-ref`, `--live` usa o projeto Sun `jmwykvyumdgeebaefmkx`. A consulta é
somente leitura, tem timeout de 10 segundos e não aceita `--apply` nem `--fix`.

O modo ao vivo **falha fechado** (`exit 1`) quando:

- `SUPABASE_ACCESS_TOKEN` está ausente;
- a API está inacessível, excede o timeout ou responde com erro HTTP;
- a resposta não é uma lista válida de migrations com `version` e `name`.

Nenhuma dessas falhas usa `state.json` como fallback: um sucesso offline não comprova o
estado do banco ao vivo. O token é enviado somente no header `Authorization` e não é
incluído nas mensagens de erro.

A comparação usa sempre o identificador completo `version_name` (por exemplo,
`20261202000000_init`). Não há correspondência por sufixo nem exceção automática para
baselines legados: um `init` antigo nunca mascara outro `init` com timestamp diferente.
Se surgir um baseline legado sem nome completo equivalente, ele precisa de um contrato
explícito separado antes de qualquer compatibilidade no checker.

Os testes do modo ao vivo injetam `fetch` e usam um token fictício; `pnpm check` não
precisa de credenciais nem faz chamadas reais à Management API.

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
- Nenhum token/segredo no código: `SUPABASE_ACCESS_TOKEN` vem somente do ambiente.
- A verificação padrão usa arquivos locais; `--live` faz somente uma leitura explícita da API.
- O estado offline de produção é declarado por quem aplica (via `--apply`), nunca inferido.
