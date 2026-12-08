# Runbook: migrations em paralelo

O drizzle-orm 0.45.4 (o que este repo instala) decide se aplica uma migration comparando só o `created_at` da **última** linha em `drizzle.__drizzle_migrations_eventos` com o `when` de cada entrada de `src/core/db/migrations/meta/_journal.json`. A comparação é estrita: aplica apenas se `created_at < when` (`pg-core/dialect.js:56-69`; o `when` vira `folderMillis` em `migrator.js:12-28`). Uma entrada nova com `when` menor ou igual ao da última aplicada é pulada para sempre, sem erro.

Isso acontece fácil quando dois PRs geram migration ao mesmo tempo: os dois pegam o próximo número a partir da main e o `when` de um pode ficar atrás do outro. Na hora do merge, a ordem importa.

## Próximo número livre

Um PR de migration usa o **próximo número livre** do journal da main no momento em que a migration é gerada. Não reserve número à frente. Depois de cada merge na main, faça rebase e rode `npm run db:generate` de novo, para a entrada nova ficar com o próximo número livre e um `when` maior que o maior `when` já registrado nesse journal.

## Depois de cada merge na main

Qualquer PR que ainda tenha uma migration pendente faz, nesta ordem:

1. `git fetch origin` e rebase (ou merge) na `main` nova.
2. Se o journal, o snapshot ou o número da migration conflitarem, apague a migration gerada neste PR (o `.sql`, o `.down.sql` se for o caso, o snapshot e a entrada no `_journal.json`) e rode `npm run db:generate` de novo, para ela ganhar o próximo número livre e um `when` novo.
3. Confira o guard localmente: `npm run journal:verificar`.
4. Só então peça o merge.

Não edite à mão o `when`, o `idx` ou o `prevId` de uma entrada que já está na main.

## O que o CI confere

O job `verify` roda `npm run journal:verificar` antes dos testes. O script compara o journal do HEAD com o de `origin/main` (base configurável por `--base` ou `EVENTOS_JOURNAL_BASE`) e falha se:

- uma entrada nova tiver `when` menor ou igual ao maior `when` da base;
- os `idx` não forem sequenciais e contínuos a partir de 0;
- a cadeia `prevId` → `id` dos `meta/*_snapshot.json` estiver quebrada ou com bifurcação;
- uma entrada (ou um snapshot) já existente na base tiver sido alterada ou removida.

A mensagem de erro pede o rebase e o `drizzle-kit generate` de novo. O guard não aplica migration e não fala com banco nenhum.

Há um precedente histórico: algumas migrations existem no journal e no `.sql`, mas não têm snapshot. A cadeia de snapshots pula esse intervalo com o `prevId` apontando para o snapshot anterior que existe. Isso é aceito. O que não é aceito é quebrar ou bifurcar essa cadeia daqui pra frente.
