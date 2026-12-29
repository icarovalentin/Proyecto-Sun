<p align="center">
  <a href="https://sunguardias.vercel.app"><img src="docs/readme/portada.webp" alt="Sun: tus guardias y tus cobros, en un solo lugar" width="100%"></a>
</p>

<p align="center">
  <a href="https://sunguardias.vercel.app"><img src="https://img.shields.io/badge/Abrir_Sun-sunguardias.vercel.app-FF7A1A?style=for-the-badge" alt="Abrir Sun"></a>
  <img src="https://img.shields.io/badge/Android-en_prueba_cerrada-1D1B2C?style=for-the-badge&logo=android&logoColor=white" alt="Android: en prueba cerrada">
  <a href="https://github.com/icarovalentin/Proyecto-Sun/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/icarovalentin/Proyecto-Sun/ci.yml?branch=main&style=for-the-badge&label=CI" alt="CI"></a>
</p>

<p align="center"><b>Español</b> · <a href="README.pt-BR.md">Português</a></p>

**Sun** es una app para profesionales de la salud que hacen guardias. Anotás cada turno, Sun calcula tus honorarios y te muestra qué ya cobraste, qué falta y qué está vencido.

Esta primera versión está hecha para Paraguay: en español, en guaraníes y con los feriados del país.

## Así se ve

<table>
  <tr>
    <td align="center" width="33%"><img src="docs/readme/calendario.webp" alt="Calendario de diciembre con guardias de día y de noche" width="250"><br><b>Calendario</b><br>Cada día se divide en dos: arriba el día, abajo la noche.</td>
    <td align="center" width="33%"><img src="docs/readme/registro.webp" alt="Pantalla para registrar una nueva guardia" width="250"><br><b>Nueva guardia</b><br>El valor aparece antes de guardar.</td>
    <td align="center" width="33%"><img src="docs/readme/finanzas.webp" alt="Finanzas del mes con lo cobrado y lo pendiente" width="250"><br><b>Finanzas</b><br>Lo cobrado, lo pendiente y lo vencido.</td>
  </tr>
  <tr>
    <td align="center" width="33%"><img src="docs/readme/resumen.webp" alt="Resumen del año" width="250"><br><b>Resumen</b><br>Tu año entero, mes a mes.</td>
    <td align="center" width="33%"><img src="docs/readme/equipos.webp" alt="Calendario de un equipo" width="250"><br><b>Equipos</b><br>Quién está de guardia y qué lugares faltan.</td>
    <td align="center" width="33%"><img src="docs/readme/calendario-oscuro.webp" alt="Calendario en modo oscuro" width="250"><br><b>Modo oscuro</b><br>Para las guardias de noche.</td>
  </tr>
</table>

<sub>Las personas, las instituciones y los montos de las imágenes son de ejemplo.</sub>

## Qué podés hacer

- **Calcular tus honorarios.** Cada institución tiene sus tarifas de día, de noche, de fin de semana y de feriado.
- **Controlar los cobros.** Las guardias se agrupan por institución y mes, con su fecha de pago y un aviso cuando algo vence.
- **Evitar choques.** Sun no deja guardar dos guardias en el mismo horario en la misma institución, te avisa dos veces si es en otra, y también si venís de muchas seguidas sin descanso.
- **Descargar informes.** Guardias y cobros en PDF o en planilla, listos para imprimir o compartir.
- **Trabajar sin internet.** Todo se guarda en tu dispositivo y se sincroniza con tu cuenta cuando vuelve la conexión.
- **Organizar un equipo.** Calendario compartido, lugares por profesión y pedidos de cambio. Paga solo quien mantiene el equipo; las personas invitadas entran gratis.

## En el celular y en la computadora

Usala en [sunguardias.vercel.app](https://sunguardias.vercel.app). En el iPhone, abrila en Safari y elegí **Agregar a inicio** para tenerla como una app. La versión para Android está en prueba cerrada en Google Play.

<p align="center"><img src="docs/readme/escritorio.webp" alt="Sun en la computadora" width="100%"></p>

## Para desarrollar

React, TypeScript y Vite, con Capacitor para Android y Supabase para las cuentas y la sincronización.

```bash
corepack enable   # Node 24 y pnpm 10
pnpm install
pnpm dev          # http://localhost:5173
```

La documentación interna está en portugués: [desarrollo](docs/desenvolvimento.md), [contexto y decisiones](AGENTS.md), [referencia visual](docs/visual-reference/README.md) y [avance del proyecto](https://sunguardias.vercel.app/plano.html).

[Política de privacidad](https://sunguardias.vercel.app/privacidad.html)
