# ADR 0016 — Papel de banco do job de colaboradores (sincronização do IAM Control)

- **Arquivo no repo:** `docs/adr/0016-papel-do-job-colaboradores.md`
- **Status:** Aceito em 2026-12-08 pelo Gerente de Projetos (opção C-mínima, após veto da Segurança à opção A). Aplicar segue PENDENTE: depende do OK explícito do usuário (exceção à regra 3 do ADR 0001). Também exigidos pelo parecer da Segurança (CD, 08/12/2026, 12:25 UTC-3): (1) `WORKER_DATABASE_URL` no serviço worker só na etapa 2W, **depois** da migration de grants e do #72 (o hoje sem essa variável é de propósito; nenhuma proteção vale enquanto o worker roda como `postgres`, J2); (2) revisão **separada** da Segurança sobre o SQL do Dados (função, dono, grants, policies, `.down`) antes de pedir o OK ao usuário; (3) registro de aplicação (quem, quando, sha256), como S6/S7 do 0014.
- **Relaciona:** ADR 0001 (regras 3 e 4), 0007, 0014 (C6, S6/S7), 0015 §2 (regra do sync), runbook `eventos-troca-papel-banco.md`, aceite de risco `aceite-risco-postgres-2026-12-08.md`, parecer `seguranca-job-colaboradores-opcaoC.txt`.

## Contexto
- `src/jobs/sincronizar-colaboradores-job.ts:3,29` e `cli-sincronizar-colaboradores.ts:3` escrevem em `core.usuario`, `core.pessoa`, `eventos.pessoa_evento` e `eventos.pessoa_funcao` pelo pool `db` (`DATABASE_URL`, `postgres`). É isso que impede trocar a `DATABASE_URL` da web para `app_eventos_leitura` (somente leitura).
- **Premissa corrigida (J2).** Uma versão anterior deste ADR dizia que a `WORKER_DATABASE_URL` já era `app_eventos_worker` em produção. Isso vale para o serviço **web**. O aceite de risco (Entrada 2, 12:16 UTC-3) registra que o serviço **worker** do EasyPanel é separado e tem só `DATABASE_URL` (`postgres`, 5432) e `DATABASE_URL_ESCRITA` (`app_eventos`, 6543), sem `WORKER_DATABASE_URL`. No código, `worker` e o pg-boss caem na `DATABASE_URL` quando ela falta (`client.ts:16`, `boss.ts:8`). Logo, o worker inteiro (pg-boss e jobs) roda como `postgres`, e **nenhuma opção de papel para o job protege nada** enquanto a variável não existir no serviço worker. Não ter a variável hoje é **de propósito** (resposta do Gerente): ela só entra na etapa 2W, depois dos grants e do #72, porque conectar como `app_eventos_worker` antes dos grants derruba o worker com 42501. A configuração atual do EasyPanel não foi relida por mim (hipótese a confirmar pelo DevOps).
- **Veto da Segurança à opção A (J1, ALTO).** Com INSERT em `core.usuario` e UPDATE em `core.pessoa.usuario_id`, quem tiver a credencial do worker (RCE, dependência comprometida, SQL injetado em qualquer job do processo) cria um usuário com o e-mail dele e religa a pessoa da vítima a ele. Ele passa a ser o staff da vítima no Meu cadastro (nascimento e foto, #70) e nas enquetes. Testado pela Segurança no Postgres descartável (55433). O vetor não é trocar o e-mail do login (a A não dá UPDATE em `core.usuario.email`), e sim criar o login e religar a pessoa. A A também permite reativar usuário desligado com perfil do Eventos (J3), duplicata de e-mail por caixa que tira o acesso da vítima (J4) e não deixa trilha (J5).
- **J6 (BAIXO): um papel NOLOGIN com `SET ROLE` não isola.** O `app_eventos_worker` é NOINHERIT, mas qualquer código do processo executa `SET ROLE`, então um papel "do job" concedido ao login do worker não impede uso por outro job, RCE ou injeção. `session_user` não muda com `SET ROLE`, por isso a checagem de boot por `session_user` continua válida, mas não distingue jobs. Só uma fronteira no banco (função) reduz o risco do processo.
- O ADR 0015 aceitou que o sync atualize todo campo nunca editado pelo staff, vazio ou preenchido, e nunca toque no campo com `*_editado_em`.
- O job não usa advisory lock. O pg-boss 12 abre conexão fixa de LISTEN. Os advisory locks do repo e do pg-boss são `xact`.
- As travas de linha do repositório legado em `core.usuario` e `core.pessoa` são `FOR NO KEY UPDATE`, e `pessoa_evento` é travada `FOR NO KEY UPDATE` antes do UPDATE de `pessoa.usuario_id`. Esse UPDATE sempre grava a coluna de `pessoa_usuario_id_unique`: a chave muda quando o valor sai de NULL para um valor e quando sai de um valor para outro, e a trava de `core.pessoa` sobe para `FOR UPDATE`. O upsert de `pessoa_evento` pode reescrever `iam_control_user_id` (UNIQUE), o que também é mudança de chave. A trava de `pessoa_evento` antes desses UPDATEs fecha o ciclo do D1: o save já segura a linha, e o `FOR KEY SHARE` de `pessoa_funcao` passa enquanto `core.pessoa` ainda está em `NO KEY UPDATE`. O `FOR KEY SHARE` de `registro_acao.usuario_id` passa na trava de `core.usuario`, cujo UPDATE não grava o e-mail. **Emenda de 2026-12-08, segundo o gerente (complementa a nota do PR #103, sem mudá-la):** (1) quem fecha o ciclo de deadlock comprovado do job legado com o salvar do Meu cadastro (40P01) é a ordem das travas, não o modo; o job legado fica como está, sem mudança de código; (2) regra de modo: `FOR NO KEY UPDATE` quando o UPDATE não altera coluna-chave; `FOR UPDATE` só quando uma chave muda ou em DELETE; (3) `FOR NO KEY UPDATE` em `core.pessoa` só se mantém enquanto a chave não muda: quando o UPDATE altera `pessoa.usuario_id`, o Postgres sobe sozinho a trava para `FOR UPDATE`, e por isso `pessoa_evento` é travado antes desse UPDATE, na mesma ordem da sync 0031: `core.usuario` → `core.pessoa` → `eventos.pessoa_evento` → UPDATE de `usuario_id`.
- O `avisos-do-dia-job.ts` também roda com `worker.db` (seção 12).

## Decisão
1. **Opção C-mínima.** A sincronização grava em `core.usuario`/`core.pessoa` **só** pela função `eventos.sincronizar_colaborador(...)`, `SECURITY DEFINER`, `search_path = pg_catalog, pg_temp`, chamada uma vez por colaborador dentro da transação que o repositório já abre. O job não é reescrito: muda a chamada do repositório. Menos idas que hoje (uma função no lugar de ~6 comandos).
2. **Dono da função:** um papel dedicado `NOLOGIN`, `NOINHERIT`, **sem BYPASSRLS** (nome a definir pelo Dados), com grants por coluna e policies próprias só nas colunas e tabelas que a função usa (evita somar à dívida C6 do dono `postgres`). As policies do dono precisam existir em **todas** as tabelas lidas, inclusive `eventos.pessoa_evento`: no protótipo da Segurança, sem policy de SELECT para o dono, a checagem de vínculo não viu a linha (RLS) e a função devolveu OK.
   - **J7 (BAIXO, parecer da Segurança sobre a opção C): policies `USING (true)` ampliam a leitura de `core` pelo worker. Decisão (fecha a recomendação anterior), conforme a "Resposta J7" do parecer v2 da Segurança (08/12/2026):**
     - **SELECT `USING (true)`** em `core.pessoa`, `core.usuario` e `eventos.pessoa_evento`: **ACEITO**, com as condições a a d do parecer, copiadas fielmente:
       - (a) grants de coluna só no que a função lê, sem `data_nascimento`, foto, telefone nem outro dado que o job não use;
       - (b) `EXECUTE` só do `app_eventos_worker`, com `REVOKE` de PUBLIC, anon, authenticated, service_role e dos outros papéis do Eventos, e a ACL assertada no VERIFICAR (padrão V1b);
       - (c) V1c/V1d iguais aos do 0015 para o dono do 0016;
       - (d) o resultado da função não deve revelar dado de quem está fora do Eventos além do status (o oráculo "existe usuário com este e-mail" é aceito: quem chama já conhece o e-mail).
     - **INSERT:** `WITH CHECK` com o filtro mínimo:
       - em `core.usuario`: `WITH CHECK (email = pg_catalog.lower(pg_catalog.btrim(email)) AND deleted_at IS NULL AND NOT EXISTS (SELECT 1 FROM core.usuario u WHERE pg_catalog.lower(pg_catalog.btrim(u.email)) = pg_catalog.lower(pg_catalog.btrim(core.usuario.email))))` (e-mail normalizado, `deleted_at` nulo e sem variante existente), mais GRANT de INSERT só nas colunas que a função preenche;
       - em `core.pessoa`: `WITH CHECK (deleted_at IS NULL)`, mais GRANT de INSERT só nas colunas usadas.
     - **UPDATE:** só com `USING (deleted_at IS NULL) WITH CHECK (deleted_at IS NULL)`, GRANT por coluna (só `core.usuario(ativo, atualizado_em)` e as colunas de `core.pessoa` que a R3 grava), e **nunca** UPDATE em `core.usuario.email` (R1).
     - O SQL é do Dados e passa pela revisão separada da Segurança, que usa esta decisão como critério.
3. **O que o `app_eventos_worker` passa a precisar para este job:** `EXECUTE` na função (com `REVOKE` de `PUBLIC`) e nada mais. Os grants por coluna do worker em `core.usuario`/`core.pessoa` **saem da decisão**. O worker fica **sem** INSERT/UPDATE em `core` (a escrita direta dá 42501; o VERIFICAR confere). Mantém o que já tinha para turmas e avisos (0009, 0025) e `INSERT` em `registro_acao` (0009), sem UPDATE/DELETE na trilha.
4. **Regras fixas dentro da função, por colaborador:**
   - **R1** `core.usuario` é achado por `lower(btrim(email))`; se não existe, é criado só com o e-mail normalizado; **nunca** altera `core.usuario.email`; recusa criar variante de caixa de e-mail já existente (J4).
   - **R2** A pessoa é achada pelo `iam_control_user_id`; se ela já tem `usuario_id` **diferente** do usuário do e-mail, **não religa**: devolve `CONFLITO_DE_VINCULO` e grava a trilha. Vínculos nulos podem ser preenchidos. A checagem de conflito vem **antes** de qualquer INSERT (ou desfaz por exceção).
   - **R3** A regra do ADR 0015 §2 (CASE por `*_editado_em IS NULL`) **vai para dentro da função**: o IAM Control atualiza todo campo nunca editado pelo staff e nunca toca no editado.
   - **R4** Reativar (`ativo` de false para true) em `core.usuario` só se o usuário **não** tiver perfil do Eventos; se tiver, mantém inativo e registra `REATIVACAO_BLOQUEADA` (J3).
   - **R5** Trilha só de inclusão na mesma transação, `origem = 'SISTEMA'`, entidade `PESSOA`, `pessoa_id`, a ação (`SYNC_CRIADO`, `SYNC_ATUALIZADO`, `SYNC_DESATIVADO`, `SYNC_CONFLITO_DE_VINCULO`, `REATIVACAO_BLOQUEADA`), os **nomes** dos campos alterados e `session_user`, sem valores (J5). Correlation ID: `dados.job_id`, ou dívida (o `registro_acao` não tem coluna para isso).
5. **Decisão de produto 1 (Gerente de Projetos).** Uma troca de e-mail no IAM Control vira **conflito para ação manual** (`CONFLITO_DE_VINCULO`); o sync **não religa** `usuario_id` sozinho, ao contrário do que `colaboradores-repository.ts:47-59` faz hoje. Religar o vínculo de login é ação do time ou do GH.
6. **Decisão de produto 2 (Gerente de Projetos).** Ex-membro do time com perfil do Eventos que volta ao IAM Control **não é reativado automaticamente** (R4). Retirar o perfil ao desligar fica como alternativa de produto, não decidida aqui.
7. **Local e exceção.** A função mora no schema `eventos` (regra 4 do ADR 0001). A **exceção à regra 3 do ADR 0001 continua**, agora para os grants por coluna **do dono da função** em `core` (e as policies dele). Esses grants ficam fora do journal do GH, no padrão do 0014 e do 0015. O Dados decide a forma (migration do Eventos para o que é do schema `eventos`; proposta SQL do GH para `core`); nada é aplicado sem o OK do usuário.
8. **Índice no GH (J4).** Propor ao GH um índice único funcional `lower(btrim(email))` em `core.usuario` (mudança no GH, regra 3). PENDENTE.
9. **Portas.** O worker fica na **5432** (modo sessão), por causa do LISTEN do pg-boss. A `DATABASE_URL` de leitura (`app_eventos_leitura`) vai para a **6543** (modo transação); o DevOps conferiu que o pool geral não usa prepared statements com nome, SET de sessão, LISTEN nem temp table.
   **Nota (2026-12-08):** a parte da `DATABASE_URL` desta decisão (a `DATABASE_URL` de leitura vai para a 6543) foi **substituída pelo ADR 0017**, que decide apagar a `DATABASE_URL` em produção. O worker na 5432 continua.
10. **Dono do `pgboss_eventos`** (opção (a) do DevOps, mantida; o parecer não a contradiz). O schema passa a ser do `app_eventos_worker`; o código não muda e o `migrate: true` do pg-boss continua funcionando. O `postgres` mantém acesso até a Fase 6 (rotação do `postgres`), para permitir rollback.
11. **Ordem de rollout** (etapas com os nomes do runbook `eventos-troca-papel-banco.md`; o arquivo no box está na v3.6, que mudou a 2b para apagar a `DATABASE_URL`, conforme a decisão (c) do ADR 0017):
   1. **2a** (#70 com as envs): envs antes do merge, depois merge do #70 (ciclo 2). Primeira etapa, independente dos grants e da 2W.
   2. **Migration de grants** do Dados, aplicada com o OK do usuário: A (`pgboss_eventos` com o dono `app_eventos_worker`, o `postgres` mantendo acesso), B (`core` e `eventos` do job de colaboradores, com a função `eventos.sincronizar_colaborador` e o dono dedicado) e C (`idle_in_transaction_session_timeout` de 60 s em `app_eventos` e `app_eventos_worker`); depois, o **redeploy obrigatório** (1.1). **Pré-condições deste passo:** o Dados escreve o SQL; a Segurança faz a revisão separada desse SQL; o Gerente leva ao usuário a pergunta única (exceção à regra 3 do ADR 0001, aplicar no iam-pessoas e uso de `pessoa.email`/`usuario.email` para login ou recuperação no GH/IAM).
   3. **#72** (o PR do job de colaboradores: `worker.db`, chamada da função, ajuste do teste L6), mergeado com deploy verde.
   4. **2W** (`WORKER_DATABASE_URL` = `app_eventos_worker`, 5432, só no serviço worker).
   5. **2b** (apagar a `DATABASE_URL` da web e do worker depois do deploy do PR da ADR 0017 e da 2W (ADR 0017); inclui a remoção de `PERMITIR_POSTGRES_ATE_2B`).
   6. **2T** (Fase 2T: troca de dono da trilha de auditoria).
   7. **Fase 6** (rotação da senha do `postgres`).
   **Motivo da ordem:** se o worker conectar como `app_eventos_worker` antes dos grants, ele cai com 42501; por isso a 2W vem depois da migration de grants e do #72. O VERIFICAR da migration (passo 2) inclui: escrita direta do worker em `core` dá 42501; e-mail diferente para `iam_control_user_id` vinculado dá `CONFLITO_DE_VINCULO` sem mudar `usuario_id`; usuário inativo com perfil continua inativo. Registro de aplicação: quem, quando e sha256.

### 12. Grants do `avisos-do-dia-job` (levantados na main 22cbe1b, `git grep` só leitura)
Caminho no código: `avisos-do-dia-job.ts:3,25` → `avisos-do-dia.ts:17-30` → `trilha-repository.ts` (`quadro` 370-451, `prazos` 574-577) e `avisos-repository.ts` (`desligados` 39-42, `eventosComAviso` 97-101, `criar` 28-36, `apagarAntigos` 91-94).

| Tabela | Uso | Colunas lidas/gravadas pelo job | Grant que o `app_eventos_worker` já tem | Novo |
|---|---|---|---|---|
| `eventos.evento` | leitura | id, codigo, nome, inicio, fim, sem_voo, sem_hospedagem, status_escala, status, deleted_at, tipo_evento_id, polo_id, local_id | SELECT, INSERT, UPDATE (tabela inteira, 0009) | nenhum |
| `eventos.tipo_evento` | leitura | id, sigla | SELECT (0009) | nenhum |
| `eventos.local` | leitura | id, cidade, uf | SELECT, INSERT, UPDATE (0009) | nenhum |
| `core.polo` | leitura | id, codigo | SELECT (gh-proposta-papeis-do-eventos.sql:25) | nenhum |
| `eventos.trilha_escala` | leitura | evento_id, tipo, status, enviada_em | SELECT (0025) | nenhum |
| `eventos.escala` | leitura | id, evento_id, quantidade_vagas, confirmada_em, deleted_at | SELECT, INSERT, UPDATE (0009) | nenhum |
| `eventos.convocacao` | leitura | escala_id, status, pessoa_id, deslocamento, principal, precisa_hotel | SELECT (0009) | nenhum |
| `eventos.pedido_sdc` | leitura | id, evento_id, pessoa_id, tipo, situacao, precisa_hotel | SELECT (0025) | nenhum |
| `eventos.voo_previsto` | leitura | evento_id, pessoa_id | SELECT (0025) | nenhum |
| `eventos.hospedagem`, `quarto`, `quarto_ocupante`, `hospedagem_pessoa` | leitura | id, pedido_id, hospedagem_id, quarto_id, evento_id, pessoa_id | SELECT (0025) | nenhum |
| `eventos.configuracao` | leitura | chave, valor | SELECT (0025) | nenhum |
| `eventos.aviso` | leitura (`eventosComAviso`: tipo, evento_id); INSERT (tipo, audiencia, evento_id, titulo, detalhe, href, chave, autor_usuario_id); DELETE (`apagarAntigos`, por criado_em) | ver uso | SELECT, INSERT, DELETE (0025) | nenhum |
| `public.uuid_v7()` | default de `aviso.id` | — | EXECUTE (0009) | nenhum |

- Com `semNomes: true` (`avisos-do-dia.ts:19`), o quadro não lê `registro_acao` (o join vira `null`, `trilha-repository.ts:373-375`).
- O DELETE em `eventos.aviso` apaga `aviso_lido` em cascata (`ON DELETE cascade`, 0025:38), ação feita pelo dono da tabela. O job não precisa de grant em `aviso_lido`.
- **Conclusão:** o código não pede grant novo para o `avisos-do-dia`. **PENDENTE do Dados:** confirmar no catálogo de produção que esses grants e policies (0025, 0009) estão de fato aplicados, que `uuid_v7()` executa, e que o `pgboss_eventos` tem o `app_eventos_worker` como dono e o `postgres` ainda com acesso (até a Fase 6).

13. **Limite de 50 desativações por hora por gatilho (segundo o gerente, 2026-12-08 14:27).** Decisão própria, separada do J7:
    - O limite é aplicado nos dois pontos: pelo gatilho em `core.usuario` e por uma checagem na função `eventos.sincronizar_colaborador`. Assim ele vale também para a escrita feita como o dono fora da função.
    - É **fail-closed**: ao estourar o limite, a desativação é recusada com o erro **54000**.
    - **Isolamento (achado N1 da Segurança, ALTO, parecer `seguranca-gdt14-v2.txt`, 08/12/2026 14:25 UTC-3):** o limite "se contorna com REPEATABLE READ. Com 4 sessões RR em paralelo, o worker desativou 200 logins em ~3 s; com 2 sessões RR, 100. Em READ COMMITTED o limite segura (50 + 3 recusas com 54000), e em SERIALIZABLE também (40001)". Por isso, a transação que desativa precisa ser **read committed** ou **serializable**, e **repeatable read é rejeitado com 25001**, nos dois pontos e antes de contar.
    - Aplicação **PENDENTE**: o Dados está implementando a correção do N1, e o SQL passa pela revisão separada da Segurança.

## Alternativas
- **A. Grants por coluna ao `app_eventos_worker` em `core` (recomendação anterior).** **Vetada pela Segurança (J1, ALTO).** Também deixa J3, J4 e J5 abertos e deixa a regra do 0015 só no código do job. Reduzi-la com mitigações (tirar `usuario_id` do UPDATE, trigger anti-troca, trilha, alerta) vira uma C disfarçada com mais peças; tirar `usuario_id` do UPDATE quebra o job atual, que sempre o grava.
- **B. Papel próprio (`app_eventos_sync`).** Não resolve: custa uma vaga a mais no pooler (13 de 15; vagas esgotaram em 01/12), e a credencial fica no mesmo processo. **Um papel NOLOGIN com `SET ROLE` também não isola (J6).**
- **(b) `migrate: false` no pg-boss, com as migrations do pg-boss no pipeline:** rejeitada porque muda o código e o pipeline. Fica no backlog, junto com o C6 (papel dono dedicado).

## Consequências
- (+) Fecha o J1: com a credencial do worker, a escrita direta em `core` dá 42501 e a função recusa religar vínculo. A regra vale para qualquer código que rode com a credencial, não depende da disciplina do repositório.
- (+) Garante no banco a regra do 0015 (R3), a reativação (R4), o e-mail sem variante de caixa (R1) e a trilha (R5, probatória por ser gravada dentro da função).
- (+) Sem papel nem pool novos (12 de 15 vagas); menos idas por colaborador; destrava a remoção da `DATABASE_URL` da web e do worker na 2b (ADR 0017).
- (−) Mais drift: a função e os grants do dono ficam fora do journal do GH (exceção à regra 3 do ADR 0001, como 0014 e 0015); a baseline do GH-System segue PENDENTE.
- (−) O dono dedicado evita somar à dívida C6 para esta função, mas o C6 (papel dono dedicado das demais tabelas) **continua como dívida**. O worker (`app_eventos_worker`) vira dono de um schema (`pgboss_eventos`).
- (−) Limite conhecido da trilha: o dono da tabela de trilha pode desligar o trigger de só-inclusão (BAIXO, CDG-20). Alerta: contar `SYNC_CONFLITO_DE_VINCULO` e criações de `core.usuario` fora do padrão numa rodada.
- (−) Conflito de vínculo e reativação bloqueada passam a exigir ação manual do time ou do GH.
- Rollback: `.down` da função e do dono; o job volta ao `db` só enquanto a `DATABASE_URL` ainda for de escrita (antes do passo 8).

## Pendências e decisões do Gerente
- **PENDENTE:** OK explícito do usuário para a exceção à regra 3 do ADR 0001 e para aplicar no iam-pessoas, numa pergunta só levada pelo Gerente, **junto com a revisão do GH**: também vai nela se o GH ou o IAM Control usam `core.pessoa.email` ou `core.usuario.email` para login ou recuperação de senha (decisão do Gerente; dono da resposta: usuário).
- **Decisão do Gerente:** hoje o worker não tem a `WORKER_DATABASE_URL`, e isso é de propósito. Ela só entra na etapa 2W (DevOps/usuário), depois da migration de grants e do #72. A checagem de `session_user` no boot do worker (Dev) entra no #72.
- **Decisão do Gerente:** o SQL do Dados (função, dono, grants, policies, índice, `.down`) vem depois, com revisão separada da Segurança (dono: Dados; revisão: Segurança), como pré-condição do passo 2 do rollout.
- **PENDENTE (Dados):** catálogo de produção para os grants do `avisos-do-dia`, o dono e o acesso ao `pgboss_eventos`, NOT NULL sem default em `core.usuario/pessoa` e timeouts do papel.

## Perguntas para o gerente
Nenhuma pergunta em aberto. As duas perguntas anteriores foram respondidas pelo Gerente de Projetos em 2026-12-08: a versão do runbook e o #72 (que é o PR do job de colaboradores) estão confirmados, e a 2b foi decidida no ADR 0017.

## Histórico

- 2026-12-08 13:48, fechamento do parecer v2 da Segurança
- 2026-12-08 14:27, segundo o gerente: nova Decisão 13, limite de 50 desativações por hora aplicado pelo gatilho em `core.usuario` e pela checagem na função, fail-closed com 54000, e repeatable read rejeitado com 25001 (N1 da Segurança). Aplicação PENDENTE (Dados implementando).
- 2026-12-08, segundo o gerente: emenda sobre as travas do job legado. O PR #103 (na main) já registrou no Contexto que as travas do repositório legado em `core.usuario` e `core.pessoa` são `FOR NO KEY UPDATE` e que `pessoa_evento` é travado `FOR NO KEY UPDATE` antes do UPDATE de `pessoa.usuario_id`. Esta emenda acrescenta, ao fim dessa nota e sem alterar o texto dela: quem fecha o ciclo de deadlock comprovado com o salvar do Meu cadastro é a ordem das travas, não o modo (o job legado fica como está, sem mudança de código); a regra de modo (`FOR NO KEY UPDATE` quando o UPDATE não altera coluna-chave; `FOR UPDATE` só quando uma chave muda ou em DELETE); e o adendo de que `FOR NO KEY UPDATE` em `core.pessoa` só vale enquanto a chave não muda, com `pessoa_evento` travado antes do UPDATE de `usuario_id`, na ordem da sync 0031 (`core.usuario` → `core.pessoa` → `eventos.pessoa_evento` → UPDATE de `usuario_id`).
