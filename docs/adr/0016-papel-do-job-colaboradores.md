# ADR 0016 — Papel de banco do job de colaboradores

- **Arquivo no repo:** `docs/adr/0016-papel-do-job-colaboradores.md`
- **Status:** Aceito em 2026-12-08 pelo Gerente de Projetos (opção A). Aplicar os grants segue PENDENTE: depende do OK explícito do usuário (exceção à regra 3 do ADR 0001) e da revisão da Segurança sobre a credencial única.
- **Relaciona:** ADR 0001 (regra 3: schema `core` é do GH-System), 0007, 0014 (C6), 0015 §2 (regra do sync), runbook `eventos-troca-papel-banco.md`.

## Contexto
- `src/jobs/sincronizar-colaboradores-job.ts:3,29` e `cli-sincronizar-colaboradores.ts:3` escrevem em `core.usuario`, `core.pessoa`, `eventos.pessoa_evento` e `eventos.pessoa_funcao` pelo pool `db` (`DATABASE_URL`).
- Fatos confirmados pelo usuário (repassados pelo Gerente): em produção a `DATABASE_URL` é `postgres` na 5432; a `WORKER_DATABASE_URL` já é `app_eventos_worker` na 5432; a `DATABASE_URL_ESCRITA` é `app_eventos` na 6543.
- O job de colaboradores é o que impede trocar a `DATABASE_URL` para `app_eventos_leitura` (somente leitura). A Segurança classificou o achado como ALTO.
- O ADR 0015 aceitou que o sync atualize todo campo nunca editado pelo staff, vazio ou preenchido, e nunca toque no campo com `*_editado_em`.
- O job não usa advisory lock (só `policy: exclusive` do pg-boss e `FOR UPDATE`). O pg-boss 12 abre conexão fixa de LISTEN. Os advisory locks do repo e do pg-boss são `xact`.
- O `avisos-do-dia-job.ts` também roda com `worker.db` e precisa entrar neste ADR (ver seção 7 da Decisão).

## Decisão
1. **Opção A.** O job e a CLI usam `worker.db`/`worker.pool` (`src/core/db/client.ts:16`), com o papel `app_eventos_worker`. Nenhuma escrita em `core.*` ou `pessoa_*` sai de `db` (teste de fronteira).
2. **Grants do job de colaboradores** ao `app_eventos_worker`, por coluna, sem DELETE, com policies só para esse papel:
   - `core.usuario`: SELECT(id,email,ativo,deleted_at); INSERT(email,telefone,ativo,criado_em,atualizado_em); UPDATE(telefone,ativo,atualizado_em).
   - `core.pessoa`: SELECT(id,usuario_id,nome_completo,email,telefone,deleted_at); INSERT(usuario_id,nome_completo,email,telefone,ativo,criado_em,atualizado_em); UPDATE(nome_completo,email,telefone,usuario_id,ativo,atualizado_em).
   - `eventos.pessoa_evento`: SELECT(pessoa_id,iam_control_user_id,nome_completo_editado_em,email_editado_em,telefone_editado_em); INSERT(pessoa_id,iam_control_user_id,criado_em,atualizado_em); UPDATE(iam_control_user_id,atualizado_em).
   - `eventos.pessoa_funcao`: INSERT(pessoa_id,funcao_id).
3. **Regra do sync.** A regra do 0015 §2 mora no `UPDATE` do repositório (CASE por marca nula, LEFT JOIN nas marcas na mesma instrução, sem ida extra). Não há função no banco.
4. **Portas.** O worker continua na **5432** (pooler em modo sessão), por causa do LISTEN do pg-boss. A `DATABASE_URL` de leitura (`app_eventos_leitura`) vai para a **6543** (modo transação): o DevOps conferiu que o pool geral não usa prepared statements com nome, SET de sessão, LISTEN nem temp table, e a 6543 libera vagas de sessão. A `DATABASE_URL_ESCRITA` segue na 6543.
5. **Ordem de rollout:**
   1. Revisar com o Dados os grants e o `.down`; revisar com a Segurança a credencial única.
   2. Pedir ao usuário, numa pergunta só, o OK para a exceção à regra 3 do ADR 0001 e para aplicar os grants no iam-pessoas.
   3. Aplicar os grants (Dados) e trocar o dono do `pgboss_eventos` para `app_eventos_worker`, seguido do VERIFICAR (grants e dono do `pgboss_eventos`) e do registro com sha256.
   4. Dev: job e CLI no `worker`, regra do sync e teste de fronteira; depois, deploy do worker.
   5. DevOps: trocar a `DATABASE_URL` para `app_eventos_leitura` na 6543, com ensaio no `eventos_local` (55432) e rollback testado.
   6. Rotação do `postgres` (runbook, Fase 6), por último.

6. **Dono do `pgboss_eventos`** (pedido do Gerente de Projetos; opção (a) do DevOps): o schema `pgboss_eventos` passa a ser do `app_eventos_worker`. Assim o código não muda e o `migrate: true` do pg-boss continua funcionando. O `postgres` mantém acesso ao `pgboss_eventos` até a Fase 6 (rotação do `postgres`, o passo 6 do rollout), para permitir rollback.

### 7. Grants do `avisos-do-dia-job` (levantados na main 22cbe1b, `git grep` só leitura)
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

## Alternativas
- **(b) `migrate: false` no pg-boss, com as migrations do pg-boss no pipeline:** rejeitada porque muda o código e o pipeline. Fica no backlog, junto com o C6 (papel dono dedicado).
- **B. Papel `app_eventos_sync`:** isola melhor, mas pede URL, senha, rotação e um pool a mais, sem reduzir o risco do processo, que guarda as duas credenciais.
- **C. Função SECURITY DEFINER do sync:** regra no banco e 1 ida por colaborador; reescreve um job que funciona, soma drift e a dívida C6. Evolução futura.

## Consequências
- (−) O worker (`app_eventos_worker`) vira dono de um schema (`pgboss_eventos`). O C6 (dono amplo, `postgres` com BYPASSRLS) continua como dívida.
- (+) Sem papel nem pool novos; a web não escreve em `core`; destrava a troca da `DATABASE_URL` para `app_eventos_leitura` na 6543.
- (−) A credencial do worker passa a escrever em `core` (e-mail é chave de login; mitigado por grants por coluna, sem `usuario_perfil`, sem DELETE e pgaudit). **Condição PENDENTE:** revisão da Segurança sobre a credencial única, já pedida pelo Gerente.
- (−) O job não grava `registro_acao`: não repúdio fraco, dívida.
- (−) Grants de `core` ficam fora do journal do GH (exceção à regra 3 do ADR 0001, como 0014 e 0015); a baseline do GH-System segue PENDENTE.
- Rollback: `.down` dos grants e voltar o job ao `db` (só enquanto a `DATABASE_URL` ainda for de escrita).

## Pendências
- **PENDENTE:** OK explícito do usuário para a exceção à regra 3 do ADR 0001 e para aplicar os grants no iam-pessoas (uma pergunta só, levada pelo Gerente).
- **PENDENTE:** revisão da Segurança sobre a credencial única do worker.
- **PENDENTE (Dados):** catálogo de produção para os grants do `avisos-do-dia` e para o dono e o acesso ao `pgboss_eventos`, NOT NULL sem default em `core.usuario/pessoa` e timeouts do papel.
