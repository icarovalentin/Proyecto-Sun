# Passagem de trabalho (F1, telas Solsticio)

Atualizado em 02/12/2026. Leia junto com [AGENTS.md](../AGENTS.md).

## Ordem do trabalho: front primeiro, back depois

Decisão do Icaro (02/12/2026): o **front fica 100% pronto antes do back**. Todas as telas da referência, idênticas, funcionando com os dados no aparelho (IndexedDB), sem login, sem sync e sem servidor. Só depois vem o back: Supabase, login (Google e e-mail), sincronização, backup na nuvem, apagar conta e funções no servidor. Se você é a IA que assumiu depois de mim e o front já está pronto, **trabalhe só no back** e não mude o visual das telas: ligue as telas existentes à lógica nova (ex.: os botões de conta do onboarding e da seção CUENTA de Ajustes, e "Copia en la nube").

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

- Registro: o botão diz **"Guardar igual"** quando há sobreposição (regra R7). Os campos extras (24 h, outra data, horários, valor, nota) ficam em "MÁS OPCIONES", abaixo do botão.
- Calendário: o cartão do dia selecionado, mover e desfazer seguem o estilo da referência, mas não estão desenhados nela.
- Perfil: tocar no nome abre o formulário do perfil. A pílula de sincronização diz "En este dispositivo" (ainda não há conta na nuvem).
- Institución: "Eliminar" aparece abaixo do dia de pago, só ao editar. Os horários são campos de hora nativos invisíveis sobre o texto "07:00 → 19:00".
- Ajustes: sem login e sem sync, a seção TUS DATOS mostra exportar e importar JSON em vez de "Copia en la nube", PDF e CSV; a seção CUENTA mostra o modo sem conexão. Os interruptores de avisos só salvam a preferência (as notificações vêm depois do MVP).
- Nome da instituição no Resumen: tom escuro (`instInk`) no claro, cor pura no escuro.

## Onboarding (F1-7, pronto)

`src/screens/OnboardingScreen.tsx` porta as refs 12–14. Aparece quando o aparelho não tem instituições nem guardias e `prefs.onboardingDone` é falso. O passo 2 (conta) é visual: Google e "Crear cuenta" mostram que as contas chegam em breve, e o link de baixo diz "Seguir sin cuenta por ahora" (na referência: "Ya tengo cuenta · Entrar"). No back, ligue esses botões ao Supabase Auth e volte o link para o texto da referência.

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

**F1-13 em andamento.** Já no app: **25** (aviso âmbar do mesmo dia, no Registro), **27** (folha "Marcar cobrado" com data e valor recebido, no Lote), **28** (diálogo de desmarcar cobro), **29** (diálogo de excluir guardia + toast "Deshacer" no Calendário, via `ui/undo.ts`) e **30** (diálogo de excluir instituição com contagem; `store.removeInstitution` agora apaga também as guardias e recusa se houver lote cobrado). As peças de `sol.py` estão portadas 1:1 em `apps/web/src/components/Overlays.tsx` (`SolIcon`, `SolBtn`, `SolLink`, `SolNote`, `SolBanner`, `SolField`, `SolSheet`, `SolDialog`, `Rich` para `<b>` nos textos do catálogo): use-as nas próximas telas. Cores âmbar: `--amb-bg`, `--amb-ink`, `--amb-icon`.

**Falta (F1-13):** todas as outras telas 16–51 (as linhas 25, 27–30 da tabela já foram feitas), cada uma idêntica à sua referência:

| Refs    | O que fazer no app                                                                                                                                                                                                                          |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 16–18   | Telas de conta (entrar, recuperar, confirmar). Sem back ainda: visuais, ligadas ao Supabase Auth na F3.                                                                                                                                     |
| 19–20   | Onboarding passos 4 e 5 em `OnboardingScreen.tsx` (pontinhos passam a 5). Passo 4 usa `store.saveGuardia` e o cálculo de `preview()` do core.                                                                                               |
| 21–23   | Rota nova `guardia` (detalhe): editar → `registro` com `editId`, duplicar → `duplicateId`, excluir → diálogo 29 + `store.removeGuardia` + desfazer com `restoreGuardia`. Bloqueada quando `isGuardiaLocked`.                                |
| 24, 24b | Trocar o cartão do dia selecionado em `CalendarioScreen.tsx` pela folha de baixo (com guardias / dia livre).                                                                                                                                |
| 25      | Aviso âmbar no Registro quando há guardia no mesmo dia sem sobrepor (core: `conflicts.ts`).                                                                                                                                                 |
| 26      | O toast de desfazer já existe; deixar igual à 26.                                                                                                                                                                                           |
| 27–31   | Folha de marcar cobrado (data e valor recebido → `markBatchPaid`), diálogos de desmarcar, excluir guardia, excluir instituição (com contagem), sair (só quando houver conta).                                                               |
| 32–35   | Estados vazios de Calendário, Finanzas, Resumen e Perfil.                                                                                                                                                                                   |
| 36–39   | Sem internet (`navigator.onLine`), falha de sync e conflito (precisam da sync, F3), carregando (`state.ready` falso), lixeira (guardias com `deletedAt`, restaurar).                                                                        |
| 40–43   | Editar perfil (campos novos de `prefs`), nova instituição em branco, dados do informe (`institutionInfo`), copia de seguridad (já há `exportBackupJson`/`importBackupJson`), borrar cuenta (apagar dados locais; na F3 também no Supabase). |
| 45–46   | Dica de instalação no iPhone (Safari, sem `standalone`, respeitar `installTipDismissed`); ícone adaptativo e splash no Capacitor (F2).                                                                                                      |
| 47–51   | Desktop de Finanzas, Resumen, Perfil, Registro (diálogo) e Lote, com `useDesktop()`.                                                                                                                                                        |

Textos novos: só o PDF tem chaves (`pdf.*`) nos 3 catálogos. As telas 16–51 vão precisar de chaves novas (es-PY com voseo, mesmas chaves em pt-BR e en; há teste).

## Próximos passos

Front (antes do back):

1. **F1-13:** implementar as telas 16–51 (tabela acima). O PDF (F1-9) já está pronto.
2. **F1-8 Funções da v1.0:** notas, duplicar, vista de lista e antiguidade de cobranças já existem no código; falta conferir no app e marcar no plano.
3. **F1-12 PWA e iPhone:** ícones PNG, metas de iPhone e `public/sw.js` (registrado só no build de produção em `src/main.tsx`) prontos; o app abre sem conexão depois da primeira visita. Falta a dica "Adicionar à Tela de Início" no iPhone (é tela nova, fica com a thread das telas novas) e testar a instalação em Android e iPhone reais. Ao mudar o que o app precisa offline, suba `CACHE` em `sw.js`.
4. Testes: só os mais necessários. Os testes mais amplos o Icaro faz com outra IA.

Back (depois do front): 4. **F3** login, sync, backup na nuvem, feriados remotos, apagar conta, importar o protótipo, monitoramento de erros.

Sempre: atualize `docs/plan.json` e o painel "Plano Sun Shift" (tema claro) só com fatos comprovados, a cada PR.
