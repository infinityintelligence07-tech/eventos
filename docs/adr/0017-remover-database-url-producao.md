# ADR 0017 — A `DATABASE_URL` deixa de existir em produção (web e worker)

- **Arquivo no repo:** `docs/adr/0017-remover-database-url-producao.md`
- **Status:** Aceito em 2026-12-08 pelo Gerente de Projetos (opção (c), respostas das 13:00 UTC-3). Aplicação **PENDENTE**: depende do PR da ADR 0017, da 2W e da revisão da Segurança.
- **Numeração:** o PR do Dev que remove a `DATABASE_URL` é chamado aqui de "PR da ADR 0017", sem número, até ser aberto (o #73 real é o PR-A do 0015, compare-and-set).
- **Relaciona:** ADR 0016 (**reverte em parte**: Decisão 9, na parte da `DATABASE_URL`, e item 11.5), PR #70 (ciclo 2, `urls.ts`), PR #72 (job de colaboradores), runbook `eventos-troca-papel-banco.md` (v3.8), relatório `database-url-2b.md`.
- **Reversão parcial explícita:** a Decisão 9 do ADR 0016 dizia que "a `DATABASE_URL` de leitura (`app_eventos_leitura`) vai para a 6543", e o item 11.5 dizia que a 2b seria "`DATABASE_URL` para o papel definitivo". **As duas frases deixam de valer.** A `DATABASE_URL` não vai para papel nem porta nenhuma: em produção ela é **apagada**. O restante do ADR 0016 continua válido (worker na 5432 por causa do LISTEN do pg-boss, ordem do rollout, dono do `pgboss_eventos`). O ADR 0016 recebeu uma nota na Decisão 9 e a nova redação do item 11.5.

## Contexto
- O DevOps achou um problema na 2b: em produção, `primeiroProblema` recusa duas URLs com o mesmo usuário, host e porta (`src/core/db/urls.ts:155-165`). A identidade é usuário + host + porta e não considera o database (`urls.ts:108-110`, `:158`). A 2b planejada punha a `DATABASE_URL` em `app_eventos_leitura`:6543, igual à `_LEITURA` da época, e o boot da web pararia.
- O `urls.ts` só existe no branch do PR #70 (head `fbffc76`); não existe na `main`. Não há comentário nem commit que explique o porquê da regra; a intenção (provar que cada pool tem o seu papel e que a leitura não é a `DATABASE_URL` com outro nome) é **inferência**, apoiada pelos testes `src/core/db/__tests__/urls.test.ts:122-132`, em especial `_LEITURA = DATABASE_URL` (`:124`).
- **Atualização v3.5 do runbook.** Na 2a, a `DATABASE_URL_LEITURA` ficou em `app_eventos_leitura`:5432 (sessão), por incerteza sobre as `options` de read-only na 6543. Com isso, uma `DATABASE_URL` = `app_eventos_leitura`:6543 voltaria a passar na regra, mas **só pela diferença de porta**: mesmo papel, mesmo host. É contornar a intenção do check, e quebraria de novo se a `_LEITURA` mudasse de porta.
- **O que a `DATABASE_URL` faz de fato em produção.** Web: só `/api/health` (`select 1`, `health.ts:3,7`) e `/api/versao` (lê `eventos.processo`, `processo.ts:16-19`), pelo pool geral `db`/`pool` (`client.ts:13`). Worker: só o fallback do pg-boss e do `worker` enquanto a `WORKER_DATABASE_URL` não existe (`boss.ts:9`, `client.ts:19` no #70; `boss.ts:8` e `client.ts:17` no #72). Esse fallback existe hoje no código; a Decisão 1 (C1) manda tirá-lo. Depois do #72, o job de colaboradores usa `worker.db`. A `DATABASE_URL` continua obrigatória na configuração (`src/core/config/leitura.ts:5`) e é a conexão dos modos local e teste.
- **Critério da Segurança:** sem fallback entre URLs e `session_user` estrito por conexão. `decidirPapel` é estrito para `_LEITURA` e `_ESCRITA` (`urls.ts:191-198`), mas na `DATABASE_URL` aceita qualquer papel que não seja `postgres` (sem a flag), `supabase_admin` ou `service_role` (`urls.ts:199-204`).
- **Read-only.** Uma pesquisa externa (issue `supabase/supavisor#1272` e PR `#1273`, PR de docs `supabase#53520`) indica que o Supavisor descarta startup options diferentes de `search_path` nos dois modos, mas isso **não foi provado neste projeto**. O que está provado no catálogo é o `ALTER ROLE` de `app_eventos_leitura` com `default_transaction_read_only=on` e `statement_timeout=15s`, e o `GRANT SELECT`. A **barreira de read-only é o grant de `SELECT` mais o `ALTER ROLE`**; a camada de `options` do app (`database.ts:15-18,42`) não conta como garantia.
- Latência: a VPS fica a cerca de 115 ms do banco, então nenhum desenho acrescenta consulta.

## Decisão
1. **Opção (c).** Em produção, a `DATABASE_URL` deixa de existir na web e no worker. Não há papel novo, não há porta a escolher e não há migration.
   - **Web:** só `DATABASE_URL_LEITURA` (`app_eventos_leitura`:5432, como na v3.5) e `DATABASE_URL_ESCRITA` (`app_eventos`:6543). O health (`/api/health?db=1`) e a versão (`/api/versao`) passam a ler pelo pool de leitura. O healthcheck do `Dockerfile` chama `/api/health` sem `?db=1` e não toca o banco (`src/app/api/health/route.ts:6-10` no #70). O health **não** pode chamar `aquecimento.usado()` (`leitura.ts:72`), para o healthcheck de 30 s (`Dockerfile:59-60`) não manter o aquecimento ligado para sempre, se algum dia o healthcheck passar a usar `?db=1`.
   - **Worker:** só `WORKER_DATABASE_URL` (`app_eventos_worker`:5432). **Sem fallback para a `DATABASE_URL` no código** (C1, decisão do Gerente, 2026-12-08 13:49): o worker fica **fail-closed junto com a 2W**. Em produção de verdade, o worker sem `WORKER_DATABASE_URL` recusa subir. O PR da ADR 0017 tira o `?? urls.geral` (`boss.ts:9`) e o `urls.worker ? … : { db, pool }` (`client.ts:19`) do worker em produção; fora de produção (local e testes) o comportamento atual pode continuar.
   - **Fora de produção** (local, teste, desenvolvimento e CLIs), a `DATABASE_URL` continua obrigatória. Em produção ela pode estar **ausente**, e a ausência não é erro (C2); se estiver definida antes da limpeza, continua validada pelas travas de hoje, e depois da limpeza é recusada.
2. **2b nova (regra fixada pelo Gerente):** a 2b passa a ser **apagar a `DATABASE_URL` da web e do worker depois do deploy do PR da ADR 0017 e da 2W**, junto com a remoção de `PERMITIR_POSTGRES_ATE_2B`. O rollback da 2b é **operacional**: o próprio usuário recoloca a `DATABASE_URL` guardada **em cofre** e a flag nos serviços afetados e faz o redeploy; vale até a Fase 6. Ele só é permitido sob o **aceite de risco do usuário das 12:14/12:16** (até a troca ser conferida, segundo o Gerente). **Cada uso** é registrado no aceite: **quem fez, quando e o motivo**, além de onde a URL estava guardada. O registro e o runbook guardam só **nomes** de variáveis, nunca valores. Enquanto houver `postgres`, o ALTO do CDG-20 volta a valer; corrigir a causa e voltar ao papel dedicado é prioridade, e o retorno também entra no registro.
3. **`decidirPapel` estrito no PR da ADR 0017** (resposta 2). Em produção, a `DATABASE_URL` só aceita `postgres` com `PERMITIR_POSTGRES_ATE_2B=1`; qualquer outro papel recusa. O #70 não reabre.
4. **A `DATABASE_URL_LEITURA` fica na 5432** até haver prova de read-only pelo pooler na 6543. A prova **não entra agora** (resposta 4). A conferência sem senha do DevOps é feita **depois da 2b** (seção "Verificação pós-merge"), o mesmo momento dessa seção. A prova com senha do papel fica **opcional**, para quando o usuário quiser.
5. **Sem fallback no worker já no PR da ADR 0017 (C1):** o fail-closed do worker **não** fica para a limpeza; entra junto com a 2W. **Limpeza (depois da Fase 6, outro PR):** remover a flag, o ramo `postgres` de `decidirPapel` e o que restar do fallback fora de produção; em produção, `DATABASE_URL` definida passa a recusar.
6. **Sem banco:** nenhum grant, papel ou migration novo. O `app_eventos_leitura` já tem `SELECT` e policy em `eventos.processo` (`0011_versao-dos-processos.sql:14,20`).

### Decisões do Gerente de Projetos (respostas das 13:00 UTC-3, 2026-12-08)
1. Aceita a opção (c). A ADR 0017 sobe como **PR de docs separado**.
2. O `decidirPapel` estrito vai no **PR da ADR 0017**; o **#70 não reabre**.
3. A conferência no EasyPanel (healthcheck e `DATABASE_URL_ESCRITA` do worker) fica com o Gerente, que vai pedir ao DevOps.
4. A prova de read-only pelo pooler não entra agora. A barreira é o **grant de `SELECT` mais o `ALTER ROLE` de read-only**. Depois do merge, o DevOps confere pelo `pg_db_role_setting` e procurando `25006` no log, sem senha. A prova com senha fica opcional, para quando o usuário quiser.
5. A aceitação dessa barreira pela Segurança será levada na **revisão do PR da ADR 0017**.
6. O **PR da ADR 0017 espera o #72**.
7. O **#72 é o PR do job de colaboradores**.

### Decisão do Gerente de Projetos (13:49 UTC-3, 2026-12-08, sobre as condições da Segurança no #76)
- **C1:** o worker fica **fail-closed junto com a 2W**, **sem fallback para a `DATABASE_URL` no código**. O rollback da 2W passa a ser operacional: o usuário recoloca temporariamente a `WORKER_DATABASE_URL` com o `postgres`, coberto pelo aceite do usuário das 12:14/12:16 até a troca ser conferida. Cada uso desse rollback é registrado: quem fez, quando e o motivo. Vale o mesmo para o rollback da 2b.
- **C2, C3 e N8:** ficam como critérios de aceite do PR de código da ADR 0017 (seção seguinte).
- **C4:** as referências foram conferidas contra o código (seção "Referências conferidas").

### Rollout (com a 2b nova)
Ordem, com os nomes do runbook `eventos-troca-papel-banco.md`:
1. **2a** (#70 com as envs; `_LEITURA` na 5432).
2. **Migration de grants** do Dados, aplicada com o OK do usuário, e redeploy.
3. **#72** (job de colaboradores).
4. **2W** (`WORKER_DATABASE_URL` no worker).
5. **PR de docs da ADR 0017**, separado (resposta 1). Pode andar em paralelo aos passos 3 e 4.
6. **PR da ADR 0017** (Dev), a partir da `main` **depois** do #72 (resposta 6), com revisão da Segurança (resposta 5).
7. **2b nova:** apagar a `DATABASE_URL` da web e do worker, e a `PERMITIR_POSTGRES_ATE_2B`, depois do deploy do PR da ADR 0017 e da 2W.
8. **2T.**
9. **Fase 6** (rotação da senha do `postgres`), e depois o PR de limpeza (só a flag e o ramo `postgres`; o fallback do worker já saiu no PR da ADR 0017, junto com a 2W, C1).

O #70 e a 2a **não** são bloqueados por esta decisão; só a 2b depende do PR da ADR 0017.

### Rollback da 2W (operacional)
- Primeiro, reverter o deploy ou corrigir a `WORKER_DATABASE_URL` para o `app_eventos_worker`.
- Só se isso não resolver, o próprio usuário recoloca **temporariamente** a `WORKER_DATABASE_URL` com o `postgres`, no EasyPanel. Como o código não tem mais fallback, o worker só volta ao `postgres` por essa ação explícita, nunca por variável ausente.
- Permitido **só sob o aceite de risco do usuário das 12:14/12:16**, até a troca ser conferida.
- **Cada uso** é registrado no aceite: **quem fez, quando e o motivo**, e onde a URL estava guardada (cofre). Só nomes de variáveis, nunca valores.
- Vale até a Fase 6. Voltar ao `app_eventos_worker` é prioridade e também entra no registro.

### Critérios de aceite do PR da ADR 0017 (código, sem número)
- **C1 (worker fail-closed):** o fallback para a `DATABASE_URL` só existe nos modos LOCAL e TESTE, decididos pela mesma função que já separa os modos no #70 (`modoDasUrls`/`emProducaoDeVerdade`); nunca depende só do `NODE_ENV`. Em produção de verdade, worker sem `WORKER_DATABASE_URL` não sobe; com `WORKER_DATABASE_URL` no `postgres`, recusa; com `app_eventos_worker`, sobe e registra só o nome do papel. Teste de mutação: reintroduzir `?? urls.geral` deve falhar. Teste de aceite: demo publicada com `NODE_ENV=production` é tratada pelo modo que `modoDasUrls`/`emProducaoDeVerdade` decidir, nunca pelo `NODE_ENV`; o caso precisa estar coberto por teste.
- **C2 (web sem `DATABASE_URL`):** em produção, `urls.geral` ausente não é erro; o boot (`subirBanco`) pula a `DATABASE_URL` quando ela está ausente (`boot.ts:24` hoje põe `urls.geral` sempre nos alvos); o `client.ts` não exige `urls.geral` (`client.ts:13` hoje cria o pool geral na carga do módulo com `urls.geral.url`); o pool geral não é criado em produção (import tardio ou pool da `_LEITURA`); health (`/api/health?db=1`) e versão leem pela `_LEITURA` sem chamar `aquecimento.usado()` (`leitura.ts:72`). Teste: boot da web em produção sem `DATABASE_URL`, com `_LEITURA` e `_ESCRITA`, sobe; `/api/health?db=1` e `/api/versao` respondem pela `_LEITURA`; `DATABASE_URL` definida em produção depois da limpeza recusa.
- **N8 (boot do worker):** o worker chama `subirBanco()` no início de `runWorkerOnce` (`src/worker.ts`), com `WORKER_DATABASE_URL` estrita = `app_eventos_worker`. Hoje `subirBanco` só é chamado pela web (`src/instrumentation.ts:12-13` no #70).
- **C3 (verificação):** ver a seção seguinte.
- O `decidirPapel` estrito (Decisão 3) continua nesse PR.

### Verificação pós-merge (sem senha)
**Momento único:** depois da 2b (com o PR da ADR 0017 e a 2W já publicados). Feita pelo DevOps, só leitura:
1. **Default do papel:** `select setconfig from pg_db_role_setting where setrole = 'app_eventos_leitura'::regrole` deve mostrar `default_transaction_read_only=on` e `statement_timeout=15s`.
2. **Logs:** procurar `25006` (`read-only transaction`) e `42501` nos primeiros 30 min depois da 2b, **incluindo o horário de uma rodada do sync**. Um `25006` mostra que alguma camada read-only barrou a escrita, mas **não prova qual**: pode ser o padrão do papel (`ALTER ROLE`), as `options` do app ou uma transação marcada READ ONLY pelo código. A garantia da barreira vem do grant de `SELECT` e do `ALTER ROLE`, conferidos no catálogo (item 1 e item 7). Ausência de `42501` em fluxo crítico é o esperado.
3. **Sessões** (`pg_stat_activity`, consulta da Fase 4 do runbook): depois da 2b, **0 conexões `postgres`** vindas da aplicação. No serviço web, só `app_eventos_leitura` (5432) e `app_eventos` (6543); no worker, só `app_eventos_worker` (5432).
4. **Boot:** o log de boot não pode ter aviso `papel postgres permitido só até a etapa 2b`.
5. **Smoke da web:** `/api/health` e `/api/versao` respondem; login e uma tela de leitura funcionam.
6. **Smoke dos jobs do worker (C3):** um ciclo da sincronização de turmas e um do job de colaboradores concluídos sem falha em `pgboss_eventos.job` e sem `42501` no log, com as conexões do worker aparecendo como `app_eventos_worker` no `pg_stat_activity`.
7. **Teste de aceite de grants da 2b (C3; Dados, catálogo, só leitura):** `has_table_privilege`, `has_schema_privilege` e `has_function_privilege` de `app_eventos_leitura`, `app_eventos` e `app_eventos_worker` em cada objeto que as telas e os jobs tocam, mais atributos do papel, donos, `SECURITY DEFINER` executável, `CREATE`, default privileges e memberships, comparados com a matriz aprovada. Qualquer divergência dispara o rollback.
8. **Boot do worker (N8):** o log de boot do worker mostra o `session_user` = `app_eventos_worker`, sem URL, senha nem host.
A prova com senha do papel (rodar `show default_transaction_read_only` e uma escrita como `app_eventos_leitura` pelo pooler nas duas portas) fica **opcional**, e depende do usuário.

## Alternativas
- **(a) Papel próprio** (por exemplo `app_eventos_ambiente`): custa `CREATE ROLE`, grants, uma policy nova (`0011…sql:16-20` cria policy por papel), mais uma migration na fila serial, uma credencial nova no ambiente e rotação. Protege só um `select 1` e uma leitura de versão. **Descartada** (viola YAGNI e aumenta a superfície).
- **(b) `DATABASE_URL` = `app_eventos_leitura`:6543:** passa na regra **só pela diferença de porta** (mesmo papel e host da `_LEITURA`, que está na 5432). Mantém uma credencial redundante e não fecha o "qualquer papel" de `decidirPapel`. **Descartada.**
- **(d) Afrouxar a regra só para `DATABASE_URL = _LEITURA`:** o teste `urls.test.ts:124` existe para recusar exatamente isso. **Descartada.**

## Consequências
- (+) Uma credencial a menos em cada serviço, sem fallback, e o mapa variável → papel fica 1 para 1 (web: leitura e escrita; worker: worker).
- (+) O pool geral `ambiente` da web deixa de ser criado em produção. Se o EasyPanel ou outro monitor chamar `/api/health?db=1`, ele passa a usar o pool de leitura e a vaga de sessão fixa do pool geral some; o healthcheck padrão do `Dockerfile` não toca o banco.
- (+) A 2b vira remoção de variável, com rollback simples.
- (+) Sem migration e sem fila nova.
- (−) O health e a versão passam a depender do pool de leitura. Aceito: as telas já dependem dele e o boot já o valida.
- (−) O PR da ADR 0017 (Dev) e uma revisão da Segurança.
- (−) Docs com estado antigo a corrigir no PR da ADR 0017. As linhas mudam por branch (ver "Referências conferidas"). O comentário de `database.ts:15-18` chama as `options` de "segunda camada"; deve ser ajustado para dizer que a barreira é grant + `ALTER ROLE`.
- (−) Reverte em parte o ADR 0016 (Decisão 9 e item 11.5), como dito no cabeçalho.

### Pendências
- **PENDENTE:** PR da ADR 0017 (Dev), a revisão da Segurança do PR da ADR 0017 (inclui aceitar a barreira grant + `ALTER ROLE`, resposta 5), a 2W.
- **PENDENTE (Gerente → DevOps):** conferir no EasyPanel se o healthcheck de 30 s é o do `Dockerfile:59-60` e se o worker tem `DATABASE_URL_ESCRITA` (resposta 3).
- **Resolvido na v3.8 (runbook:192):** o rollback da 2W, que na v3.7 dizia "apaga a `WORKER_DATABASE_URL` e, se a 2b já tiver sido feita, recoloca a `DATABASE_URL` guardada" (o que pressupunha o fallback no código), agora segue o C1 (fail-closed): recolocar a `WORKER_DATABASE_URL` com o `postgres`.
- **PENDENTE (índice de ADRs):** não mexer no `docs/adr/README.md` agora. O PR da 0017 sai da `main`, onde 0015 e 0016 ainda não existem; o índice fica para **depois do merge do #71**, para não dar conflito.
- **Opcional:** prova de read-only com senha do papel, quando o usuário quiser.

### Referências conferidas (C4)
Conferidas em 2026-12-08 por leitura do repositório: `main` 22cbe1b, #70 `fbffc76`, #72 `2051edb`, #74 `d0b9e5e`. As linhas do código citadas neste ADR (`urls.ts:108-110`, `:155-165`, `:158`, `:172`, `:191-198`, `:199-204`; `client.ts:13`, `:19`; `boss.ts:9`; `boot.ts:24`; `leitura.ts:72`; `database.ts:15-18,42`) batem com o **#70 `fbffc76`**. Nos outros branches algumas mudam: no #74, por exemplo, `urls.ts:172` vira `:197`, e o fallback do worker está em `client.ts:16`/`boss.ts:8` na `main` e em `client.ts:17`/`boss.ts:8` no #72. Não existe `urls.ts` na `main`.

Docs com estado antigo a corrigir no PR da ADR 0017, com a linha de cada branch:

| Trecho | `main` 22cbe1b | #70 `fbffc76` |
|---|---|---|
| `docs/09-login-e-autorizacao.md`, "P3 — primeiro deploy em modo somente leitura" | 625 | 641 |
| `docs/09-login-e-autorizacao.md`, "`DATABASE_URL` (pooler 6543, `app_eventos_leitura`)" | 707 | 723 |
| `docs/09-login-e-autorizacao.md`, idem, na P4 | 737 | 753 |
| `docs/10-publicar-demo.md`, exemplo `DATABASE_URL=…app_eventos_leitura…:6543/postgres` | 80 | 80 |
| `docs/10-publicar-demo.md`, "A `DATABASE_URL` da web fica (Transaction pooler, porta 6543…)" | 129 | 136 |
| `README.md`, "A leitura das telas usa só `DATABASE_URL_LEITURA`" | não existe nessa redação | 177 |
| `.env.example`, comentário da `DATABASE_URL` e da `_LEITURA` | não existe nessa redação | 3-5, 14 |
| `src/core/db/vagas.ts`, comentário "modo sessão" | 3 | 3 |

Runbook: este ADR cita a **v3.8**.

## Histórico
- 2026-12-08 13:49, condições C1 a C4 do parecer da Segurança sobre o #76.
- 2026-12-08 14:03, itens B1 (runbook v3.8) e B2 (fallback só em LOCAL/TESTE, caso da demo publicada) da Segurança sobre o #76.
