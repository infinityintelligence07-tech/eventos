# ADR 0017 — A `DATABASE_URL` deixa de existir em produção (web e worker)

- **Arquivo no repo:** `docs/adr/0017-remover-database-url-producao.md`
- **Status:** Aceito em 2026-12-08 pelo Gerente de Projetos (opção (c), respostas das 13:00 UTC-3). Aplicação **PENDENTE**: depende do PR da ADR 0017, da 2W e da revisão da Segurança.
- **Numeração:** o PR do Dev que remove a `DATABASE_URL` é chamado aqui de "PR da ADR 0017", sem número, até ser aberto (o #73 real é o PR-A do 0015, compare-and-set).
- **Relaciona:** ADR 0016 (**reverte em parte**: Decisão 9, na parte da `DATABASE_URL`, e item 11.5), PR #70 (ciclo 2, `urls.ts`), PR #72 (job de colaboradores), runbook `eventos-troca-papel-banco.md` (v3.5), relatório `database-url-2b.md`.
- **Reversão parcial explícita:** a Decisão 9 do ADR 0016 dizia que "a `DATABASE_URL` de leitura (`app_eventos_leitura`) vai para a 6543", e o item 11.5 dizia que a 2b seria "`DATABASE_URL` para o papel definitivo". **As duas frases deixam de valer.** A `DATABASE_URL` não vai para papel nem porta nenhuma: em produção ela é **apagada**. O restante do ADR 0016 continua válido (worker na 5432 por causa do LISTEN do pg-boss, ordem do rollout, dono do `pgboss_eventos`). O ADR 0016 recebeu uma nota na Decisão 9 e a nova redação do item 11.5.

## Contexto
- O DevOps achou um problema na 2b: em produção, `primeiroProblema` recusa duas URLs com o mesmo usuário, host e porta (`src/core/db/urls.ts:155-165`). A identidade é usuário + host + porta e não considera o database (`urls.ts:108-110`, `:158`). A 2b planejada punha a `DATABASE_URL` em `app_eventos_leitura`:6543, igual à `_LEITURA` da época, e o boot da web pararia.
- O `urls.ts` só existe no branch do PR #70 (head `fbffc76`); não existe na `main`. Não há comentário nem commit que explique o porquê da regra; a intenção (provar que cada pool tem o seu papel e que a leitura não é a `DATABASE_URL` com outro nome) é **inferência**, apoiada pelos testes `src/core/db/__tests__/urls.test.ts:122-132`, em especial `_LEITURA = DATABASE_URL` (`:124`).
- **Atualização v3.5 do runbook.** Na 2a, a `DATABASE_URL_LEITURA` ficou em `app_eventos_leitura`:5432 (sessão), por incerteza sobre as `options` de read-only na 6543. Com isso, uma `DATABASE_URL` = `app_eventos_leitura`:6543 voltaria a passar na regra, mas **só pela diferença de porta**: mesmo papel, mesmo host. É contornar a intenção do check, e quebraria de novo se a `_LEITURA` mudasse de porta.
- **O que a `DATABASE_URL` faz de fato em produção.** Web: só `/api/health` (`select 1`, `health.ts:3,7`) e `/api/versao` (lê `eventos.processo`, `processo.ts:16-19`), pelo pool geral `db`/`pool` (`client.ts:13`). Worker: só o fallback do pg-boss e do `worker` enquanto a `WORKER_DATABASE_URL` não existe (`boss.ts:9`, `client.ts:19`). Depois do #72, o job de colaboradores usa `worker.db`. A `DATABASE_URL` continua obrigatória na configuração (`src/core/config/leitura.ts:5`) e é a conexão dos modos local e teste.
- **Critério da Segurança:** sem fallback entre URLs e `session_user` estrito por conexão. `decidirPapel` é estrito para `_LEITURA` e `_ESCRITA` (`urls.ts:191-198`), mas na `DATABASE_URL` aceita qualquer papel que não seja `postgres` (sem a flag), `supabase_admin` ou `service_role` (`urls.ts:199-204`).
- **Read-only.** Uma pesquisa externa (issue `supabase/supavisor#1272` e PR `#1273`, PR de docs `supabase#53520`) indica que o Supavisor descarta startup options diferentes de `search_path` nos dois modos, mas isso **não foi provado neste projeto**. O que está provado no catálogo é o `ALTER ROLE` de `app_eventos_leitura` com `default_transaction_read_only=on` e `statement_timeout=15s`, e o `GRANT SELECT`. A **barreira de read-only é o grant de `SELECT` mais o `ALTER ROLE`**; a camada de `options` do app (`database.ts:15-18,42`) não conta como garantia.
- Latência: a VPS fica a cerca de 115 ms do banco, então nenhum desenho acrescenta consulta.

## Decisão
1. **Opção (c).** Em produção, a `DATABASE_URL` deixa de existir na web e no worker. Não há papel novo, não há porta a escolher e não há migration.
   - **Web:** só `DATABASE_URL_LEITURA` (`app_eventos_leitura`:5432, como na v3.5) e `DATABASE_URL_ESCRITA` (`app_eventos`:6543). O health (`/api/health`) e a versão (`/api/versao`) passam a ler pelo pool de leitura. O health **não** pode chamar `aquecimento.usado()` (`leitura.ts:72`), para o healthcheck de 30 s (`Dockerfile:59-60`) não manter o aquecimento ligado para sempre.
   - **Worker:** só `WORKER_DATABASE_URL` (`app_eventos_worker`:5432). O fallback para a `DATABASE_URL` fica até a Fase 6, porque é o rollback da 2W.
   - **Fora de produção** (local, teste, desenvolvimento e CLIs), a `DATABASE_URL` continua obrigatória. Em produção ela é opcional; se estiver definida, continua validada pelas travas de hoje.
2. **2b nova (regra fixada pelo Gerente):** a 2b passa a ser **apagar a `DATABASE_URL` da web e do worker depois do deploy do PR da ADR 0017 e da 2W**, junto com a remoção de `PERMITIR_POSTGRES_ATE_2B`. O rollback da 2b é colar de volta a `DATABASE_URL` guardada e a flag; vale até a Fase 6 e até o PR de limpeza.
3. **`decidirPapel` estrito no PR da ADR 0017** (resposta 2). Em produção, a `DATABASE_URL` só aceita `postgres` com `PERMITIR_POSTGRES_ATE_2B=1`; qualquer outro papel recusa. O #70 não reabre.
4. **A `DATABASE_URL_LEITURA` fica na 5432** até haver prova de read-only pelo pooler na 6543. A prova **não entra agora** (resposta 4). Depois do merge, o DevOps confere **sem senha** (seção "Verificação pós-merge"). A prova com senha do papel fica **opcional**, para quando o usuário quiser.
5. **Limpeza (depois da Fase 6, outro PR):** remover a flag, o ramo `postgres` de `decidirPapel` e o fallback do worker para a `DATABASE_URL`; em produção, `DATABASE_URL` definida passa a recusar e o worker sem `WORKER_DATABASE_URL` recusa subir (fail-closed).
6. **Sem banco:** nenhum grant, papel ou migration novo. O `app_eventos_leitura` já tem `SELECT` e policy em `eventos.processo` (`0011_versao-dos-processos.sql:14,20`).

### Decisões do Gerente de Projetos (respostas das 13:00 UTC-3, 2026-12-08)
1. Aceita a opção (c). A ADR 0017 sobe como **PR de docs separado**.
2. O `decidirPapel` estrito vai no **PR da ADR 0017**; o **#70 não reabre**.
3. A conferência no EasyPanel (healthcheck e `DATABASE_URL_ESCRITA` do worker) fica com o Gerente, que vai pedir ao DevOps.
4. A prova de read-only pelo pooler não entra agora. A barreira é o **grant de `SELECT` mais o `ALTER ROLE` de read-only**. Depois do merge, o DevOps confere pelo `pg_db_role_setting` e procurando `25006` no log, sem senha. A prova com senha fica opcional, para quando o usuário quiser.
5. A aceitação dessa barreira pela Segurança será levada na **revisão do PR da ADR 0017**.
6. O **PR da ADR 0017 espera o #72**.
7. O **#72 é o PR do job de colaboradores**.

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
9. **Fase 6** (rotação da senha do `postgres`), e depois o PR de limpeza.

O #70 e a 2a **não** são bloqueados por esta decisão; só a 2b depende do PR da ADR 0017.

### Verificação pós-merge (sem senha)
Feita pelo DevOps, só leitura, depois do merge do PR da ADR 0017 e depois da 2b:
1. **Default do papel:** `select setconfig from pg_db_role_setting where setrole = 'app_eventos_leitura'::regrole` deve mostrar `default_transaction_read_only=on` e `statement_timeout=15s`.
2. **Logs:** procurar `25006` (`read-only transaction`) e `42501` nos primeiros 30 min depois de cada etapa. Um `25006` mostra que o padrão read-only barrou a escrita. Ausência de `42501` em fluxo crítico é o esperado.
3. **Sessões** (`pg_stat_activity`, consulta da Fase 4 do runbook): depois da 2b, **0 conexões `postgres`** vindas da aplicação. No serviço web, só `app_eventos_leitura` (5432) e `app_eventos` (6543); no worker, só `app_eventos_worker` (5432).
4. **Boot:** o log de boot não pode ter aviso `papel postgres permitido só até a etapa 2b`.
5. **Smoke:** `/api/health` e `/api/versao` respondem; login e uma tela de leitura funcionam.
A prova com senha do papel (rodar `show default_transaction_read_only` e uma escrita como `app_eventos_leitura` pelo pooler nas duas portas) fica **opcional**, e depende do usuário.

## Alternativas
- **(a) Papel próprio** (por exemplo `app_eventos_ambiente`): custa `CREATE ROLE`, grants, uma policy nova (`0011…sql:16-20` cria policy por papel), mais uma migration na fila serial, uma credencial nova no ambiente e rotação. Protege só um `select 1` e uma leitura de versão. **Descartada** (viola YAGNI e aumenta a superfície).
- **(b) `DATABASE_URL` = `app_eventos_leitura`:6543:** passa na regra **só pela diferença de porta** (mesmo papel e host da `_LEITURA`, que está na 5432). Mantém uma credencial redundante e não fecha o "qualquer papel" de `decidirPapel`. **Descartada.**
- **(d) Afrouxar a regra só para `DATABASE_URL = _LEITURA`:** o teste `urls.test.ts:124` existe para recusar exatamente isso. **Descartada.**

## Consequências
- (+) Uma credencial a menos em cada serviço, sem fallback, e o mapa variável → papel fica 1 para 1 (web: leitura e escrita; worker: worker).
- (+) O pool geral `ambiente` da web deixa de ser criado em produção, e some a vaga de sessão fixa que o healthcheck de 30 s mantém.
- (+) A 2b vira remoção de variável, com rollback simples.
- (+) Sem migration e sem fila nova.
- (−) O health e a versão passam a depender do pool de leitura. Aceito: as telas já dependem dele e o boot já o valida.
- (−) O PR da ADR 0017 (Dev) e uma revisão da Segurança.
- (−) Docs com estado antigo a corrigir no PR da ADR 0017: `docs/09-login-e-autorizacao.md:641,723,753`, `docs/10-publicar-demo.md:80,136`, `README.md:177`, `.env.example:3-5,14` e o comentário `vagas.ts:3`. O comentário de `database.ts:15-18` chama as `options` de "segunda camada"; deve ser ajustado para dizer que a barreira é grant + `ALTER ROLE`.
- (−) Reverte em parte o ADR 0016 (Decisão 9 e item 11.5), como dito no cabeçalho.

### Pendências
- **PENDENTE:** PR da ADR 0017 (Dev), a revisão da Segurança do PR da ADR 0017 (inclui aceitar a barreira grant + `ALTER ROLE`, resposta 5), a 2W.
- **PENDENTE (Gerente → DevOps):** conferir no EasyPanel se o healthcheck de 30 s é o do `Dockerfile:59-60` e se o worker tem `DATABASE_URL_ESCRITA` (resposta 3).
- **PENDENTE (DevOps):** runbook v3.6 com a 2b nova e a premissa de `options` reescrita (a v3.5 diz que "na 5432 as options valem", linha 121).
- **PENDENTE (índice de ADRs):** não mexer no `docs/adr/README.md` agora. O PR da 0017 sai da `main`, onde 0015 e 0016 ainda não existem; o índice fica para **depois do merge do #71**, para não dar conflito.
- **Opcional:** prova de read-only com senha do papel, quando o usuário quiser.
