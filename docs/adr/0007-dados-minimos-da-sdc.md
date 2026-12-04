# ADR 0007 — Dados mínimos da SDC e log de acesso

- **Status:** proposto
- **Substitui em parte:** [docs/09](../09-login-e-autorizacao.md) §15.4, no trecho que diz que telefone, documento e endereço não saem para a SDC. O resto da §15 continua valendo: e-mail, rua, PIX, função, escala, custos, motivo de cancelamento e ids internos não saem. A §15.7 previa um papel só da SDC; este ADR cria esse papel para a leitura sensível, não para o portal inteiro.

## Contexto

O portal `/sdc` usa os mesmos papéis do time: `app_eventos` na escrita e `app_eventos_leitura` na leitura (docs/09 §15.7). Não existe `app_eventos_sdc`. A lista de voos escolhe coluna por coluna em `criarRepositorioDaSdc`. O nome do passageiro é `coalesce(nome_social, nome_completo)`. O teste “não vaza dado” exige que telefone, e-mail, documento e a cidade do cadastro não apareçam. A cidade que a SDC já vê é a do trecho (`origemCidade`), escrita no pedido.

Onde cada dado mora, neste repositório:

| Dado | Onde está | O papel do Eventos já lê? |
|---|---|---|
| Nome completo | `core.pessoa.nome_completo` | Sim, na proposta `docs/gh-proposta-papeis-do-eventos.sql` (coluna na lista do `GRANT`) |
| Telefone | `core.pessoa.telefone` | Sim, a mesma lista. O repositório da SDC é que não seleciona a coluna |
| Cidade de origem | `eventos.pessoa_evento.cidade` (e `uf`) | Sim. É tabela do Eventos. Não é a cidade do trecho |
| CPF | `sensivel.pessoa_dado_sensivel.cpf` | Não. A proposta deixa o schema `sensivel` de fora. O teste do worker espera `SELECT` negado |
| Nascimento | `core.pessoa.data_nascimento` | Não. A proposta cita a coluna e a exclui de propósito |

O schema `core` é do GH. O banco é um só: Postgres do Supabase `iam-pessoas` (`sa-east-1`, ref `rpnyvqinqdvqwripqlxj`), compartilhado pelo Eventos e pelo Hide GH. O `drizzle.config.ts` deste repo filtra `schemaFilter: ["eventos"]`. Mesmo assim a migration `0012` já lê e escreve `core.usuario_perfil` por uma função `SECURITY DEFINER` **no schema `eventos`** (`eventos.definir_perfis_do_eventos`), com `search_path` vazio e `REVOKE` de `PUBLIC`. Nenhuma migration daqui cria objeto dentro de `core` ou `sensivel`.

`eventos.registro_acao` é só de inclusão. O `CHECK` de `entidade` lista dezessete valores (ampliado por `DROP` + `ADD` na 0014 e na 0023). Uma leitura tem vários titulares, e a tabela não tem coluna de IP nem de finalidade. O `CHECK` de autoria exige `usuario_id` ou `acesso_sdc_id` conforme a origem.

Pedido de voo: `eventos.pedido_sdc.tipo = 'VOO'` e `situacao` em `PEDIDO`, `EMITIDO`, `ALTERADO`, `CANCELADO`. Compra feita é `EMITIDO` (continua `EMITIDO` depois que o time aprova o pagamento).

Decisão de produto já confirmada: a SDC passa a ver nome completo, CPF, nascimento, telefone e cidade de origem, só de quem tem pedido de voo, inclusive depois da compra, com acesso auditado. A leitura restrita é implementada neste repo. A migration é a **0029, PR-16**, isolada.

## Decisão

Função `eventos.ler_dados_de_passageiro`, `SECURITY DEFINER`, `search_path` vazio, dona do schema `eventos`. Ela lê `core` e `sensivel`. Não se cria view, função nem grant dentro do schema do GH: um objeto lá seria do outro dono e a migration do Eventos não tem `schemaFilter` para escrevê-lo. A 0012 mostra que a função no schema `eventos` enxerga `core` quando o papel que aplica a migration enxerga. Vale o mesmo para `sensivel`, com o risco registrado mais abaixo.

A função devolve só `pessoa_id`, `nome_completo`, `cpf` e `data_nascimento`. Telefone e cidade não entram nela: a consulta que já monta o voo passa a selecionar `core.pessoa.telefone` e `eventos.pessoa_evento.cidade`/`uf` na mesma lista de colunas. O nome social continua no `coalesce` de hoje; `nome_completo` da função é o nome civil do bilhete.

Filtro, dentro da função (o dono da função não depende da RLS de `core.pessoa`): existe `pedido_sdc` da pessoa com `tipo = 'VOO'` e `situacao` em `PEDIDO`, `EMITIDO` ou `ALTERADO`. `CANCELADO` fica de fora. `EMITIDO` cobre a compra e o pagamento já aprovado. Id pedido que não passa no filtro não volta, e o log guarda o id pedido e o id devolvido.

Papel novo `app_eventos_sdc`, `NOLOGIN`, no mesmo estilo da 0005. `GRANT EXECUTE` nessa função, e só nele. Sem `SELECT` em `core`, `sensivel` ou `pedido_sdc`. `USAGE` em `eventos`. O portal inteiro continua em `app_eventos` / `app_eventos_leitura`. Só a chamada do CPF e do nascimento usa o papel novo. Sem o pool, a função não é chamável: a SDC não vê CPF. Não se dá `EXECUTE` a `app_eventos`, porque esse papel também serve o time.

Log novo `eventos.acesso_dado_pessoal`, só de inclusão, com o mesmo tipo de gatilho de `registro_acao`. Colunas: `id`, `acesso_sdc_id`, `criado_em`, `finalidade`, `origem` (IP ou rótulo, até 200 caracteres), `pessoa_ids` pedidos, `pessoa_ids_devolvidos`. Sem CPF, sem nascimento, sem telefone. A função grava o log e devolve as linhas na mesma execução. Falhou o `INSERT`, a função levanta erro e não devolve linha. A aplicação não grava um segundo log.

`finalidade` fechada: `COMPRA_VOO`. Outro texto é erro.

A tela do voo mostra o CPF inteiro: a agência compra a passagem. Nenhuma outra tela chama a função. Lista que não é a ficha do voo não recebe esses campos.

Retenção: igual ao `registro_acao`, sem expurgo automático. Prazo menor ou maior é decisão do gerente; até lá o log fica.

### Cabeçalho obrigatório da 0029

A migration mora em `src/core/db/migrations/`, nome `0029_…sql`, com `.down.sql`. Só esta função, este papel, esta tabela e os grants dela. O cabeçalho diz, em texto:

- é a PR-16, posição 0029 da fila (depois da 0028 / PR-6, antes da 0030 / PR-15);
- toca os schemas `core` e `sensivel`, objetos de outro dono, só lendo `core.pessoa` (`nome_completo`, `data_nascimento`) e `sensivel.pessoa_dado_sensivel` (`cpf`), porque o papel do Eventos não tem essas colunas;
- não cria, não altera e não concede nada dentro de `core` nem de `sensivel`;
- o objeto fica em `eventos`;
- teste só no `eventos_local`, `127.0.0.1:55432`;
- não aplicar no `iam-pessoas` sem confirmação explícita de quem pediu.

Contrato da função, em ilustração. O arquivo da migration não está neste PR:

```sql
CREATE FUNCTION eventos.ler_dados_de_passageiro(
  p_acesso_sdc_id uuid, p_pessoa_ids uuid[], p_finalidade text, p_origem text
) RETURNS TABLE (pessoa_id uuid, nome_completo text, cpf text, data_nascimento date)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  -- Recusa finalidade diferente de COMPRA_VOO e acesso_sdc inativo.
  -- Num único comando: filtra voo PEDIDO/EMITIDO/ALTERADO, insere o log
  -- (ids pedidos e ids devolvidos) e devolve as quatro colunas.
  -- Se o INSERT não acontecer, RAISE e nenhuma linha sai.
END;
$$;
REVOKE ALL ON FUNCTION eventos.ler_dados_de_passageiro(uuid, uuid[], text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION eventos.ler_dados_de_passageiro(uuid, uuid[], text, text) TO app_eventos_sdc;
```

`plpgsql` com `search_path` vazio, como `eventos.definir_perfis_do_eventos` na 0012. O `SELECT` interno qualifica `core.pessoa`, `sensivel.pessoa_dado_sensivel` e `eventos.pedido_sdc`. Log e linhas saem juntos: a aplicação não grava o log depois.

### Down

`0029_….down.sql`:

- remove a função e o `EXECUTE`;
- não apaga `eventos.acesso_dado_pessoal` nem as linhas. O log é o não-repúdio das leituras que já ocorreram. Apagá-lo no rollback apagaria o rastro. A tabela continua só de inclusão;
- não remove o papel `app_eventos_sdc`. Entre o up e o down o DevOps pode ter dado `LOGIN` e uma conexão. Papel `NOLOGIN` sem uso que sobrar é inofensivo;
- o up seguinte recria a função com `CREATE OR REPLACE` e a tabela com `IF NOT EXISTS`, para o down/up repetir sem perder log.

### Teste e gate

Teste só no Postgres do `npm run banco:local` (`eventos_local`, `127.0.0.1:55432`), ou no banco descartável que o teste de integração sobe a partir desse cluster. Nunca no `iam-pessoas`.

O teste chama a função como `app_eventos_sdc`: pessoa com voo `EMITIDO` volta CPF e nascimento; pessoa sem voo, com voo `CANCELADO` ou com pedido só de hospedagem não volta; a linha do log existe na mesma chamada; `app_eventos` não executa a função; a função não é dona de objeto em `core`/`sensivel`.

**Gate:** merge da PR-16 e aplicação no `iam-pessoas` só com confirmação explícita de quem pediu. O deploy da `main` aplica migrations sozinho, antes do código. Por isso a confirmação é antes do merge, não depois. Esta ADR não contém a migration.

## Alternativas

| Opção | Por que não |
|---|---|
| View em `eventos` | A view não grava o log. A aplicação gravaria em seguida: outra ida ao banco, e uma falha no meio devolve o CPF sem rastro. |
| Estender `registro_acao` | Uma leitura tem vários titulares. Ampliar o `CHECK` de `entidade` é `DROP` + `ADD` (já feito na 0014 e na 0023), segura a tabela, e ainda faltariam IP e finalidade. Tabela nova é só acrescentar. |
| `GRANT SELECT` das colunas para `app_eventos_leitura` | O papel é o do time inteiro. Qualquer tela passaria a poder ler CPF. A função com papel próprio é o mínimo. |

## Consequências

- (+) CPF e nascimento só saem da função, já filtrados e já logados.
- (+) Telefone e cidade reusam colunas que o papel atual já pode ler, na consulta que já existe.
- (+) Nenhum objeto novo dentro do schema do GH.
- (−) Sem o pool `app_eventos_sdc`, o CPF não aparece. É o estado até o DevOps concluir o handoff.
- (−) A §15.4 e o teste de lista fechada mudam de propósito quando a PR-16 for implementada. Até lá, o teste atual continua certo.
- (−) O nome civil pode diferir do nome social que a lista já mostra. Os dois aparecem; o bilhete usa o civil.

## Banco compartilhado

- Dependência de coluna: o Postgres amarra a função a `core.pessoa.data_nascimento`, `core.pessoa.nome_completo` e `sensivel.pessoa_dado_sensivel.cpf`. Um `DROP COLUMN` do outro dono falha enquanto a função existir, salvo `CASCADE`, que derruba a função. Os dois casos são visíveis: a migration do outro lado quebra, ou a próxima chamada da SDC quebra.
- Dono da função: é o papel de `MIGRATION_DATABASE_URL`. O deploy (`.github/workflows/deploy.yml`) chama esse segredo de conexão do dono das tabelas e roda `npm run db:migrate` antes do código novo. `SECURITY DEFINER` executa com os direitos desse papel. Dono de tabela, ou superusuário, ignora RLS se a tabela não estiver com `FORCE ROW LEVEL SECURITY`. Por isso o filtro do voo está na função, não na política. A fixture `src/test/fixtures/gh-schema.sql` liga RLS em `sensivel.pessoa_dado_sensivel` e não mostra `FORCE`. Se em produção houver `FORCE` e não houver política para o dono, a função devolve vazio: falha fechada, sem vazar o resto da tabela. O papel não é `app_eventos_worker` (esse é `NOBYPASSRLS` e não lê `sensivel`).
- Privilégio necessário: o papel da migration precisa ler essas colunas e inserir no log. A 0012, já no repositório e usada pelo acesso do time, lê e escreve `core.usuario_perfil` como `SECURITY DEFINER`. Não há, neste repo, prova de `SELECT` em `sensivel`. Se faltar, a função é criada e a chamada falha. A SDC vê erro, não CPF.
- Como detectar: o teste do `eventos_local` chama a função com o schema do GH da fixture. Não se sonda o `iam-pessoas` para “ver se funciona”. No deploy, a primeira chamada real falha fechada se o privilégio não existir. Não há consulta de saúde por tela.

## Performance / latência

Uma tela de voos faz uma chamada da função com o array dos `pessoa_id` daquela resposta, não uma chamada por passageiro. O `INSERT` do log está dentro da função: a ida e volta de ~115 ms é uma só, e não há um segundo comando “agora grava o log”. Telefone e cidade entram no `SELECT` que já monta o voo. A tela não lê `sensivel` por fora da função.

## Ordem por especialista

1. **Segurança** — revisar este desenho antes da PR-16: colunas devolvidas, filtro, log sem CPF, papel sem `SELECT` nas tabelas base.
2. **Dados** — escrever a 0029 e o `.down.sql` como acima, só quando 0027 e 0028 estiverem na fila. Testar no `eventos_local`. Não aplicar no `iam-pessoas`.
3. **Dev** — no portal, uma chamada com a lista de ids e as duas colunas a mais na consulta atual. Atualizar o teste de lista fechada de propósito.
4. **DevOps** — `LOGIN` e senha de `app_eventos_sdc` (ação manual, como a 0005) e um pool só para essa chamada. Sem isso o CPF fica desligado.
5. **Gate** — merge da PR-16 só com confirmação explícita de quem pediu, porque a `main` migra o `iam-pessoas` sozinha.
