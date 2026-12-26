# Teste fechado da Play (F2-1b e F4-2)

Conta pessoal na Play: para liberar a produção, o Google exige pelo menos 12 testadores inscritos
sem interrupção por 14 dias seguidos, e no dia do pedido os 12 precisam estar inscritos há 14 dias.
Fonte: [Google Play Console · requisitos de teste](https://support.google.com/googleplay/android-developer/answer/14151465)
(lida em 17/12/2026).

Este kit deixa pronto o que dá para preparar sem aparelho e sem mexer no Play Console. Criar a
lista de testadores, gerar o link de inscrição e mandar os convites fica com o Icaro.

A conta é obrigatória no Sun, então cada testador recebe um e-mail de confirmação. Com o envio
padrão do Supabase saem só 2 e-mails por hora, o que não dá para 12 testadores no mesmo dia. Vale
ligar o SMTP próprio antes dos convites (decisão "Provedor de e-mail" no painel e
[docs/email-smtp.md](email-smtp.md)).

## 1. Convite (WhatsApp, es-PY)

Troque `[enlace]` pelo link de inscrição da trilha "Teste fechado - Alpha" (Play Console > Testes >
Teste fechado > Testadores > copiar link). O e-mail do testador precisa estar na lista "Testadores
internos Sun".

> Hola! Estoy probando **Sun**, una app gratis para anotar guardias, calcular honorarios y
> controlar cobros. ¿Me ayudás a probarla 14 días?
>
> 1. Entrá a este enlace con la misma cuenta de Google de tu celular: [enlace]
> 2. Tocá **Convertirse en verificador** y después **Descargar en Google Play**.
> 3. Abrí Sun y creá tu cuenta con tu correo. Te llega un correo para confirmarla.
> 4. Dejala instalada los 14 días, aunque no la uses todos los días. Si la desinstalás o salís
>    del programa, el conteo de Google vuelve a cero.
>
> Cualquier cosa rara que veas, mandame un mensaje o una captura. ¡Gracias!

## 2. Recordatorio (día 7, es-PY)

> Hola! Vamos por la mitad de la prueba de Sun. Si podés, registrá una guardia de esta semana y
> marcá un cobro. Acordate de no desinstalarla hasta el [fecha del día 14]. ¡Gracias!

## 3. O que pedir para testar

Uma lista curta, que cobre todas as funções (o Google pergunta se os testadores usaram tudo):

| Semana | Pedido ao testador                                                          |
| ------ | --------------------------------------------------------------------------- |
| 1      | Criar conta, confirmar o e-mail, registrar 2 ou 3 guardias reais, ver o mês |
| 1      | Entrar com a mesma conta no site e ver as mesmas guardias                   |
| 2      | Mover uma guardia, marcar um cobro, exportar o backup                       |
| 2      | Abrir sem internet, registrar uma guardia e conferir que sincroniza depois  |

## 4. Perguntas de retorno (es-PY)

Mandar no fim, por WhatsApp ou formulário:

1. ¿Qué usaste más en Sun?
2. ¿Hubo algo que no entendiste o que no funcionó? ¿En qué pantalla?
3. ¿Los honorarios calculados coinciden con lo que cobrás?
4. ¿Qué te falta para usar Sun en lugar de tu forma actual de anotar las guardias?
5. Del 0 al 10, ¿cuánto se lo recomendarías a un colega?

## 5. Controle dos 14 dias (Icaro)

- [x] Google aprovou a trilha "Teste fechado - Alpha" (versão 3 ativa desde 16/12/2026).
- [x] 12 testadores inscritos, confirmados no painel do Play Console em 26/12/2026.
- [x] Dia 1 = 26/12/2026. Dia 14 = 08/01/2027.
- [ ] Dia 7 (01/01/2027): mandar o lembrete.
- [ ] Toda semana: conferir no Play Console que ninguém saiu. Se alguém sair, convidar outro e o
      prazo conta de novo a partir da inscrição dele.
- [ ] Dia 15 (a partir de 09/01/2027): pedir acesso à produção (seção 6).

Dica: convidar 14 ou 15 pessoas, para sobrar margem se alguém desinstalar.

## 6. Rascunho para o pedido de acesso à produção

O formulário tem três partes. As partes 1 e 3 só podem ser escritas com o que acontecer no teste;
abaixo, o que já dá para deixar pronto.

**Parte 1 · Sobre o teste fechado**

- Facilidade de encontrar testadores: (preencher)
- Engajamento: (preencher com quantos usaram cada função; a tabela da seção 3 ajuda)
- Resumo do retorno e como foi coletado: respostas da seção 4, por WhatsApp, e o feedback privado
  da Play. (preencher com os principais pontos)

**Parte 2 · Sobre o app** (rascunho, em inglês como o formulário)

- Target audience: physicians and other health professionals in Paraguay who work shifts
  (guardias) at one or more hospitals and need to track their hours, fees and payments.
- Value: Sun lets them record each shift in seconds, works offline, calculates the fee for each
  shift from the hospital's rates and national holidays, and shows which shifts are still unpaid.
  Data syncs between phone and web with an account, and can be exported as a backup.
- Install range for the first year: (escolher; para o Paraguai no começo, a faixa mais baixa é a
  mais realista)

**Parte 3 · Prontidão para produção**

- Mudanças feitas a partir do teste: (preencher com os PRs mesclados depois do retorno)
- Como decidiu que está pronto: os fluxos principais (F4-1) passam na web e no Android, os
  testadores usaram todas as funções sem erro bloqueante e os itens do MVP no painel estão
  concluídos. (ajustar ao que for verdade no dia)
