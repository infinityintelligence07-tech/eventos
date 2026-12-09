# ADR 0019 — Dados de demonstração por enriquecimento em produção (iam-pessoas)

- **Status:** Aceito em 2026-12-08, segundo o gerente (opção 1). Aplicação em iam-pessoas **PENDENTE** do OK explícito do usuário. M1 e M2 escritas pelo Dados.
- **Data:** 2026-12-08
- **Numeração:** 0019. Na `main`, `docs/adr/` vai até `0018-dominio-puro-cliente.md`. O ADR 0019 de dados de demo no ambiente de teste, cogitado antes, **não foi emitido**: a decisão do usuário de semear em produção o superou.

## Contexto

- O usuário quer que as demos pareçam ter 6 meses de uso: eventos passados, atuais e futuros, staff com voos em todos os status, cronogramas concluídos, em andamento e não iniciados, check-ins (hospedagem).
- Segundo o gerente, o usuário diz: "nao existe dado real, o que tem hoje é tudo inventado tambem" e "Nem a SDC nem o GH usam essa base de verdade hoje".
- Contagens de 08/12 (só leitura, autorizadas pelo usuário): evento 858, escala 346, core.pessoa 158, core.usuario 241, convocacao 31, presenca 0, voo_previsto 0, trecho_voo 8, pedido_sdc 6, trilha_escala 8, hospedagem 2, quarto 4, quarto_ocupante 7, mensagem 19.
- A Segurança exige R1–R7: contatos não roteáveis; guarda do seed e papel dedicado; auditoria sem FK; manifesto; snapshot cifrado; remoção antes do go-live; sem colisão com a sincronização.
- Não há chave de tenant. A RLS é por papel, com `USING (true)` (0005_papeis-do-app.sql:112-117).
- `eventos.registro_acao` é só de inclusão (trigger, 0004_abas-do-time.sql:198-213), e as FKs dela para evento e pessoa são RESTRICT.
- Não há envio automático de e-mail nem de WhatsApp: o código só monta o link wa.me (modules/pessoas/domain/whatsapp.ts:1-2,67-72), e `telefoneParaWhatsApp` falha fechado (whatsapp.ts:55).
- Jobs pg-boss (worker.ts:36-38): avisos-do-dia, que grava no sino (avisos-do-dia.ts:19,29); sincronizar-turmas, que marca pedidos para revisar e grava histórico SISTEMA (excecoes-do-evento.ts:32-50); sincronizar-colaboradores.
- Base técnica: plano do Dados em `/workspace/briefings/seed-demo-prod/` (migration 0030 e PoC em PG17 local).

## Decisão

1. **Alvo:** produção, o Supabase `iam-pessoas` (ref `<PROJECT_REF>`), que serve `eventos.iamcontrol.com.br`. A ref esperada vem do ambiente do operador (`SEED_REF_ESPERADA`), não do código.
2. **Enriquecimento:** só INSERT nas camadas operacionais de eventos existentes.
   - Alvos: eventos com escala, com início entre −180 e +28 dias, não cancelados, cujo `status_escala` já combina com a data (passado: APROVADA/COMUNICADA; atual/futuro: ≠ SEM_ESCALA). Nenhuma convocação em evento `SEM_ESCALA`. A cota por escala é `min(vagas, ceil(240 / nº de escalas alvo))` e o total do seed para em 240 convocações.
   - **Nenhum UPDATE** em evento.
3. **Nada em `core.*`**, pessoa_evento, evento ou escala. As pessoas existentes são reusadas (segundo o gerente). O objetivo do R7, de o sync não tocar linhas demo, é provado pelo teste do sync, e a Segurança revisa.
   - 9 tabelas, ~542 linhas (PoC): convocacao, pedido_sdc, trecho_voo, voo_previsto, hospedagem, quarto, quarto_ocupante, trilha_escala, mensagem.
   - **Sem presenca** (segundo o gerente).
   - Ids UUIDv5 com namespace fixo `urn:eventos:demo-seed:v1`; referência `SDC-9nnnnn`. `ON CONFLICT DO NOTHING`, então a 2ª execução insere 0.
4. **Manifesto `eventos.seed_item`:** gravado na mesma transação de cada INSERT.
   - Colunas: execucao, tabela, pk, pk2, criado_em, removido_em. PK (execucao, tabela, pk, pk2). CHECK de tabela nas 9.
   - Nunca é apagado; a limpeza marca `removido_em`.
5. **Papel `app_eventos_seed`:** NOLOGIN, NOINHERIT, NOBYPASSRLS, sem privilégio em core.*.
   - SELECT/INSERT nas 9; DELETE só de linha do manifesto, pela política; INSERT em registro_acao.
   - LOGIN só na janela, dado pelo DevOps.
6. **Guardas:** `demo:semear --alvo=producao` + ref digitada igual a `SEED_REF_ESPERADA`. A URL é a direta (`db.<PROJECT_REF>.supabase.co`, papel `app_eventos_seed`) ou o pooler (`aws-*.pooler.supabase.com`, usuário `app_eventos_seed.<PROJECT_REF>`). Comentário do papel `eventos.ambiente=producao` (docs/10:34-37). Sem `--alvo`, só loopback e o marcador `local` ou `teste` no catálogo do banco.
   - Decisão do usuário, citada na auditoria: "nao existe dado real, o que tem hoje é tudo inventado tambem", "Nem a SDC nem o GH usam essa base de verdade hoje" e "Não vieram do sync". A pré-checagem chama `eventos.seed_precheck()` (0030). Esse inteiro conta `eventos.pessoa_evento.iam_control_user_id`. Sem `--aceitar-pessoas-iam`, `pessoas_com_iam > 0` aborta.
   - Opção A: `--aceitar-pessoas-iam=<N>` junto de `--aprovacao="<texto>"`, só com `--alvo=producao`. No alvo local, e com marcador `local` ou `teste`, a flag é ignorada. O texto é o da execução e não fica no código. Sem a flag, contagem 0 segue e `pessoas_com_iam > 0` aborta. Com a flag, qualquer contagem diferente de N aborta, maior ou menor. A auditoria grava `aceitar_pessoas_iam` (N), `pessoas_com_iam` (a contagem real) e `aprovacao` (o texto, junto das decisões já citadas). O seed não altera `eventos.pessoa_evento` nem `core.pessoa`.
   - Opção B (09/12/2026): `--aceitar-mensagens-enviadas=<N>` e `--aceitar-registro-usuario=<N>`, só junto de `--aceitar-pessoas-iam` e de `--aprovacao`, só com `--alvo=producao`. Valem a mesma regra da opção A: contagem diferente de N aborta, maior ou menor, na leitura prévia e de novo dentro da transação de escrita. Sem a flag, mensagem `ENVIADA` fora do manifesto e ação de `USUARIO` nos últimos 30 dias continuam abortando com qualquer valor acima de zero. A auditoria grava o aceito e o contado de cada uma. `sensivel` e notificação em convocação semeada não têm flag. A função `eventos.seed_precheck()` e os bytes da 0030 não mudam: a regra fica no código do seed e no gate do workflow.
   - A URL de produção só aceita o papel `app_eventos_seed`. `postgres` na direta ou `postgres.<PROJECT_REF>` no pooler é `role-errado`, antes de conectar.
   - Uma transação, `lock_timeout` 5 s. Qualquer falha aborta.
7. **Snapshot cifrado antes de rodar:** `pg_dump --data-only` das tabelas afetadas, direto para o `age` (gratuito), com sha256 à parte.
   - A chave privada fica com o dono, fora do repo e do box.
   - Guarda de 30 dias, depois expurgo registrado.
8. **Auditoria:** 1 linha `CONFIGURACAO` / `SEED_DEMO_EXECUTADO` por execução, e `SEED_DEMO_LIMPO` por limpeza.
   - Ator = core.usuario do dono; o operador fica em `dados`, junto com o id da execução, as contagens e o hash do manifesto.
   - Sem FK para as linhas semeadas; a linha fica após a limpeza.
9. **Contatos e avisos:**
   - Nenhum contato novo. `linkDoWhatsApp` fica nulo para convocação do manifesto.
   - avisos-do-dia e excecoes-do-evento ignoram os eventos que têm linha no manifesto. O filtro entra na consulta que já existe, sem consulta sequencial extra.
10. **Ordem da janela:** parar o worker, snapshot cifrado, 0030, arquivo de GRANT do GH, `COMMENT ON ROLE app_eventos_seed IS 'ator=<uuid>'`, `LOGIN` com `VALID UNTIL`, seed, `NOLOGIN` e `COMMENT ON ROLE app_eventos_seed IS NULL`, religar o worker. O DevOps não roda os syncs à mão.
    - Confirma a pausa pelo serviço parado e por nenhum job `active`.
    - Confirma a retomada pelo log de boot e pela próxima rodada concluída.
11. **Limpeza fail-closed com dry-run:** `demo:limpar` apaga só os ids do manifesto, em ordem reversa, com assert de contagem.
    - Aborta se houver registro_acao (inclusive SISTEMA) apontando para item demo, dependente fora do manifesto, ou `core.notificacao` em convocação semeada.
    - Esse abort é o fail-closed correto, sem tolerância (segundo o gerente). O dry-run reporta os bloqueios.
12. **Migrations:**
    - M1 = 0030 (expand): seed_item + papel + grants + políticas, com o acréscimo do SELECT em seed_item para `app_eventos_worker` e `app_eventos` (filtros).
    - M2 = down da 0030 (contract): remove políticas, tabela e papel; recusa se houver item vivo.
    - **M2 é obrigatória antes do go-live**, depois de `demo:limpar` verificado e do PR que remove os filtros.
13. **Rolagem das datas** = limpar + semear de novo, com datas relativas ao novo agora. A idempotência (`ON CONFLICT DO NOTHING`) vale para o mesmo conjunto de alvos; a janela anda com `now()`.
14. **Bytes da 0030 neste PR:** SQL `a37052ac2e99d1a046ea809388990b42ae3ca67ac4586d9407e80149e8c2c476`, down `dc4b04bc51b287fa2c701717bced88acdc046f82c3c5cddd5d658b115df3c21a`. Decisão do usuário: "Autorizo o GRANT só de contagem em core e sensivel junto com a 0030, com .down". O arquivo do GH é aplicado pelo DevOps na janela, fora deste repositório. O setup só de teste fica em `src/test/fixtures/precheck-do-seed.sql`.

## Alternativas

| Opção | Prós | Contras |
|---|---|---|
| Ambiente de teste separado (docs/11) | Isolamento total. | **Superada por decisão do usuário, segundo o gerente:** a demo deve aparecer no site oficial. |
| Tenant ou filtro demo nas telas e relatórios | Isola a demo dos usuários reais. | **Descartada:** segundo o gerente, não há dado real. |
| Seed como `postgres`, manifesto em arquivo | Sem DDL. | Viola R2/R4. |
| Criar pessoas e eventos sintéticos | Não mexe em linhas existentes. | Contraria o gerente; INSERT em core.* (do GH). |
| Semear presenca | Mostra presença. | Sem tela; exigiria grant em tabela do GH. Tirada (segundo o gerente). |

## Consequências

- (+) Reversão exata pelo manifesto; o banco recusa DELETE fora dele.
- (+) Nenhum contato roteável novo e nada no sino por causa da demo.
- (−) DDL nova, papel novo e filtros no código, que viram dívida de remoção no go-live (R6).
- (−) Histórico SISTEMA do sync sobre item demo trava a limpeza. Mitigação: worker parado na janela; teste R7; dry-run.
- Risco: a premissa "sem dado real" vinha só do gerente. A pré-checagem aborta se houver sinal contrário. Em 09/12 ela achou sinal contrário (19 mensagens enviadas e 255 ações de usuário em 30 dias, de 5 usuários) e o usuário respondeu direto que são testes; a opção B registra essa resposta e aceita só as contagens exatas.
- Risco da opção B: `registro_usuario_recente` muda a cada uso do painel e com a passagem dos 30 dias. Se alguém usar o painel entre a leitura das contagens e o seed, o seed aborta sem gravar. Mitigação: etapa `contagens` do workflow logo antes da etapa `seed`, e ninguém no painel nesse intervalo.
- Risco: o sync de turmas deixa de remover evento de controle que ganhou convocação demo, até a limpeza (sincronizacao-repository.ts:355-378).
- LGPD: o snapshot contém dado pessoal; guarda e expurgo como na Decisão 7. O CPF não é semeado.
- O deploy aplica migration no iam-pessoas: M1 e M2 só entram com OK explícito do usuário (**PENDENTE**).

## Plano por especialista

1. **Dados:** M1 (0030, com o SELECT em seed_item para worker/app) e M2; ordem das FKs; testes R4.
2. **Dev:** scripts `demo:semear`/`demo:limpar`, guardas, pré-checagem, filtros; testes: 2ª execução = 0; limpeza só do manifesto; existentes intactas; R7 (sync muda 0 itens demo e grava 0 registro_acao sobre eles); 0 avisos; 0 links wa.me.
3. **Segurança:** revisa.
4. **DevOps (OK do usuário PENDENTE):** M1, LOGIN, snapshot, pausa e retomada do worker, execução.

## Histórico

- 2026-12-08: o desenho inicial colocava os dados de demo no ambiente de teste. O ADR 0019 correspondente **não foi emitido**.
- 2026-12-08, segundo o gerente: o usuário decidiu que os dados de demo aparecem em produção (iam-pessoas).
- 2026-12-08 16:55, segundo o gerente: não há dado real; enriquecer pessoas e eventos existentes.
- 2026-12-08 17:06, segundo o gerente: o plano do Dados passa a ser a base: nenhum UPDATE em evento, sem presenca, 9 tabelas, ator da auditoria = core.usuario do dono com o operador em `dados`.
- 2026-12-08, segundo o gerente: aceito (opção 1), com reuso das pessoas existentes, presenca fora e abort por histórico SISTEMA como fail-closed correto. Aplicação **PENDENTE** do OK explícito do usuário.
- 2026-12-09: leitura só de contagens no iam-pessoas: `sensivel` 0, `pessoas_com_iam` 136, 19 mensagens `ENVIADA`, 255 ações de `USUARIO` em 30 dias (5 usuários, a última em 08/12). O gate recusaria o seed. Perguntado se eram teste ou uso de verdade, o usuário respondeu: "São testes". Entra a opção B. Nada foi gravado no banco.
