# Passagem do trabalho para o Doutor Destino e a equipe do OpenBot

Escrito em 17/12/2026 pelo Claude, a pedido do Icaro: a cota do Claude está acabando, e daqui em diante o Doutor coordena o trabalho com a equipe. O plano que vale é o do painel (`docs/plan.json`, publicado em https://sunguardias.vercel.app/plano.html).

## Regras fixas do Icaro

- PRs pequenos, separados e organizados. Todo PR atualiza `docs/plan.json`: uma linha no `log` e o status do que ele toca. Trabalho fora do plano ganha um item EX, que não conta na porcentagem.
- Mesclar sem perguntar ao Icaro quando o Robin aprovar e o CI (`check` e `database`) estiver verde. Se uma checagem de segurança barrar o merge, não contornar: perguntar ao Icaro.
- Vercel: enquanto durar o teste do Pro, prévia em cada PR e produção a cada merge. O PR 152 (publicar 3 vezes ao dia) fica guardado até o fim do teste (P-11). Avisar o Icaro quando os deploys do dia chegarem a 50.
- O que travar vai para a seção Pausados do painel (`paused`), com o motivo e o que destrava, e segue-se em outro item. Nunca ficar parado esperando revisão.
- O que precisa do Icaro vai para "Precisa do Icaro" (`needsIcaro`).
- Senhas, tokens e senhas de app nunca passam por agentes nem pelo chat. O Icaro digita ele mesmo. Nunca usar a chave service_role do Supabase.
- A conta de homologação é uma conta real e pode ser usada nos testes.
- Textos para testadores em espanhol do Paraguai (voseo); painel e documentos em português do Brasil.
- Sem APK novo a cada correção: o que entra na main vai no próximo build.

## PRs abertos e o que falta

Ordem de merge sugerida: 160, 162, 163, 164. Ao mesclar, conciliar o `log` do `docs/plan.json` (manter as linhas dos dois lados).

| PR  | O que é                                                            | O que falta                                                                                                                                                                            |
| --- | ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 160 | E-mails da conta com o visual do app (EX-15)                       | Aprovado pelo Robin; estava sendo mesclado no fim do turno. Depois do merge, o Icaro cola os modelos no Supabase (I-9). EX-15 só fecha quando um e-mail real chegar com o visual novo. |
| 162 | Guardia acompanha o dedo ao arrastar (EX-17)                       | Robin aprovou a versão anterior; falta a releitura do head atual (cópia acima do dedo no celular). Icaro já testou a prévia e disse que funciona.                                      |
| 163 | Painel: as 6 diferenças da auditoria saem de Pausados (P-2)        | Revisão do Robin. Só muda o painel.                                                                                                                                                    |
| 164 | Modo escuro: texto sobre laranja, vermelho e verde legível (V11-2) | Revisão do Robin e CI verde no último commit (corrigido um problema de formatação).                                                                                                    |
| 157 | Vercel Web Analytics (aberto pela Vercel)                          | Não é do plano; decidir com o Icaro.                                                                                                                                                   |
| 152 | Publicar na Vercel 3 vezes ao dia                                  | Não mesclar: guardado para o fim do teste do Pro (P-11, I-7).                                                                                                                          |

PR 161 (calendário sem os dias de outros meses, EX-16) já está na main; marcar EX-16 como concluído no próximo PR que tocar o painel.

## Itens do plano que faltam

- F0-9 segurança nas verificações de release; F1-12 PWA e iPhone (P-10).
- F2-1 Capacitor e F2-1b alfa no teste fechado (I-4).
- F3-1 a F3-7: Supabase, conta, sincronização, conflitos e lixeira, backup, feriados remotos, apagar conta. Dependem de testes com a conta de homologação (P-9, I-1). F3-2 fecha depois do teste de "recuperar senha" que o Questão está fazendo.
- F4-1 QA dos fluxos principais; F4-2 concluir o teste fechado; F4-4 publicar web e Play Store.
- Extras em andamento: EX-7 a EX-11, EX-13 a EX-17.
- v1.1: V11-2 modo escuro em andamento (próximo passo: capturas do app em tema escuro no emulador para achar o que o código não mostra; cores fixas de marca e instituição ficam como estão). V11-1 e V11-3 a V11-6 no backlog.

## Pausados

- P-2: 6 diferenças da auditoria. Já resolvidas pelos PRs 147 a 150; o PR 163 tira do Pausados.
- P-3: 12 casos da virada do dia. Destrava quando Flash e Robin mandarem os passos e o resultado esperado.
- P-4: revisão dos feriados. Nova conferência no fim de dezembro de 2026.
- P-6: auditoria do emulador de 16/12. Repetir no próximo APK.
- P-9: entrar com a conta de teste no emulador. Alguém digitar a senha uma vez (por exemplo o Icaro, pelo PC do OpenBot).
- P-10: PWA em aparelho físico.
- P-11: publicação 3 vezes ao dia (PR 152), no fim do teste do Pro.
- P-12: aplicar os modelos de e-mail no Supabase. Destrava quando o Icaro colar os modelos (I-9).
- P-13: exportação verificável no emulador Android (F3-5, F4-1). Nenhum arquivo observável em `/sdcard/Downloads` no `e380567`; destrava com mecanismo de exportação verificável sem tocar P0 ou 5580/5584.
- P-14: recuperação de senha sem logout da sessão ativa (F3-2). A sessão no `emulator-5554` só oferece `Cerrar sesión`/`Borrar cuenta`; destrava com meio seguro/autorizado para sair e testar recuperação.

## Precisa do Icaro

- I-1 senha da conta de homologação (ele digita, ninguém pede).
- I-3 abrir o app no celular dele.
- I-4 teste fechado na Play com 12 testadores.
- I-6 rever os desenhos de tela que o Claude decidiu por ele.
- I-8 teste grátis do Pro na Vercel: decidir antes de virar cobrança.
- I-9 colar os quatro modelos de e-mail no Supabase (prévia e código em `/desenhos/emails`).
