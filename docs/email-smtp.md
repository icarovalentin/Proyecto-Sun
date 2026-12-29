# E-mails do Sun (F3-2): SMTP próprio

O Sun manda dois e-mails pelo Supabase Auth: a confirmação do cadastro e a recuperação de senha.
Hoje eles saem pelo SMTP padrão do Supabase, que só aceita 2 e-mails por hora e é feito para testes
da equipe. Para chegar a testadores e usuários, o projeto precisa de um SMTP próprio.

O projeto do Supabase foi criado depois de 3/6/2026. Nesses projetos do plano grátis, os modelos de
e-mail só podem ser editados com SMTP próprio; com o SMTP padrão ficam os textos em inglês do
Supabase. Os modelos em espanhol de `supabase/templates/` entram junto com o SMTP.

## Recomendação

Decisão do Icaro (17/12/2026): Gmail só do Sun agora; domínio próprio antes da produção.

| Opção                              | Custo              | Limite                     | Precisa de domínio | Quando                                |
| ---------------------------------- | ------------------ | -------------------------- | ------------------ | ------------------------------------- |
| **Gmail só do Sun + senha de app** | grátis             | 500 e-mails por dia        | não                | agora, no teste fechado               |
| Resend + domínio próprio           | grátis + o domínio | 100 por dia, 3.000 por mês | sim                | antes da produção na Play             |
| Brevo + domínio próprio            | grátis + o domínio | 300 por dia                | sim                | alternativa ao Resend, com mais folga |

O Sun ainda não tem domínio próprio (o site é `sunguardias.vercel.app`), e Resend e Brevo pedem um
domínio verificado para enviar. O Amazon SES aceita um endereço de e-mail verificado sem domínio, mas
começa em modo de teste, que só entrega para endereços verificados um a um, e sair desse modo exige
um pedido à Amazon e uma conta na AWS com cartão. Por isso a sugestão é começar pelo Gmail, que não
custa nada e cobre com folga 12 testadores, e trocar para Resend ou Brevo quando houver domínio.

Fontes (lidas em 17/12/2026): [Supabase · SMTP próprio](https://supabase.com/docs/guides/auth/auth-smtp),
[Supabase · modelos no plano grátis](https://supabase.com/changelog/46599-changes-to-email-template-customisation-on-free-tier),
[comparação dos provedores da documentação do Supabase](https://codenote.net/en/posts/supabase-auth-custom-smtp-comparison/),
[limites do SMTP do Gmail](https://developer.nylas.com/docs/cookbook/email/gmail-smtp-settings/),
[Amazon SES · identidades](https://docs.aws.amazon.com/ses/latest/dg/creating-identities.html).

## Passo a passo (Icaro)

Senhas nunca passam pelos Claudes nem pelos agentes: a senha de app vai direto no painel do Supabase.

1. Conta Gmail só do Sun: `sunshift.app@gmail.com` (criada pelo Icaro em 17/12/2026). Ligar nela a
   verificação em duas etapas.
2. Em Conta Google > Segurança > Senhas de app, gerar uma senha de app para "Sun Supabase". Essa
   opção só aparece depois de ligar a verificação em duas etapas. O Google mostra a senha uma única
   vez, em grupos de 4 letras; no Supabase, cole sem os espaços.
3. No Supabase, em Authentication > Emails > SMTP Settings, ligar "Enable custom SMTP" e preencher:
   - Host `smtp.gmail.com`, porta `587`
   - Usuário: `sunshift.app@gmail.com`; senha: a senha de app
   - Remetente: `sunshift.app@gmail.com`; nome do remetente: `Sun`
4. Em Authentication > Rate Limits, conferir que o limite de e-mails ficou em 30 por hora (o painel
   sobe sozinho de 2 para 30 ao ligar o SMTP próprio).
5. Em Authentication > Emails > Templates, colar os modelos:

   | Modelo do Supabase   | Assunto                           | Arquivo                                       |
   | -------------------- | --------------------------------- | --------------------------------------------- |
   | Confirm signup       | `Confirmá tu cuenta de Sun`       | `supabase/templates/confirmacion.html`        |
   | Reset password       | `Cambiá tu contraseña de Sun`     | `supabase/templates/recuperacion.html`        |
   | Change email address | `Confirmá tu nuevo correo en Sun` | `supabase/templates/cambio-correo.html`       |
   | Magic link           | `Tu enlace para entrar a Sun`     | `supabase/templates/enlace-acceso.html`       |
   | Reauthentication     | `Tu código de Sun`                | `supabase/templates/codigo-verificacion.html` |

   Avisos de segurança, mais abaixo na mesma página (o Supabase só manda os que estiverem ligados):

   | Aviso do Supabase     | Assunto                                | Arquivo                                    |
   | --------------------- | -------------------------------------- | ------------------------------------------ |
   | Password changed      | `Cambiaste tu contraseña de Sun`       | `supabase/templates/aviso-contrasena.html` |
   | Email address changed | `Cambió el correo de tu cuenta de Sun` | `supabase/templates/aviso-correo.html`     |

   Os outros avisos (telefone, métodos de entrada e verificação em duas etapas) ficam desligados: o
   Sun ainda não tem essas funções. O texto para colar está em
   https://sunguardias.vercel.app/desenhos/emails, no link "código para pegar".

   Os modelos seguem o visual do app (Solsticio): logo, faixa escura com o título, botão laranja.
   Prévia com dados de exemplo em https://sunguardias.vercel.app/desenhos/emails. O logo vem de
   `https://sunguardias.vercel.app/icon-192.png`, então o site precisa estar no ar.

6. Teste: criar uma conta fictícia com um e-mail de fora da equipe (seguindo `docs/homologacao.md`),
   conferir que o e-mail chega na caixa de entrada e não no spam, e que o botão abre o app.

## Avisos do Equipos por e-mail (EX-27)

Quando uma guardia do Equipos muda, o app chama a função `team-mail`, que manda os avisos ainda não
enviados pelo mesmo Gmail do Sun. Ela tem os próprios segredos, separados do SMTP do Auth, e usa a
porta 465, porque o Supabase bloqueia as portas 25 e 587 nas funções. Sem os segredos nada quebra: o
aviso aparece no app e o e-mail não sai.

1. Na conta `sunshift.app@gmail.com`, em Senhas de app, gerar uma segunda senha: "Sun Equipos".
2. No Supabase, em Edge Functions > Secrets, criar:
   - `SMTP_USER`: `sunshift.app@gmail.com`
   - `SMTP_PASS`: a senha de app, sem espaços
3. Teste: com duas contas numa equipe, mudar a guardia da outra pessoa e conferir o e-mail.

A mesma função avisa o próprio Gmail do Sun (`SMTP_USER`) a cada pedido novo do plano Equipos por
transferência, com o código, o valor e quem pediu. Se o e-mail falhar, o aviso sai na próxima vez que
a função for chamada. São no máximo 5 avisos de pedido por conta por dia.

A função é publicada com `verify_jwt` desligado, porque ela mesma confere quem chama. O limite de 500
e-mails por dia do Gmail vale para o Auth e o Equipos somados.

## Quando trocar para domínio próprio

Com um domínio, o remetente vira algo como `no-reply@dominio`, com SPF, DKIM e DMARC configurados no
provedor. Muda o passo 3 (host, usuário e senha do Resend ou do Brevo), e na função `team-mail` o
servidor, que está no código, e os segredos. Os modelos continuam os mesmos.
