# Versões e publicações

Pedido do Icaro em 02/01/2027: a versão 10 do Android é o app final, a **1.0.0**. Depois dela, só atualizações graduais, cada uma relatada, categorizada e organizada no GitHub. A Vercel está no plano grátis: o site sai em grupos, de tempos em tempos, nunca uma publicação por mudança pequena.

## Em cada PR

Se a mudança aparece para quem usa o app, o mesmo PR acrescenta uma linha na seção "Próxima versão" do [`CHANGELOG.md`](../CHANGELOG.md), em português simples, com o código da tarefa. Trabalho interno (testes, documentação, painel) fica só no painel.

| Categoria         | O que entra                                        |
| ----------------- | -------------------------------------------------- |
| Novidades         | Função ou tela que não existia                     |
| Mudanças          | Algo que já existia e passou a funcionar diferente |
| Correções         | Erro resolvido                                     |
| Segurança e dados | Proteção, privacidade, sincronização e recuperação |

## Número da versão

- **1.0.1**, **1.0.2**: só correções.
- **1.1.0**, **1.2.0**: tem novidade ou mudança.
- O número é o mesmo na web e no Android (`versionName`). O `versionCode` do Android sobe 1 a cada envio à Play Store. Uma versão pode sair só na web; o Android seguinte leva tudo até ali.

## Publicar o site

O limite do plano grátis é de [100 publicações por dia](https://vercel.com/docs/limits). Em 29/12/2026 foram 72, e 46 delas eram prévias de PR.

- PR não gera mais prévia (`git.deploymentEnabled` no `vercel.json`). Para ver uma mudança antes, rode o app no computador.
- Mesclar na `main` não publica. O site sai do ramo `publicado`, que é o de produção na Vercel desde 02/01/2027, com o ok do Icaro (EX-13).
- Para publicar um grupo: com a CI da `main` verde, abra um PR da `main` para `publicado` com o título "Publicar o site: …" e o texto novo do `CHANGELOG.md`, e mescle com **merge commit** (nunca squash, que separaria os dois ramos). Cada um desses PRs é uma publicação.
- Quem publica: qualquer conversa do Claude, quando o Icaro pedir ou quando houver um grupo que valha a pena, no máximo cerca de uma vez por dia. Nada entra direto em `publicado`.
- O painel em sunguardias.vercel.app/plano.html também só muda quando o site sai.
- Correção urgente (dados perdidos, login parado, falha de segurança) pode sair na hora, sozinha.

## Fechar uma versão

Só quando o Icaro pedir:

1. Troque "Próxima versão" pelo número e pela data no `CHANGELOG.md` e abra uma "Próxima versão" nova e vazia.
2. Publique o site e, se for o caso, gere e envie o Android.
3. Crie a Release no GitHub com a etiqueta `v1.0.0` (o número da versão) e o texto do `CHANGELOG.md`.
4. Escreva as notas da Play Store em espanhol do Paraguai a partir do mesmo texto.
