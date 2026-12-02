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

## Próximos passos

Front (antes do back):

1. **Telas novas e PDF:** outra thread do projeto ("Desenhar telas faltantes e PDF") desenha e implementa as telas que não existem na referência (conta, onboarding 4 e 5, guardia existente, avisos, confirmações, estados vazios, erros, perfil, desktop) e o **PDF por instituição (F1-9)**, com gráficos dos ganhos do mês e os dados da pessoa e do lugar de trabalho. Não mexa nessas telas sem combinar.
2. **F1-8 Funções da v1.0:** notas, duplicar, vista de lista e antiguidade de cobranças já existem no código; falta conferir no app e marcar no plano.
3. **F1-12 PWA e iPhone:** ícones PNG, metas de iPhone e `public/sw.js` (registrado só no build de produção em `src/main.tsx`) prontos; o app abre sem conexão depois da primeira visita. Falta a dica "Adicionar à Tela de Início" no iPhone (é tela nova, fica com a thread das telas novas) e testar a instalação em Android e iPhone reais. Ao mudar o que o app precisa offline, suba `CACHE` em `sw.js`.
4. Testes: só os mais necessários. Os testes mais amplos o Icaro faz com outra IA.

Back (depois do front): 4. **F3** login, sync, backup na nuvem, feriados remotos, apagar conta, importar o protótipo, monitoramento de erros.

Sempre: atualize `docs/plan.json` e o painel "Plano Sun Shift" (tema claro) só com fatos comprovados, a cada PR.
