# Preparação de assets para release Android

Com checkout limpo e configuração de Sentry aprovada no ambiente Vite, execute
`pnpm --filter @sun/web android:release:prepare`. O comando compila os assets,
valida a configuração resolvida no Vite, copia os arquivos para o Android e
gera evidência com os hashes dos arquivos copiados. Depois execute as tarefas
Gradle de release normalmente. Builds web comuns e debug não exigem DSN.

O gate exige o commit original, os assets de `dist` e a cópia Android idênticos
à evidência. Uma alteração exige nova preparação. A verificação não garante
destino correto, inicialização em callbacks de autenticação, rede nem entrega
de eventos. Ela não é proteção contra alteração deliberada do pipeline.

A preparação tira de `dist` a pasta `desenhos` (telas de referência publicadas só
no site, em `/desenhos`) antes da cópia. O gate recusa o release se ela aparecer
em `dist` ou na cópia Android. O build web comum continua gerando a pasta.

## Manifesto de plugins Android

Instale com `pnpm install --frozen-lockfile` em checkout limpo. A preparação
executa `cap copy android` e `cap update android` localmente. Se a CLI alterar
arquivos nativos versionados, revise e versione as mudanças antes de preparar
de novo. SQLite e Auth são registrados em MainActivity. A lista automática
pode ser vazia e deve sempre vir da CLI instalada.

O selo v2 inclui o SHA-256 do JSON validado. As tarefas de release verificam
também os ZIPs produzidos, inclusive quando reutilizados pelo Gradle. Exigem
uma única entrada idêntica em `assets/capacitor.plugins.json` no APK ou
`base/assets/capacitor.plugins.json` no AAB. Descarte saídas de builds com
falha. Não distribua arquivos até validar a assinatura e testar em aparelho.

Testes sem assinatura ou geração de pacotes finais, em `apps/web/android`:
`./gradlew :app:testPluginArchives` (Windows, `gradlew.bat :app:testPluginArchives`).
Os testes do selo fazem parte de `pnpm check`.
