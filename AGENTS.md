# Sun · contexto para quem continuar o projeto

Este arquivo existe para que qualquer pessoa ou agente de IA continue o projeto só a partir do GitHub. Leia inteiro antes de mexer em qualquer coisa. Ele resume decisões; o detalhe fica nos arquivos indicados.

## O produto

**Sun** (marca inspirada no urso-malaio, _sun bear_) é um app para profissionais de saúde que fazem guardias (plantões): registrar guardias, calcular honorários, controlar o que cada instituição deve e o que já pagou, e ver um resumo financeiro.

- **MVP só no Paraguai:** espanhol do Paraguai com voseo (`es-PY`), guaraní `PYG` (₲ sem decimais, ponto de milhar: `₲ 1.200.000`), fuso `America/Asuncion`.
- **Preparado para outros países:** idioma, moeda, formato, fuso e feriados saem de uma tabela de países. Brasil (`pt-BR`/BRL) e Argentina (`es-AR`/ARS) existem como entradas desabilitadas ("próximamente").
- **Plataformas:** web (PWA, também usada no iPhone pelo Safari, sem app iOS nativo) e Android (Capacitor), com um código só.

## Como trabalhar com o dono do projeto

- O dono é **Icaro Valentin** (GitHub `icarovalentin`). Fale com ele em **português do Brasil**.
- Os textos do app são em **es-PY com voseo** ("registrá", "tenés"), sempre pelo catálogo de textos, nunca escritos direto nas telas.
- Trabalhe em PRs pequenas e revisáveis. Não comece uma fase nova sem ele pedir.
- **Regra fixa: manter o painel atualizado** (ver "Painel de andamento" abaixo). Toda mudança que inicia, conclui ou adiciona tarefa, regra ou decisão atualiza o painel.
- Nunca coloque segredos no repositório. A chave `anon` do Supabase é pública por natureza e vai só em variável de ambiente; a `service_role` nunca sai do painel do Supabase.

## Decisões tomadas

| Tema           | Decisão                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Stack          | React + TypeScript (estrito) + Vite; Capacitor para Android; PWA para web e iPhone. Monorepo pnpm.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Dados          | Offline primeiro: tudo é gravado no aparelho (IndexedDB via Dexie; SQLite no Android quando necessário) e sincronizado com o **Supabase**, que é o banco principal, a sincronização e o backup (Postgres + RLS por usuário).                                                                                                                                                                                                                                                                                                                                                                                                              |
| Sincronização  | Registros com UUID gerado no aparelho, `createdAt`, `updatedAt`, `deletedAt` (exclusão suave). Última escrita ganha por `updatedAt` (empate: servidor), com a versão perdida guardada numa lixeira. Cursor de sync é o relógio do servidor (`server_updated_at`).                                                                                                                                                                                                                                                                                                                                                                         |
| Login          | Supabase Auth com **Google** e **e-mail/senha**. O onboarding pede a conta; depois o app funciona offline.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Google Drive   | Sincronização/backup no Drive do usuário é um extra opcional, **depois** do MVP.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Monetização    | Tudo grátis. Só **Equipos** (v2) será pago. A aba Equipos aparece no menu desde a v1.0, bloqueada ("Plan de equipos · v2"), com "avisarme cuando esté disponible"; a função não é construída agora.                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| iOS            | Sem app nativo. iPhone usa a web instalada pelo Safari ("Adicionar à Tela de Início").                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Nome           | Ícone: "Sun". Títulos: es "Sun - Gestor de guardias", pt "Sun - Gestão de Plantões", en "Sun - Shift Manager".                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Pacote Android | `com.kodaapps.sun` (desenvolvedor "Koda Apps Inc").                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Play Console   | Conta **pessoal**, identidade verificada em 05/11/2026. Por ser pessoal, exige **teste fechado com 12 testadores por 14 dias seguidos** antes da produção; plano é subir um alfa cedo para o prazo correr durante o desenvolvimento.                                                                                                                                                                                                                                                                                                                                                                                                      |
| Pós-MVP        | Notificações (lembrete 2 h antes) e widget Android (módulo Kotlin dentro do app Capacitor) na v1.1, com modo escuro, metas e estatísticas. v1.2: comprovante, recorrências, CSV/Excel.                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Visual         | Direção **"Solsticio"**: papel quente `#F6F1E7`, tinta `#1D1B2C`, laranja sol `#FF7A1A`; Bricolage Grotesque + Manrope. Calendário mensal com cada dia num **quadro dividido ao meio** (metade de cima = guardia diurna, de baixo = noturna, preenchida com a cor da instituição), ocupando a largura toda da tela. Todas as telas (celular, desktop, claro e escuro) estão exportadas em **`docs/visual-reference/`** (PNG, HTML estático e README com cores, fontes, medidas e regras do calendário): use essa pasta como referência ao construir a UI. O quadro original é privado: https://claude.ai/artifact/XFHM8Rs1msKK1YvtrraPJB. |
| Hospedagem     | Vercel grátis, no ar em **https://sunguardias.vercel.app**. Domínio próprio fica para depois.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Supabase       | Projeto **"sun"**, região São Paulo, ref `jmwykvyumdgeebaefmkx` (`https://jmwykvyumdgeebaefmkx.supabase.co`). Migrações e feriados já aplicados. Um projeto anterior em Oregon (`ymxswxbijwgolacykatl`) **não** é o usado.                                                                                                                                                                                                                                                                                                                                                                                                                |

## Regras de negócio (resumo)

O código e os testes em `packages/core` são a fonte de verdade; a lista R1–R14 com exemplos fica em `docs/plan.json`.

- **Jornada** pela hora de início: 07:00–18:59 diurna; qualquer outro horário, noturna.
- **Tipo de dia** pela data de **início**: feriado > fim de semana > dia de semana. Sexta 19:00 → sábado 07:00 paga dia de semana.
- **Tarifas:** até 6 por hora por instituição (diurna/noturna × semana/fim de semana/feriado). Só a base (diurna/semana) é obrigatória. **Campo vazio herda a tarifa de dia de semana da mesma jornada; se também estiver vazia, a base** (regra do protótipo; vale sobre a especificação antiga).
- **Blocos só de 12 h;** 24 h = duas guardias (diurna + noturna). Valor sugerido = tarifa/h × horas, editável; a guardia guarda uma "foto" (tarifa, tipo de dia, valor) que não muda se a tarifa mudar depois.
- **Feriados do Paraguai:** fixos + Quinta e Sexta-feira Santa (Páscoa por Meeus/Jones/Butcher). Tabela `holidays` editável no Supabase: se um ano tem linhas lá, elas valem para o ano inteiro. Revisar os decretos todo dezembro.
- **Lote** = instituição + mês (`YYYY-MM`), calculado, nunca guardado. Vence no `diaPago` (1–28) do mês seguinte. Status: cobrado, atrasado ou pendente. **Lote cobrado bloqueia** suas guardias até desmarcar.
- **Conflitos** informam e nunca bloqueiam: sobreposição = alerta forte ("Guardar igual"); mesmo dia sem sobrepor = aviso suave.
- Valores são sempre **inteiros na menor unidade da moeda** (guaranis inteiros; centavos quando houver BRL).
- Exemplo real que os testes garantem: IPS Ingavi, 24 h em Caacupé = ₲ 960.000 + ₲ 1.080.000 = **₲ 2.040.000**.

## Onde está cada coisa

| Caminho                            | Conteúdo                                                                                                                                                                                                                        |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/core`                    | Regras em TypeScript puro (sem DOM, sem rede), com testes. Tabela de países em `src/countries.ts`.                                                                                                                              |
| `packages/i18n`                    | Catálogos `es-PY` (fonte), `pt-BR`, `en`; formatação de moeda e data. Os catálogos precisam ter as mesmas chaves (há teste).                                                                                                    |
| `packages/data`                    | Banco no aparelho (Dexie) com fila de mudanças, repositório com o bloqueio do lote, sincronização e adaptador Supabase.                                                                                                         |
| `apps/web`                         | O app Vite + React com as telas Solsticio da F1 (`src/screens`, `src/calendar`, `src/finanzas`, `src/resumen`; utilitários de UI em `src/ui`).                                                                                  |
| `supabase/migrations`              | Esquema, RLS, gatilhos e permissões. Aplicar em ordem.                                                                                                                                                                          |
| `supabase/seed`                    | Feriados do Paraguai 2026–2027.                                                                                                                                                                                                 |
| `supabase/tests`                   | Testes de RLS rodando num Postgres comum (`run.sh`).                                                                                                                                                                            |
| `docs/plan.json`                   | Dados do painel: fases, tarefas, regras, decisões e histórico.                                                                                                                                                                  |
| `docs/plano.html`                  | Página do painel (lê o `plan.json`).                                                                                                                                                                                            |
| `docs/README.md`                   | Como atualizar o painel.                                                                                                                                                                                                        |
| `docs/visual-reference/`           | Referência visual Solsticio (a oficial da UI): capturas em `png/`, HTML estático em `html/`, fontes `.dc.html` do quadro e README com cores, fontes, medidas e regras do calendário. Os arquivos `B*` (Pulso) são só histórico. |
| `docs/referencia-spec-anterior.md` | Especificação de produto anterior do Icaro: referência de detalhe, não fonte de verdade para visual nem para a herança de tarifa.                                                                                               |
| `vercel.json`                      | Configuração da Vercel (instala com pnpm e publica `apps/web/dist`).                                                                                                                                                            |

## Painel de andamento

O painel publicado fica na própria Vercel, em tema claro: https://sunguardias.vercel.app/plano.html (lendo `plan.json`). Para atualizar:

1. Edite `docs/plan.json`: status da tarefa (`backlog`, `preparacao`, `andamento`, `concluido`), da regra (`especificada`, `implementada`, `testada`) ou da decisão (`aberta`, `aguardando`, `decidida`), mais uma linha em `log` e o campo `updated`.
2. Faça commit junto com o código que a mudança descreve e mescle na `main`.
3. O build de `@sun/web` copia `docs/plano.html` e `docs/plan.json` para `apps/web/dist/`, e a Vercel publica o painel atualizado automaticamente junto com o app.

Detalhes em `docs/README.md`.

## Como rodar

```bash
corepack enable          # Node 22 + pnpm 10
pnpm install
pnpm dev                 # app em http://localhost:5173
pnpm test                # testes de todos os pacotes
pnpm check               # lint + formatação + tipos + testes + build (igual ao CI)
PGHOST=... PGUSER=postgres supabase/tests/run.sh   # testes do banco
```

- **CI:** GitHub Actions em cada push e PR (lint, formatação, tipos, testes, build e banco).
- **Deploy:** cada push na `main` publica sozinho em sunguardias.vercel.app; cada PR ganha uma prévia. Variáveis na Vercel: `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY`.
- **Banco:** mudanças no esquema entram como um novo arquivo em `supabase/migrations` (nunca editar um já aplicado) e são aplicadas no SQL Editor do Supabase. Projetos novos do Supabase não dão permissão nas tabelas sozinhos, por isso as permissões ficam numa migração.

## Situação em 02/12/2026

- **Planejamento:** concluído, exceto recrutar 12+ testadores para o teste fechado (P-8).
- **F0 Fundações:** concluída e no ar (inclusive `F0-7` nomes por idioma no manifesto web e `strings.xml` Android).
- **F3 (código pronto, aguardando painel):** banco, RLS, migração `20261203000000_profile_report_fields.sql` (`delete_my_account`), Supabase Auth (`auth.ts`), sync offline-first (`SunContext` + `SyncErrorCard` + conflitos na `PapeleraScreen`) e `@sentry/react` (`VITE_SENTRY_DSN`) integrados no app; falta aplicar a migração no Supabase SQL Editor, ativar Google OAuth e configurar `VITE_SENTRY_DSN` na Vercel.
- **F1 Telas:** **concluída no web (F1-0 a F1-13).** Navegação, todas as telas 00–45 e desktop 47–51 estão implementadas no app com base em `docs/visual-reference/html/`, incluindo PWA offline + dica Safari iPhone (`InstalarIphoneSheet`, ref 45), **PDF mensal por instituição (F1-9, `apps/web/src/pdf/`)** e funções v1.0 (`F1-8`).
- **F2 Android & Google Play (estrutura pronta, aguardando SDK/conta):** projeto Capacitor `com.kodaapps.sun` criado em `apps/web/android` com ícone adaptativo + monocromo (`46b`), splash (`46`) e páginas `/privacidad` e `/borrar`; falta gerar o AAB assinado com Android SDK e subir no teste fechado do Play Console (12+ testadores × 14 dias).
- **Continuação:** o prompt para a próxima IA está em `docs/prompt-continuacao.md`.
- **Ordem (Icaro):** front 100% antes do back. Depois do front vem a F3 (login, sync, nuvem). Veja `docs/handoff.md`.
- **Regra das telas:** cada tela é cópia 1:1 do HTML de referência (estilos inline com as variáveis de cor de `styles.css`). Não "inspire": porte o markup e compare por screenshot. Desvios aceitos e o motivo estão em `docs/handoff.md`.
