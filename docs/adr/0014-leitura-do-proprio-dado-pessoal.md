# ADR 0014 — Leitura do próprio dado pessoal via função definer do GH

- **Status:** Aceito e aplicado no iam-pessoas (produção) em 08/12/2026, 11:05 (UTC-3).
- **Relaciona:** [ADR 0007](0007-dados-minimos-da-sdc.md) (o CPF segue no PR-16, por função separada) e o [RIPD](../ripd-onda-0.md).

## Contexto

Decisão do usuário (responsável pelo produto), 08/12/2026, 10:37 (UTC-3): liberar nascimento e foto no "Meu cadastro" agora; o CPF entra depois, com o PR-16. Proveniência: repassada pelo Gerente de Projetos.

Os papéis de pool não têm `auth.uid()`.

A policy `eventos_select` libera linhas de terceiros.

## Decisão

Função `core.meu_nascimento_e_foto()`:

- `SECURITY DEFINER`, sem parâmetro, `STABLE`, `search_path` `pg_catalog`, `pg_temp`;
- identidade pelo setting de transação `app.usuario_id`, gravado pelo app a partir do usuário verificado;
- exige ativo e `deleted_at` nulo em pessoa e usuário; setting ausente ou inválido devolve 0 linhas;
- `EXECUTE` só para `app_eventos_leitura`, com `REVOKE` de `PUBLIC`.

Schema `core` porque o dado e o definer são do GH. Pôr em `eventos` exigiria grant de coluna a papel do Eventos; um schema `api` seria abstração sem segunda implementação.

O texto está em [`docs/gh-proposta-meu-nascimento-e-foto.sql`](../gh-proposta-meu-nascimento-e-foto.sql). O rollback é a seção DESFAZER desse arquivo, comentada de propósito, e [`docs/gh-proposta-meu-nascimento-e-foto.down.sql`](../gh-proposta-meu-nascimento-e-foto.down.sql). É proposta documental, no padrão de `docs/gh-proposta-papeis-do-eventos.sql`. Não é migration do Eventos.

### Condições obrigatórias

**C1.** `set_config('app.usuario_id', …, true)` existe em um único módulo do servidor, que recebe o `core.usuario.id` resolvido a partir da sessão (`staffDaIdentidade`). Teste de fronteira no lint ou no vitest, a criar no PR de consumo, falha se a string aparecer fora dele. Num só lugar, os seis itens mínimos desse teste:

1. `set_config` num módulo único (C1);
2. `is_local` true literal (S1);
3. mesma transação explícita com os dois comandos (C2);
4. `$1` vindo só da sessão (S3);
5. logs redigidos (S5);
6. teste de integração mostrando que, depois do `COMMIT`, a mesma conexão devolve 0 linhas (S2).

**C2.** `set_config` e o `select` rodam na mesma transação explícita, com `is_local = true` (o pooler está em modo transação). O arquivo `docs/gh-proposta-meu-nascimento-e-foto.sql` prevê os dois comandos nessa mesma transação (`BEGIN`, `set_config`, `SELECT` da função, `COMMIT`). Não juntar num único statement com `LATERAL` ou subconsulta: a ordem de avaliação não é garantida.

**C3.** O ramo do `Promise.all` em `carregarMeuCadastro` passa a ter `BEGIN`, `set_config`, `select` e `COMMIT`. Medir no local com a latência simulada (cerca de 115 ms por ida). Se esse ramo virar o caminho crítico, o Dev pode trocar para a variante com parâmetro `usuario_id`, mantendo C1 aplicado ao parâmetro; isso exige revisão da Segurança antes do merge.

**C4.** Fail-closed: se a função não existir ou devolver 0 linhas, a tela mostra "indisponível" e não quebra. O Eventos pode subir antes do GH (expand/contract).

**C5.** Testes, só no `eventos_local` 55432, além dos casos a até h do Dados. Os 31 casos não estão no `.sql`: estão no script `nascimento-foto-testes-local.sh` do Dados, que fica fora deste repositório. O script sobe um cluster Postgres 17 próprio e descartável, na porta 55499, com seed 100% sintético, e nunca aponta para banco remoto. Os casos citados incluem sequestro de `search_path` e `FORCE RLS` fail-closed:

- setting ausente, vazio e malformado dão 0 linhas;
- pessoa ou usuário inativo ou com `deleted_at` dão 0 linhas;
- `PUBLIC` e papéis diferentes de `app_eventos_leitura` recebem permission denied;
- objeto homônimo em `pg_temp` ou `public` não sequestra a função;
- com `FORCE RLS` em `core.pessoa`, se o dono for um papel comum sem policy, a função devolve 0 linhas, ou seja, falha fechada.

**C6.** O dono da função herda o dono de `core.pessoa` (no Supabase, tipicamente `postgres`). É aceito por ora, porque o `search_path` está fixo e o SQL é puro e sem dinâmica. Fica como dívida: o ideal é um papel dedicado, com `SELECT` só nas colunas usadas. A verificação V6 do arquivo confere esse dono contra superuser, `BYPASSRLS` e `FORCE RLS` de `core.pessoa`.

### Limite assumido

A função protege contra vazamento acidental, não contra código malicioso dentro do app. Código que grave outro `app.usuario_id` lê nascimento e foto de terceiro. A mitigação é C1 mais revisão.

### Regra de uma função por dado

Cada dado sensível tem a sua função; não se acrescentam colunas a esta. O CPF entra no PR-16 por função separada, conforme o ADR 0007. Alterar `RETURNS TABLE` exige `DROP` e quebra o consumidor.

### Origem e drift

Decisão do usuário de 08/12/2026, 10:48 (UTC-3), repassada pelo Gerente de Projetos, em resposta a uma pergunta com as opções (a) subir a branch, (b) alinhar o GH-System primeiro e (c) aplicar o SQL revisado direto. Resposta do usuário: "pode fazer voce mesmo".

O time aplica o SQL revisado pelo conector Supabase, sem PR no GH por enquanto, com o OK final do usuário antes de aplicar.

O SQL fica versionado em `docs/gh-proposta-meu-nascimento-e-foto.sql`. O rollback é a seção DESFAZER, comentada de propósito, e `docs/gh-proposta-meu-nascimento-e-foto.down.sql`.

Drift registrado:

- depois de aplicada, a função existe na produção do `iam-pessoas` e não existe na origem do GH;
- o `main` do GH-System (`406356e8`) tem pessoa em `public` e 9 migrations, enquanto a produção tem `core.*` e 4 migrations;
- a branch `feat/banco-iam-pessoas` nunca subiu.

**PENDENTE** (backlog): baseline do GH-System gerada a partir da produção, em PR próprio do GH revisado por Dados. Depois dela, a função entra na origem do GH.

## Alternativas

| Opção | Por que não |
|---|---|
| (i) `GRANT` de coluna | Reprovado, porque a policy `eventos_select` expõe nascimento e foto de terceiros, ferindo o ADR 0007. |
| (iii) Função com parâmetro `usuario_id` | Mesma segurança e uma ida a menos, mas facilita vazamento por id errado. Fica como saída do C3. |

## Condições da Segurança

A Segurança aprovou com condições, sem veto, com 2 achados MÉDIOS no consumo.

**S1.** O `set_config('app.usuario_id', $1, true)` usa sempre `is_local = true` literal, e um teste proíbe `false`.

**S2.** Um teste de integração mostra que, depois do `COMMIT`, a mesma conexão sem o setting devolve 0 linhas.

**S3.** O `$1` é `core.usuario.id` resolvido a partir da sessão (`staffDaIdentidade`), tipado como `UsuarioIdDaSessao`, e nunca vem de rota, query, body, header ou cookie. Isso reforça o C1.

**S4.** A foto só vai para `<img src>` depois de passar pela allowlist de `https` e do host, e por ora é exibida só ao titular, e img-src no CSP restrito a 'self' e ao host do Storage, quando a diretiva for introduzida (PR de consumo).

**S5.** Nascimento e foto entram no redator de logs, e nenhum log imprime o setting nem esses dados.

**S6.** A aplicação no GH é registrada fora do journal do GH, com quem, quando e o sha256 do arquivo aplicado.

**S7.** O caminho de produção é o `apply_migration` do conector Supabase, e a seção VERIFICAR roda logo em seguida.

## Registro de aplicação

Registro: decisão do usuário (responsável pelo produto), 08/12/2026, 11:04 (UTC-3), no chat do agente Mourinho, repassada pelo Gerente de Projetos. Opção escolhida pelo usuário no cartão de pergunta (texto da opção): "Sim, pode aplicar no iam-pessoas".

A função foi aplicada às 11:05 (UTC-3) pelo Guardião das Tabelas (agente Dados/DBA), com o `apply_migration` do conector Supabase. O nome é `eventos_meu_nascimento_e_foto`, e a versão em `supabase_migrations` é `20261208140501` (UTC).

O arquivo aplicado foi a seção APLICAR, extraída para o conector. O sha256 dele é `1cf4fb3db05a53ade1fcbeaf3b0ba73d324baab23d52c1c49e16a143beb48538`. O rollback é `docs/gh-proposta-meu-nascimento-e-foto.down.sql`.

As checagens V1 a V8 deram ok. A verificação só leu o catálogo: a função não foi chamada e nenhum dado pessoal foi lido.

V6: o dono `postgres` tem `BYPASSRLS`, então ligar `FORCE RLS` em `core.pessoa` não afeta a função. A dívida C6 continua.

A função existe só em produção. A baseline do GH-System precisa incorporá-la.

## Consequências

- Rollback: seção DESFAZER de `docs/gh-proposta-meu-nascimento-e-foto.sql`, comentada de propósito, e `docs/gh-proposta-meu-nascimento-e-foto.down.sql` (`DROP FUNCTION`, sem perda de dado).
- Não há registro em `acesso_dado_pessoal`, porque o acesso é do próprio titular.
- Dívida: C6 e a baseline do GH.
- Baseline do GH-System deve incorporar `core.meu_nascimento_e_foto()` (hoje só em produção).
- S1, S2, S3, S4 e S5 são testes ou código do Dev no PR de consumo. S6 e S7 são do Dados na aplicação.
