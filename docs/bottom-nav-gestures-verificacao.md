# Barra inferior e gestos: verificação desta entrega

Branch `feat/bottom-nav-gestures-ux`, rebaseada sobre `origin/main` em `247d42f3951a4b834f5678bd836fb3087825c1a8` (merge do PR #47).
Spec de origem: `C:/Users/Kodiac/OpenBot/Shared/ux-gestos-barra-inferior-20261207/SPEC.md`.

## O que mudou

Três lacunas reais, todas com teste antes da correção:

1. Foco mudando durante o gesto não cancelava de forma confiável. O guard anterior só olhava o foco no instante do `touchmove`/`touchend`, então foco que saía e voltava ao original entre os dois eventos ainda navegava, e trocar o foco de um item da barra para outro também passava. Agora existe um `focusin` que registra a troca no momento em que ela acontece, com uma âncora móvel e um cancelamento latched: uma vez que o foco sai, o gesto e a animação de settle seguem cancelados até a sessão terminar. Foco que chega à barra vindo de fora continua navegando, que é o resultado normal de tocar num link; troca entre itens da barra com foco inicial já num item cancela.
2. Foco solto para o corpo da página (`blur()`, `relatedTarget` nulo) escapava do `focusin` quando a âncora estava fora da barra: o `focusout` só agia se o elemento que perdeu o foco estivesse dentro da barra, então `blur()` de um botão da página e o retorno dele antes do release, ou durante o settle, ainda navegavam. O `focusout` agora cancela sempre que o foco cai para o corpo, independentemente de onde o elemento estava; a restrição de origem foi removida.
3. A região de anúncio não era atômica. `.sol-screen-swipe-live` agora tem `aria-atomic="true"`.

Efeito colateral aceitável do item 2: se a janela inteira perde o foco durante o gesto, o `focusout` também chega com `relatedTarget` nulo e o gesto cancela e volta ao lugar, em vez de navegar.

Nada mais mudou. Contrato preservado: cinco destinos, Calendario terceiro slot, Equipos travado, swipe adjacente sem wrap, limiares de commit, scroll vertical, safe areas, reduced motion e a região polite existente.

## Medições que dispensaram mudança de CSS

Todas feitas no navegador, com a fixture `apps/web/test/browser/undo-integration.html` servida pelo Vite.

| Cenário                     | Alvo menor | Overflow horizontal | Calendario central |
| --------------------------- | ---------- | ------------------- | ------------------ |
| 320 x 568                   | 50.2 x 56  | não                 | sim                |
| 390 x 844                   | 67 x 56    | não                 | sim                |
| 200% (layout 160px, reflow) | 58 x 56    | não                 | não, por desenho   |

Alvos medidos com `getBoundingClientRect()`, todos acima de 44px. A regra `@container (max-width: 300px)` já entrega 44px de orb, grid de 2 colunas e nenhum overflow, então targets, reflow e ARIA estrutural ficaram como estão.

## Verificação no navegador

- Swipe para a esquerda em 320px: `#/calendario` para `#/equipos`, uma navegação, `touchend` com `defaultPrevented` verdadeiro.
- Tap independente logo depois: `#/equipos` para `#/finanzas`, sem clique fantasma da barra.
- Foco movido para fora durante o gesto: nenhuma navegação.
- Foco que sai da barra e volta ao original antes do release: permanece em `#/calendario`, `touchend` com `defaultPrevented` verdadeiro.
- Foco que troca de Calendario para Perfil antes do release: permanece em `#/calendario`.
- Foco que chega à barra vindo de fora durante o gesto: navega para `#/equipos`, como esperado para um toque normal.
- Âncora fora da barra, `blur()` para o corpo e retorno ao mesmo botão antes do release: permanece em `#/calendario`, painel volta a `transform` vazio, nenhum anúncio.
- Âncora fora da barra, `blur()` para o corpo e retorno durante a animação de settle: permanece em `#/calendario`, nenhuma navegação.
- `prefers-reduced-motion: reduce`: navegação imediata, sem transform, `aria-atomic` verdadeiro, anúncio `Equipos`.

Repetidos no head desta entrega, com a fixture servida pelo Vite em 320x568 e foco real movido via `blur()`/`focus()`: swipe normal, as quatro situações de foco listadas acima (inclusive as duas novas de `blur()` para o corpo) e `prefers-reduced-motion`.

## Comandos e resultado

Resultado final no head desta entrega, já rebaseado sobre `247d42f`:

- `npx vitest run` em `apps/web`: 48 arquivos, 313 testes, todos passam. A contagem é do pacote web; o arquivo novo contribui com 25 desses testes.
- `npx vitest run --config vitest.offline-worker.config.ts`: 3 testes, passam.
- `npx tsc -p apps/web/tsconfig.json --noEmit`: limpo.
- `npx eslint .`: limpo.
- `npx prettier --check .`: limpo.

Prova de mutação do guard de foco: com o componente anterior no lugar, `test/bottom-nav-gestures.test.tsx` fica em 19/21 e falha exatamente em "stays cancelled when focus leaves and comes back to where it started" e "cancels when focus swaps between bar items before the release", ambas com `['equipos']` contra `[]` esperado. Com o ajuste, 21/21.

Prova de mutação do `focusout` sem destino: com o guard `if (!bar?.contains(event.target))` restaurado sobre o head `627f83b`, o arquivo fica em 23/25 e falha exatamente em "cancels when an outside anchor drops focus to the body and returns before release" e "cancels when an outside anchor drops focus to the body and returns during settle", ambas com `['equipos']` contra `[]` esperado. Sem o guard, 25/25.

## Pendências, não verificadas

- Zoom real do navegador: simulado pelo layout de 160px, não pelo controle de zoom.
- Safe area real e aparelho físico: pendente.
- TalkBack e leitor de tela em Android real: pendente.
- Build Android, assinatura e publicação: fora do escopo desta entrega.
