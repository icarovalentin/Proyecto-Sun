<p align="center">
  <a href="https://sunguardias.vercel.app"><img src="docs/readme/portada.webp" alt="Sun: suas guardias e seus recebimentos em um só lugar" width="100%"></a>
</p>

<p align="center">
  <a href="https://sunguardias.vercel.app"><img src="https://img.shields.io/badge/Abrir_o_Sun-sunguardias.vercel.app-FF7A1A?style=for-the-badge" alt="Abrir o Sun"></a>
  <img src="https://img.shields.io/badge/Android-em_teste_fechado-1D1B2C?style=for-the-badge&logo=android&logoColor=white" alt="Android: em teste fechado">
  <a href="https://github.com/icarovalentin/Proyecto-Sun/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/icarovalentin/Proyecto-Sun/ci.yml?branch=main&style=for-the-badge&label=CI" alt="CI"></a>
</p>

<p align="center"><a href="README.md">Español</a> · <b>Português</b></p>

**Sun** é um app para profissionais de saúde que fazem plantões (_guardias_). Você anota cada turno, o Sun calcula os honorários e mostra o que já foi recebido, o que falta e o que está vencido.

Esta primeira versão é feita para o Paraguai: em espanhol, em guaranis e com os feriados do país.

## Como ele é

<table>
  <tr>
    <td align="center" width="33%"><img src="docs/readme/calendario.webp" alt="Calendário de dezembro com plantões de dia e de noite" width="250"><br><b>Calendário</b><br>Cada dia se divide em dois: em cima o dia, embaixo a noite.</td>
    <td align="center" width="33%"><img src="docs/readme/registro.webp" alt="Tela para registrar um novo plantão" width="250"><br><b>Novo plantão</b><br>O valor aparece antes de salvar.</td>
    <td align="center" width="33%"><img src="docs/readme/finanzas.webp" alt="Finanças do mês com o recebido e o pendente" width="250"><br><b>Finanças</b><br>O recebido, o pendente e o vencido.</td>
  </tr>
  <tr>
    <td align="center" width="33%"><img src="docs/readme/resumen.webp" alt="Resumo do ano" width="250"><br><b>Resumo</b><br>Seu ano inteiro, mês a mês.</td>
    <td align="center" width="33%"><img src="docs/readme/equipos.webp" alt="Calendário de uma equipe" width="250"><br><b>Equipes</b><br>Quem está de plantão e quais lugares faltam.</td>
    <td align="center" width="33%"><img src="docs/readme/calendario-oscuro.webp" alt="Calendário no modo escuro" width="250"><br><b>Modo escuro</b><br>Para os plantões da noite.</td>
  </tr>
</table>

<sub>As pessoas, as instituições e os valores das imagens são de exemplo.</sub>

## O que dá para fazer

- **Calcular os honorários.** Cada instituição tem suas tarifas de dia, de noite, de fim de semana e de feriado.
- **Controlar os recebimentos.** Os plantões se agrupam por instituição e mês, com data de pagamento e aviso quando algo vence.
- **Evitar choques.** O Sun não deixa salvar dois plantões no mesmo horário e avisa se você vem de muitos seguidos sem descanso.
- **Baixar relatórios.** Plantões e recebimentos em PDF ou planilha, prontos para imprimir ou compartilhar.
- **Trabalhar sem internet.** Tudo fica salvo no aparelho e sincroniza com a sua conta quando a conexão volta.
- **Organizar uma equipe.** Calendário compartilhado, lugares por profissão e pedidos de troca. Só paga quem mantém a equipe; as pessoas convidadas entram grátis.

## No celular e no computador

Use em [sunguardias.vercel.app](https://sunguardias.vercel.app). No iPhone, abra no Safari e escolha **Adicionar à Tela de Início** para ter como um app. A versão para Android está em teste fechado no Google Play.

<p align="center"><img src="docs/readme/escritorio.webp" alt="Sun no computador" width="100%"></p>

## Para desenvolver

React, TypeScript e Vite, com Capacitor para Android e Supabase para as contas e a sincronização.

```bash
corepack enable   # Node 24 e pnpm 10
pnpm install
pnpm dev          # http://localhost:5173
```

Documentação: [desenvolvimento](docs/desenvolvimento.md), [contexto e decisões](AGENTS.md), [referência visual](docs/visual-reference/README.md) e [andamento do projeto](https://sunguardias.vercel.app/plano.html).

[Política de privacidade](https://sunguardias.vercel.app/privacidad.html) (em espanhol)
