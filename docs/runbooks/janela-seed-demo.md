# Runbook: janela do seed de demonstração

Workflow pontual `.github/workflows/janela-seed-demo.yml`. Ele cifra um snapshot dos schemas `eventos` e `drizzle` do iam-pessoas e, numa segunda execução, aplica o arquivo de permissões do GH, grava o ator, abre o login de `app_eventos_seed` por 45 minutos e roda `demo:semear`. Não altera a migration `0030_seed-demo` e não para nem religa o worker.

O repositório **eventos é público**. O log do run, os inputs do `workflow_dispatch` e os artifacts ficam visíveis para qualquer pessoa. O log não imprime e-mail, texto de aprovação, UUID do ator, senha, verificador nem host. Da auditoria saem só `acao`, `origem`, `criado_em`, um booleano de existência e contagens.

Este workflow sai num PR seguinte. Nesse PR de remoção, o usuário apaga os dois segredos do environment `janela-seed-demo`: `IAM_PESSOAS_ADMIN_URL` e `EVENTOS_DONO_EMAIL`. Este repositório não apaga segredo.

## Environment

O job usa `environment: janela-seed-demo` e só então lê os segredos. O `if: github.ref == 'refs/heads/main'` continua no job.

Criar, uma vez, na interface do GitHub:

1. Repositório → **Settings** → **Environments** → **New environment**. Nome: `janela-seed-demo`.
2. **Deployment branches and tags** → **Selected branches and tags** → **Add deployment branch rule** → nome da branch `main`. Não deixe "all branches".
3. **Required reviewers** → adicionar a si mesmo → **Save protection rules**. Sem a aprovação desse reviewer o job não começa.
4. **Environment secrets** → **Add secret**:
   - `IAM_PESSOAS_ADMIN_URL`: URL do session pooler IPv4, porta **5432**, database `postgres`, usuário `postgres.<ref>`, host `aws-*.pooler.supabase.com`, `sslmode` `require`, `verify-ca` ou `verify-full`. Sem outro parâmetro na query. O `<ref>` tem de bater com o sha256 versionado em `scripts/janela-seed/ref.sha256`. O ref não está escrito no repositório.
   - `EVENTOS_DONO_EMAIL`: o mesmo e-mail do `EVENTOS_DONO_EMAIL` do serviço web no Easypanel.
5. Se esses nomes existirem em **Repository secrets**, apague-os de lá. Os dois valores ficam só no environment.
6. No PR que remover o workflow, apague o environment (ou, no mínimo, os dois segredos).

`IAM_PESSOAS_ADMIN_URL` entra só nos passos que falam com o banco como admin. `EVENTOS_DONO_EMAIL` entra só no passo que resolve o `core.usuario` do dono.

## Quem dispara

Uma pessoa, no GitHub, aba Actions, workflow **Janela do seed de demonstração**, botão **Run workflow**, branch **main**. O reviewer do environment aprova. Em outra branch o job é ignorado e não fala com o banco.

Não há outro gatilho. Não dispare pela API nem por `gh workflow run`.

Inputs: `etapa`, `pessoas_iam`, `mensagens_enviadas`, `registro_usuario`, `aprovacao`, `hoje`, `desde`. Todos aparecem na página do run. Fora `etapa`, só valem na etapa `seed`.

## Antes de clicar

1. O environment e os dois segredos acima existem.
2. O worker do Eventos está **parado no Easypanel**. Este workflow não mexe nele. A etapa seed falha se `pgboss_eventos.job` tiver linha `state = 'active'` ou se `pg_stat_activity` mostrar `app_eventos_worker`. A checagem se repete imediatamente antes do `demo:semear`.
3. Para a etapa seed, o PR #113 já está na main (existe `npm run demo:semear`) e a migration `0030_seed-demo` v6 já foi aplicada. O job confere o sha256 do arquivo (`a37052ac2e99d1a046ea809388990b42ae3ca67ac4586d9407e80149e8c2c476`, o hash que o drizzle 0.45.4 grava em `drizzle.__drizzle_migrations_eventos`) e para se não houver exatamente uma linha.

## Seed completo (v2, migration 0031, 10/12/2026)

A primeira janela (10/12) gravou 147 linhas e não era o que o usuário queria: ele pediu o painel "como se o time inteiro já estivesse usando há 6 meses", visto de 27/07/2027, com histórico desde 15/12/2026. O seed v2 cria as vagas e a equipe de cada evento com as pessoas que já estão no banco e preenche o fluxo todo: trilhas, copies, voos, hotel, quartos, caronas, disponibilidade e custos. Detalhes na emenda do ADR 0019.

A etapa `seed` agora **troca** a demonstração: o `demo:semear` roda com `--trocar`, que tira a demonstração anterior (a mesma limpeza do `demo:limpar --aplicar`, com os mesmos bloqueios) e grava a completa, na mesma conexão. Se a limpeza parar num bloqueio, nada novo é gravado. O log mostra `limpeza removidos=<n>` antes das contagens.

Sequência desta janela, com o **worker ainda parado**:

1. Etapa `snapshot` de novo (o snapshot anterior é de antes da primeira janela; este guarda o estado de agora). Baixe o artifact no mesmo dia.
2. Merge do PR do seed completo na main. O deploy aplica a migration `0031_seed-demo-completo` no iam-pessoas. Espere o deploy terminar.
3. Etapa `contagens`. Anote os três números.
4. Etapa `seed`, com os mesmos inputs de antes e mais dois:
   - `hoje`: `2027-07-27` (a data de hoje da demonstração);
   - `desde`: `2026-12-15` (o dia em que o histórico começa).
   Vazios, valem a data real e seis meses antes dela.
5. O job confere o hash da 0030 (valor fixo) e o da 0031 (sha256 do arquivo da main contra `drizzle.__drizzle_migrations_eventos`) antes de abrir o login.
6. Religue o worker no Easypanel.

O que o seed v2 **não** grava: presença, avisos do sino e histórico de ações (`registro_acao`). As telas que leem esse histórico ficam sem as etapas antigas.

O relógio do programa continua o real. Vistos de dezembro de 2026, os eventos de 2027 aparecem como futuros, com escala comunicada, voo emitido e custo pago em datas que ainda não chegaram. Mostrar "hoje = 27/07/2027" na tela exige uma data simulada no programa, que não faz parte deste seed.

Para tirar tudo: `demo:limpar --aplicar` pelo mesmo caminho. A limpeza devolve o status da escala do evento e a confirmação das vagas ao que eram, só onde a linha ainda está como o seed deixou. Se o time agir sobre um item da demonstração (gera `registro_acao` naquela linha), a limpeza para no bloqueio e a volta é pelo snapshot.

## Opção B: contagens de teste (09/12/2026)

Em 09/12 o banco tinha 19 mensagens `ENVIADA` e 255 ações de `USUARIO` nos últimos 30 dias, de 5 usuários. O usuário confirmou que são testes dele e do time ("São testes"). O gate continua fechado e passa a aceitar esses dois sinais do mesmo jeito que `pessoas_com_iam`: pelo número exato, com o texto de `aprovacao`.

- `mensagens_enviadas`: o inteiro exato de `mensagens_enviadas_fora_do_seed`. Vazio quer dizer que tem de ser 0.
- `registro_usuario`: o inteiro exato de `registro_usuario_recente`. Vazio quer dizer que tem de ser 0.
- Qualquer contagem diferente do input aborta, maior ou menor, no gate do admin e de novo dentro da transação do seed.
- `sensivel` e `notificacoes_em_convocacao_semeada` não têm exceção: têm de ser 0.

`registro_usuario_recente` anda sozinho: cada clique de alguém do time no painel soma uma linha, e cada ação que passa de 30 dias sai da conta. Por isso os números são lidos na etapa `contagens` logo antes da etapa `seed`, e **ninguém usa o painel entre uma e outra**. Se alguém usar, o seed aborta sem gravar nada, o job aplica o `.down` do arquivo do GH e fecha o login. Basta ler as contagens de novo e repetir a etapa `seed`.

## Sequência

0. **Run workflow**, etapa `contagens`. Só lê (transação `READ ONLY`) e imprime os seis números. Anote `pessoas_com_iam`, `mensagens_enviadas_fora_do_seed` e `registro_usuario_recente`. Pode repetir quantas vezes quiser.
1. **Run workflow**, etapa `snapshot`.
2. O job faz `pg_dump --format=custom` só de `--schema=eventos` e `--schema=drizzle`, sem `--file`. O stdout passa por `tee` e `wc -c` (o dump não vai para disco) e entra no `age`. Se aparecer o arquivo `./-`, ou se o claro tiver menos de 4096 bytes, o job apaga a saída e falha. O caso do `--file=-` mede 0 bytes em claro e um `.age` de cerca de 200 bytes. O log imprime só o sha256 e o tamanho do `.age`. O artifact `iam-pessoas-snapshot` fica **1 dia**. A chave privada do age **não** está no repositório. Baixe o artifact no mesmo dia.
3. Aplique a `0030` pelo migrator, ainda com o worker parado, se o hash ainda não estiver na tabela. Confira que o migrador não ficou com `SET` em `app_eventos_seed_precheck`.
4. **Run workflow**, etapa `seed`:
   - `pessoas_iam`: o inteiro exato de `pessoas_com_iam`;
   - `mensagens_enviadas` e `registro_usuario`: os inteiros exatos lidos na etapa `contagens` (opção B);
   - `aprovacao`: o texto da decisão.
5. O job lê as seis contagens da 0030 v6 com `SELECT` só de leitura, como admin, **antes** do arquivo do GH. Não chama `eventos.seed_precheck()`: o papel `postgres` do Supabase não é superuser e a função erra sem o arquivo do GH. `pessoas_com_iam` tem de ser igual ao input. `mensagens_enviadas_fora_do_seed` e `registro_usuario_recente` têm de ser iguais aos inputs da opção B, ou 0 quando o input veio vazio. `sensivel` e `notificacoes_em_convocacao_semeada` têm de ser 0. Se não bater, o arquivo do GH não é aplicado e não há `.down`.
6. Se bater, aplica o arquivo do GH, grava o comentário do ator sem ecoar o comando, abre `LOGIN` por 45 minutos (relógio do banco), `CONNECTION LIMIT 1`, senha só como verificador SCRAM-SHA-256.
7. Rechecagem de jobs `active` e de sessões `app_eventos_worker`. Aí `npm ci --ignore-scripts` (sem segredo) e `npm run --silent demo:semear --trocar`, com `--aceitar-mensagens-enviadas`, `--aceitar-registro-usuario`, `--hoje` e `--desde` quando os inputs vieram. A ref de `--ref` e de `SEED_REF_ESPERADA` sai do usuário `postgres.<ref>` da URL, mascarada. A saída impressa não traz UUID, e-mail, aprovação nem URL.
8. Depois do seed, o job relê `pessoas_com_iam`. Se for diferente do input, termina com `exit 1`. O log da auditoria é `acao`, `origem`, `criado_em`, `existe=true|false` e contagens.
9. Um passo `if: always()` faz `NOLOGIN`, `PASSWORD NULL` e `COMMENT NULL`. Um passo `if: cancelled() || failure()` aplica o `.down` do arquivo do GH quando ele chegou a ser aplicado e o seed não terminou bem.
10. Religue o worker no Easypanel. Isso continua fora do workflow.

O `--echo-all` da DDL do arquivo do GH sobe como artifact `gh-aplicar-log`, retenção de **1 dia**.

## Por que o gate não chama a função

`eventos.seed_precheck()` é `SECURITY DEFINER` e erra se faltar a política de leitura em `core` e `sensivel`. O admin não é superuser, então o gate repete o `SELECT` de contagens da função, em transação `READ ONLY`, e só então aplica o arquivo do GH. Dentro da transação do `demo:semear` a função continua sendo chamada, como no #113.

## Certificado do pooler

O `demo:semear` fala com o pooler do Supabase pelo `pg` do Node, que trata `sslmode=require` como `verify-full`. O certificado do pooler é assinado pela **Supabase Root 2021 CA**, que o Node não conhece: sem ela o seed para em `SELF_SIGNED_CERT_IN_CHAIN` antes de autenticar (foi o que aconteceu no run 48575504444). O `psql` do admin não confere a cadeia com `sslmode=require`, por isso os outros passos passavam.

A raiz está em `scripts/janela-seed/supabase-root-2021-ca.pem` (fingerprint SHA-256 `80:70:25:AD:50:D4:ED:21:9D:2C:9C:7D:29:9C:00:4F:82:4E:B0:0C:F7:F6:5A:FE:F6:07:D0:7B:72:E6:CA:FA`, validade até 26/04/2031). Ela foi lida da cadeia que o pooler apresenta em `aws-0` e `aws-1` de `sa-east-1`. O passo do seed confere o sha256 do arquivo e passa o caminho em `NODE_EXTRA_CA_CERTS`. Se a raiz estivesse errada, a conexão falharia; ela não afrouxa a verificação.

Quando o seed falha, o log mostra só o código do erro (`erro do seed (SQLSTATE ...)`); a mensagem continua suprimida porque o repositório é público.

## Rollback

- **Dados:** decriptar o artifact `.age` com a chave privada e restaurar com `pg_restore`. O workflow não restaura. O artifact some depois de um dia.
  - A chave privada fica só com o dono do produto, fora do repositório. A chave pública em `scripts/janela-seed/age-recipient.txt` foi trocada em 10/12/2026 porque a privada da primeira não estava com ele; o snapshot de 10/12 feito com a chave antiga não abre e não vale como cópia.
  - Gerar a chave com `age-keygen -pq=false`: o `age` do runner (1.2.1) não aceita a chave pós-quântica que o `age` 1.4 gera por padrão.
- **Permissões do GH:** se o job falhar depois de aplicar o arquivo, o próprio passo de falha roda o `.down`. À mão: `psql -v ON_ERROR_STOP=1 --single-transaction --echo-all -f scripts/janela-seed/gh-proposta-precheck-do-seed.down.sql`, **antes** do `.down` da 0030.
- **Login:** o passo final fecha o papel. Se o runner morrer antes dele:

  `ALTER ROLE app_eventos_seed NOLOGIN PASSWORD NULL;`

  `COMMENT ON ROLE app_eventos_seed IS NULL;`

  e confira em `pg_authid` que `rolcanlogin` é falso, `rolpassword` é nulo e `shobj_description` é nulo. A partir do PostgreSQL 16, `pg_roles.rolpassword` é sempre `********`.
- **Worker:** continuar parado até o login estar fechado.

## Follow-up

Não entrou neste PR, porque exigiria escrever em `eventos.registro_acao` ou alterar o script do #113: uma linha `SEED_DEMO_LOGIN_FECHADO` e o `github.run_id` dentro da auditoria. A policy da 0030 só aceita `SEED_DEMO_EXECUTADO` e `SEED_DEMO_LIMPO` para `app_eventos_seed`.
