# Passagem de trabalho (F1, telas Solsticio)

Atualizado em 02/12/2026. Leia junto com [AGENTS.md](../AGENTS.md).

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

## Próximos passos (na ordem do plano)

1. **F1-7 Onboarding:** portar `12-onboarding-1-bienvenida.html`, `13-onboarding-2-cuenta.html` e `14-onboarding-3-institucion.html` 1:1, depois "primeira guardia com cálculo ao vivo" e sucesso.
2. **F1-8 Funções da v1.0:** notas, duplicar guardia, vista de lista, antiguidade de cobranças.
3. **F1-9 PDF por instituição** (o botão PDF do Lote já existe).
4. **F1-12 PWA e iPhone.**
5. Atualizar `docs/plan.json` e o painel "Plano Sun Shift" (tema claro) só com fatos comprovados, a cada PR.
