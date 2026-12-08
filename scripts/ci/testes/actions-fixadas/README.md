# Fixtures do check de pinagem

O runner espera `recusar/` (exit diferente de 0) e `aceitar/` (exit 0).

`aceitar/A11-github-sem-yaml` só tem `.github/.gitkeep`, que não é YAML. O git não guarda diretório vazio; o arquivo existe para a fixture entrar no repositório. O resultado esperado hoje é **aceitar**.

Recusar uma árvore sem nenhum YAML é item de backlog da Segurança. Quando isso for implementado, o resultado desta fixture muda.
