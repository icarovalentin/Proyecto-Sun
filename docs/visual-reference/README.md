# Referência visual · Solsticio

Esta pasta é a fonte de verdade do visual do Sun para quem não consegue abrir o quadro de design privado
(https://claude.ai/artifact/XFHM8Rs1msKK1YvtrraPJB). Tudo aqui saiu desse quadro em 02/12/2026. A direção
**Solsticio** (arquivos `A*` e `Main`) foi aprovada pelo Icaro. Os arquivos `B*` são da proposta "Pulso", que **não** foi
escolhida: ficam só como histórico e não devem guiar a UI.

| Caminho | O que tem |
| --- | --- |
| `png/` | Captura de cada tela Solsticio em 2x (celular 390×844 → 780×1688; desktop 1440×900 e 1024 de largura). |
| `html/` | Cada tela Solsticio como HTML estático e independente (só estilos inline e Google Fonts, sem JS). Abra `html/index.html` para ver a galeria. Os links entre as telas funcionam. É a melhor fonte para copiar medidas exatas. |
| `*.dc.html` | O fonte original de cada prancheta, com os dados de exemplo e a lógica dos estados (por exemplo a regra de cor de cada célula do calendário em `Main.dc.html`). Para abrir, sirva esta pasta com um servidor local (`python3 -m http.server`) e abra o arquivo por ele; `_runtime/` é o que roda as pranchetas e não faz parte do desenho. |
| `canvas.json` | O índice do quadro: páginas, posição de cada prancheta e notas. |

Os textos das telas estão em espanhol do Paraguai, com voseo ("Cargá", "Tenés"). Os dados são de exemplo: Dra. Laura
Giménez, dezembro de 2026 (hoje = 2 de dezembro, feriados em 8 e 25), com as instituições IPS Ingavi, Sanatorio Migone e Hospital de Clínicas.

## Telas

| #   | Arquivo                         | Tela                                                                                                          |
| --- | ------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| 00  | `00-guia-de-estilo`             | Guia de estilo: logo, paleta, cores de instituição, estados do lote, tipografia, botões (veja a nota abaixo)  |
| 01  | `01-calendario`                 | Calendario (início): resumo do mês, próxima guardia, calendário de quadros divididos, barra inferior (veja a nota abaixo) |
| 02  | `02-calendario-oscuro`          | O mesmo calendário no tema escuro                                                                             |
| 03  | `03-registro-guardia`           | Registro de guardia (bloco diurno): relógio de 24 h, instituição, data, bloco, prévia do valor                |
| 03b | `03b-registro-guardia-nocturna` | O mesmo registro no bloco noturno, com o aviso de conflito                                                    |
| 04  | `04-guardias-finanzas`          | Guardias & Finanzas, lente Finanzas: KPIs, lotes por instituição e mês                                        |
| 05  | `05-guardias-lista`             | Guardias & Finanzas, lente Guardias: filtro por instituição, lista por semana                                 |
| 06  | `06-lote-detalle`               | Detalhe do lote (IPS Ingavi, novembro) pendente                                                               |
| 06b | `06b-lote-detalle-cobrado`      | O mesmo lote marcado como cobrado (bloqueado)                                                                 |
| 07  | `07-resumen`                    | Resumen: o "sol do ano", gerado vs cobrado, por instituição                                                   |
| 08  | `08-perfil`                     | Perfil: cartão da usuária, "Mis instituciones", acesso a Ajustes                                              |
| 09  | `09-editar-institucion`         | Editar institución: nome, cor, as 6 tarifas, horários, dia de pagamento                                       |
| 10  | `10-ajustes`                    | Ajustes: tema, país e moeda, avisos, dados (nuvem, PDF, CSV), conta                                           |
| 11  | `11-equipos-bloqueado`          | Equipos bloqueado: "Próximamente · plan pago", "Avisame cuando esté"                                          |
| 12  | `12-onboarding-1-bienvenida`    | Onboarding 1: boas-vindas e país                                                                              |
| 13  | `13-onboarding-2-cuenta`        | Onboarding 2: criar conta (Google ou e-mail)                                                                  |
| 14  | `14-onboarding-3-institucion`   | Onboarding 3: primeira instituição, com prévia da cor no quadro do calendário                                 |
| 15  | `15-escritorio`                 | Desktop com menu lateral, layout fluido (`15-escritorio-1024.png` mostra 1024 px)                             |

Em 17/12/2026 as telas 01 e 02 foram ajustadas à mão para bater com o app aprovado pelo Icaro: sem o botão flutuante
`+`, sem o botão "Hoy" e as setas no topo, e com o ano à direita do mês. No celular o app também diminui os quadros do
calendário para o mês inteiro caber acima da barra inferior, em qualquer altura de tela. Os PNG dessas duas telas ainda
são os de 02/12.

O tema escuro só foi desenhado para o calendário (02). Pelo plano, o modo escuro entra na v1.1. As outras telas no escuro
usam os mesmos tokens da tabela abaixo.

## Telas extra (16–58)

Desenhadas em 02/12/2026 com os mesmos tokens, fontes e peças das telas 00–15. São geradas por
`tools/gen_extra.py` (blocos em `tools/sol.py`, telas em `tools/screens_*.py`) e capturadas por `tools/render.cjs`:

```bash
python3 docs/visual-reference/tools/gen_extra.py && node docs/visual-reference/tools/render.cjs
```

Para mudar uma tela extra, edite o Python e gere de novo (não edite o HTML à mão). Folhas e diálogos mostram a tela de
trás atenuada por um `iframe` da própria referência.

| #   | Arquivo | Tela |
| --- | ------- | ---- |
| 16 | `16-cuenta-entrar` | Cuenta: entrar (Ya tengo cuenta) |
| 17 | `17-cuenta-recuperar` | Cuenta: recuperar contraseña |
| 18 | `18-cuenta-confirmar-correo` | Cuenta: confirmá tu correo |
| 19 | `19-onboarding-4-primera-guardia` | Onboarding 4: primera guardia con cálculo en vivo |
| 20 | `20-onboarding-5-listo` | Onboarding 5: listo |
| 21 | `21-guardia-detalle` | Guardia existente: ver (editar, duplicar, eliminar, nota) |
| 22 | `22-guardia-editar` | Guardia: editar con valor manual y nota |
| 23 | `23-guardia-bloqueada` | Guardia bloqueada por lote cobrado |
| 24 | `24-calendario-dia` | Toque en un día con guardias (hoja) |
| 24b | `24b-calendario-dia-libre` | Toque en un día libre: cargar diurna, nocturna o 24 h |
| 25 | `25-registro-aviso-mismo-dia` | Aviso suave ámbar: mismo día sin superposición |
| 26 | `26-calendario-deshacer-mover` | Deshacer al mover una guardia |
| 27 | `27-confirmar-marcar-cobrado` | Confirmar marcar cobrado (fecha y monto) |
| 28 | `28-confirmar-desmarcar-cobro` | Confirmar desmarcar cobro |
| 29 | `29-confirmar-eliminar-guardia` | Confirmar eliminar guardia |
| 30 | `30-confirmar-eliminar-institucion` | Confirmar eliminar institución |
| 31 | `31-confirmar-cerrar-sesion` | Confirmar cerrar sesión |
| 32 | `32-vacio-calendario` | Vacío: calendario |
| 33 | `33-vacio-finanzas` | Vacío: Finanzas |
| 34 | `34-vacio-resumen` | Vacío: Resumen |
| 35 | `35-vacio-perfil` | Vacío: Perfil sin instituciones |
| 36 | `36-sin-conexion` | Sin internet |
| 37 | `37-error-sincronizacion` | Falla de sincronización |
| 38 | `38-cargando` | Cargando (esqueleto) |
| 39 | `39-conflicto-papelera` | Conflicto entre dispositivos y papelera |
| 40 | `40-editar-perfil` | Editar perfil (datos del informe) |
| 41 | `41-nueva-institucion` | Nueva institución en blanco |
| 41b | `41b-institucion-datos-informe` | Institución: datos para el informe |
| 42 | `42-copia-de-seguridad` | Copia de seguridad: exportar e importar JSON |
| 43 | `43-borrar-cuenta` | Borrar cuenta (exigido por Google Play) |
| 45 | `45-instalar-iphone` | Instalar en iPhone (Safari) |
| 46 | `46-android-splash` | Android: splash |
| 46b | `46b-android-icono` | Android: ícono adaptativo |
| 47 | `47-escritorio-finanzas` | Escritorio: Guardias & Finanzas |
| 48 | `48-escritorio-resumen` | Escritorio: Resumen |
| 49 | `49-escritorio-perfil` | Escritorio: Perfil y ajustes |
| 50 | `50-escritorio-registro` | Escritorio: Nueva guardia (diálogo) |
| 51 | `51-escritorio-lote` | Escritorio: Lote |
| 52 | `52-calendario-aviso-conflicto` | Aviso de conflicto entre dispositivos (aprobada el 17/12/2026) |
| 53 | `53-conflicto-cambios` | Conflicto: qué cambió entre las dos versiones (aprovado pelo Claude em nome do Icaro em 17/12; ele revê) |
| 54 | `54-ajustes-feriados` | Ajustes: Feriados do ano, tela própria (desenhada pelo Claude a pedido do Icaro em 17/12; ele revê) |
| 54b | `54b-feriado-editar` | Ajustes: Editar um feriado (folha sobre a 54) |
| 55 | `55-sobre` | Ajustes: Acerca de Sun, versão instalada (desenhada pelo Claude em 17/12; Icaro revê) |
| 56 | `56-recalcular` | Finanzas: Recalcular com as tarifas atuais, prévia e aplicar (desenhada pelo Claude em 17/12; Icaro revê) |
| 57 | `57-datos-anteriores` | Datos de una versión anterior: as cópias encontradas (desenhada pelo Claude em 17/12; Icaro revê) |
| 57b | `57b-datos-anteriores-revisar` | Datos de una versión anterior: a cópia escolhida e Confirmar importación (folha sobre o calendário) |
| 58 | `58-registro-tipo-cobertura` | Registro: tipo de guardia (Regular, Esporádica, Cobertura) no mesmo controle segmentado do feriado (desenhada pelo Claude em 17/12; Icaro revê) |
| 44 | `44-pdf-informe-institucion` | Informe PDF mensual por institución (A4, 2 páginas) |

Notas:

- **Onboarding com 5 passos:** com as telas 19 e 20, os pontinhos do topo passam a ser 5 (as telas 12–14 mostram 3).
- **Cores novas:** aviso suave âmbar `#FFF1D2` fundo, `#6B4400` texto, ícone `#C98A00` (Mostaza). O alerta forte continua o rosa de 03b.
- **Dados do informe:** perfil ganha profissão, cidade, registro profissional, CI e telefone (40); a instituição ganha razão social,
  setor, responsável de pagos, contato, endereço e RUC opcional (41b). Tudo opcional; o PDF omite o que estiver vazio.
- **PDF (44):** A4 em 2 páginas, feito só com flexbox e SVG simples para portar 1:1 ao `@react-pdf/renderer`. Página 1: cabeçalho com
  total, dados da pessoa e da instituição, KPIs, ganhos por semana (diurna/noturna), diurnas × noturnas, calendário do mês em quadros
  divididos, últimos 6 meses (cobrado × pendente). Página 2: detalhe das guardias, total por tarifa, resumo financeiro, dados para o
  pagamento, observações e assinaturas.

## Cores

| Token              | Claro     | Escuro                | Uso                                          |
| ------------------ | --------- | --------------------- | -------------------------------------------- |
| `bg` papel         | `#F6F1E7` | `#12111B`             | Fundo da tela                                |
| `soft`             | `#ECE4D4` | `#23222F`             | Botões redondos secundários, chips, avisos   |
| `cell` / cartão    | `#FFFFFF` | `#1C1B28`             | Célula do calendário, cartões, campos        |
| `ink` tinta        | `#1D1B2C` | `#F4EFE6`             | Texto principal, botão primário escuro       |
| `muted`            | `#665F73` | `#A39DB0`             | Texto secundário e rótulos                   |
| texto médio        | `#3E3A4D` | n/a                   | Parágrafos de apoio                          |
| `line`             | `#DDD4C2` | `#34324A`             | Bordas de 1,5 px e divisórias                |
| `heroBg` / `navBg` | `#1D1B2C` | `#262438` / `#23222F` | Cartão "próxima guardia" e barra inferior    |
| sol                | `#FF7A1A` | `#FF7A1A`             | Ação principal (FAB, botão Calendario, CTA)  |
| sol texto          | `#B54A00` | `#FFA057`             | Número de dia feriado, texto laranja legível |

Estados do lote (chip de 28 px, raio 14, texto 12 px peso 800):

| Estado    | Fundo     | Texto                   |
| --------- | --------- | ----------------------- |
| Pendiente | `#FFE6D2` | `#8A3A00`               |
| Vencido   | `#FCE3EA` | `#A3123F`               |
| Cobrado   | `#DDF3E9` | `#0B6B4A` (com cadeado) |

Cores de instituição (o usuário escolhe uma): Verde agua `#0F9D8A`, Fucsia `#D6336C`, Azul `#2F6FED`, Violeta
`#8A5CF5`, Mostaza `#C98A00`, Verde `#4E8F2A`, Coral `#E0532F`, Grafito `#3E3A4D`. Ícones e texto em cima delas são brancos.

## Tipografia

- **Bricolage Grotesque** (Google Fonts, `opsz,wght@12..96,400..800`): títulos e valores em ₲. Peso 800 e
  letter-spacing negativo (por exemplo, título de mês 38 px com −1,2 px; valor grande 52–62 px com −2 px).
- **Manrope** (`wght@400..800`): todo o resto. Corpo 14–15 px peso 600, rótulos de campo 11 px peso 800 em maiúsculas com
  letter-spacing 1,2 px, botões 15–16 px peso 800.
- Valores: `₲ 1.080.000`, com ponto de milhar e sem decimais.
- Ícones: SVG de traço (stroke 2–2,6, pontas arredondadas). Sem emoji.

## Medidas

- Toque mínimo de 44 px. Botões principais de 56–58 px de altura e raio 22. Campos de 50–52 px, raio 16 e borda 1,5 px `line`.
- Raios usados: 12 (célula do calendário), 16 (campos), 20–26 (cartões), 36 (moldura do celular), 50% (botões redondos).
- Margem lateral das telas: 16–22 px. **Exceção: o calendário usa só 4 px de cada lado**, para as células ficarem maiores.
- Barra inferior: flutua a 14 px das bordas, em tinta, com 5 posições (Resumen, Finanzas, **Calendario** central
  elevado num círculo laranja, Equipos com cadeado, Perfil). O FAB `+` (58 px, laranja) aparece **só** no Calendario,
  acima da barra, à direita.
- Desktop: menu lateral escuro à esquerda (largura base 232 px) com "Nueva guardia" no topo; conteúdo e um painel à
  direita (base 300 px) que descem para baixo quando a largura acaba (flex-wrap).

## Regras do calendário (quadro dividido)

Cada dia do mês é **um quadro** com o número do dia dentro:

1. O quadro tem 68 px de altura (celular) e raio 12, e é dividido na horizontal em duas metades iguais, separadas
   por uma linha de 1,5 px.
2. **Metade de cima = guardia diurna** (07:00–18:59). **Metade de baixo = guardia noturna** (19:00–06:59). A metade é
   pintada na cor da instituição da guardia; sem guardia, ela fica na cor `cell`.
3. Diurna e noturna no mesmo dia: as duas metades pintadas. Isso também mostra uma guardia de 24 h (são duas de 12 h). Se
   forem instituições diferentes, cada metade tem a sua cor.
4. Um sol branco no canto da metade de cima e uma lua branca na metade de baixo reforçam o turno, sem depender só da cor.
5. O número fica no canto superior esquerdo, numa pílula com fundo `cell`. **Hoje**: pílula em tinta com número claro e
   borda do quadro de 2 px em tinta. **Feriado**: número em peso 800 na cor sol texto (`#B54A00`).
6. Dias de outros meses aparecem com 35% de opacidade.
7. A grade tem 7 colunas (LU a DO, começando na segunda), gap de 3 px e 4 px de margem lateral. Acima dela fica a legenda
   (arriba día 07-19, abajo noche 19-07, feriado). Abaixo ficam os chips das instituições, que filtram o calendário.
8. No desktop as células têm 104 px e cada metade pintada leva uma pílula branca com o nome curto da instituição.

O mesmo quadro em miniatura (34×42 px) marca o turno nas listas (Guardias, Lote) e na prévia de cor do onboarding.

## Nota sobre a guia de estilo (00)

A guia foi feita antes da decisão do quadro dividido. O "marcador do dia" em círculos que ela mostra foi **substituído** pelo
quadro descrito acima. Paleta, tipografia, estados e botões continuam valendo.

## Como atualizar esta pasta

Se o quadro de design mudar, exporte de novo. Cada prancheta renderizada vira um `png/` (captura 2x) e um `html/` (o DOM
renderizado, sem os atributos do editor, com links `X.dc.html` trocados por `NN-nome.html`), e o `.dc.html` é copiado para
a raiz desta pasta.
