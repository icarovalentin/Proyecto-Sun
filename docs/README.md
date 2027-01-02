# Painel do projeto Sun Shift

O painel de andamento é a página `plano.html`. Ela lê o arquivo `plan.json` (que fica ao lado dela) e calcula sozinha os percentuais, o quadro por status e o histórico.

O painel publicado fica no mesmo endereço do app, em tema claro: https://sunguardias.vercel.app/plano.html

## Como atualizar

Toda vez que uma tarefa, regra ou decisão mudar:

1. Edite `docs/plan.json`:
   - **Tarefa:** mude `status` para `backlog`, `preparacao`, `andamento` ou `concluido`. Uma tarefa nova entra em `tasks` com `id`, `phase`, `title`, `what`, `doneWhen` e `status`.
   - **Regra:** mude `status` para `especificada`, `implementada` ou `testada`. Uma regra nova entra em `rules`.
   - **Decisão:** quando a pessoa decidir, mude `status` para `decidida` e preencha `answer`. Use `aguardando` quando a decisão só depende da confirmação dela.
   - Adicione uma linha em `log` (`date` no formato AAAA-MM-DD e `text`) e atualize `updated`.
2. Faça o commit da mudança junto com o código que ela descreve e mescle na `main`.
3. O build de `@sun/web` copia `docs/plano.html` e `docs/plan.json` para a pasta publicada, e a Vercel atualiza https://sunguardias.vercel.app/plano.html quando o site é publicado (ver [`versoes.md`](versoes.md)).

## Como se calcula o percentual

- **MVP:** tarefas `concluido` dividido pelo total de tarefas das fases com `inMvp: true` (hoje F0 a F4).
- **Por fase:** a mesma conta, só com as tarefas daquela fase.
- As fases P (Planejamento) e F5 (Pós-lançamento) têm `inMvp: false`: aparecem com o próprio percentual, mas não entram no do MVP.

As seções Rota, Arquitetura, Custos e Lançamento estão escritas direto em `plano.html`. Edite a página quando alguma delas mudar.
