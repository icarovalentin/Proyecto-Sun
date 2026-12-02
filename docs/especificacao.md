# Sun Shift — Especificação do produto

Documento de referência. Descreve o estado final do que está planejado, sem histórico de decisões.

> Texto enviado por Icaro Valentin em 02/12/2026. É a fonte de verdade do produto. Onde o plano (`plano.html` / `plan.json`) ainda diverge, a divergência está listada nas decisões abertas do painel.

---

## 1. Definição

**Sun Shift** é um aplicativo web e Android para profissionais que trabalham por guardias (plantões) em múltiplas instituições e precisam controlar duas coisas ao mesmo tempo: **quando trabalharam** e **quanto lhes devem**.

Substitui o controle feito em papel e em notas soltas do celular.

**Usuário-alvo:** profissionais de saúde — médicos e enfermeiros — que fazem guardias em vários lugares simultaneamente. Qualquer profissional pago por plantão se encaixa, mas o foco inicial é saúde.

**Plataformas:** web instalável (PWA) e Android nativo empacotado para Play Store.

**Modelo de negócio:** o MVP é individual e 100% gratuito. A função **Equipos**, destinada a instituições, é a opção paga e pertence à v2. Está apartada do escopo atual.

---

## 2. País, idioma e moeda

O MVP é exclusivo por enquanto do **Paraguai**.

| Item | Valor |
|---|---|
| País | PY |
| Idioma | espanhol do Paraguai, com voseo (`es-PY`) |
| Moeda | guarani, `PYG`, símbolo `₲` |
| Decimais | **0** |
| Separador de milhar | ponto |
| Formato | `₲ 1.200.000` |
| Fuso | `America/Asuncion` |

A arquitetura de i18n é orientada a configuração de país: idioma, moeda, decimais, separador, fuso e calendário de feriados saem de uma tabela, nunca de texto hardcoded nas telas. Brasil (`pt-BR` / `BRL`) e Argentina (`es-AR` / `ARS`) existem na configuração como entradas desabilitadas, marcadas "próximamente". Adicionar um país é acrescentar uma linha e seus feriados, sem alterar componentes.

---

## 3. Instituições

O usuário trabalha em vários lugares. Cada instituição é uma entidade de primeira classe com:

- `name` — nome do lugar
- `color` — cor própria, usada em todo o calendário e nos gráficos
- `rates` — as tarifas por hora (seção 4)
- `times` — horários padrão de diurna e noturna
- `diaPago` — dia habitual de pagamento, de 1 a 28

**As tarifas são pessoais e privadas de cada usuário.** Duas enfermeiras no mesmo hospital podem receber valores diferentes; cada uma configura o que ganha naquele lugar. Não existe tabela de tarifas compartilhada entre usuários.

Os horários padrão são editáveis por instituição, para casos que trabalham fora do 7–19 / 19–7.

---

## 4. Tarifas e honorários

### 4.1 Unidade base

A unidade base é **₲ por hora**. Não existe valor por plantão.

### 4.2 As seis tarifas

Cada instituição tem até **6 valores por hora**, nesta ordem:

| | Semana | Fim de semana | Feriado |
|---|---|---|---|
| ☀ **Diurna** | obrigatória | opcional | opcional |
| ☾ **Noturna** | opcional | opcional | opcional |

Somente a **base (diurna/semana)** é obrigatória. Campo vazio **herda a base**. Se numa instituição o pagamento é igual todos os dias, preenche-se apenas a base.

### 4.3 Classificação automática

**Jornada** é determinada pela hora de início:

- início entre **07:00 e 18:59** → diurna
- qualquer outro horário → noturna

O usuário não escolhe diurna/noturna. Ele marca o bloco e o sistema de maneira logica deduz.

**Tipo de dia** vem da data, com precedência:

```
feriado > fim de semana > dia de semana
```

Um sábado que é feriado paga tarifa de feriado.

### 4.4 Blocos

Existem apenas blocos de **12 horas**:

- **diurna:** 07:00 → 19:00
- **noturna:** 19:00 → 07:00 do dia seguinte

Uma jornada de **24 horas (7→7)** é registrada como **duas guardias de 12h consecutivas**. Não é uma categoria própria nem tem tarifa própria.

A noturna cruza a meia-noite. O tipo de dia é sempre o **dia de início**: sexta 19:00 → sábado 07:00 começa na sexta, portanto paga tarifa de dia de semana. No calendário a guardia aparece no dia em que começa, com indicação `+1 dia`.

### 4.5 Cálculo

```
honorário = tarifa/h × horas do bloco
```

Exemplos com a configuração real de IPS Ingavi (diurna 50/58/80 mil, noturna 60/68/90 mil):

| Caso | Cálculo | Total |
|---|---|---|
| Diurna, terça comum, 12h | 50.000 × 12 | ₲ 600.000 |
| Diurna, Caacupé, 12h | 80.000 × 12 | ₲ 960.000 |
| Noturna, Caacupé, 12h | 90.000 × 12 | ₲ 1.080.000 |
| **24h em Caacupé** | 960.000 + 1.080.000 | **₲ 2.040.000** |

### 4.6 A foto

O valor calculado é **sugerido e editável**. O que se persiste é uma **foto do momento**: tarifa usada, tipo de dia detectado, horas e monto final.

Consequências:

1. Alterar a tarifa em março **não modifica** as guardias de janeiro.
2. Se a instituição paga um valor redondo que não divide inteiro por 12 — por exemplo ₲ 1.000.000 ÷ 12 = 83.333,33 — o usuário ajusta o monto final manualmente e esse número exato é o que conta. Não há decimais nem arredondamento retroativo.

O campo `amount` é o único que alimenta todos os totais do sistema.

---

## 5. Feriados do Paraguai

**Fixos:**

| Data | Feriado |
|---|---|
| 1/1 | Año Nuevo |
| 1/3 | Día de los Héroes |
| 1/5 | Día de los Trabajadores |
| 14/5 e 15/5 | Independencia Nacional |
| 12/6 | Paz del Chaco |
| 15/8 | Fundación de Asunción |
| 29/9 | Victoria de Boquerón |
| 8/12 | Virgen de Caacupé |
| 25/12 | Navidad |

**Móveis:** Quinta-feira Santa e Sexta-feira Santa, calculadas a partir da Páscoa pelo algoritmo de Meeus/Jones/Butcher. Em 2026: Páscoa 5/4, Quinta 2/4, Sexta 3/4.

Os feriados ficam visíveis no calendário. Estão previstos como tabela remota editável, para que mudanças por decreto não exijam atualização do aplicativo.

esses dados tem que ser adaptados todos os anos, para os feriados das datas.

---

## 6. Recebimento

A instituição **soma todas as guardias do mês** e deposita um valor único. O usuário recebe e marca como pago.

### 6.1 Lote mensal

A unidade de cobrança é o **lote mensal por instituição**, identificado por `instituição + período (YYYY-MM)`.

**O lote pendente não é armazenado — é calculado** a partir das guardias. Se uma guardia esquecida de janeiro é adicionada depois, ela entra automaticamente no lote de janeiro.

O registro de `Cobro` só é criado quando o usuário marca como recebido.

### 6.2 Ao marcar cobrado

Registra-se: **data do pagamento**, **valor recebido** (caso difira do total) e **nota**.

### 6.3 Bloqueio

**Lote cobrado bloqueia a edição das suas guardias.** Para corrigir algo, primeiro desmarca-se o recebimento, edita-se, e marca-se novamente. O histórico financeiro nunca muda por acidente.

### 6.4 Antigüidade

Cada instituição tem `diaPago`. O vencimento é esse dia do mês seguinte ao trabalhado: novembro + dia 5 → vence 5 de dezembro.

Estados exibidos:

- **Vence em X dias** — em prazo
- **Atrasado X dias** — passou do vencimento
- **✓ Cobrado** — recebido, com data

### 6.5 Pagamento parcial

Fora do MVP. Se pagarem metade, registra-se na nota. Parciais reais ficam para versão posterior.

---

## 7. Calendário

É a **tela inicial** e o **botão central elevado** da barra de navegação.

- Agenda única com todas as instituições, cada uma com sua cor
- Filtro para ver tudo ou apenas uma instituição
- Chips de guardia mostram jornada (☀/☾), valor e cadeado se o lote já foi cobrado
- Feriados marcados
- **Arrastar uma guardia para outro dia** para movê-la, com desfazer

### 7.1 Conflitos

O sistema **informa, nunca bloqueia**:

| Situação | Resposta |
|---|---|
| Sobreposição real de horário | alerta vermelho forte, botão "Guardar igual" |
| Mesmo dia, sem sobreposição | aviso âmbar suave: jornadas seguidas |
| Dia livre | confirmação positiva |

O usuário sempre pode salvar. Pode haver caso legítimo ou correção intencional.

---

## 8. Navegação e telas

Barra inferior de **5 posições**, nesta ordem:

| # | Tela | Conteúdo |
|---|---|---|
| ① | **Resumen** | KPIs, meta mensal, gráficos, exportação |
| ② | **Guardias & Finanzas** | as duas funções numa página só |
| ③ | **Calendario** | central elevado, é o lar |
| ④ | **Equipos** 🔒 | função paga futura, apenas expectativa |
| ⑤ | **Perfil** | usuário, instituições, ajustes, backup |

**O botão "+" flutuante aparece exclusivamente no Calendario.** Nas outras quatro abas não existe.

Em desktop a mesma estrutura migra para menu lateral esquerdo, mantendo a regra do "+".

### 8.1 Guardias & Finanzas

Uma página, duas lentes, com contexto financeiro permanente no topo:

- **Chips de período:** Todos + meses disponíveis
- **Três KPIs fixos:** Generado / Cobrado / Pendiente — visíveis nas duas lentes
- **Seletor de lente:** 📋 Guardias | 💰 Finanzas

**Lente Guardias:** busca em tempo real, filtro por instituição, ordenação por data ou valor, seleção múltipla com desfazer. As guardias vêm **agrupadas por instituição e mês**; cada grupo mostra subtotal, estado de cobrança e a ação "Cobrar lote" ou "Desmarcar" no mesmo lugar.

**Lente Finanzas:** cartão "te deben neste período", filtros com contagem (Todos / Em prazo / Atrasados / Cobrados) e cartões de lote que **expandem inline** para mostrar as guardias que os compõem.

**Navegação cruzada:** "Ver en Finanzas" desde um grupo salta para a lente Finanzas com o lote expandido; "Abrir en lente Guardias" desde um lote salta já filtrado por instituição e mês.

### 8.2 Registro de guardia

**Tela completa**, com seta de voltar. Não é folha inferior.

Fluxo: instituição → data → bloco de 12h (☀/☾) → horários e monto se preenchem sozinhos → revisão e edição opcional → salvar.

Preview grande do honorário, badges de jornada e tipo de dia, zona de conflitos, campo de nota, botão de reset para o valor sugerido.

### 8.3 Onboarding

Wizard guiado suave, passo a passo: boas-vindas → conta (Google ou email) → primeiro local de trabalho com tarifa base → primeira guardia com cálculo em vivo → sucesso.

### 8.4 Resumen

KPIs do mês, meta mensal editável com barra de progresso, gráfico de 6 meses (gerado vs cobrado), receita por instituição, receita por tipo de dia, estatísticas (% noturnas, instituição top, guardias em feriado) e exportação.

### 8.5 Perfil

Cartão de usuário editável (nome, email, profissão, cor do avatar). **Instituições dentro do Perfil** — listar, criar, editar as 6 tarifas, horários, dia de pagamento, excluir. Ajustes de tema, país/moeda, lembretes. Backup e importação.

### 8.6 Equipos

Tela de expectativa com cadeado. Título "Equipos para instituciones", subtítulo "La función paga de Sun Shift — en construcción", badge "Plan de equipos · v2". Lista o que virá: admin cria e convida por link, calendário institucional com atribuição por função, troca de guardias entre membros, fechamento do mês com ordens de pagamento. Botão "avisarme cuando esté disponible".

**Nada de Equipos construído dentro.** O modelo de dados permite agregá-lo depois sem quebrar nada.

---

## 9. Funcionalidades complementares

Escopo aprovado, agrupado por versão de entrega:

**v1.0** — notas por guardia · duplicar guardia · PDF por instituição para conferência com tesouraria · antigüidade de cobranças · feriados visíveis · vista de lista

**v1.1** — lembretes push 2h antes · modo escuro · metas de receita · estatísticas · widget Android

**v1.2** — foto do comprovante · recorrências complexas · alertas de descanso · export CSV/Excel

---

## 10. Arquitetura

**Offline-first.** Tudo é salvo primeiro no dispositivo. Funciona 100% sem sinal. Nenhuma tela essencial exige internet.

**Sincronização.** Ao recuperar conexão, as mudanças sobem sozinhas. A mesma conta no celular e na web produz os mesmos dados.

**Conta:** login Google. **Backup:** arquivo na pasta do aplicativo no Google Drive do próprio usuário.

**Resolução de conflito:** última escrita ganha por `updatedAt`, com aviso ao usuário e lixeira para recuperados.

### 10.1 Modelo de dados

Entidades: `Usuario`, `Institución`, `Guardia`, `Cobro`, `País`, `Feriado`.

Todos os registros carregam: `id` (UUID gerado no dispositivo), `createdAt`, `updatedAt`, `deletedAt`.

**Soft delete:** apagar é marcar, não destruir — assim a exclusão offline também sincroniza.

### 10.2 Domínio

O núcleo de cálculo é TypeScript puro, sem DOM e sem rede, em `packages/core`:

| Módulo | Responsabilidade |
|---|---|
| `types` | contratos: Jornada, TipoDia, Guardia, Cobro, Batch |
| `time` | minutos, horas, meia-noite, intervalos |
| `money` | guarani sem decimais |
| `holidays` | feriados PY fixos + Páscoa móvel |
| `rates` | `jornadaOf`, `rateFor`, `preview`, `split24` |
| `conflicts` | `conflictsFor` — sobreposição e mesmo dia |
| `batches` | `buildBatches`, `isLocked`, `dueDate`, `totalDebt` |
| `schema` | UUID, soft delete, validação, resolução de conflito |

### 10.3 Rota técnica

**PWA + Capacitor.** Um código: a web é instalável, o Android é empacotado para Play Store.

| Necessidade | Ferramenta |
|---|---|
| Código e CI | GitHub + Actions |
| Hosting web | Cloudflare Pages |
| Banco e auth | Supabase (Postgres + RLS por usuário) |
| Login | Google Identity |
| Backup | Drive API |
| Android | Android Studio + Capacitor |
| Persistência local | IndexedDB na web, SQLite no nativo |
| Erros | Sentry |

Tudo em tier gratuito. A conta de Play Console está aprovada.

---

## 11. Fora do escopo

Equipos (paga, v2) · iOS · outros países e moedas ativos · parciais reais · tabela de tarifas compartilhada.

O modelo de dados e o i18n estão preparados para agregar tudo isso sem ruptura.

---

## 12. Estado de implementação

**Repositório:** `github.com/icarovalentin/Proyecto-Sun`

**Pendências abertas:**

O prazo de teste fechado do Google não começou: contas pessoais novas exigem **12 testers com opt-in contínuo por 14 dias** antes de liberar produção.
