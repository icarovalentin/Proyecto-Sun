# Plano pessoal (EX-47)

Uma instituição é grátis. Para **adicionar outra**, a pessoa assina por ₲ 10.000 por mês no Google Play (decisão do Icaro, 29/12/2026). É separado do Equipos, que a empresa paga.

- Quem já tem mais de uma instituição fica com todas. O plano só é pedido ao adicionar.
- Vencimento, cancelamento e reembolso tiram o direito de **adicionar**; nada registrado é apagado nem escondido.
- Guardias de Equipos não contam como instituição.
- A compra é feita no app Android e vale também na web, com a mesma conta do Sun.
- O primeiro login, a cópia de segurança e a sincronização nunca são barrados.

## Como funciona

1. `SunBillingPlugin.java` abre a janela do Google e devolve o código da compra.
2. `supabase/functions/play-billing` pergunta ao Google se a compra é válida e de quem é, guarda a resposta e confirma a entrega (sem essa confirmação, o Google devolve o dinheiro em 3 dias).
3. `sun_personal_plan()` diz ao app se a conta tem o plano. A compra é conferida de novo uma vez por dia, ou logo que o mês pago vence, quando a pessoa abre o Sun.

O limite é cobrado pelo app, com a resposta do servidor. O banco não recusa uma segunda instituição, para que a sincronização de uma versão antiga do app nunca trave.

## Preparar o Play Console

1. **Perfil de pagamentos:** Configurações > Perfil de pagamentos > Criar. O país não pode ser trocado depois e a conta bancária precisa ser do mesmo país.
2. **Assinatura:** Monetizar com o Google Play > Produtos > Assinaturas > Criar assinatura.
   - ID do produto: `sun_personal` (não pode ser trocado depois). Nome: `Plan personal`.
   - Plano básico: ID `mensual`, renovação automática, cobrança mensal, disponível no Paraguai, preço ₲ 10.000.
   - Desligar "Assinar novamente" (resubscribe): uma assinatura refeita fora do app só é confirmada quando a pessoa abre o Sun.
   - Ativar o plano básico.
3. **Conta de serviço:** no Google Cloud, ativar a Google Play Android Developer API, criar uma conta de serviço e uma chave JSON. No Play Console, Usuários e permissões > Convidar, com o e-mail da conta de serviço e as permissões "Ver dados financeiros, pedidos e respostas da pesquisa de cancelamento" e "Gerenciar pedidos e assinaturas".
4. **Segredo:** no Supabase, Edge Functions > Secrets, criar `PLAY_SERVICE_ACCOUNT` com o conteúdo do JSON. Nunca no chat nem no repositório.

## Testar e ligar

A versão 10 precisa estar em uma faixa de teste do Play. Para comprar sem ser cobrado, a conta do Google precisa estar em Gerenciar conta > Configurações dos apps > Monetização > Teste de licença (a conta dona do Play Console já vale). No SQL Editor do Supabase:

```sql
-- Só estas contas veem o plano, para testar a compra:
update sun_private.personal_offer set testers = array['correo@ejemplo.com'];

-- Depois que uma compra de teste funcionar, ligar para todos:
update sun_private.personal_offer set limit_android = true;
update sun_private.personal_offer set limit_web = true;

-- Desligar tudo:
update sun_private.personal_offer set limit_android = false, limit_web = false, testers = '{}';
```

Ligar ou desligar não pede versão nova do app. As versões até a 9 não têm a compra e continuam sem limite. Quem usa só iPhone não tem como assinar: decidir isso antes de ligar `limit_web`.

Conferir no teste: a compra libera a segunda instituição; fechar o app no meio da compra e abrir de novo também libera; cancelar mantém até o fim do período; outra conta do Sun no mesmo celular não aproveita a compra; sem internet, o app avisa.
