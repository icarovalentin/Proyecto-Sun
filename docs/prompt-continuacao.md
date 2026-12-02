# Prompt de continuação (colar na próxima IA)

Copie tudo abaixo da linha e cole no chat da IA que vai continuar.

---

Você vai continuar o projeto **Sun** (app de guardias/plantões para profissionais de saúde do Paraguai), no repositório
GitHub `icarovalentin/Proyecto-Sun`. Fale comigo (Icaro) em **português do Brasil**. Os textos do app são em **es-PY com
voseo** ("registrá", "tenés").

## 1. Antes de qualquer código

1. Faça `git pull` na `main` e leia **inteiros**, nesta ordem: `AGENTS.md`, `docs/handoff.md`, `docs/README.md`,
   `docs/visual-reference/README.md` e `docs/plan.json`.
2. Rode `corepack enable && pnpm install && pnpm check` e me mostre o resultado real. Se algo falhar antes de você mexer,
   me avise antes de seguir.

## 2. Onde estamos (02/12/2026)

- **Pronto e na main:** F0 (regras em `packages/core` com testes), banco Supabase com RLS e motor de sync em
  `packages/data` (ainda não ligado nas telas), F1 telas 00–15 idênticas à referência (calendário, registro, finanças,
  lote, resumen, perfil, institución, ajustes, equipos, onboarding 1–3, desktop do calendário), PWA que abre sem
  conexão, e o **PDF mensal por instituição (F1-9)** gerado no app (`apps/web/src/pdf/`, botão PDF do Lote).
- **F1-13 começada:** telas 25, 27, 28, 29 e 30 já estão no app, usando as peças de `apps/web/src/components/Overlays.tsx` (porta 1:1 de `sol.py`). Reaproveite-as.
- **Desenhado mas NÃO implementado (F1-13):** as demais telas 16–51 de `docs/visual-reference/html/` (conta, onboarding 4–5,
  detalhe/edição/bloqueio de guardia, folha do dia, avisos, confirmações, estados vazios, erros e conexão, editar perfil,
  nova instituição, dados do informe, copia de seguridad, borrar cuenta, dica iPhone, ícone/splash, desktop das demais
  telas). A tabela "Falta (F1-13)" em `docs/handoff.md` diz o que cada uma faz e quais funções do store usar.

## 3. O que fazer, nesta ordem

1. **F1-13:** implementar as telas 16–51 que faltam (todas menos 25 e 27–30), uma por PR pequeno (ou grupos pequenos), cada uma **idêntica** à referência.
2. **F1-8 e F1-12:** conferir no app as funções da v1.0 e terminar a dica de instalação no iPhone (ref 45).
3. **F3 back:** ativar no Supabase o login Google (credencial OAuth do Google) e e-mail/senha (com confirmação e
   recuperação, telas 16–18), ligar a sincronização offline-first já pronta em `packages/data` (ao abrir, ao voltar o
   sinal e após mudanças), avisos de conflito/lixeira (37, 39), salvar no Supabase os campos novos do perfil e da
   instituição (hoje em `prefs`: `regProf`, `ci`, `phone`, `email`, `institutionInfo`) com **migração nova**, apagar
   conta de verdade (43, exigido pelo Google Play), Sentry.
4. **F2 Android:** projeto Capacitor (`com.kodaapps.sun`), ícone adaptativo e splash (ref 46), build AAB assinado
   (guarde a chave com backup, fora do repositório).
5. **Google Play** (conta pessoal "Koda Apps Inc", identidade verificada): ficha da loja (títulos em AGENTS.md),
   política de privacidade e página de exclusão de conta publicadas na web, formulário de segurança de dados, e o
   **teste fechado com 12+ testadores por 14 dias seguidos** antes de pedir produção. Suba o alfa o quanto antes para o
   prazo correr. Passos que exigem minha conta (Play Console, Google Cloud, Supabase) você me explica e eu faço.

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
- **PRs pequenos**, um branch por tarefa, nunca commit direto na `main`. Mescle só com CI verde.
- **Sem segredos** no repositório (só a chave `anon` do Supabase, e em variável de ambiente).
- **Poucos testes:** só os necessários para o que você mudou.
- **PDF:** em produção funciona; no `pnpm dev` falha por causa do pré-bundle do Vite (veja `docs/handoff.md`). Teste o
  PDF com `pnpm --filter @sun/web build && pnpm --filter @sun/web preview`. No dev, `await __sunSeed()` no console carrega
  os dados de exemplo.
- **Painel:** a cada tarefa iniciada ou concluída, atualize `docs/plan.json` (status + linha no `log`, só com fatos
  comprovados) no mesmo PR. O painel em https://sunguardias.vercel.app/plano.html atualiza sozinho com o deploy.
- Ao terminar cada etapa, atualize `docs/handoff.md` e a seção "Situação" do `AGENTS.md`.

Comece pelo passo 1 da seção 1 e me mostre o resultado do `pnpm check`.
