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
