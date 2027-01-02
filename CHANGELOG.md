# Histórico de versões do Sun

O que mudou em cada versão, para quem usa o app. O número é um só para a web e para o Android. Como numerar, publicar e escrever aqui: [`docs/versoes.md`](docs/versoes.md).

## Próxima versão: 1.0.0 (Android 10)

A versão final do lançamento. Ainda não foi gerada. O que é da web já está no site; o resto chega com o app.

### Novidades

- Entrar e criar conta com o Google (EX-41).
- Telas de entrada novas, com o sol que gira com o dedo (EX-49).
- Lembretes 24, 12 e 2 horas antes de cada guardia, ligados por padrão (V11-1).
- Escolher vários dias no calendário para mudar, apagar ou adicionar guardias de uma vez (EX-50).
- Widget do mês no Android e oferta de colocar o widget ao criar a conta (EX-43, EX-44).
- Avisos do Equipos como notificação no Android, também com o app fechado (EX-48).
- Trocar a senha dentro do app, em Ajustes; quem entra com o Google pode criar uma (EX-55).
- Plano pessoal para mais de uma instituição, ainda com o limite desligado (EX-47).
- Termos de uso, com links em Ajustes, no Perfil e na tela de entrar ou criar conta (EX-53).

### Mudanças

- Política de privacidade reescrita com as funções novas, com o que fica só no aparelho e como apagar a conta (EX-53).
- Duas guardias no mesmo horário: nunca na mesma instituição nem entre Equipos e o calendário pessoal; entre instituições diferentes, só depois de dois avisos (EX-40, EX-46).
- E-mails de senha trocada, e-mail trocado e código de verificação escritos em espanhol, com o visual do Sun; falta colocá-los no Supabase (EX-51).

### Correções

- Uma guardia apagada não volta sozinha: nem por um aparelho desatualizado, nem ao somar um backup antigo; restaurar todas as da Papelera pede confirmação. O servidor também recusa, o que vale para versões antigas do Android (EX-54).
- O Android mostra as telas da versão instalada logo depois de atualizar (EX-45).
- O link de senha ou de confirmação abre no app do Android sem aparecer como vencido (EX-39).
- A tela de cadastro explica o que fazer quando o e-mail de confirmação não chega (EX-39).
- No widget grande, o valor e a hora aparecem inteiros (EX-44).

## Testes fechados, antes da 1.0.0

Estas versões foram só para os testadores da Play Store e aparecem lá todas como "1.0".

### Android 9 (enviada em 28/12/2026)

- **Novidades:** painel do administrador do Equipos, com pedidos de guardia, limite de pessoas por turno, cor da equipe e pessoa extra (EX-27 a EX-29, EX-34, EX-37); sino de avisos (EX-30, EX-33); PDF com ver, imprimir e compartilhar (EX-32).
- **Mudanças:** calendário com o topo fixo e o mês inteiro na tela, sem rolagem (EX-31).

### Android 8 (enviada em 25/12/2026)

- **Segurança e dados:** revisão de segurança, dados e sincronização (EX-25).
- **Correções:** revisão de todas as telas e fluxos (EX-26); restaurar uma guardia traz junto a instituição apagada.

### Android 7 (enviada em 25/12/2026)

- **Novidades:** Equipos liberado, pago só por quem mantém a equipe (V2-1).
- **Correções:** Finanzas conta só o mês escolhido.

As versões anteriores à 7 estão no histórico do [painel](https://sunguardias.vercel.app/plano.html).
