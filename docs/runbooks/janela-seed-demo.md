# Runbook: janela do seed de demonstração

Workflow pontual `.github/workflows/janela-seed-demo.yml`. Ele cifra um snapshot do iam-pessoas (ref `rpnyvqinqdvqwripqlxj`) e, numa segunda execução, aplica o arquivo de permissões do GH, grava o ator, abre o login de `app_eventos_seed` por duas horas e roda `demo:semear`. Não altera a migration `0030_seed-demo` e não para nem religa o worker.

O repositório **eventos é público**. O log do run, os inputs do `workflow_dispatch` e os artifacts ficam visíveis para qualquer pessoa. Por isso o log não imprime e-mail, texto de aprovação, UUID do ator, senha nem verificador, e os artifacts duram um dia.

Este workflow sai num PR seguinte. Nesse PR de remoção, o usuário apaga os dois segredos em Settings → Secrets and variables → Actions: `IAM_PESSOAS_ADMIN_URL` e `EVENTOS_DONO_EMAIL`. Este repositório não apaga segredo.

## Segredos

Os dois são temporários e só existem para esta janela.

- `IAM_PESSOAS_ADMIN_URL`: URL do **session pooler IPv4**, porta **5432**, database `postgres`, usuário `postgres.<ref>` (ou `postgres`), host `aws-*.pooler.supabase.com`, `sslmode` `require`, `verify-ca` ou `verify-full`. Sem outro parâmetro na query. Entra só nos passos que falam com o banco como administrador.
- `EVENTOS_DONO_EMAIL`: o mesmo e-mail do `EVENTOS_DONO_EMAIL` do serviço web no Easypanel. Não é input. Entra só no passo que resolve o `core.usuario` do dono.

## Quem dispara

Uma pessoa, no GitHub, aba Actions, workflow **Janela do seed de demonstração**, botão **Run workflow**, com a branch **main** selecionada. O job não corre em outra branch (`github.ref == refs/heads/main`): a execução aparece ignorada e não fala com o banco.

Não há outro gatilho. Não há push, cron, `workflow_call` nem `repository_dispatch`. Não dispare pela API nem por `gh workflow run`.

Os inputs são só `etapa`, `pessoas_iam` e `aprovacao`. `pessoas_iam` e `aprovacao` aparecem na página do run.

## Antes de clicar

1. Os dois segredos acima existem.
2. O worker do Eventos está **parado no Easypanel**. Este workflow não mexe nele. A etapa seed falha se `pgboss_eventos.job` tiver linha com `state = 'active'`.
3. Para a etapa seed, o PR #113 já está na main (existe `npm run demo:semear`) e a migration `0030_seed-demo` **já foi aplicada** no iam-pessoas, fora deste workflow. O primeiro passo da etapa seed exige `eventos.seed_precheck()` e recusa se `app_eventos` puder executá-la.

## Sequência

1. **Run workflow**, etapa `snapshot`. Não preencha `pessoas_iam` nem `aprovacao`.
2. O job faz `pg_dump` (formato custom, sem `--file`) e manda o stdout direto para `age`, com o destinatário público de `scripts/janela-seed/age-recipient.txt`. Não grava texto claro. O log imprime só o sha256 e o tamanho do `.age`. O artifact `iam-pessoas-snapshot` fica **1 dia** e é cifrado: quem baixa ainda precisa da chave privada, que **não** está neste repositório. Baixe e guarde fora do GitHub no mesmo dia.
3. Aplique a `0030` pelo migrator (ou `psql -v ON_ERROR_STOP=1 --single-transaction --echo-all`), ainda com o worker parado. Confira que o migrador não ficou com `SET` em `app_eventos_seed_precheck`. Se sobrou: `REVOKE app_eventos_seed_precheck FROM CURRENT_USER;`.
4. **Run workflow** de novo, etapa `seed`, na main:
   - `pessoas_iam`: o inteiro exato de `pessoas_com_iam` (sem default, sem zero à esquerda);
   - `aprovacao`: o texto da decisão, o mesmo que vai em `--aprovacao`.
5. O job confere o sha256 do arquivo do GH, exige zero jobs `active`, aplica `scripts/janela-seed/gh-proposta-precheck-do-seed.sql` e só então chama `eventos.seed_precheck()`. `pessoas_com_iam` tem de ser igual ao input. `sensivel`, `mensagens_enviadas_fora_do_seed`, `registro_usuario_recente` e `notificacoes_em_convocacao_semeada` têm de ser 0. `pessoas_total` é impresso e não entra nesse gate.
6. Se a contagem não bater, o job aplica o `.down` do arquivo do GH e para. Não grava ator, não abre login e não semeia.
7. Se bater, resolve o ator pelo segredo `EVENTOS_DONO_EMAIL`, grava `COMMENT ON ROLE app_eventos_seed IS 'ator=<uuid>'` sem ecoar o comando, abre `LOGIN` por duas horas (relógio do banco), `CONNECTION LIMIT 1`, senha aleatória no runner. O `ALTER ROLE` recebe só um verificador SCRAM-SHA-256 calculado no runner. Senha e verificador não vão para o log.
8. `npm ci --ignore-scripts` roda sem segredo. O passo seguinte exporta `SEED_DATABASE_URL` (usuário `app_eventos_seed.<ref>` no mesmo pooler) e `SEED_REF_ESPERADA=rpnyvqinqdvqwripqlxj` e roda `npm run --silent demo:semear` com `--alvo=producao`, `--ref`, `--ator`, `--aceitar-pessoas-iam` e `--aprovacao`. A saída impressa é só o resumo de contagens. Linha com ator, e-mail, aprovação, URL ou senha não entra no log.
9. O log imprime as contagens de antes e de depois, o manifesto vivo (só `tabela=quantidade`) e, da linha `SEED_DEMO_EXECUTADO`, só `id`, `acao`, `criado_em` e as contagens.
10. Um passo com `if: always()` faz `ALTER ROLE app_eventos_seed NOLOGIN PASSWORD NULL`, `COMMENT ON ROLE app_eventos_seed IS NULL`, e confere em `pg_authid` que `rolcanlogin` é falso, a senha é nula e o comentário é nulo. A partir do PostgreSQL 16, `pg_roles.rolpassword` é sempre `********`, mesmo sem senha.
11. Religue o worker no Easypanel e confira o boot. Isso continua fora do workflow.

O log do `psql --echo-all` do arquivo do GH sobe como artifact `gh-aplicar-log`, retenção de **1 dia**. URL e senha não entram nesse log.

## Por que o gate vem depois do arquivo do GH

`eventos.seed_precheck()` erra de propósito se faltar a política de leitura em `core` e `sensivel`. O próprio arquivo do GH diz isso. A contagem só existe depois do GRANT. Se ela não bater com o input, o `.down` desfaz o GRANT na mesma execução: não há `COMMENT`, nem `LOGIN`, nem seed.

## Rollback

- **Dados:** decriptar o artifact `.age` com a chave privada correspondente ao destinatário público e restaurar com `pg_restore`. O workflow não restaura. O artifact some depois de um dia.
- **Permissões do GH:** `psql -v ON_ERROR_STOP=1 --single-transaction --echo-all -f scripts/janela-seed/gh-proposta-precheck-do-seed.down.sql`. Este `.down` vem **antes** do `.down` da 0030.
- **Login:** o passo final fecha o papel. Se o runner morrer no meio, repita à mão, como `postgres`:

  `ALTER ROLE app_eventos_seed NOLOGIN PASSWORD NULL;`

  `COMMENT ON ROLE app_eventos_seed IS NULL;`

  e confira em `pg_authid` que `rolcanlogin` é falso, `rolpassword` é nulo e `shobj_description` é nulo.
- **Worker:** continuar parado até o login estar fechado; religar só no fim.
