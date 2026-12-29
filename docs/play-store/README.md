# Página do Sun na Play Store

Textos e imagens prontos para a ficha da loja, em espanhol (`es-419`). Os textos ficam em
[`ficha.json`](ficha.json); as imagens saem do app de verdade com
[`tools/gerar.mjs`](tools/gerar.mjs).

**Retrato da versão 8 do Android** (commit `0840cae`). O que só existe na web depois dela (painel do
administrador do Equipos, sino de avisos, calendário de topo fixo) ficou de fora. Quando a próxima
versão do Android for publicada, gere as imagens de novo e revise o texto do Equipos.

## Onde colocar

Play Console > Sun > Presença na loja > Página principal "Detalhes do app".

| Campo                  | O que usar                                           |
| ---------------------- | ---------------------------------------------------- |
| Nome do app            | `titulo` (24 de 30 caracteres)                       |
| Descrição breve        | `descripcionBreve` (70 de 80)                        |
| Descrição completa     | `descripcionCompleta` (1754 de 4000), abaixo         |
| Ícone                  | `icono-512.png`                                      |
| Recurso gráfico        | `imagen-destacada-1024x500.png`                      |
| Capturas do telefone   | `telefono/`, 1 a 8, nessa ordem                      |
| Capturas de tablet 10" | `tablet-10/`, 1 a 4 (sem frases, como o Google pede) |

## Nome

```text
Sun - Gestor de guardias
```

## Descrição breve

```text
Anotá tus guardias, calculá tus honorarios y controlá lo que te deben.
```

## Descrição completa

```text
Sun es para profesionales de la salud que hacen guardias en uno o más lugares y quieren saber cuánto generaron, quién ya pagó y qué falta cobrar.

TUS GUARDIAS EN UN CALENDARIO
• Cada día se divide en dos: arriba la guardia de día, abajo la de noche, con el color de cada institución.
• Registrá una guardia de 12 o 24 horas en segundos, o cargá varias fechas juntas.
• Si dos guardias se superponen, Sun te avisa antes de guardar.

HONORARIOS CALCULADOS
• Cargá la tarifa por hora de cada institución: diurna, nocturna, fin de semana y feriado.
• Sun reconoce los feriados de Paraguay y te muestra el monto en guaraníes antes de guardar.
• Si el monto fue otro, lo cambiás a mano.

COBROS BAJO CONTROL
• Las guardias se agrupan por institución y mes, con su fecha de pago.
• Ves de un vistazo qué está cobrado, pendiente o vencido.
• Descargá un informe en PDF para la institución o una planilla para Excel.

TU AÑO EN NÚMEROS
• Total generado, horas trabajadas y comparación entre instituciones.
• Una meta mensual para seguir tu avance.

TAMBIÉN
• Funciona sin conexión y sincroniza cuando vuelve internet.
• Entrá con la misma cuenta en tu celular y en la computadora.
• Recordatorios 24, 12 y 2 horas antes de cada guardia y widgets para la pantalla de inicio.
• Modo claro y oscuro.
• Sin publicidad.

EQUIPOS
Si tu servicio usa Equipos, sumate con una invitación y tus guardias del equipo llegan a tu calendario. Crear un equipo requiere un plan pago; quien entra con invitación no paga.

TUS DATOS
Necesitás una cuenta con correo y contraseña. Podés descargar una copia de tus datos o borrar tu cuenta desde la app cuando quieras. No vendemos tus datos.

Sun es una herramienta de organización personal. No da consejos médicos ni guarda datos de pacientes.
```

## Texto alternativo das imagens

| Imagem                          | Texto                                                                                          |
| ------------------------------- | ---------------------------------------------------------------------------------------------- |
| `imagen-destacada-1024x500.png` | Logo de Sun: un sol naranja con una sonrisa, y la frase "Tus guardias y tus cobros, en orden". |
| `telefono/1-calendario.png`     | Calendario de diciembre con guardias de día y de noche en el color de cada institución.        |
| `telefono/2-registro.png`       | Registro de una guardia de 12 horas con el monto calculado en guaraníes.                       |
| `telefono/3-finanzas.png`       | Finanzas de noviembre: 47% cobrado, un lote vencido y otro pendiente.                          |
| `telefono/4-resumen.png`        | Resumen del año con un sol que tiene un rayo por cada mes.                                     |
| `telefono/5-institucion.png`    | Tarifas por hora de una institución: día hábil, fin de semana y feriado, de día y de noche.    |
| `telefono/6-metas.png`          | Meta mensual al 93% y estadísticas por institución.                                            |
| `telefono/7-guardias.png`       | Lista de guardias de diciembre con institución, horario y monto.                               |
| `telefono/8-oscuro.png`         | El calendario de guardias en modo oscuro.                                                      |
| `tablet-10/1-calendario.png`    | Calendario del mes en una tableta, con la próxima guardia y los cobros pendientes al lado.     |
| `tablet-10/2-resumen.png`       | Resumen del año en una tableta, con totales por institución.                                   |
| `tablet-10/3-finanzas.png`      | Finanzas del mes en una tableta, con los próximos cobros.                                      |
| `tablet-10/4-registro.png`      | Registro de una guardia en una tableta.                                                        |

## Gerar as imagens de novo

```bash
git worktree add --detach /tmp/sun-loja <commit da versão na loja>
(cd /tmp/sun-loja && pnpm install)
node docs/play-store/tools/gerar.mjs /tmp/sun-loja
```

Precisa do Playwright instalado na máquina. O script abre o app com uma conta de exemplo, sem servidor;
médica, instituições e valores são inventados. Nada disso entra no app publicado.

## Regras seguidas

- Sem "grátis", "melhor", "nº 1", preço ou "baixe agora" no nome, no ícone e nas imagens.
- Sem moldura de celular, selo do Google Play ou nome de hospital real.
- A descrição diz que criar uma equipe exige plano pago, sem preço nem link de pagamento.

Fontes: [imagens da ficha](https://support.google.com/googleplay/android-developer/answer/9866151),
[metadados](https://support.google.com/googleplay/android-developer/answer/9898842).
