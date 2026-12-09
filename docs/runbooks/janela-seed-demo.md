# Runbook: janela do seed de demonstração

Workflow pontual `.github/workflows/janela-seed-demo.yml`. Ele cifra um snapshot do iam-pessoas (ref `rpnyvqinqdvqwripqlxj`) e, numa segunda execução, aplica o arquivo de permissões do GH, grava o ator, abre o login de `app_eventos_seed` por duas horas e roda `demo:semear`. Não altera a migration `0030_seed-demo` e não para nem religa o worker.

Este workflow sai num PR seguinte. O segredo `IAM_PESSOAS_ADMIN_URL` é apagado pelo usuário em Settings → Secrets and variables → Actions. Este repositório não apaga segredo.

## Quem dispara

Uma pessoa, no GitHub, aba Actions, workflow **Janela do seed de demonstração**, botão **Run workflow**, com a branch **main** selecionada. O job não corre em outra branch (`github.ref == refs/heads/main`): a execução aparece ignorada e não fala com o banco.

Não há outro gatilho. Não há push, cron, `workflow_call` nem `repository_dispatch`. Não dispare pela API nem por `gh workflow run`.

## Antes de clicar

1. O segredo `IAM_PESSOAS_ADMIN_URL` existe e é a URL do **session pooler IPv4**, porta **5432**, database `postgres`, usuário `postgres.<ref>` (ou `postgres`), host `aws-*.pooler.supabase.com`, `sslmode` `require`, `verify-ca` ou `verify-full`. Sem outro parâmetro na query.
2. O worker do Eventos está **parado no Easypanel**. Este workflow não mexe nele. A etapa seed falha se `pgboss_eventos.job` tiver linha com `state = 'active'`.
3. Para a etapa seed, o PR #113 já está na main (existe `npm run demo:semear`) e a migration `0030_seed-demo` **já foi aplicada** no iam-pessoas, fora deste workflow. O primeiro passo da etapa seed exige `eventos.seed_precheck()` e recusa se `app_eventos` puder executá-la.

## Sequência

1. **Run workflow**, etapa `snapshot`. Não preencha e-mail, `pessoas_iam` nem `aprovacao`.
2. O job faz `pg_dump` (formato custom) e manda a saída direto para `age`, com o destinatário público de `scripts/janela-seed/age-recipient.txt`. Não grava texto claro. O artifact `iam-pessoas-snapshot` fica 7 dias. O log imprime o sha256 e o tamanho do `.age`.
3. Baixe o artifact e guarde fora do GitHub. A chave privada do age **não** está neste repositório.
4. Aplique a `0030` pelo migrator (ou `psql -v ON_ERROR_STOP=1 --single-transaction --echo-all`), ainda com o worker parado. Confira que o migrador não ficou com `SET` em `app_eventos_seed_precheck`. Se sobrou: `REVOKE app_eventos_seed_precheck FROM CURRENT_USER;`.
5. **Run workflow** de novo, etapa `seed`, na main:
   - `pessoas_iam`: o inteiro exato de `pessoas_com_iam` (sem default, sem zero à esquerda);
   - `aprovacao`: o texto da decisão, o mesmo que vai em `--aprovacao`;
   - `dono_email`: o mesmo e-mail de `EVENTOS_DONO_EMAIL` do serviço web no Easypanel.
6. O job confere o sha256 do arquivo do GH, exige zero jobs `active`, aplica `scripts/janela-seed/gh-proposta-precheck-do-seed.sql` e só então chama `eventos.seed_precheck()`. `pessoas_com_iam` tem de ser igual ao input. `sensivel`, `mensagens_enviadas_fora_do_seed`, `registro_usuario_recente` e `notificacoes_em_convocacao_semeada` têm de ser 0. `pessoas_total` é impresso e não entra nesse gate.
7. Se a contagem não bater, o job aplica o `.down` do arquivo do GH e para. Não grava ator, não abre login e não semeia.
8. Se bater, grava `COMMENT ON ROLE app_eventos_seed IS 'ator=<uuid>'` com o `core.usuario.id` ativo daquele e-mail, abre `LOGIN` por duas horas (relógio do banco), `CONNECTION LIMIT 1`, senha aleatória no runner. O `ALTER ROLE` recebe só um verificador SCRAM-SHA-256 calculado no runner, nunca a senha em claro.
9. `npm ci --ignore-scripts` roda sem segredo. O passo seguinte exporta `SEED_DATABASE_URL` (usuário `app_eventos_seed.<ref>` no mesmo pooler) e `SEED_REF_ESPERADA=rpnyvqinqdvqwripqlxj` e roda:

   `npm run demo:semear -- --alvo=producao --ref=rpnyvqinqdvqwripqlxj --ator=<uuid> --aceitar-pessoas-iam=<input> --aprovacao="<input>"`

10. O log imprime as contagens de antes e de depois, o manifesto vivo (`eventos.seed_item` com `removido_em` nulo) e a linha `SEED_DEMO_EXECUTADO`.
11. Um passo com `if: always()` faz `ALTER ROLE app_eventos_seed NOLOGIN PASSWORD NULL`, `COMMENT ON ROLE app_eventos_seed IS NULL`, e confere em `pg_authid` que `rolcanlogin` é falso, a senha é nula e o comentário é nulo. A partir do PostgreSQL 16, `pg_roles.rolpassword` é sempre `********`, mesmo sem senha.
12. Religue o worker no Easypanel e confira o boot. Isso continua fora do workflow.

O log do `psql --echo-all` do arquivo do GH sobe como artifact `gh-aplicar-log`, retenção de 7 dias. URL e senha não entram nesse log.

## Por que o gate vem depois do arquivo do GH

`eventos.seed_precheck()` erra de propósito se faltar a política de leitura em `core` e `sensivel`. O próprio arquivo do GH diz isso. A contagem só existe depois do GRANT. Se ela não bater com o input, o `.down` desfaz o GRANT na mesma execução: não há `COMMENT`, nem `LOGIN`, nem seed.

## Rollback

- **Dados:** decriptar o artifact `.age` com a chave privada correspondente ao destinatário público e restaurar com `pg_restore`. O workflow não restaura.
- **Permissões do GH:** `psql -v ON_ERROR_STOP=1 --single-transaction --echo-all -f scripts/janela-seed/gh-proposta-precheck-do-seed.down.sql`. Este `.down` vem **antes** do `.down` da 0030.
- **Login:** o passo final fecha o papel. Se o runner morrer no meio, repita à mão, como `postgres`:

  `ALTER ROLE app_eventos_seed NOLOGIN PASSWORD NULL;`

  `COMMENT ON ROLE app_eventos_seed IS NULL;`

  e confira em `pg_authid` que `rolcanlogin` é falso, `rolpassword` é nulo e `shobj_description` é nulo.
- **Worker:** continuar parado até o login estar fechado; religar só no fim.

## E-mail do dono

Não há variável nem segredo de repositório `EVENTOS_DONO_EMAIL` usado por outro workflow (o valor vive no Easypanel). Por isso a etapa seed pede o input `dono_email` e mascara o valor no log na hora. Input de `workflow_dispatch` fica visível na UI do run. É dado pessoal.

Pergunta em aberto: na única vez em que isto for disparado, o e-mail deve continuar como input ou passar a ser um segredo de repositório apagado junto com `IAM_PESSOAS_ADMIN_URL`?
