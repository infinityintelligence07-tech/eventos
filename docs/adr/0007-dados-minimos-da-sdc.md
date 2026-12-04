# ADR 0007 — Dados mínimos da SDC e log de acesso

- **Status:** proposto. A Segurança devolveu a versão anterior com três achados altos. Esta revisão incorpora os achados. A PR-16 (migration 0029) continua sem merge até a Segurança aceitar este texto e até a confirmação explícita de quem pediu.
- **Substitui em parte:** [docs/09](../09-login-e-autorizacao.md) §15.4, no trecho que diz que telefone, documento e endereço não saem para a SDC. O resto da §15 continua valendo: e-mail, rua, PIX, função, escala, custos e ids internos não saem. A §15.7 previa um papel só da SDC; este ADR cria esse papel para a leitura, não para o portal inteiro.
- **RIPD:** [docs/ripd-onda-0.md](../ripd-onda-0.md)

## Contexto

O portal `/sdc` usa os mesmos papéis do time: `app_eventos` na escrita e `app_eventos_leitura` na leitura (docs/09 §15.7). Não existe `app_eventos_sdc`. A lista de voos escolhe coluna por coluna em `criarRepositorioDaSdc`. O nome do passageiro hoje é `coalesce(nome_social, nome_completo)`. O teste “não vaza dado” exige que telefone, e-mail, documento e a cidade do cadastro não apareçam. A cidade que a SDC já vê é a do trecho (`origemCidade`), escrita no pedido. Não é a cidade de origem do cadastro.

**Hipótese principal: `core`.** A confirmar no catálogo do `iam-pessoas`, com as duas consultas da seção do dono. `public.pessoa` fica como alternativa descartada até prova em contrário.

Evidência neste repo, conferida agora:

- O tipo Drizzle da pessoa é `core.pessoa` (`src/core/db/schema/core.ts`, linhas 72–83): `nome_completo`, `nome_social`, `data_nascimento`, `telefone`, `ativo`, `deleted_at`.
- A migration `0001_fase-1.sql` cria FKs `REFERENCES "core"."pessoa"` desde a linha 285 (`solicitacao_custo`, e as seguintes de disponibilidade, carona, `pessoa_evento`, `pessoa_funcao`, `pessoa_veiculo`).
- `src/core/auth/ator.ts` lê `core.pessoa` em toda resolução de ator (por volta da linha 126).
- O ADR 0001 (linhas 18–20 e 89–99) registra que o schema reorganizado, com `core`, foi aplicado no `iam-pessoas` a partir da branch local do GH-System `feat/banco-iam-pessoas`, sem push. Dados consultaram a API: o commit `b5026dd` dessa branch não está no remoto (resposta 422).
- O doc 10 (linhas 11–28) fala de `core.pessoa` no `iam-pessoas` e da migration `gh_0004_perfis_e_papeis_do_eventos` já registrada em `supabase_migrations`.

O `main` do GH-System no commit `406356e8` declara `public.pessoa` e não tem schema `core`. Isso descreve o remoto atual, não o banco em que o Eventos já aponta. A conclusão de Dados: a evidência aponta `core.*` em produção; o `main` do GH está desatualizado.

| Dado | Hipótese principal (Eventos e o que o ADR 0001 diz ter ido ao banco) | Alternativa descartada até prova (`406356e8`) |
|---|---|---|
| Nome civil | `core.pessoa.nome_completo` | `public.pessoa.nome_completo` |
| Nome de exibição | `core.pessoa.nome_social` | `public.pessoa.nome_social` |
| Nascimento | `core.pessoa.data_nascimento` | `public.pessoa.data_nascimento` |
| CPF | `sensivel.pessoa_dado_sensivel.cpf` | o mesmo objeto, nos dois relatos |

`ativo` e `deleted_at` do filtro são os de `core.pessoa` e de `sensivel.pessoa_dado_sensivel` nessa hipótese. O teste de contrato usa o schema que o catálogo confirmar. Se a confirmação for `core` e a fixture divergir, o teste falha. Se o catálogo mostrar `public` e não `core`, a hipótese cai e a 0029 não segue com `core`.

Riscos dessa hipótese:

- O schema de produção do GH não tem fonte versionada: a branch `feat/banco-iam-pessoas` não está no remoto.
- Um `db:migrate` do `main` atual do GH contra o `iam-pessoas` criaria `public.pessoa` em paralelo a `core.pessoa`. Mitigação recomendada ao GH, fora deste PR: subir a branch `feat/banco-iam-pessoas` e a migration `gh_0004`, e fixar o `schemaFilter` nos schemas dessa branch, sem `eventos` e sem `push` no banco compartilhado. No drizzle-kit 0.31.10, omitir o filtro olha `public`; um upgrade pode passar a ver `eventos` e propor `DROP`.

Observação, sem tratar neste PR: `sincronizar-colaboradores-job.ts` grava em `core.usuario` e `core.pessoa` pela conexão `db` (`DATABASE_URL`). O comentário do repositório diz que o worker usa o papel dono. O doc 07, linhas 141–142, diz que `core.*` é só leitura e que o app não cria pessoa. As duas frases não cabem juntas. Fica registrada.

Cidade de origem continua em `eventos.pessoa_evento.cidade` (e `uf`), tabela deste repo. O `GRANT` de `app_eventos_leitura` hoje é da tabela inteira (migration 0005).

Pedido de voo: `eventos.pedido_sdc.tipo = 'VOO'` e `situacao` em `PEDIDO`, `EMITIDO`, `ALTERADO`, `CANCELADO`. Compra feita é `EMITIDO`. A data do voo está no trecho: `trecho_voo.data_desejada` (sempre preenchida) e `trecho_voo.partida_em` (a partida comprada, nula enquanto não há compra).

O banco é um só: Postgres do Supabase `iam-pessoas` (`sa-east-1`, ref `rpnyvqinqdvqwripqlxj`). O `drizzle.config.ts` deste repo filtra `schemaFilter: ["eventos"]`. A migration `0012` qualifica `core.usuario_perfil`. Nenhuma migration daqui cria objeto em `core` nem em `sensivel`. A 0029 também não cria: só lê, no schema que o catálogo confirmar. A hipótese de trabalho é `core`.

O `CHECK` de `registro_acao.entidade` na migration 0023 tem **19** valores, não 17: `ESCALA_DO_EVENTO`, `CONVOCACAO`, `MENSAGEM`, `DISPONIBILIDADE`, `SOLICITACAO_CUSTO`, `COMPROVANTE_CUSTO`, `PEDIDO_SDC`, `HOSPEDAGEM`, `CARONA`, `REGRA_CUSTO`, `MODELO_COPY`, `TIPO_EVENTO`, `CONFIGURACAO`, `PESSOA`, `LOCAL`, `ENQUETE`, `EVENTO`, `VAGA`, `TRILHA_ESCALA`. Uma leitura tem vários titulares. A tabela não tem IP nem finalidade. Por isso o log de leitura é tabela nova, não uma ampliação desse `CHECK`.

“Entrar como” é impersonação. `modoComEntrarComo()` (`src/core/ambiente/index.ts`) só é verdadeiro no modo local ou no ambiente de teste. O modo local fecha se `NODE_ENV` é `production` (`verificarModoLocal`). O modo teste fecha se a `DATABASE_URL` aponta para host Supabase (`verificarModoTeste`). O cookie `eventos_ator_local` só vale com `entradaLocalLiberada()` (`src/app/(time)/_servidor/usuario-atual.ts`), que exige esse modo e a guarda de escrita. A action de `/entrar-local` responde `notFound()` quando a guarda está fechada.

Decisão do usuário, registrada aqui: a leitura restrita está autorizada só para a compra do voo. Não se pede aprovação ao Lucas. O gerente confirmou que voo `CANCELADO` fica de fora.

Pendentes do usuário: **confirmar no catálogo** que a pessoa de produção é `core.pessoa` (as duas consultas já escritas); ciência ao GH sobre as colunas, o `GRANT` e a policy da opção B, e sobre subir `feat/banco-iam-pessoas` com a `gh_0004`; retenção do log; o número N da janela (recomendação 30); se o CPF mascarado com revelação por passageiro entra; 2FA ou reautenticação antes de revelar o CPF (risco aberto). A 0029 não sai antes dessa confirmação de catálogo.

A migration é a **0029, PR-16**, isolada. A fila é 0027 = PR #59 (TREINADOR, `meta_turma`, `publico_origem`), 0028 = PR-6, 0029 = PR-16, 0030 = PR-15. A 0029 espera a 0027 e a 0028 na fila.

## Decisão

Função `eventos.ler_dados_de_passageiro` no schema `eventos`. Na hipótese principal ela lê `core.pessoa.nome_completo`, `core.pessoa.data_nascimento` e `sensivel.pessoa_dado_sensivel.cpf`, além de telefone, `ativo` e `deleted_at` em `core.pessoa`. `public.pessoa` só entra se o catálogo mostrar essa tabela e não `core.pessoa`. Não se cria objeto em `core` nem em `sensivel`. O texto da 0029 e o teste de contrato usam o schema confirmado. Sem o catálogo, a migration não é aplicada.

Os cinco campos saem **todos** da função, num único log por chamada: `nome_completo`, `telefone`, `cidade` (e `uf`), `cpf`, `data_nascimento`, mais `pessoa_id`. A consulta antiga da SDC não seleciona mais telefone nem cidade por fora.

Nome: o resto do app exibe `coalesce(nome_social, nome_completo)` (`nomeDaPessoa` em `src/modules/logistica/repository/comum.ts`). Para a compra do bilhete vale o nome civil, `nome_completo`. A função devolve só o civil. Não devolve `nome_social`. Minimização: o bilhete não usa o nome de exibição, e um segundo nome no mesmo retorno alarga o dado que a chamada sensível carrega. A lista, enquanto ainda lê a pessoa pelo papel do time, pode continuar com o coalesce de hoje. Quando esse `SELECT` direto acabar, a lista mostra o `nome_completo` que a função já devolveu. Um nome só.

CPF e nascimento podem ser nulos nos dois relatos (`cpf` text nulo, `data_nascimento` date nulo). A função devolve `NULL`. Não mascara nulo, não troca por texto vazio e não inventa número. A UI mostra «não informado». A pessoa que passou no filtro entra em `qtd_devolvida` mesmo com CPF ou nascimento nulos. `qtd_devolvida` conta linhas devolvidas, não campos preenchidos. No modo `LISTA`, a máscara `***.***.***-**` só vale quando o CPF não é nulo.

Dois modos, o segundo **proposta, pendente do usuário**:

- `LISTA`: até 50 pessoas da tela. O CPF volta mascarado no SQL (`***.***.***-**`), e o número inteiro não sai da função. O log marca `modo = LISTA`.
- `REVELACAO`: um `pessoa_id` só. O CPF volta inteiro. Uma chamada, um log. A tela da lista não chama este modo.

`finalidade` fechada: `COMPRA_VOO`. Outro texto é erro.

### Filtro

Dentro da função, sem confiar na RLS da tabela de pessoa (schema a confirmar):

- `pedido_sdc.tipo = 'VOO'` e `situacao` em `PEDIDO`, `EMITIDO`, `ALTERADO`. `CANCELADO` fica de fora, confirmado pelo gerente. `EMITIDO` cobre a compra e o pagamento já aprovado;
- a data do voo mais o número N de dias ainda alcança hoje, no fuso de São Paulo. Data do voo = a mais recente entre `data_desejada` e o dia de `partida_em` dos trechos daquele pedido. Voo futuro entra (a compra é antes da partida). Voo cuja data mais N já passou não volta. N está **a definir pelo usuário**; até lá a função usa 30, lido de `eventos.configuracao` na chave `sdc_janela_dias` quando existir, senão 30. Teste: voo fora da janela não retorna;
- titular vivo e ativo, na hipótese principal: `core.pessoa.deleted_at IS NULL`, `core.pessoa.ativo` verdadeiro, e `sensivel.pessoa_dado_sensivel.deleted_at IS NULL`. `public.pessoa` só substitui `core.pessoa` se o catálogo mostrar essa tabela e não `core`. Sem linha em `sensivel`, o `LEFT JOIN` deixa `deleted_at` nulo e a pessoa volta com CPF nulo, se passar no resto. Linha sensível apagada não volta. Se a tabela confirmada não tiver `ativo` ou `deleted_at`, o teste de contrato falha e a 0029 não usa um filtro de coluna que não existe.

Id que não passa no filtro não volta. O log guarda o que foi pedido e o que voltou.

### Teto, taxa e rastro que sobrevive a ROLLBACK

- `cardinality(p_pessoa_ids) <= 50`. Acima disso a função erra e não devolve linha. No modo `REVELACAO` o teto é 1.
- Taxa por `acesso_sdc_id`: 30 chamadas em 10 minutos, contadas no log de aplicação já commitado (a tabela que vive dentro da transação da função não serve para isso, porque o `ROLLBACK` a apaga). A 31ª erra.
- O `INSERT` em `eventos.acesso_dado_pessoal` feito pela função **rola junto** com a transação de quem chamou. Sozinho, ele não é não-repúdio. O rastro durável é outro:
  1. A aplicação, numa transação própria que ela dá `COMMIT` **antes** de chamar a função, grava a tentativa: `correlacao_id`, `acesso_sdc_id`, finalidade, modo, `qtd_pedida`, origem. Sem CPF, sem nome, sem telefone, sem nascimento. Recusa (51 ids, taxa, finalidade errada) também fica aí, e dispara alerta no log do processo.
  2. pgaudit, no papel `app_eventos_sdc`, com `pgaudit.log = 'function'`. A extensão existe no Supabase ([documentação](https://supabase.com/docs/guides/database/extensions/pgaudit), atualizada em outubro de 2026): dá para criar e configurar por papel. `pgaudit.log_parameter` é restrito na plataforma, o que ajuda a não gravar parâmetro demais. **Não está verificado** se a extensão está ligada no projeto `iam-pessoas`. Não se sonda produção. O DevOps liga no `eventos_local` primeiro. O log do pgaudit fica fora da transação da função: um `ROLLBACK` não apaga a linha de auditoria do Postgres.
- `dblink` (transação autônoma dentro da função) fica de fora: poria senha de conexão dentro do banco e daria ao dono da função um segundo caminho de escrita.

Testes no `eventos_local`: 51 ids falham e a tentativa commitada continua lá; depois de `ROLLBACK` da chamada, a tentativa commitada continua lá; com pgaudit ligado no cluster local, a entrada `AUDIT` da função também continua. Sem a extensão no cluster local, o teste do pgaudit fica explícito como não executado, e o da tentativa commitada não.

### Log append-only

Tabela `eventos.acesso_dado_pessoal`. Colunas: `id`, `correlacao_id`, `acesso_sdc_id`, `criado_em` com `clock_timestamp()` (não `now()`, que congela na transação), `usuario_banco` com `DEFAULT session_user`, `finalidade`, `modo`, `origem` (IP, até 200 caracteres, só o que a aplicação já validou como proxy confiável; sem proxy, nulo; a função não lê `inet_client_addr`), `pessoa_ids`, `pedido_ids`, `qtd_pedida`, `qtd_devolvida`. Sem CPF, sem nascimento, sem telefone, sem nome.

O gatilho copia o de `registro_acao` na migration **0004**, linhas 197–217 (a revisão citou a 0005; o `CREATE TRIGGER` de `UPDATE`/`DELETE` e o de `TRUNCATE` estão na 0004). `REVOKE ALL` na tabela e na função do gatilho. `INSERT` só pela função de leitura: nenhum papel de aplicação recebe `INSERT`. `SELECT` na tabela, ninguém da aplicação. A líder lê por uma segunda função, `eventos.ler_log_de_acesso_sdc`, que confere perfil `EVENTOS_LIDER` no mesmo desenho de `definir_perfis_do_eventos` e não devolve dado de passageiro (a tabela já não tem). `ENABLE ROW LEVEL SECURITY` e `FORCE ROW LEVEL SECURITY`. FK de `acesso_sdc_id` com `ON DELETE RESTRICT`, só para `eventos.acesso_sdc`.

`pessoa_id` no log é uuid solto. Não há FK para a tabela de pessoa nem para `sensivel.pessoa_dado_sensivel`. No GH-System (`406356e8`), `pessoa_dado_sensivel.pessoa_id` está `ON DELETE CASCADE`: um hard delete da pessoa apaga a linha do CPF. O log do Eventos guarda o `pessoa_id` e não o CPF, e continua válido depois desse delete: registra que a leitura ocorreu, sem reconstruir o documento. Uma FK com `ON DELETE CASCADE` apagaria o rastro junto com a pessoa. Uma FK com `ON DELETE RESTRICT` impediria o GH de apagar a pessoa. As duas são inaceitáveis. O contrato no banco confirmado deve ver essa regra de delete; se no `iam-pessoas` ela for outra, o teste de contrato falha e o desenho do log (sem FK) permanece, porque o log não pode ser apagado nem pode travar o delete do outro dono.

Teste: `UPDATE`, `DELETE` e `TRUNCATE` falham mesmo com `SET ROLE` no dono da tabela.

Retenção: **a definir** pelo usuário. Até lá não há expurgo, igual ao `registro_acao`.

### Dono da função

No relato do GH-System (`406356e8`), a RLS da pessoa e de `pessoa_dado_sensivel` está ligada, sem policy e sem `FORCE`, e não há `GRANT`. Com isso, uma função `SECURITY DEFINER` só vê linha se o dono dela for uma destas três coisas: dono da tabela, superusuário, ou papel com `BYPASSRLS`. Dono de tabela passa pela RLS quando `FORCE` está desligado. Superusuário e `BYPASSRLS` passam mesmo com `FORCE`. Sem `GRANT`, qualquer outro papel toma permissão negada; com `GRANT` e sem policy, a RLS devolve zero linhas. Não dá para contar com `SELECT` implícito.

A opção (A) é a função pertencer ao papel que roda a 0029 (`MIGRATION_DATABASE_URL`). A opção (B) é um dono dedicado, `NOLOGIN`, sem `BYPASSRLS` e sem ser superusuário, com `GRANT SELECT` nas quatro colunas do schema confirmado (`nome_completo`, `telefone`, `data_nascimento` na pessoa; `cpf` em `sensivel.pessoa_dado_sensivel`) e uma policy de `SELECT` explícita para esse papel (ou mecanismo equivalente: policy que nomeia o papel). Cidade fica em `eventos`, que este repo já possui. (B) grava `GRANT` e policy no schema do GH. Isso exige a ciência e a ação no schema do outro dono, e o nome do schema já confirmado.

A 0029 aborta se o **dono da função** tiver `rolsuper` ou `rolbypassrls`. Esse aborto torna (A) inviável justamente quando o papel da migration é o `postgres` do Supabase, que costuma ter `BYPASSRLS`. Não está verificado neste projeto. A decisão fica **condicionada** à resposta das consultas abaixo. Não se escolhe (A) no escuro.

| Cenário do papel que roda a 0029 | (A) função desse papel | (B) dono dedicado |
|---|---|---|
| `postgres` com `BYPASSRLS` (o caso comum no Supabase) | Lê por `BYPASSRLS`. O aborto impede a 0029. Sem o aborto, viola a exigência. Inviável | Viável, se esse papel puder criar o dono, o `GRANT` nas 4 colunas e a policy, e transferir o owner da função. O dono dedicado não herda `BYPASSRLS` |
| Sem `BYPASSRLS` e não é dono das tabelas do GH | Não lê: sem `GRANT` a chamada falha; com `GRANT` e sem policy, zero linhas. Inviável | Inviável a partir deste papel: ele não dá `GRANT` nem cria policy na tabela do GH. A 0029 espera um papel que possa |
| É o dono das tabelas do GH, sem ser superusuário e sem `BYPASSRLS` | Lê pelo privilégio implícito de dono, porque `FORCE` está desligado. Funciona e contradiz «não depender de `SELECT` implícito». Não é o caminho | Viável: o mesmo papel emite o `GRANT` e a policy e entrega a função ao dono dedicado |

Recomendação, condicionada: **(B)**, no cenário em que o papel da migration consegue emitir `GRANT` e policy (primeira ou terceira linha). (A) não é o caminho em nenhuma linha: ou o aborto a impede, ou ela não lê, ou ela lê só pelo implícito. Se a consulta mostrar a segunda linha, (B) também não sai deste repo; a 0029 fica parada até um papel que possa alterar o schema confirmado aplicar o `GRANT` e a policy. Nada disso é aplicado antes da confirmação do schema.

Quem responde é o usuário ou o DevOps, com leitura no catálogo. Este texto não roda isso no `iam-pessoas`.

```sql
SELECT rolname, rolsuper, rolbypassrls, rolcanlogin
  FROM pg_roles
 WHERE rolname IN (current_user, session_user, 'postgres');

SELECT n.nspname AS schema, c.relname AS tabela, pg_get_userbyid(c.relowner) AS dono,
       c.relrowsecurity, c.relforcerowsecurity
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
 WHERE n.nspname IN ('public', 'core', 'sensivel')
   AND c.relname IN ('pessoa', 'pessoa_dado_sensivel');
```

A primeira diz se o papel da sessão (e o `postgres`) é superusuário ou tem `BYPASSRLS`. A segunda diz quem é o dono de cada tabela candidata e se a RLS está ligada e forçada. O schema que não existir simplesmente não aparece. É essa ausência, junto com a linha que existir, que confirma `core` ou `public`.

Papel que **chama** a função, distinto do dono: `app_eventos_sdc`, `NOLOGIN NOINHERIT NOBYPASSRLS NOCREATEDB NOCREATEROLE`, sem membership (não entra em outro papel e ninguém entra nele), `CONNECTION LIMIT 5`, `statement_timeout` de 5 s. `GRANT EXECUTE` só nele. `REVOKE ALL` de `PUBLIC`, `anon`, `authenticated` e `service_role`, na função e na tabela. Sem `SELECT` na pessoa, em `sensivel`, em `pedido_sdc` ou em `pessoa_evento`.

O portal inteiro continua em `app_eventos` / `app_eventos_leitura`. Sem o pool deste papel, a função não é chamável.

PostgREST: a migration 0002 revoga `anon` e `authenticated` no schema `eventos`. Isso não prova a lista de schemas expostos no projeto. **Não verificado** no painel do `iam-pessoas`. Até o DevOps confirmar que `eventos` não está exposto, o desenho trata a exposição como possível e apoia no `REVOKE` acima, repetido para cada objeto novo, inclusive `service_role` (no Supabase esse papel costuma passar pela RLS).

Depois que a função for o único caminho da SDC para os cinco campos, Dados estreita o `GRANT` de `app_eventos_leitura` em `pessoa_evento`: hoje é a tabela inteira (0005). Passa a ser por coluna, só as que o código do time realmente lê. A SDC não usa esse papel para nome, telefone, cidade, CPF ou nascimento. Cidade pode continuar no papel do time, porque a ficha e o Meu cadastro leem `pessoa_evento.cidade`. O que acaba é o `SELECT` implícito de coluna nova.

### Cabeçalho obrigatório da 0029

Arquivo `src/core/db/migrations/0029_….sql`, com `.down.sql`. Só esta função, o papel chamador, a tabela de log, os gatilhos e os grants dela. O cabeçalho diz:

- é a PR-16, posição 0029 (depois da 0028 / PR-6, antes da 0030 / PR-15; a 0027 é a PR #59);
- toca o schema confirmado da pessoa (`core` ou `public`) e `sensivel`, objetos de outro dono, só lendo `nome_completo`, `telefone`, `data_nascimento` e, se o contrato tiver, `ativo` e `deleted_at`, mais `sensivel.pessoa_dado_sensivel.cpf` (e `deleted_at`, se existir); o papel do Eventos não tem CPF nem nascimento;
- não cria tabela nem coluna nesses schemas; a opção (B) dá `GRANT` e policy neles, no schema já confirmado;
- teste só no `eventos_local`, `127.0.0.1:55432`;
- não aplicar no `iam-pessoas` sem confirmação explícita.

A leitura das colunas do GH fica numa função `LANGUAGE sql` com `BEGIN ATOMIC` (Postgres 14+), qualificando o schema **confirmado**. Função `plpgsql` não registra dependência de coluna. `BEGIN ATOMIC` registra. Os limites (cardinalidade, finalidade, taxa) ficam na função externa. O teste de contrato e a 0029 usam esse schema confirmado. O teste falha se `gh-schema.sql` qualificar `pessoa` num schema diferente do confirmado, ou se faltar no schema confirmado `nome_completo`, `nome_social`, `data_nascimento`, `cpf`, ou `ativo`/`deleted_at` quando o filtro os citar. A 0029 não é redigida, e não entra na fila de merge, antes dessa confirmação.

Ilustração, não é o arquivo:

```sql
CREATE FUNCTION eventos.ler_passageiro_colunas(p_pessoa_ids uuid[])
  RETURNS TABLE (pessoa_id uuid, nome_completo text, telefone text, cidade text, uf text, cpf text, data_nascimento date)
  LANGUAGE sql
  BEGIN ATOMIC
    SELECT p.id, p.nome_completo, p.telefone, pe.cidade, pe.uf,
           CASE WHEN /* modo revelação */ true THEN s.cpf ELSE '***.***.***-**' END,
           p.data_nascimento
      -- Hipótese principal: core.pessoa. public.pessoa só se o catálogo não achar core.
      FROM core.pessoa p
      LEFT JOIN sensivel.pessoa_dado_sensivel s ON s.pessoa_id = p.id
      LEFT JOIN eventos.pessoa_evento pe ON pe.pessoa_id = p.id
     WHERE p.deleted_at IS NULL AND p.ativo
       AND s.deleted_at IS NULL
       AND p.id = ANY (p_pessoa_ids);
       -- mais o filtro de voo, situação e janela, no arquivo de verdade
  END;
```

O `CASE` da ilustração está incompleto de propósito. O arquivo de verdade separa `LISTA` e `REVELACAO` para a lista não materializar o CPF inteiro.

### Down

- remove as funções e o `EXECUTE`;
- não apaga `eventos.acesso_dado_pessoal` nem as linhas. O log das leituras que já ocorreram fica;
- não remove `app_eventos_sdc` (o DevOps pode ter dado `LOGIN`);
- o up seguinte recria função com `CREATE OR REPLACE` e tabela com `IF NOT EXISTS`.

### Teste de “Entrar como” e gate

Além dos testes do filtro, do teto e do `ROLLBACK`: produção não impersona. Configuração `NODE_ENV=production` com escrita de produção e sem `EVENTOS_MODO=local|teste` faz `modoComEntrarComo()` falso. `EVENTOS_MODO=local` com `NODE_ENV=production` fecha em `verificarModoLocal`. `DATABASE_URL` em host Supabase fecha o modo teste. Com a guarda fechada, `entradaLocalLiberada()` é falsa e a action de `/entrar-local` não resolve o cookie `eventos_ator_local`. O teste cobre esses três fechamentos. O ambiente de teste publicado (`EVENTOS_MODO=teste`) tem “Entrar como” de propósito e não aponta para o `iam-pessoas`; o teste de produção não usa esse modo.

**Gate:** merge da PR-16 e aplicação no `iam-pessoas` só com confirmação explícita. O deploy da `main` aplica migrations sozinho. Esta ADR não contém a migration.

### Redator

`src/core/logging/redact.ts` ganha as chaves `dataNascimento`, `nascimento` e `documento` (a comparação já ignora `_` e maiúsculas; `data_nascimento` casa com `dataNascimento`). As ações da SDC não logam `message` nem `cause` livres: só código fixo. O teste força um erro cuja mensagem contém o CPF sentinela `90000000191` e falha se esse texto aparecer no log. O código do redator é do Dev; este ADR só especifica.

## Alternativas

| Opção | Por que não |
|---|---|
| View em `eventos` | Não impõe teto, janela nem log durável. |
| Estender `registro_acao` | Uma leitura tem vários titulares. O `CHECK` já tem 19 valores; ampliá-lo é `DROP` + `ADD`. Faltariam IP, correlação e quantidades. |
| `GRANT` das colunas para `app_eventos_leitura` | O papel é o do time. Qualquer tela leria CPF. |
| `dblink` para o log sobreviver ao `ROLLBACK` | Senha de conexão dentro do banco. |

## Consequências

- (+) Os cinco campos saem de um caminho só, com um log por chamada.
- (+) Voo cancelado, pessoa apagada, pessoa inativa e voo fora da janela não voltam.
- (+) 51 ids falham. O rastro da tentativa não depende da transação da função.
- (−) Sem o pool `app_eventos_sdc`, e sem pgaudit ligado pelo DevOps, o CPF não aparece e o rastro durável fica só no log de aplicação.
- (−) A §15.4 e o teste de lista fechada mudam de propósito quando a PR-16 for implementada.
- (−) Revelar o CPF por passageiro está pendente do usuário. Enquanto isso, a lista mascarada é o único modo desenhado como obrigatório; a revelação não entra no código antes do “sim”.
- (−) Não há 2FA antes da revelação. Risco aberto.
- (−) A hipótese `core` ainda espera o catálogo. Enquanto isso a 0029 não qualifica tabela no arquivo que vai ao banco.
- (−) Hard delete da pessoa no GH apaga o CPF (`ON DELETE CASCADE` no relato `406356e8`). O log permanece, sem o documento.

## Banco compartilhado

- Dependência de coluna: função `plpgsql` não registra dependência de coluna. A leitura fica em `LANGUAGE sql` … `BEGIN ATOMIC`, no schema confirmado. O teste de contrato falha se a fixture divergir desse schema, ou se a coluna confirmada não existir. A fixture sozinha não é o critério de verdade.
- Fonte do schema de produção: o ADR 0001 diz que `core` foi aplicado a partir de `feat/banco-iam-pessoas`, branch local, sem push. O commit `b5026dd` não está no remoto. O `main` em `406356e8` ainda modela `public.pessoa`. Um `db:migrate` desse `main` no `iam-pessoas` criaria `public.pessoa` ao lado de `core.pessoa`. Mitigação ao GH: publicar essa branch e a `gh_0004`, fixar `schemaFilter` nos schemas dela (sem `eventos`) e não usar `push`. No drizzle-kit 0.31.10, filtro omitido olha `public`; um upgrade pode ver `eventos` e propor `DROP`. A 0029 não entra na `main` antes do catálogo confirmar `core` e, se a opção (B) for a da consulta, antes da ciência ao GH.
- Dono: a recomendação condicionada é (B). (A) não é o caminho. A tabela de log tem `FORCE ROW LEVEL SECURITY`. O filtro de voo, janela e `deleted_at` está no SQL da função, não numa policy da tabela de pessoa.
- Privilégio: sem `GRANT` e com RLS sem policy, o dono da função não lê por um `SELECT` comum. (B) cria o `GRANT` das quatro colunas e a policy no schema confirmado. Se esse `GRANT` não for possível para o papel da migration, a 0029 não aplica. A SDC vê erro, não CPF.
- Como detectar: teste de contrato no `eventos_local` contra o schema confirmado. Não se sonda o `iam-pessoas` daqui. As duas consultas de catálogo da seção do dono são do usuário ou do DevOps.

## Performance / latência

A lista faz uma chamada com no máximo 50 ids, não uma por passageiro. O log interno da função vai na mesma execução. O log durável de tentativa é um `COMMIT` anterior, uma ida a mais (~115 ms) de propósito: se fosse na mesma transação, o `ROLLBACK` apagaria o rastro. A revelação, se o usuário aceitar, é outra chamada, de um id, não um laço. Telefone e cidade não geram consulta extra fora da função.

## Ordem por especialista

1. **Usuário** — confirmar o schema no `iam-pessoas`; responder as duas consultas de catálogo (ou pedir isso ao DevOps); N da janela (recomendação 30); revelação do CPF; retenção; ciência ao GH antes do `GRANT` e da policy da opção (B).
2. **Segurança** — rever este texto. A PR-16 segue bloqueada até esse aceite e até o schema confirmado.
3. **Dados** — não escrever a 0029 antes do schema confirmado. Seguem levantando a origem de `core.pessoa` na fixture. Com o schema em mãos, a 0029 e o `.down.sql` vêm depois da 0027 (PR #59) e da 0028, com dono dedicado (B) se a consulta mostrar que o papel da migration pode dar `GRANT` e policy. Testar no `eventos_local`. Não aplicar no `iam-pessoas`. Handoff seguinte: `GRANT` por coluna de `app_eventos_leitura` em `pessoa_evento`.
4. **Dev** — modos `LISTA` e, se aceito, `REVELACAO`; log de tentativa commitado antes; redator; teste do “Entrar como”; teste do CPF sentinela `90000000191`. Atualizar a lista fechada de campos de propósito.
5. **DevOps** — `LOGIN` e senha de `app_eventos_sdc`, pool só dessa chamada, `statement_timeout` e `CONNECTION LIMIT` no papel, pgaudit com `pgaudit.log = 'function'` nesse papel, e confirmação de que o schema `eventos` não está exposto no PostgREST.
6. **Gate** — merge só com confirmação explícita, porque a `main` migra o `iam-pessoas` sozinha.
