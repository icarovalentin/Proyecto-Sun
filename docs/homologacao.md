# Roteiro de homologação (F0-9)

Este roteiro fecha a parte de F0-9 que falta: passar os fluxos de **conta**, **sincronização** e
**cópia de segurança** com dados de teste antes do release. A auditoria de dependências, os testes
de acesso do banco e a CSP já rodam no CI (PR #93).

## Regras que valem para toda a rodada

- **Só contas fictícias.** Nunca entre com a conta do Icaro nem com conta de testador real. Depois
  do incidente de 16/12 (EX-7), nenhum emulador ou navegador de teste pode ter sessão aberta numa
  conta real.
- **Aparelho limpo.** Use um emulador novo (ou um perfil de navegador novo) só para a rodada. Antes
  de começar, confira em Ajustes que nenhuma conta está conectada.
- **Dados fictícios.** Instituição `Sanatorio Ficticio`, cidade `Asunción`, valores redondos
  (₲ 500.000 diurna, ₲ 600.000 nocturna). Nada copiado de dados reais.
- **Build de QA sem servidor** para os passos offline: gere o APK de QA sem `VITE_SUPABASE_URL`,
  assim ele não consegue falar com o banco publicado.
- **Banco publicado** só na parte B, e só com a conta de homologação criada para isso. Ao terminar,
  saia da conta e apague o emulador.

## Parte A · local (Supabase local + Mailpit)

Os e-mails chegam no Mailpit local, então nenhum e-mail sai para fora. Preparação, uma vez por
rodada (precisa do Supabase CLI e do Docker):

1. Crie uma pasta de trabalho fora de `supabase/`, para o CLI não tentar aplicar os arquivos
   `*.rollback.sql`: `supabase init --workdir .homologacao`.
2. Em `.homologacao/supabase/config.toml`, na seção `[auth]`, use
   `site_url = "http://localhost:5173"` e
   `additional_redirect_urls = ["http://localhost:5173", "com.kodaapps.sun://auth/callback"]`.
3. Suba o Supabase local: `supabase start --workdir .homologacao`. Anote a `API URL` e a
   `anon key` que ele mostra (a local, nunca a `service_role`).
4. Aplique as migrations e o seed como o CI faz, pulando os rollbacks:
   `for f in supabase/migrations/*.sql supabase/seed/*.sql; do case "$f" in *.rollback.sql) continue;; esac; psql "postgresql://postgres:postgres@127.0.0.1:54322/postgres" -v ON_ERROR_STOP=1 -q -f "$f"; done`
5. Rode o app com as duas variáveis do Supabase local, senão ele fica sem conta:
   `VITE_SUPABASE_URL=<API URL> VITE_SUPABASE_ANON_KEY=<anon key local> pnpm dev`. No emulador,
   troque `127.0.0.1` por `10.0.2.2` na URL.
6. O Mailpit fica em `http://127.0.0.1:54324`. Ao terminar: `supabase stop --workdir .homologacao`
   e apague a pasta `.homologacao`.

| #   | Passo                                                                  | Resultado esperado                                                        |
| --- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| A1  | Criar conta `homologacao+a@sun.test` com senha de 8+ caracteres        | Tela "Confira seu e-mail"; o link aparece no Mailpit                      |
| A2  | Tocar "Já confirmei" antes de abrir o link                             | Aviso de que a confirmação ainda não chegou                               |
| A3  | Abrir o link do Mailpit e tocar "Já confirmei"                         | "Conta conectada" com o e-mail da conta                                   |
| A4  | Sair e entrar de novo com senha errada                                 | Mensagem de e-mail ou senha incorretos, sem travar                        |
| A5  | "Esqueceu sua senha?", abrir o link, salvar senha nova, entrar com ela | Entra com a senha nova; a antiga deixa de funcionar                       |
| A6  | Abrir um link de recuperação vencido ou já usado                       | Tela "Verifique o link" com opção de pedir outro                          |
| A7  | Registrar 3 plantões no `Sanatorio Ficticio` com o aparelho conectado  | Indicador "Na nuvem" depois de sincronizar                                |
| A8  | Entrar com a mesma conta num segundo aparelho (ou navegador)           | Os 3 plantões aparecem iguais, com os mesmos valores                      |
| A9  | Desligar a rede no aparelho 1, editar um plantão, religar              | "alterações salvas" enquanto offline; depois "Na nuvem" e o aparelho 2 vê |
| A10 | Editar o mesmo plantão nos dois aparelhos offline e religar            | A versão mais recente fica; a outra vai para a Papelera com os detalhes   |
| A11 | Restaurar a versão da Papelera                                         | O plantão volta com os dados da versão restaurada nos dois aparelhos      |
| A12 | Baixar a cópia de segurança (.json)                                    | Resumo com 1 instituição, 3 plantões e os recebimentos                    |
| A13 | Importar a cópia em "Somar ao que já tenho"                            | Nenhum plantão duplicado                                                  |
| A14 | Importar a cópia em "Substituir tudo" num aparelho com outros dados    | Fica só o conteúdo da cópia; o outro aparelho recebe a mesma situação     |
| A15 | Importar um arquivo que não é do Sun                                   | Erro claro e nenhum dado alterado                                         |

## Parte B · banco publicado (`jmwykvyumdgeebaefmkx`)

Só depois que a parte A passar inteira. Precisa de uma conta de homologação que o Icaro cria e
confirma (o envio padrão de e-mail do Supabase só entrega para endereços da equipe). Os agentes não
criam contas no banco publicado por conta própria.

| #   | Passo                                                          | Resultado esperado                                     |
| --- | -------------------------------------------------------------- | ------------------------------------------------------ |
| B1  | Entrar com a conta de homologação no APK de QA com servidor    | "Conta conectada" com o e-mail da conta de homologação |
| B2  | Repetir A7, A8 e A9 com dois aparelhos                         | Mesmo resultado da parte A                             |
| B3  | Repetir A12 e A14                                              | Mesmo resultado da parte A                             |
| B4  | Apagar os plantões de teste, sair da conta e apagar o emulador | Nenhuma sessão aberta fica para trás                   |

## Como registrar o resultado

Ao terminar, quem rodou atualiza `docs/plan.json` no mesmo PR: uma linha no `log` com a data, o
build usado (versão e commit), a parte rodada e os passos que falharam. F0-9 vira `concluido` quando
as partes A e B passarem sem falhas abertas.
