# Barra inferior e gestos: verificação desta entrega

Branch `feat/bottom-nav-gestures-ux`, cortada de `origin/main` em `ae5514f32b5db34057151d033df928fe3179e1cd`.
Spec de origem: `C:/Users/Kodiac/OpenBot/Shared/ux-gestos-barra-inferior-20261207/SPEC.md`.

## O que mudou

Duas lacunas reais, ambas com teste antes da correção:

1. Foco saindo da barra antes do release ainda navegava. `focusAtStart` passou a ser guardado no início do gesto e `focusLeftGesture` cancela quando o foco ativo está fora da barra, no `touchmove` e no `touchend`. Foco que vai para dentro da barra continua navegando, que é o resultado normal de tocar num link.
2. A região de anúncio não era atômica. `.sol-screen-swipe-live` agora tem `aria-atomic="true"`.

Nada mais mudou. Contrato preservado: cinco destinos, Calendario terceiro slot, Equipos travado, swipe adjacente sem wrap, limiares de commit, scroll vertical, safe areas, reduced motion e a região polite existente.

## Medições que dispensaram mudanca de CSS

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
- `prefers-reduced-motion: reduce`: navegação imediata, sem transform, `aria-atomic` verdadeiro, anúncio `Equipos`.

## Comandos e resultado

- `npx vitest run`: 47 arquivos, 294 testes, todos passam (18 no arquivo novo).
- `npx vitest run --config vitest.offline-worker.config.ts`: 3 testes, passam.
- `npx tsc -p apps/web/tsconfig.json --noEmit`: limpo.
- `npx eslint .`: limpo.
- `npx prettier --check .`: limpo.

## Pendências, não verificadas

- Zoom real do navegador: simulado pelo layout de 160px, não pelo controle de zoom.
- Safe area real e aparelho físico: pendente.
- TalkBack e leitor de tela em Android real: pendente.
- Build Android, assinatura e publicação: fora do escopo desta entrega.
