# Prompt de continuação (colar na próxima IA)

Copie tudo abaixo da linha e cole no chat da IA que vai continuar.

---

Você vai continuar o projeto **Sun** (app de guardias/plantões para profissionais de saúde do Paraguai), no repositório
GitHub `icarovalentin/Proyecto-Sun`. Fale comigo (Icaro) em **português do Brasil**. Os textos do app são em **es-PY com
voseo** ("registrá", "tenés").

## 1. Antes de qualquer código

1. Faça `git pull` na `main` e leia **inteiros**, nesta ordem: `AGENTS.md`, `docs/handoff.md`, `docs/README.md`,
   `docs/visual-reference/README.md` e `docs/plan.json`.
2. Com Node 26.15.1, instale o pnpm com `npm install -g pnpm@10.28.0` se necessário. Rode `pnpm install && pnpm check` e me mostre o resultado real. Se algo falhar antes de você mexer,
   me avise antes de seguir.

## 2. Onde estamos (15/12/2026)

- **Pronto na `main`:** front praticamente completo (telas 00–51, PDF, gestos), regras em `packages/core`, sync offline-first,
  login por e-mail e senha no Supabase, lixeira de conflitos, apagar conta, feriados remotos, coberturas e guardias
  esporádicas, gate de migrations, projeto Capacitor `com.kodaapps.sun`, `versionCode` 3 e gate de release com Sentry.
  CI verde e gate local com 713 testes. O Supabase tem as migrations até `20261208153103`.
- **Decisões novas do Icaro (15/12):** (1) **conta obrigatória**, sem uso como visitante; (2) Equipos bloqueado (**trocado em
  25/12/2026: Equipos é liberado e pago por quem mantém a equipe**, ver `AGENTS.md`); (3) **o design Solsticio não muda**; (4) o Icaro revisa e mescla
  os PRs.
- **Falta:** F1-12 (PWA e iPhone em aparelho real), SMTP próprio para e-mails, QA dos fluxos reais,
  **teste fechado na Play** e a F4. O Sentry já está configurado e recebeu eventos reais. APK e AAB assinados de `655185d`
  passaram nos gates e no boot offline do emulador; a disponibilidade global do código 3 e os testes pós-login/em aparelho
  físico ainda não foram comprovados. Veja `docs/plan.json`.

## 3. O que fazer, nesta ordem

1. **Teste fechado da Play primeiro (prazo de 14 dias).** Valide o AAB assinado local e a disponibilidade do código 3; se for necessário gerar outro, prepare-o (`pnpm --filter @sun/web android:release:prepare`,
   veja `apps/web/scripts/README-android-release.md`; a chave de assinatura fica fora do repositório, com backup). Explique
   ao Icaro, passo a passo, o que ele faz no Play Console: criar o teste fechado, subir o AAB, montar a lista de
   testadores (12+ e-mails Gmail, ideal 14–15) e enviar para revisão. A contagem dos 14 dias só corre com a versão
   publicada no teste fechado e 12 ou mais testadores inscritos de forma contínua: confirme no painel "Teste fechado" do
   Play Console, e se o contador não aparecer, diga ao Icaro.
2. **Fechar o que o alfa precisa:** SMTP próprio e uma rodada de QA dos fluxos principais (registrar, mover, cobrar,
   desmarcar, editar bloqueado, exportar, sincronizar) na web e num celular Android.
3. **F1-12:** validar o PWA em Android e iPhone reais (instalar, abrir offline, atualizar sem perder dados).
4. **F4:** QA final, ficha da loja, política de privacidade e página de exclusão, formulário de segurança de dados e
   produção após os 14 dias.
5. **Não faça** notificações, widget nem as telas novas sem referência. Isso é v1.1 e v2.

## 4. Regras para não errar

- **Visual idêntico:** cada tela é cópia 1:1 do HTML de `docs/visual-reference/html/NN-*.html` (mesmo markup, medidas,
  cores e fontes, estilos inline com as variáveis de `apps/web/src/styles.css`). Não "inspire", não redesenhe, não
  troque cores ou textos. Confira com screenshot em 390×844 lado a lado com a referência (método em `docs/handoff.md`).
  Para mudar uma referência 16–51, edite `docs/visual-reference/tools/*.py` e gere de novo; nunca o HTML à mão.
- **Não mude as regras do core** (`packages/core`) nem os testes existentes sem eu pedir. Valores são inteiros em
  guaranis. A guardia guarda a "foto" da tarifa.
- **Não invente:** se algo não está no plano, na referência ou no código, pergunte. Não diga que funciona sem ter rodado:
  mostre a saída real de `pnpm check` e o screenshot.
- **Textos** só pelo catálogo (`packages/i18n`), com as mesmas chaves em es-PY, pt-BR e en (há teste).
- **PRs pequenos**, um branch por tarefa, nunca commit direto na `main`. O Icaro revisa e mescla; deixe o CI verde antes de pedir.
- **Design imutável:** o visual Solsticio é o padrão. Nenhuma tela nova ou mudada sem referência aprovada em `docs/visual-reference/`.
- **Conta obrigatória e Equipos pago por quem mantém a equipe:** não reabra essas decisões.
- **Migrations:** mudou o schema? Crie um arquivo novo em `supabase/migrations`, peça ao Icaro para aplicar, e só então registre em `state.json` (`pnpm db:check-migrations --apply=<arquivo>`).
- **Sem segredos** no repositório (só a chave `anon` do Supabase, e em variável de ambiente).
- **Poucos testes:** só os necessários para o que você mudou.
- **PDF:** em produção funciona; no `pnpm dev` falha por causa do pré-bundle do Vite (veja `docs/handoff.md`). Teste o
  PDF com `pnpm --filter @sun/web build && pnpm --filter @sun/web preview`. No dev, `await __sunSeed()` no console carrega
  os dados de exemplo.
- **Painel:** a cada tarefa iniciada ou concluída, atualize `docs/plan.json` (status + linha no `log`, só com fatos
  comprovados) no mesmo PR. O painel em https://sunguardias.vercel.app/plano.html atualiza sozinho com o deploy.
- Ao terminar cada etapa, atualize `docs/handoff.md` e a seção "Situação" do `AGENTS.md`.

Comece pelo passo 1 da seção 1, me mostre o resultado do `pnpm check` e depois siga a seção 3 a partir do item 1.
