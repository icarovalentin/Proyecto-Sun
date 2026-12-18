# Especificação UX/UI — V11-1: Lembretes 2 h antes (Escopo Web / Preferências)

- **Base inspecionada (somente leitura):** `main` (`6b55ca5` / `2fc9eda`, clone `sun-v11-2-20261217`)
- **Critério oficial (`docs/plan.json`):** *"Notificação antes de cada guardia, reprogramada ao editar ou mover. Feito quando mover uma guardia muda o aviso."*
- **Escopo:** Web (preferências, agendamento lógico/reprogramação e estados de permissão do navegador em `AjustesScreen` e `PerfilDesktop`), sem teste de push em aparelho físico, sem alterar código e **sem empilhar banners** nas telas principais (`Calendario`, `Finanzas`, `Resumen`).

---

## 1. Onde ficam os controles (paridade Mobile + Desktop)

| Tela / Viewport | Local exato | Componente / Estilo Solsticio |
| :--- | :--- | :--- |
| **Ajustes — Mobile (`AjustesScreen.tsx`)** | Seção `AVISOS` (`ajustes.alertsSection`), expandindo o bloco `group` (`borderRadius: 20`, `background: var(--cell)`) que já contém `Recordatorio de guardia` (`prefs.reminderBefore2h`) e `Lote vencido` (`prefs.reminderOverdue`) | Mantém `switchRow` (`sol-switch`) + revela subcontroles inline (janela `2 h antes`, horário silencioso opcional, status de permissão web e prévia do próximo aviso) somente quando `reminderBefore2h === true` |
| **Perfil — Desktop (`PerfilDesktop.tsx`)** | Coluna direita (`aside`), novo card compacto **`AVISOS`** posicionado entre `APARIENCIA` e `TUS DATOS` | Card `padding: 18`, `borderRadius: 24`, `background: var(--cell)`, `eyebrow` `AVISOS`, mesmos switches (`sol-switch`) e bloco inline de status/próximo aviso |
| **Telas operacionais (`Calendario`, `Finanzas`, `Resumen`)** | **Nenhum banner de permissão ou lembrete** | Preserva EX-9, `BillingAlertBanner` (V11-6) e alertas de descanso (V12-3) sem empilhamento |

---

## 2. Anatomia do bloco `AVISOS` (quando ativo)

```
AVISOS
┌──────────────────────────────────────────────┐
│  Recordatorio de guardia             [ ON ]  │
│  2 horas antes de empezar cada guardia       │
├──────────────────────────────────────────────┤
│  ANTELACIÓN                                  │
│  [ 2 h antes ]  (padrão V11-1)               │
│  Si editás o movés una guardia, el aviso se  │
│  reprograma automáticamente.                 │
├──────────────────────────────────────────────┤
│  Horario silencioso (opcional)       [ OFF ] │
│  Evita avisos en el rango que elijas         │
│  (quando ON: [ Desde 22:00 ] [ Hasta 07:00 ])│
├──────────────────────────────────────────────┤
│  ✓ Próximo aviso: hoy 17:00 · IPS (19:00)    │
│    (ou estado de permissão web abaixo)       │
├──────────────────────────────────────────────┤
│  Lote vencido                        [ ON ]  │
│  Si pasó el día de pago y no marcaste cobrado│
└──────────────────────────────────────────────┘
```

### 2.1 Detalhes de cada controle
1. **Toggle principal (`Recordatorio de guardia`):**
   - Usa o switch nativo do Solsticio (`role="switch"`, `aria-checked={prefs.reminderBefore2h}`, `className="sol-switch"`).
   - **Ao ligar no web:** se `typeof Notification !== 'undefined'` e `Notification.permission === 'default'`, solicita permissão a partir do clique do usuário. Salva `reminderBefore2h: true` mesmo se o navegador negar ou não suportar (mantendo a preferência pronta para outros dispositivos), exibindo imediatamente o status honesto inline.
2. **Janela `2 h antes` e reprogramação visível:**
   - Padrão fixo/inicial **`120 min` (`2 h antes`)** cumprindo `V11-1`.
   - Subtexto explícito: *"Si editás o movés una guardia, el aviso se reprograma automáticamente."*
   - **Prévia do próximo lembrete programado:** linha compacta calculada em tempo real a partir das guardias futuras não excluídas (`start - 2h`, respeitando horário silencioso se ativo), ex.: `Próximo aviso: jue 19 dic, 17:00 · IPS (guardia 19:00)`. Ao editar ou mover a guardia no calendário/registro, essa linha reflete imediatamente o novo horário — provando visualmente o critério *"mover uma guardia muda o aviso"* no escopo web.
3. **Horário silencioso opcional (`reminderQuietEnabled`, `reminderQuietStart`, `reminderQuietEnd`):**
   - Padrão **`false`** (desligado, para nunca silenciar por engano lembretes de guardias noturnas comuns na rotina médica).
   - Quando ligado, exibe dois inputs de hora compactos (`type="time"`, `height: 40`, `borderRadius: 14`, `background: var(--soft)`, `color: var(--ink)`, padrão `22:00` → `07:00`) e nota curta indicando se o próximo lembrete foi pulado/silenciado por cair nessa faixa.

---

## 3. Estados de permissão web (inline, sem empilhar banners)

Exibido dentro do próprio card `AVISOS` logo abaixo das opções de lembrete (apenas quando `reminderBefore2h === true`):

| Estado (`Notification.permission`) | Visual e tokens | Ação / Texto | Semântica ARIA |
| :--- | :--- | :--- | :--- |
| **`granted`** (permitido) | Card inline `borderRadius: 16`, `padding: 10px 12px`, `background: var(--ok-bg)`, `color: var(--ok-dark)`, ícone `check` em `var(--ok-icon)` | Mostra próximo aviso agendado (*"Próximo aviso: {when} · {inst}"*) ou *"Avisos activos · Sin guardias próximas."* | `role="status"` + `aria-live="polite"` |
| **`default`** (ainda não autorizado) | Card inline `background: var(--soft)`, `color: var(--ink)` + botão pill `Permitir avisos` (`background: var(--ink)`, `color: var(--bg)`, `height: 36`, `borderRadius: 18`) | Convida a ativar permissão do navegador em 1 clique | `role="status"` |
| **`denied`** (bloqueado no navegador) | Card inline `background: var(--warn-bg)`, `color: var(--warn-ink)`, ícone `alert` | *"Notificaciones bloqueadas en este navegador. Habilitalas desde los ajustes del sitio (ícono de candado) para recibir avisos."* (sem botão morto) | `role="status"` + `aria-live="polite"` |
| **Não suportado** (navegador sem `Notification` API) | Card inline `background: var(--soft)`, `color: var(--muted)`, ícone `info` | *"Este navegador no admite notificaciones web. Tu preferencia queda guardada para cuando uses un dispositivo compatible."* | `role="status"` |

---

## 4. Tokens claro/escuro AA/AAA (zero hex fixo)

Todos os estilos devem usar **exclusivamente** variáveis CSS já declaradas em `apps/web/src/styles.css` (`:root` e `[data-theme='dark']`):

| Elemento | Fundo | Texto / Ícone | Borda | Contraste (Claro / Escuro) |
| :--- | :--- | :--- | :--- | :--- |
| Card `AVISOS` (mobile e desktop) | `var(--cell)` | Título `var(--ink)` / Sub `var(--muted)` | Divisória `var(--line-soft)` | AAA (> 12:1) / AA (>= 4.5:1) |
| Inputs de horário silencioso (`type="time"`) | `var(--soft)` | `var(--ink)` | `1.5px solid var(--line)` | AAA (> 10:1) |
| Status `granted` + próximo aviso | `var(--ok-bg)` | `var(--ok-dark)` / ícone `var(--ok-icon)` | `none` | AA/AAA (>= 7:1) |
| Status `default` (pendente) | `var(--soft)` | `var(--ink)` | `none` | AAA (> 10:1) |
| Botão `Permitir avisos` | `var(--ink)` | `var(--bg)` | `none` | AAA (> 12:1) |
| Status `denied` (bloqueado) | `var(--warn-bg)` | `var(--warn-ink)` | `none` | AA (>= 4.5:1) |
| Status não suportado | `var(--soft)` | `var(--muted)` | `none` | AA (>= 4.5:1) |
| Foco de teclado | — | — | `outline: 2px solid var(--sol); outline-offset: 2px` | AA não-texto (>= 3:1) |

---

## 5. Acessibilidade (ARIA e teclado)

- Switches (`Recordatorio de guardia`, `Horario silencioso`, `Lote vencido`): `role="switch"`, `aria-checked={on}`, `aria-label` e `aria-describedby` apontando para o subtítulo explicativo.
- Inputs de horário silencioso: `<label htmlFor="...">` explícitos (`Desde` / `Hasta`) e agrupados em `role="group"` com `aria-label={t.t('reminders.quietRangeLabel')}`.
- Bloco de status de permissão e próximo aviso: `role="status"` com `aria-live="polite"` para anunciar mudanças após conceder/negar permissão ou alternar horário silencioso sem roubar o foco.
- Ordem de tabulação natural de cima para baixo; zero armadilhas de foco.

---

## 6. Chaves i18n `es-PY` sugeridas (`packages/i18n/src/es-PY.ts`)

```ts
'reminders.windowLabel': 'ANTELACIÓN',
'reminders.window2h': '2 horas antes',
'reminders.rescheduleHint': 'Si editás o movés una guardia, el aviso se reprograma automáticamente.',
'reminders.quietTitle': 'Horario silencioso',
'reminders.quietSub': 'No enviar avisos durante este horario',
'reminders.quietRangeLabel': 'Rango de horario silencioso',
'reminders.quietFrom': 'Desde',
'reminders.quietTo': 'Hasta',
'reminders.quietSkippedNote': 'El próximo aviso cae en horario silencioso y no sonará.',
'reminders.nextScheduled': 'Próximo aviso: {when} · {inst} (guardia {start})',
'reminders.noneScheduled': 'Avisos activos · No tenés guardias próximas para recordar.',
'reminders.permDefaultTitle': 'Falta activar permisos en este navegador',
'reminders.permDefaultCta': 'Permitir avisos',
'reminders.permDenied': 'Notificaciones bloqueadas en este navegador. Habilitalas en los ajustes del sitio para recibir avisos.',
'reminders.permUnsupported': 'Este navegador no admite notificaciones web. Tu preferencia queda guardada para dispositivos compatibles.',
```

---

## 7. Checklist rápido para implementação (Flash) e QA (Questão)

- [ ] Paridade entre `AjustesScreen` (mobile) e `PerfilDesktop` (desktop) para o bloco `AVISOS`.
- [ ] Mover ou editar uma guardia atualiza imediatamente o cálculo/prévia do próximo aviso (`start - 2h`).
- [ ] Estados `granted`, `default`, `denied` e `unsupported` renderizam inline no card `AVISOS`, sem adicionar banners em Calendario, Finanzas ou Resumen.
- [ ] Horário silencioso padrão desligado (`false`); quando ativo, suprime avisos dentro da faixa configurada.
- [ ] Zero hex fixo; contraste AA/AAA verificado no tema claro e escuro; `role="switch"` e `role="status"` presentes.
