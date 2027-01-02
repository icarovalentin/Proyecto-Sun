# Passagem de trabalho (F1, telas Solsticio)

Atualizado em 16/12/2026. Leia junto com [AGENTS.md](../AGENTS.md).

## Atualização 16/12/2026 (leia primeiro)

- **`main` em `605c1c6`:** PRs #84–#91 integrados (calendário legal 2026–2027 com 20 de junho e `docs/feriados-revisao-anual.md`, safe-area e contraste das barras Android claro/escuro, região de anúncio de feriado, conclusão de pendência do Registro antes do espelho SQLite e feriado manual para 2027+ com proteção de snapshots). CI verde em Node `v24.22.3` (run `49848845237`, 742 testes, `pnpm audit` sem vulnerabilidades, `db:check-migrations` e RLS Postgres 16 aprovados) e Vercel produção `READY` em `605c1c6`.
- **Release Android v3 (`605c1c6`, `versionCode 3 / 1.0`):** APK e AAB assinados passaram nos gates estáticos (`apksigner`, `zipalign`, `jarsigner`, manifesto `capacitor.plugins.json`, selo de commit e Sentry) e no smoke offline do emulador API 37 (temas claro e escuro). SHA-256 do AAB: `07f6df4cb74f496fa377c025a76a3403bc97aa2fa958ac72a7b2db0dda27e3e5`.
- **Play Console (`com.kodaapps.sun`, trilha `Teste fechado - Alpha`):** ficha da loja `es-419`/es-PY concluída (setup 12/12 + declaração de ID de publicidade = Não), AAB v3 submetido para revisão oficial do Google Play (15 alterações em análise) e 12 e-mails Gmail salvos na lista `Testadores internos Sun` vinculada à trilha. Produção inativa e teste aberto bloqueado. Pendente: aprovação do Google e opt-in contínuo dos 12 testadores por 14 dias.
- **Feriados remotos (`F3-6`):** base local e feriado manual 2027+ integrados na `main`; Supabase remoto segue sem alteração (atualização remota e decretos especiais pendentes).

## Atualização 15/12/2026

Em 26/12, os testes de regressão do P-22 confirmaram o endereço `#/entrar` ao sair de Ajustes no celular e de Perfil no desktop.

Decisões do Icaro nesta data, que valem sobre qualquer texto antigo abaixo:

1. **Conta obrigatória.** Não existe mais "usar sem conta". O visitante só vê, exporta e migra os dados locais e precisa criar conta (PR #56, "última chamada"). As menções abaixo a "sem conta", "sem login" e "seguir sem conta" descrevem a fase F1 e estão **superadas**.
2. **Equipos pago por quem mantém a equipe** (Icaro, 25/12/2026). Deixa de ficar bloqueado; preço, meios de pagamento e ativação estão em "Monetização", no `AGENTS.md`.
3. **Design imutável.** O visual Solsticio é o padrão do app. Nenhuma tela muda sem referência aprovada em `docs/visual-reference/`.
4. **Revisão.** O Icaro revisa e mescla os PRs. Não há commit direto na `main`.
5. **Teste fechado da Play.** Precisa começar já: veja `docs/prompt-continuacao.md`.

Entregue desde 07/12: coberturas e guardias esporádicas (migration `20261208000000_guardia_cobertura`), Feriados V5 (`20261204020000`, `20261204020001`), gate de migrations (`docs/migrations-gate.md`), compatibilidade com WebView antigo (evitar `Array.prototype.at` e afins), versão e commit em Sobre, `versionCode` 3, gate de release Android com Sentry (PR #78) e geração/validação do manifesto Capacitor (PR #82). O conteúdo do PR #77 foi incorporado pelo #78; o #77 foi fechado sem merge próprio.

APK e AAB assinados de `655185d` passaram em hashes, assinatura, alinhamento, manifesto Capacitor, instalação limpa e dois cold starts offline no emulador API 37. O AAB tem SHA-256 `40EF7F4A8A6078B0790F53F3B0A3CCA6F03E7C3272DC0C349B01BD434F5847B4`. Fluxos pós-login não foram testados; safe-area inferior e contraste da barra de status precisam de ajuste. Ainda faltam aparelho físico e confirmação da disponibilidade global do código 3 no Play antes de considerar upload.

Na revisão anual de feriados, a Lei 7544/2025 confirmou a omissão de 20 de junho na base local. A candidata em revisão corrige 2026–2027 no núcleo e no seed e documenta a rotina em `docs/feriados-revisao-anual.md`. O Supabase não foi alterado; decretos especiais de 2026 e uma nova consulta aos decretos de 2027 continuam pendentes.

## Ordem do trabalho: front primeiro, back depois

Decisão do Icaro (02/12/2026): o **front fica 100% pronto antes do back**. Todas as telas da referência, idênticas, funcionando com os dados no aparelho (IndexedDB), sem login, sem sync e sem servidor. Só depois vem o back: Supabase, login por e-mail e senha, sincronização, backup na nuvem, apagar conta e funções no servidor. Se você é a IA que assumiu depois de mim e o front já está pronto, **trabalhe só no back** e não mude o visual das telas: ligue as telas existentes à lógica nova (ex.: os botões de conta do onboarding e da seção CUENTA de Ajustes, e "Copia en la nube").

## A regra principal

O Icaro quer as telas **idênticas** às referências em `docs/visual-reference/html/*.html` (e `png/`), não parecidas. Cada tela do app é uma cópia 1:1 do markup e dos estilos da referência:

- Estilos inline em JSX, copiados da referência. As cores fixas da referência viram variáveis de `apps/web/src/styles.css` (`--bg`, `--cell`, `--soft`, `--ink`, `--ink-2`, `--muted`, `--line`, `--line-soft`, `--track`, `--dashed`, `--sol-ink`, `--sol-bg`, `--sol-ink-badge`, `--ok-*`, `--bad-*`, `--hero-bg`) para o modo escuro funcionar.
- Atenção: o HTML de referência **não** usa `box-sizing: border-box`, mas o app usa `* { box-sizing: border-box }`. Onde a referência soma borda à altura (ex.: `minHeight: 62` + borda de 1 px = 63), use a altura total.
- Utilitários compartilhados: `src/ui/sol.tsx` (fonte display, eyebrow, botão redondo, ícones `PATH`, `Svg`), `src/ui/parts.tsx` (`StatusChip`, `MiniSplit`), `src/ui/names.ts` (iniciais sem título, `shortName`, `tinyName`, `abbrevName`), `src/ui/instInk.ts` (tom escuro do nome da instituição), `src/ui/useDesktop.ts` (quebra em 960 px).

## Como conferir uma tela

1. Rode o app (`pnpm --filter @sun/web dev`) com os dados de exemplo da referência (perfil "Dra. Laura Giménez"; IPS Ingavi `#0F9D8A` paga dia 10, tarifas 75/110/110 mil de dia e 90/120 mil de noite; Sanatorio Migone `#D6336C` dia 25; Hospital de Clínicas `#2F6FED` dia 15; guardias de dezembro como no `Main.dc.html`).
2. Com Playwright, tire screenshot em 390×844 do app e do HTML de referência (`file://…/docs/visual-reference/html/NN-*.html`), lado a lado, e marque em vermelho os pixels diferentes. Diferenças só de dados (valores, contagens) são esperadas; diferenças de posição, tamanho, cor ou fonte não.
3. Confira também o modo escuro e o desktop (1440 e 1024) do calendário.

## O que eu fiz (PRs #7, #8 e a seguinte)

- **Plurais:** `packages/i18n` agora entende plural ICU (`{count, plural, one {# guardia} other {# guardias}}`) com `Intl.PluralRules`. Corrigidos "1 guardias", "1 diurnas", "1 nocturnas", "1 cambios guardados".
- **Calendário:** celular, escuro e desktop (`CalendarioDesktop.tsx`, porta de `15-escritorio.html`) idênticos. Barra inferior e menu lateral ajustados.
- **Registrar guardia, Guardias & Finanzas, Lote, Resumen, Perfil, Institución, Ajustes, Equipos:** reescritos como cópia da referência (antes usavam classes CSS próprias com medidas e cores diferentes).
- **AGENTS.md:** seção Situação e linha `apps/web` atualizadas.

## Erros que encontrei no trabalho anterior

- Telas "inspiradas" e não copiadas: tamanhos de fonte, espaçamentos, raios e cores diferentes em todas as telas; a fonte display caía para system-ui em alguns textos (setas e números).
- Plurais errados (acima).
- Finanzas abria no mês atual; a referência abre no mês anterior (o que tem lotes a cobrar). O período era calculado antes dos dados carregarem.
- Iniciais "DL" para "Dra. Laura Giménez" (deve pular o título: "LG").
- Nomes de instituição sem forma curta nos chips ("Migone", "Clínicas", "H. de Clínicas").
- Perfil mostrava "desde" a tarifa diurna de semana, não a menor tarifa; Ajustes listava países desativados.
- Commits direto na main. Use sempre branch + PR.

## Desvios aceitos (de propósito)

- Registro: não salva quando há sobreposição de horário na mesma instituição ou com Equipos; em outra instituição avisa duas vezes (regra R7, EX-46). Os campos extras (24 h, outra data, horários, valor, nota) ficam em "MÁS OPCIONES", abaixo do botão.
- Calendário: o cartão do dia selecionado, mover e desfazer seguem o estilo da referência, mas não estão desenhados nela.
- Perfil: tocar no nome abre o formulário do perfil. A pílula de sincronização diz "En este dispositivo" (ainda não há conta na nuvem).
- Institución: "Eliminar" aparece abaixo do dia de pago, só ao editar. Os horários são campos de hora nativos invisíveis sobre o texto "07:00 → 19:00".
- Ajustes: sem login e sem sync, a seção TUS DATOS mostra exportar e importar JSON em vez de "Copia en la nube", PDF e CSV; a seção CUENTA mostra o modo sem conexão. Os interruptores de avisos só salvam a preferência (as notificações vêm depois do MVP).
- Nome da instituição no Resumen: tom escuro (`instInk`) no claro, cor pura no escuro.

## Onboarding (F1-7, pronto)

`src/screens/OnboardingScreen.tsx` porta as refs 12–14. O fluxo sem conta aparece quando o aparelho não tem instituições nem guardias e `prefs.onboardingDone` é falso. O passo 2 permite criar conta por e-mail e senha, entrar com uma conta existente ou seguir sem conta. O login com Google foi adiado por decisão do Icaro.

Após confirmar um cadastro novo feito pelo Sun, o app abre a edição de perfil e pede a primeira guardia. Se precisar, pede antes uma instituição e sua tarifa. O usuário pode gravar ou deixar a guardia para depois. O progresso permanece no armazenamento local da conta e é retomado no mesmo aparelho após reabrir. Uma guardia já sincronizada, inclusive na lixeira, encerra o fluxo em outro aparelho. Contas criadas antes desse fluxo seguem para a navegação normal.

## Telas extra 16–51 e PDF (thread "Desenhar telas faltantes e PDF", 02/12/2026)

**Feito e na main:**

- **Design (PR #13):** 39 telas novas em `docs/visual-reference/html/16-*.html` … `51-*.html` + `png/`, na galeria
  `html/index.html` (seção "Telas extra") e no README da pasta (tabela e notas). São geradas por
  `docs/visual-reference/tools/gen_extra.py` (peças em `tools/sol.py`); para mudar uma, edite o Python e rode
  `python3 docs/visual-reference/tools/gen_extra.py && node docs/visual-reference/tools/render.cjs`. Não edite o HTML gerado.
- **F1-9 PDF (pronto):** `apps/web/src/pdf/`:
  - `informeModel.ts` monta os dados (puro): guardias do mês, totais, semanas (seg–dom), diurnas × noturnas, total por
    tarifa, últimos 6 meses com status do lote, comparação com o mês anterior, cobrado no ano, calendário do mês.
  - `InformePdf.tsx` é a porta 1:1 da referência 44 para `@react-pdf/renderer` (A4, 2 páginas; medidas em px do
    desenho convertidas por `px()`). O símbolo ₲ sai sempre em Bricolage porque a Manrope não tem esse glifo.
  - `generate.ts` carrega a biblioteca só ao clicar (≈1,3 MB num chunk separado), gera o Blob e compartilha
    (Android/iPhone) ou baixa `sun-informe-<instituicao>-<AAAA-MM>.pdf`. `useInforme.ts` é o hook usado no botão
    **PDF do Lote** (`LoteScreen.tsx`).
  - Fontes TTF (latin + latin-ext mescladas, licença OFL) em `src/pdf/fonts/`.
  - **Conferido:** no build de produção (`vite build` + `vite preview`) o PDF de IPS Ingavi · novembro sai em ~0,7 s
    e fica igual à referência 44.
  - **Atenção:** no `pnpm dev` o PDF falha com "Standard font Helvetica is not registered" (o pré-bundle do Vite
    duplica o pdfkit). Em produção funciona. Se precisar no dev, teste com `optimizeDeps.exclude`/`include` de
    `@react-pdf/renderer` em `vite.config.ts` e confira no navegador.
- **Dados novos do perfil e da instituição** (só no aparelho por enquanto, em `prefs`, vão no backup JSON):
  `regProf`, `ci`, `phone`, `email`, `institutionInfo[instId] = { legalName, sector, contactName, contactRole, contact,
address, ruc }`, `installTipDismissed`. Quando ligar o Supabase, crie colunas/tabela para eles (migração nova).
- **Seed de dev:** no `pnpm dev`, rode `await __sunSeed()` no console para carregar os dados da referência (Laura,
  3 instituições, junho–dezembro, lotes cobrados). Só existe em dev (`import.meta.env.DEV`).

**F1 concluída no web (telas 00–45 e 47–51):** todas as telas extra foram portadas para o app (16–18 conta em `CuentaScreens.tsx`, 19–20 passos 4–5 em `OnboardingScreen.tsx`, 21–23 em `GuardiaDetalleScreen.tsx`, 24–24b e 26 em `CalendarioScreen.tsx`, 25 e 27–31 em `RegistroScreen.tsx`, `LoteScreen.tsx` e `Overlays.tsx`, 32–35 estados vazios, 36–39 em `SyncStates.tsx` e `PapeleraScreen.tsx`, 40–43 em `DatosScreens.tsx`, 45 em `InstalarIphoneSheet.tsx`, e 47–51 desktop em `FinanzasDesktop.tsx`, `ResumenDesktop.tsx`, `PerfilDesktop.tsx`, `RegistroScreen.tsx` modal e `LoteDesktop.tsx`). As refs **46/46b** (ícone adaptativo e splash Android) entram na **F2**.

**F3 Back-end implementado e validado em ambiente local:**

- Telas `16–18` (entrar, recuperar, confirmar), `OnboardingScreen` passo 2, `LogoutSheet` (`31`) e `BorrarCuentaScreen` (`43`) ligadas ao Supabase Auth (`apps/web/src/data/auth.ts` + `SunContext`).
- `SyncEngine` + `SupabaseRemote` (`packages/data`) conectados ao `SunStore`/`SunContext` (ao abrir autenticado, voltar sinal `online` e após mutações), alimentando `SyncErrorCard` (`37`) e resolução de conflitos em `PapeleraScreen` (`39`).
- Migração SQL `supabase/migrations/20261203000000_profile_report_fields.sql` adicionando `profession`, `city`, `reg_prof`, `ci`, `phone`, `email`, `report_info` e `public.delete_my_account()` (testada no RLS).
- Migração SQL `supabase/migrations/20261203010000_sync_confirmation.sql` adicionando confirmação de cobranças e desempate para marcações concorrentes. Enquanto a função estiver ausente do PostgREST, a gravação de cobranças usa a tabela com confirmação da versão salva. A reconciliação concorrente depende da migração.
- SDK `@sentry/react` ligado via `VITE_SENTRY_DSN` em `apps/web/src/main.tsx`. A variável está configurada na Vercel para Production, Preview e Development e corresponde à chave Default de `kodiac-inc/sun`; três eventos reais de produção recebidos em 08/12 comprovam a entrega.

**F2 Android & Google Play (estrutura pronta em `apps/web/android`):**

- Capacitor `com.kodaapps.sun` (`apps/web/capacitor.config.ts` e `apps/web/android/`), com nomes localizados (`F0-7`: `values`, `values-es`, `values-pt`, `values-pt-rBR`, `values-en`), ícone adaptativo + camada monocromo (`46b`) e splash escuro `#1D1B2C` (`46`).
- Páginas públicas exigidas pela Google Play publicadas na Vercel (`apps/web/public/privacidad.html` e `apps/web/public/borrar.html`, rotas `/privacidad` e `/borrar` em `vercel.json`).

## Próximos passos (ações manuais que exigem conta / SDK local)

1. **Etapa 1 concluída:** PR #32 integrado e publicação web confirmada na Vercel.
2. **Etapa 2 em andamento:** migrações `20261203000000` e `20261203010000` aplicadas no Supabase `jmwykvyumdgeebaefmkx`. As regras de acesso, a conciliação de cobranças e a exclusão em cascata passaram no banco publicado com dados sintéticos em transação revertida. O domínio público e os retornos do app estão configurados. Icaro relatou receber a confirmação. O SMTP próprio está desativado e o serviço padrão do Supabase restringe destinatários a endereços da equipe. O cadastro, confirmação, recuperação e a sincronização passaram no navegador contra Supabase e Mailpit locais. Falta homologar a entrega pública de e-mail. O Sentry já está configurado e teve entrega real confirmada. Preview e Development compartilham o banco de produção. Ensaios de desenvolvimento com dados persistentes usam base local isolada.
3. **Instalação real:** validar PWA em Android e iPhone reais, incluindo reabrir offline e atualizar sem perder dados.
4. **Android e Google Play:** acompanhar a revisão das 15 alterações do `Teste fechado - Alpha` (AAB v3 `605c1c6`, `versionCode 3 / 1.0`), coletar o opt-in contínuo dos 12 testadores por 14 dias após a aprovação e validar fluxos pós-login e uso em aparelho físico.

Sempre: atualize `docs/plan.json` e o painel "Plano Sun Shift" (tema claro) só com fatos comprovados, a cada PR.
