# ADR 0007 — Dados mínimos da SDC e log de acesso

- **Status:** proposto. A Segurança devolveu a versão anterior com três achados altos. Esta revisão incorpora os achados. As ADRs 0006 e 0008 estão aprovadas. Este ADR continua proposto. O RIPD continua rascunho. Nenhum item marcado **PENDENTE** vale como decisão. A PR-16 continua sem merge até a Segurança aceitar este texto e até a confirmação explícita para aplicar no `iam-pessoas`. O número da migration da PR-16 é o próximo número livre na fila serial na hora do PR.
- **Trava o PR-16:** catálogo core **PENDENTE** (decisão do usuário ainda não tomada): confirmar que a pessoa de produção é `core.pessoa`; a autoria da decisão (quem decidiu a leitura, quando e por qual canal); aviso ao staff **PENDENTE** (decisão do usuário ainda não tomada); contrato com a agência **PENDENTE** (decisão do usuário ainda não tomada).
- **Não trava o PR-16:** a pendência (d), colunas da exportação **PENDENTE** (decisão do usuário ainda não tomada) e quem exporta **PENDENTE** (decisão do usuário ainda não tomada). As duas travam só a ADR 0008.
- **Substitui em parte:** [docs/09](../09-login-e-autorizacao.md) §15.4, no trecho que diz que telefone, documento e endereço não saem para a SDC. O resto da §15 continua valendo: e-mail, rua, PIX, função, escala, custos e ids internos não saem. A §15.7 previa um papel só da SDC; este ADR cria esse papel para a leitura, não para o portal inteiro.
- **RIPD:** [docs/ripd-onda-0.md](../ripd-onda-0.md)
- **Leitura do próprio dado:** [ADR 0014](0014-leitura-do-proprio-dado-pessoal.md).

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

`ativo` e `deleted_at` do filtro são os de `core.pessoa` e de `sensivel.pessoa_dado_sensivel` nessa hipótese. O teste de contrato usa o schema que o catálogo confirmar. Se a confirmação for `core` e a fixture divergir, o teste falha. Se o catálogo mostrar `public` e não `core`, a hipótese cai e a migration da PR-16 não segue com `core`.

Riscos dessa hipótese:

- O schema de produção do GH não tem fonte versionada: a branch `feat/banco-iam-pessoas` não está no remoto.
- Um `db:migrate` do `main` atual do GH contra o `iam-pessoas` criaria `public.pessoa` em paralelo a `core.pessoa`. Mitigação recomendada ao GH, fora deste PR: subir a branch `feat/banco-iam-pessoas` e a migration `gh_0004`, e fixar o `schemaFilter` nos schemas dessa branch, sem `eventos` e sem `push` no banco compartilhado. No drizzle-kit 0.31.10, omitir o filtro olha `public`; um upgrade pode passar a ver `eventos` e propor `DROP`.

Observação, sem tratar neste PR: `sincronizar-colaboradores-job.ts` grava em `core.usuario` e `core.pessoa` pela conexão `db` (`DATABASE_URL`). O comentário do repositório diz que o worker usa o papel dono. O doc 07, linhas 141–142, diz que `core.*` é só leitura e que o app não cria pessoa. As duas frases não cabem juntas. Fica registrada.

Cidade de origem continua em `eventos.pessoa_evento.cidade` (e `uf`), tabela deste repo. O `GRANT` de `app_eventos_leitura` hoje é da tabela inteira (migration 0005).

Pedido de voo: `eventos.pedido_sdc.tipo = 'VOO'` e `situacao` em `PEDIDO`, `EMITIDO`, `ALTERADO`, `CANCELADO`. Compra feita é `EMITIDO`. A data do voo está no trecho: `trecho_voo.data_desejada` (sempre preenchida) e `trecho_voo.partida_em` (a partida comprada, nula enquanto não há compra).

O banco é um só: Postgres do Supabase `iam-pessoas` (`sa-east-1`, ref `rpnyvqinqdvqwripqlxj`). O `drizzle.config.ts` deste repo filtra `schemaFilter: ["eventos"]`. A migration `0012` qualifica `core.usuario_perfil`. Nenhuma migration daqui cria tabela ou coluna em `core` nem em `sensivel`. A hipótese de trabalho é `core`. A migration da PR-16 não cria tabela nem coluna nesses schemas. Na opção (B) ela grava, neles, `GRANT SELECT` das colunas lidas e uma policy `FOR SELECT` para o dono dedicado. Isso não é leitura só. Sem esse `GRANT` e sem essa policy o dono dedicado não vê linha.

O `CHECK` de `registro_acao.entidade` na migration 0023 tem **19** valores, não 17: `ESCALA_DO_EVENTO`, `CONVOCACAO`, `MENSAGEM`, `DISPONIBILIDADE`, `SOLICITACAO_CUSTO`, `COMPROVANTE_CUSTO`, `PEDIDO_SDC`, `HOSPEDAGEM`, `CARONA`, `REGRA_CUSTO`, `MODELO_COPY`, `TIPO_EVENTO`, `CONFIGURACAO`, `PESSOA`, `LOCAL`, `ENQUETE`, `EVENTO`, `VAGA`, `TRILHA_ESCALA`. Uma leitura tem vários titulares. A tabela não tem IP nem finalidade. Por isso o log de leitura é tabela nova, não uma ampliação desse `CHECK`.

“Entrar como” é impersonação. `modoComEntrarComo()` (`src/core/ambiente/index.ts`) só é verdadeiro no modo local ou no ambiente de teste. O modo local fecha se `NODE_ENV` é `production` (`verificarModoLocal`). O modo teste fecha se a `DATABASE_URL` aponta para host Supabase (`verificarModoTeste`). O cookie `eventos_ator_local` só vale com `entradaLocalLiberada()` (`src/app/(time)/_servidor/usuario-atual.ts`), que exige esse modo e a guarda de escrita. A action de `/entrar-local` responde `notFound()` quando a guarda está fechada.

Decisão do usuário, registrada aqui: a leitura restrita está autorizada só para a compra do voo. Não se pede aprovação ao Lucas. O gerente confirmou que voo `CANCELADO` fica de fora.

Revelação do CPF (opção B), **risco aceito pelo usuário**. Registro: decisão do usuário (responsável pelo produto), 08/12/2026, 09:36 (UTC-3), no chat do agente Mourinho, repassada pelo Gerente de Projetos. Opção escolhida pelo usuário no cartão de pergunta (texto da opção): "Basta estar logado, com registro no log". Paráfrase repassada pelo agente Mourinho: "Basta estar logado para revelar o CPF completo, com registro no log". Na tela, o CPF fica mascarado (`***.***.***-**`). Cada revelação será registrada (a implementar no PR-16): a linha em `eventos.acesso_dado_pessoal` desfaz com o `ROLLBACK` da chamada; o rastro durável é `eventos.tentativa_leitura_sdc`, commitada antes da chamada com `modo = REVELACAO`, mais o pgaudit quando o DevOps ligar a extensão (ver seção Teto, taxa e rastro). Não há 2FA. O CPF não vai para logs de aplicação (requisito do PR-16: redator e teste do CPF sentinela).

Ciência ao GH (opção A). Registro: decisão do usuário (responsável pelo produto), 08/12/2026, 09:39 (UTC-3), no chat do agente Mourinho, repassada pelo Gerente de Projetos. Opção escolhida pelo usuário no cartão de pergunta (texto da opção): "Sim, sou eu ou ele já concorda". Paráfrase repassada pelo agente Mourinho: "Sim, eu sou o responsável pelo GH ou ele já sabe e concorda. Registrem como decisão minha". Esse escopo cobre o `GRANT` nas 4 colunas, a policy `FOR SELECT` nos schemas do GH e o efeito de `BEGIN ATOMIC` fazer um `DROP COLUMN` do GH falhar.

Pendentes do usuário, cada um **PENDENTE** (decisão do usuário ainda não tomada): catálogo core, confirmar que a pessoa de produção é `core.pessoa` (as duas consultas já escritas); aviso ao staff; contrato com a agência; colunas da exportação; quem exporta. O PR-16 não sai antes do catálogo core, da autoria da decisão, do aviso ao staff e do contrato com a agência. As colunas da exportação e quem exporta travam só a ADR 0008. Nada disso foi decidido aqui. O prazo de 5 anos está decidido na seção Retenção. A conferência jurídica desse prazo e do termo inicial é recomendação futura e não bloqueia o PR-16 nem nenhum outro: o CDC conta o prazo a partir da ciência do dano; se o jurídico pedir margem, o próximo degrau é 10 anos (Código Civil, art. 205), e não 3. O art. 205 não é adotado hoje. As pendências que continuam abertas são o plano de incidente em `docs/INCIDENTES.md` (backlog da Segurança) e a nomeação do encarregado, que é o advogado da empresa, a nomear. Até essa nomeação, o encerramento de um hold legal fica pendente, e isso não bloqueia nenhum PR. Os direitos do art. 18 não são pendência: o titular os exerce pelo contato do controlador (GH) ou pelo nosso contato, fora do sistema. O produto não ganha funcionalidade para isso.

A migration da PR-16 é isolada. O número dela é o próximo número livre na fila serial na hora do PR. A 0027 continua a PR #59 (TREINADOR, `meta_turma`, `publico_origem`). A 0028 (`vagas_treinador`) e a 0029 (`funcoes_habilitadas`) já saíram no PR #63. PR-6 e PR-15 também não têm número fixo. A migration da PR-16 espera a 0027 e o que já estiver na fila.

## Decisão

Função `eventos.ler_dados_de_passageiro` no schema `eventos`. Na hipótese principal ela lê `core.pessoa.nome_completo`, `core.pessoa.data_nascimento` e `sensivel.pessoa_dado_sensivel.cpf`, além de telefone, `ativo` e `deleted_at` em `core.pessoa`. `public.pessoa` só entra se o catálogo mostrar essa tabela e não `core.pessoa`. Não se cria tabela nem coluna em `core` nem em `sensivel`. Na opção (B) a migration grava, nesses schemas, o `GRANT SELECT` das colunas lidas e a policy `FOR SELECT TO eventos_dono_leitura_sdc`: a policy é objeto em `core` e em `sensivel`. O texto da migration da PR-16 e o teste de contrato usam o schema confirmado. Sem o catálogo, a migration não é aplicada.

Os cinco campos saem **todos** da função, num único log por chamada: `nome_completo`, `telefone`, `cidade` (e `uf`), `cpf`, `data_nascimento`, mais `pessoa_id`. A consulta antiga da SDC não seleciona mais telefone nem cidade por fora.

Nome: o resto do app exibe `coalesce(nome_social, nome_completo)` (`nomeDaPessoa` em `src/modules/logistica/repository/comum.ts`). Para a compra do bilhete vale o nome civil, `nome_completo`. A função devolve só o civil. Não devolve `nome_social`. Minimização: o bilhete não usa o nome de exibição, e um segundo nome no mesmo retorno alarga o dado que a chamada sensível carrega. A lista, enquanto ainda lê a pessoa pelo papel do time, pode continuar com o coalesce de hoje. Quando esse `SELECT` direto acabar, a lista mostra o `nome_completo` que a função já devolveu. Um nome só.

CPF e nascimento podem ser nulos nos dois relatos (`cpf` text nulo, `data_nascimento` date nulo). A função devolve `NULL`. Não mascara nulo, não troca por texto vazio e não inventa número. A UI mostra «não informado». A pessoa que passou no filtro entra em `qtd_devolvida` mesmo com CPF ou nascimento nulos. `qtd_devolvida` conta linhas devolvidas, não campos preenchidos. No modo `LISTA`, o número inteiro não sai da função; na tela, o CPF fica mascarado (`***.***.***-**`) quando não é nulo. O CPF não vai para logs de aplicação (requisito do PR-16: redator e teste do CPF sentinela).

Dois modos. `REVELACAO` é **risco aceito pelo usuário**. Registro: decisão do usuário (responsável pelo produto), 08/12/2026, 09:36 (UTC-3), no chat do agente Mourinho, repassada pelo Gerente de Projetos. Opção escolhida pelo usuário no cartão de pergunta (texto da opção): "Basta estar logado, com registro no log". Paráfrase repassada pelo agente Mourinho: "Basta estar logado para revelar o CPF completo, com registro no log". Não há 2FA.

- `LISTA`: até 50 pessoas da tela. Na tela, o CPF fica mascarado (`***.***.***-**`), e o número inteiro não sai da função. O log marca `modo = LISTA`. O CPF não vai para logs de aplicação (requisito do PR-16: redator e teste do CPF sentinela).
- `REVELACAO`: um `pessoa_id` só. Basta estar logado para o CPF voltar inteiro. Não há 2FA. Cada revelação será registrada (a implementar no PR-16) em `eventos.acesso_dado_pessoal` e, de forma durável, em `eventos.tentativa_leitura_sdc` (o registro leva o `pessoa_id`, não o CPF). Uma chamada, um registro (a implementar no PR-16). A tela da lista não chama este modo.

`finalidade` fechada: `COMPRA_VOO`. Outro texto é erro.

### Filtro

Dentro da função, sem confiar na RLS da tabela de pessoa (schema a confirmar):

- `pedido_sdc.tipo = 'VOO'` e `situacao` em `PEDIDO`, `EMITIDO`, `ALTERADO`. `CANCELADO` fica de fora, confirmado pelo gerente. `EMITIDO` cobre a compra e o pagamento já aprovado;
- Decisão do usuário em 07/12/2026, repassada pelo Gerente de Projetos: a agência vê o CPF e a data de nascimento do passageiro por no máximo 30 dias depois da data do voo. O prazo é fixo. Qualquer valor maior é recusado. O limite é imposto no banco ou no servidor, e não só na interface: constante ou `CHECK`, com o filtro data do voo + 30 dias na função. A função externa erra se o prazo pedido não for 30. Isso é requisito de implementação do PR-16, não deste PR. Data do voo = a mais recente entre `data_desejada` e o dia de `partida_em` dos trechos daquele pedido. Sem data nenhuma (as duas nulas, ou pedido sem trecho), a linha não volta: falha fechada, sem tratar como «sempre dentro». Voo futuro entra. Voo cuja data mais 30 dias já passou não volta. Teste: voo fora desses 30 dias não retorna; data nula não retorna; prazo maior que 30 é recusado;
- titular vivo e ativo, na hipótese principal: `core.pessoa.deleted_at IS NULL`, `core.pessoa.ativo` verdadeiro, e não existe linha em `sensivel.pessoa_dado_sensivel` com `deleted_at` preenchido. O filtro dessa linha é `NOT EXISTS`, não um `LEFT JOIN` com `deleted_at` no `ON`: esse join ainda devolveria a pessoa, com nome, telefone e nascimento. `public.pessoa` só substitui `core.pessoa` se o catálogo mostrar essa tabela e não `core`. Sem linha em `sensivel`, a pessoa volta com CPF nulo, se passar no resto. Pessoa com `deleted_at` preenchido em `core.pessoa` ou em `sensivel.pessoa_dado_sensivel` não volta. Se a tabela confirmada não tiver `ativo` ou `deleted_at`, o teste de contrato falha e a migration da PR-16 não usa um filtro de coluna que não existe. Teste, só no `eventos_local`, porta 55432: uma pessoa que passaria no filtro de voo, com `deleted_at` preenchido, não volta (nem nome, nem telefone, nem nascimento). O teste não roda no `iam-pessoas`.

Id que não passa no filtro não volta. O log guarda o que foi pedido e o que voltou.

### Teto, taxa e rastro que sobrevive a ROLLBACK

- `cardinality(p_pessoa_ids) <= 50`. Acima disso a função erra e não devolve linha. No modo `REVELACAO` o teto é 1.
- Taxa por `acesso_sdc_id`: 30 chamadas em 10 minutos, contadas em `eventos.tentativa_leitura_sdc`, já commitada. A tabela `eventos.acesso_dado_pessoal`, gravada dentro da função, rola com o `ROLLBACK` e não serve de contador. A 31ª erra.
- O `INSERT` em `eventos.acesso_dado_pessoal` **rola junto** com a transação de quem chamou. Sozinho, ele não é não-repúdio. O rastro durável é `eventos.tentativa_leitura_sdc`, mais o pgaudit.

Tabela `eventos.tentativa_leitura_sdc`, só de inclusão, gatilho igual ao de `registro_acao` (migration 0004, linhas 197–217), inclusive `TRUNCATE`. Colunas: `id`, `correlacao_id`, `acesso_sdc_id` (FK só para `eventos.acesso_sdc`, `ON DELETE RESTRICT`), `criado_em` com `clock_timestamp()`, `usuario_banco` com `DEFAULT session_user`, `finalidade`, `modo`, `origem`, `pessoa_ids uuid[]`, `pedido_ids uuid[]`, `qtd_pedida`, `resultado` (`PEDIDA` ou `RECUSADA`). Uuid de pessoa e de pedido. Nunca CPF, nome, telefone ou nascimento. Quem escreve é `app_eventos`, o papel da aplicação do portal, com `INSERT`. `app_eventos_sdc` não tem `INSERT` nem `SELECT`. `ENABLE ROW LEVEL SECURITY` e `FORCE ROW LEVEL SECURITY`. Policy `FOR INSERT TO app_eventos WITH CHECK (true)` e `FOR SELECT TO eventos_dono_leitura_sdc USING (true)`, o dono dedicado da função. A aplicação faz `COMMIT` dessa linha **antes** de chamar a função. Recusa (51 ids, taxa, finalidade, janela inválida) também fica aí e dispara alerta no log do processo. A função externa só segue se existir linha `PEDIDA` com o `correlacao_id` que a chamada traz. Sem essa linha, não devolve dado.

Um pool direto, `app_eventos_sdc` com `LOGIN`, chama a função sem passar pela aplicação: a taxa e o log de tentativa ficam de fora se a função não exigir a linha já commitada. A exigência da linha fecha esse atalho para quem não pode inserir nela. Além disso, o DevOps só dá `LOGIN` ao papel **depois** de ver, no `eventos_local` e no projeto, que `pgaudit.log = 'function'` está no papel e que uma chamada gera linha `AUDIT`. O log do Postgres é exportado com alerta para chamada da função sem `correlacao_id` correspondente na tabela de tentativa. Sem essa verificação, o papel permanece `NOLOGIN`.

pgaudit existe no Supabase ([documentação](https://supabase.com/docs/guides/database/extensions/pgaudit), outubro de 2026) e aceita a configuração por papel. `pgaudit.log_parameter` é restrito. **Não está verificado** se a extensão está ligada no `iam-pessoas`. Não se sonda produção. O log do pgaudit não entra na transação da função: um `ROLLBACK` não apaga a linha `AUDIT`.
- `dblink` (transação autônoma dentro da função) fica de fora: poria senha de conexão dentro do banco e daria ao dono da função um segundo caminho de escrita.

Testes no `eventos_local`: 51 ids falham e a tentativa commitada continua lá; depois de `ROLLBACK` da chamada, a tentativa commitada continua lá; com pgaudit ligado no cluster local, a entrada `AUDIT` da função também continua. Sem a extensão no cluster local, o teste do pgaudit fica explícito como não executado, e o da tentativa commitada não.

### Log append-only

Tabela `eventos.acesso_dado_pessoal`. Colunas: `id`, `correlacao_id`, `acesso_sdc_id`, `criado_em` com `clock_timestamp()` (não `now()`, que congela na transação), `usuario_banco` com `DEFAULT session_user`, `finalidade`, `modo`, `origem` (IP, até 200 caracteres, só o que a aplicação já validou como proxy confiável; sem proxy, nulo; a função não lê `inet_client_addr`), `pessoa_ids`, `pedido_ids`, `qtd_pedida`, `qtd_devolvida`. Sem CPF, sem nascimento, sem telefone, sem nome. Cada revelação gravará uma linha aqui (a implementar no PR-16), com o `pessoa_id`, e o CPF em si não entra nesta tabela nem em log de aplicação (requisito do PR-16: redator e teste do CPF sentinela).

O gatilho copia o de `registro_acao` na migration **0004**, linhas 197–217 (a revisão citou a 0005; o `CREATE TRIGGER` de `UPDATE`/`DELETE` e o de `TRUNCATE` estão na 0004). `REVOKE ALL` na tabela e na função do gatilho. `INSERT` só pela função de leitura: nenhum papel de aplicação recebe `INSERT`. `SELECT` na tabela, ninguém da aplicação. A líder lê por uma segunda função, `eventos.ler_log_de_acesso_sdc`, que confere perfil `EVENTOS_LIDER` no mesmo desenho de `definir_perfis_do_eventos` e não devolve dado de passageiro (a tabela já não tem). `ENABLE ROW LEVEL SECURITY` e `FORCE ROW LEVEL SECURITY`. Policy `FOR INSERT TO eventos_dono_leitura_sdc WITH CHECK (true)` em `eventos.acesso_dado_pessoal`. O `INSERT` da função corre como esse dono; com `FORCE ROW LEVEL SECURITY`, sem essa policy o `INSERT` não grava. FK de `acesso_sdc_id` com `ON DELETE RESTRICT`, só para `eventos.acesso_sdc`.

`pessoa_id` no log é uuid solto. Não há FK para a tabela de pessoa nem para `sensivel.pessoa_dado_sensivel`. No GH-System (`406356e8`), `pessoa_dado_sensivel.pessoa_id` está `ON DELETE CASCADE`: um hard delete da pessoa apaga a linha do CPF. O log do Eventos guarda o `pessoa_id` e não o CPF, e continua válido depois desse delete: registra que a leitura ocorreu, sem reconstruir o documento. Uma FK com `ON DELETE CASCADE` apagaria o rastro junto com a pessoa. Uma FK com `ON DELETE RESTRICT` impediria o GH de apagar a pessoa. As duas são inaceitáveis. O contrato no banco confirmado deve ver essa regra de delete; se no `iam-pessoas` ela for outra, o teste de contrato falha e o desenho do log (sem FK) permanece, porque o log não pode ser apagado nem pode travar o delete do outro dono.

Teste: `UPDATE`, `DELETE` e `TRUNCATE` falham mesmo com `SET ROLE` no dono da tabela.

### Retenção

O usuário delegou a decisão ao time com a Segurança. O prazo é de **5 anos** contados de `criado_em` no fuso `America/Sao_Paulo`, em `eventos.tentativa_leitura_sdc` e em `eventos.acesso_dado_pessoal`. O CDC conta o prazo a partir da ciência do dano. Se o jurídico pedir margem, o próximo degrau é 10 anos (Código Civil, art. 205), e não 3. O art. 205 não é adotado hoje. A conferência jurídica dos 5 anos e desse termo inicial é recomendação futura: não bloqueia o PR-16 nem nenhum outro. Essa recomendação não cobre o plano de incidente nem a nomeação do encarregado, que são pendências próprias.

Base legal desta escolha. O Código Civil, art. 205, não é adotado.

- LGPD, art. 6º, 15 e 16, I, com base no art. 7º, VI.
- Código de Defesa do Consumidor, art. 27.
- Código Civil, art. 206, § 3º, V.
- Piso do Marco Civil da Internet, art. 15.
- Alinhamento prudencial à Resolução CD/ANPD nº 15/2024, art. 6º e 10. O art. 10 trata do prazo de guarda do registro de incidente, e não de uma obrigação de guardar log de acesso. O uso aqui é analogia. A conferência com o jurídico é recomendação futura e não bloqueia o PR-16.

No fim do prazo o dado sai por partição `RANGE` mensal, no mês civil de `criado_em` em `America/Sao_Paulo`. Não há partição `DEFAULT`. Um job, com papel dedicado, grava antes um recibo agregado sem dado pessoal (período, contagem, hash, timestamp e id do job) numa tabela append-only. Só depois faz `DETACH` e `DROP` da partição do mês. Não há expurgo por `DELETE` nem por `TRUNCATE` na tabela pai. O gatilho de só inclusão continua valendo para a pai.

Hold legal suspende o expurgo daquele mês. Ativam o encarregado ou a líder. Encerra só o encarregado. As duas ações são auditadas. O encarregado é o advogado da empresa, a nomear. Até a nomeação, o encerramento de um hold fica pendente. Isso não bloqueia nenhum PR.

`pessoa_id` não é pseudonimizado antes dos 5 anos.

`registro_acao` fica fora deste prazo. Só as linhas de exportação serão avaliadas num ADR futuro.

A validação jurídica dos 5 anos e do termo inicial não reabre o prazo e não é condição de merge: o CDC conta da ciência do dano; se o jurídico pedir margem, o próximo degrau é 10 anos (Código Civil, art. 205), que não é adotado hoje. É recomendação futura e não bloqueia o PR-16. As pendências que continuam abertas são o plano de incidente em `docs/INCIDENTES.md` (backlog da Segurança; este PR não cria o arquivo) e a nomeação do encarregado, o advogado da empresa, a nomear. Os direitos do art. 18 se exercem pelo contato do controlador (GH) ou pelo nosso contato, fora do sistema. O produto não ganha funcionalidade para isso.

### Dono da função

No relato do GH-System (`406356e8`), a RLS da pessoa e de `pessoa_dado_sensivel` está ligada, sem policy e sem `FORCE`, e não há `GRANT`. Com isso, uma função `SECURITY DEFINER` só vê linha se o dono dela for uma destas três coisas: dono da tabela, superusuário, ou papel com `BYPASSRLS`. Dono de tabela passa pela RLS quando `FORCE` está desligado. Superusuário e `BYPASSRLS` passam mesmo com `FORCE`. Sem `GRANT`, qualquer outro papel toma permissão negada; com `GRANT` e sem policy, a RLS devolve zero linhas. Não dá para contar com `SELECT` implícito.

A opção (A) é a função pertencer ao papel que roda a migration da PR-16 (`MIGRATION_DATABASE_URL`). A opção (B) é o papel `eventos_dono_leitura_sdc`: `NOLOGIN NOINHERIT NOBYPASSRLS NOCREATEDB NOCREATEROLE`, sem ser superusuário. Ele é o dono das duas funções. O `GRANT SELECT` cobre **cada coluna que a função lê**, não só as quatro de dado:

- `core.pessoa`: `id`, `nome_completo`, `telefone`, `data_nascimento`, `ativo`, `deleted_at`;
- `sensivel.pessoa_dado_sensivel`: `pessoa_id`, `cpf`, `deleted_at`;
- `eventos.pessoa_evento`: `pessoa_id`, `cidade`, `uf`;
- `eventos.pedido_sdc`: `id`, `pessoa_id`, `tipo`, `situacao`;
- `eventos.trecho_voo`: `pedido_id`, `data_desejada`, `partida_em`.

Fora dessa lista não há `GRANT` (`nome_social`, `email`, `foto`, `rg`, `endereco`). A policy é `FOR SELECT TO eventos_dono_leitura_sdc` em `core.pessoa` e em `sensivel.pessoa_dado_sensivel`, `USING (true)`. As tabelas de `eventos` já são deste repo: o mesmo papel recebe o `GRANT` das colunas acima e policy `FOR SELECT TO eventos_dono_leitura_sdc USING (true)` em `eventos.pessoa_evento`, `eventos.pedido_sdc` e `eventos.trecho_voo`. (B) grava `GRANT` e policy no schema do GH. A ciência ao GH está registrada: decisão do usuário (responsável pelo produto), 08/12/2026, 09:39 (UTC-3), no chat do agente Mourinho, repassada pelo Gerente de Projetos. Opção escolhida pelo usuário no cartão de pergunta (texto da opção): "Sim, sou eu ou ele já concorda". Paráfrase repassada pelo agente Mourinho: "Sim, eu sou o responsável pelo GH ou ele já sabe e concorda. Registrem como decisão minha". Esse escopo cobre o `GRANT` nas 4 colunas, a policy `FOR SELECT` nos schemas do GH e o efeito de um `DROP COLUMN` numa coluna citada pela função `BEGIN ATOMIC` falhar enquanto a função existir. O nome do schema continua a hipótese `core`, a confirmar no catálogo.

A migration da PR-16 aborta se o **dono da função** tiver `rolsuper` ou `rolbypassrls`. Esse aborto torna (A) inviável justamente quando o papel da migration é o `postgres` do Supabase, que costuma ter `BYPASSRLS`. Não está verificado neste projeto. A decisão fica **condicionada** à resposta das consultas abaixo. Não se escolhe (A) no escuro.

| Cenário do papel que roda a migration da PR-16 | (A) função desse papel | (B) dono dedicado |
|---|---|---|
| `postgres` com `BYPASSRLS` (o caso comum no Supabase) | Lê por `BYPASSRLS`. O aborto impede a migration da PR-16. Sem o aborto, viola a exigência. Inviável | Viável se esse papel for dono das tabelas do GH ou tiver `GRANT OPTION` nelas: cria o dono dedicado, o `GRANT` de cada coluna usada e a policy, e transfere o owner da função. O dono dedicado não herda `BYPASSRLS` |
| Sem `BYPASSRLS`, não é dono das tabelas do GH e não tem `GRANT OPTION` | Não lê. Inviável | **Bloqueio.** Não é fallback para (A) nem para outro papel. A migration da PR-16 não é aplicada até existir um papel que seja dono ou tenha `GRANT OPTION` |
| É o dono das tabelas do GH, sem ser superusuário e sem `BYPASSRLS` | Lê pelo privilégio implícito de dono, porque `FORCE` está desligado. Não é o caminho | Viável: o mesmo papel emite o `GRANT` e a policy e entrega a função ao dono dedicado |

Recomendação, condicionada: **(B)**, só quando o papel da migration for dono das tabelas do GH ou tiver `GRANT OPTION` (primeira ou terceira linha). (A) não é o caminho. A segunda linha é bloqueio: a migration da PR-16 não se aplica e não há fallback. Nada disso ocorre antes do catálogo confirmar `core`.

Teste de privilégio, sem ler dado: para o dono dedicado, `has_column_privilege` é verdadeiro em cada coluna da lista e falso em `core.pessoa.email`, `core.pessoa.nome_social`, `core.pessoa.foto` e `sensivel.pessoa_dado_sensivel.rg`.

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

Papel que **chama** a função, distinto do dono: `app_eventos_sdc`, `NOLOGIN NOINHERIT NOBYPASSRLS NOCREATEDB NOCREATEROLE`, sem membership (não entra em outro papel e ninguém entra nele), `CONNECTION LIMIT 5`, `statement_timeout` de 5 s. `GRANT EXECUTE` da função externa só nele. `REVOKE ALL` de `PUBLIC`, `anon`, `authenticated`, `service_role`, `app_eventos`, `app_eventos_leitura`, `app_eventos_sdc` e `app_eventos_worker` na função interna. Na função externa, o mesmo `REVOKE`, e o `GRANT EXECUTE` fica só em `app_eventos_sdc`. O mesmo `REVOKE` vale nas tabelas novas, fora o `INSERT` e o `SELECT` que este ADR entrega a papéis nomeados. Sem `SELECT` na pessoa, em `sensivel`, em `pedido_sdc` ou em `pessoa_evento`.

O portal inteiro continua em `app_eventos` / `app_eventos_leitura`. Sem o pool deste papel, a função não é chamável.

PostgREST: a migration 0002 revoga `anon` e `authenticated` no schema `eventos`. Isso não prova a lista de schemas expostos no projeto. **Não verificado** no painel do `iam-pessoas`. Até o DevOps confirmar que `eventos` não está exposto, o desenho trata a exposição como possível e apoia no `REVOKE` acima, repetido para cada objeto novo, inclusive `service_role` (no Supabase esse papel costuma passar pela RLS).

Depois que a função for o único caminho da SDC para os cinco campos, Dados estreita o `GRANT` de `app_eventos_leitura` em `pessoa_evento`: hoje é a tabela inteira (0005). Passa a ser por coluna, só as que o código do time realmente lê. A SDC não usa esse papel para nome, telefone, cidade, CPF ou nascimento. Cidade pode continuar no papel do time, porque a ficha e o Meu cadastro leem `pessoa_evento.cidade`. O que acaba é o `SELECT` implícito de coluna nova.

### Cabeçalho obrigatório da migration da PR-16

São duas funções, `eventos.ler_dados_de_passageiro` e `eventos.ler_passageiro_colunas`, e duas tabelas, `eventos.tentativa_leitura_sdc` e `eventos.acesso_dado_pessoal`, mais o papel chamador, os gatilhos e os grants. A tabela de hold e a de recibo entram na mesma migration, na lista de baixo. O arquivo leva o próximo número livre na fila serial na hora do PR, com `.down.sql`. O cabeçalho diz:

- é a PR-16; o número é o próximo número livre na fila serial na hora do PR (a 0027 é a PR #59; a 0028 `vagas_treinador` e a 0029 `funcoes_habilitadas` já saíram no PR #63);
- na hipótese principal lê `core` e `sensivel` e, na opção (B), grava neles `GRANT SELECT` das colunas usadas e policy `FOR SELECT TO eventos_dono_leitura_sdc`; não cria tabela nem coluna;
- um `DROP COLUMN` no GH, em coluna citada pela função `BEGIN ATOMIC`, falha enquanto a função existir; a ciência ao GH sobre esse efeito, o `GRANT` nas 4 colunas e a policy `FOR SELECT` está registrada (decisão do usuário (responsável pelo produto), 08/12/2026, 09:39 (UTC-3), no chat do agente Mourinho, repassada pelo Gerente de Projetos);
- teste só no `eventos_local`, `127.0.0.1:55432`;
- não aplicar no `iam-pessoas` sem confirmação explícita.

Obrigatório na mesma migration da PR-16, para as duas tabelas de log (`tentativa_leitura_sdc` e `acesso_dado_pessoal`):

- partição mensal `RANGE`, sem partição `DEFAULT`;
- índices `(acesso_sdc_id, criado_em)` e `(correlacao_id)`;
- papel do job de expurgo `NOLOGIN NOINHERIT NOBYPASSRLS`;
- tabela de hold e tabela de recibo (append-only, sem dado pessoal);
- os testes desse expurgo só no `eventos_local`, porta 55432;
- alertas do job a cargo do DevOps (falha antes do recibo, mês em hold, `DETACH` ou `DROP` que não conclui).

A validação jurídica dos 5 anos não entra nesta lista e não é condição para o merge do PR-16.

Há duas funções. A interna, `eventos.ler_passageiro_colunas`, é `LANGUAGE sql` com `BEGIN ATOMIC`. `plpgsql` não registra dependência de coluna; `BEGIN ATOMIC` registra, e por isso um `DROP COLUMN` no GH falha até a função ser removida. A externa, `eventos.ler_dados_de_passageiro`, é dona da cardinalidade, da finalidade, da taxa e do prazo fixo de 30 dias. As duas pertencem a `eventos_dono_leitura_sdc` (`NOLOGIN`, sem `BYPASSRLS`). `REVOKE ALL` na interna, de `PUBLIC`, `anon`, `authenticated`, `service_role`, `app_eventos`, `app_eventos_leitura`, `app_eventos_sdc` e `app_eventos_worker`. `GRANT EXECUTE` da externa só para `app_eventos_sdc`. Teste: `has_function_privilege('app_eventos_sdc', 'eventos.ler_passageiro_colunas(uuid[], text, integer, date)', 'EXECUTE')` é falso, e a chamada direta falha.

O filtro de voo, a janela, `ativo` e `deleted_at` estão no corpo da interna, abaixo.

```sql
CREATE FUNCTION eventos.ler_passageiro_colunas(
  p_pessoa_ids uuid[], p_modo text, p_janela_dias integer, p_hoje date
) RETURNS TABLE (
  pessoa_id uuid, nome_completo text, telefone text, cidade text, uf text,
  cpf text, data_nascimento date
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
BEGIN ATOMIC
  SELECT p.id, p.nome_completo, p.telefone, pe.cidade, pe.uf,
         CASE
           WHEN s.cpf IS NULL THEN NULL
           WHEN p_modo = 'REVELACAO' THEN s.cpf
           ELSE '***.***.***-**'
         END,
         p.data_nascimento
    FROM core.pessoa p
    LEFT JOIN sensivel.pessoa_dado_sensivel s
      ON s.pessoa_id = p.id
    LEFT JOIN eventos.pessoa_evento pe ON pe.pessoa_id = p.id
   WHERE p.id = ANY (p_pessoa_ids)
     AND p.deleted_at IS NULL
     AND p.ativo
     AND p_janela_dias = 30
     AND NOT EXISTS (
       SELECT 1
         FROM sensivel.pessoa_dado_sensivel sx
        WHERE sx.pessoa_id = p.id
          AND sx.deleted_at IS NOT NULL
     )
     AND (
       SELECT max(COALESCE((t.partida_em AT TIME ZONE 'America/Sao_Paulo')::date, t.data_desejada))
         FROM eventos.trecho_voo t
         JOIN eventos.pedido_sdc v ON v.id = t.pedido_id
        WHERE v.pessoa_id = p.id
          AND v.tipo = 'VOO'
          AND v.situacao IN ('PEDIDO', 'EMITIDO', 'ALTERADO')
     ) IS NOT NULL
     AND (
       SELECT max(COALESCE((t.partida_em AT TIME ZONE 'America/Sao_Paulo')::date, t.data_desejada))
         FROM eventos.trecho_voo t
         JOIN eventos.pedido_sdc v ON v.id = t.pedido_id
        WHERE v.pessoa_id = p.id
          AND v.tipo = 'VOO'
          AND v.situacao IN ('PEDIDO', 'EMITIDO', 'ALTERADO')
     ) + 30 >= p_hoje;
END;
REVOKE ALL ON FUNCTION eventos.ler_passageiro_colunas(uuid[], text, integer, date) FROM PUBLIC;
REVOKE ALL ON FUNCTION eventos.ler_passageiro_colunas(uuid[], text, integer, date) FROM anon, authenticated, service_role;
REVOKE ALL ON FUNCTION eventos.ler_passageiro_colunas(uuid[], text, integer, date) FROM app_eventos, app_eventos_leitura, app_eventos_sdc, app_eventos_worker;
```

`CANCELADO` não entra na lista de `situacao`. Data de voo nula deixa o `max(...)` nulo e a linha de fora. `p_hoje` é o dia em São Paulo, calculado pela função externa. O filtro é a data do voo + 30 dias. `p_janela_dias` só segue se for 30; a função externa recusa com erro qualquer prazo maior, e a interna não devolve linha se o parâmetro não for 30. `LISTA` não devolve o CPF inteiro; na tela, o CPF fica mascarado (`***.***.***-**`). `REVELACAO` devolve o CPF inteiro para o ator SDC ativo (lista `eventos.acesso_sdc`), sem 2FA (**risco aceito pelo usuário**: decisão do usuário (responsável pelo produto), 08/12/2026, 09:36 (UTC-3), no chat do agente Mourinho, repassada pelo Gerente de Projetos). Cada revelação será registrada (a implementar no PR-16): a linha em `eventos.acesso_dado_pessoal` desfaz com o `ROLLBACK` da chamada; o rastro durável é `eventos.tentativa_leitura_sdc`, commitada antes da chamada com `modo = REVELACAO`, mais o pgaudit quando o DevOps ligar a extensão (ver seção Teto, taxa e rastro). Não há 2FA. O CPF não vai para logs de aplicação (requisito do PR-16: redator e teste do CPF sentinela). O esboço SQL acima, no modo `LISTA`, devolve a constante `***.***.***-**`: o número inteiro não sai da função nesse modo. O CPF não vai para logs de aplicação (requisito do PR-16: redator e teste do CPF sentinela). Só quando o CPF não é nulo a máscara se aplica. Pessoa com `deleted_at` preenchido não volta: o `NOT EXISTS` tira a linha inteira, não só o CPF. Teste desse caso só no `eventos_local`, porta 55432.

No deploy, a migration da PR-16 confere o catálogo sem ler dado pessoal: `information_schema.columns` e `pg_policy` para a presença das colunas e da policy, e `has_column_privilege` para cada coluna usada e para as que ficam de fora. Se a conferência falha, a migration falha. Não há `SELECT` em `cpf`, nome ou telefone.

### Down

- remove as funções e o `EXECUTE`;
- não apaga `eventos.acesso_dado_pessoal` nem `eventos.tentativa_leitura_sdc`, nem as linhas. `tentativa_leitura_sdc` é preservada. O log das leituras que já ocorreram fica;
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
- (−) Revelar o CPF por passageiro é **risco aceito pelo usuário**. Registro: decisão do usuário (responsável pelo produto), 08/12/2026, 09:36 (UTC-3), no chat do agente Mourinho, repassada pelo Gerente de Projetos. Opção escolhida pelo usuário no cartão de pergunta (texto da opção): "Basta estar logado, com registro no log". Paráfrase repassada pelo agente Mourinho: "Basta estar logado para revelar o CPF completo, com registro no log". Na tela, o CPF fica mascarado (`***.***.***-**`). Cada revelação será registrada (a implementar no PR-16): a linha em `eventos.acesso_dado_pessoal` desfaz com o `ROLLBACK` da chamada; o rastro durável é `eventos.tentativa_leitura_sdc`, commitada antes da chamada com `modo = REVELACAO`, mais o pgaudit quando o DevOps ligar a extensão (ver seção Teto, taxa e rastro). Não há 2FA. O CPF não vai para logs de aplicação (requisito do PR-16: redator e teste do CPF sentinela).
- (−) A hipótese `core` ainda espera o catálogo. Enquanto isso a migration da PR-16 não qualifica tabela no arquivo que vai ao banco.
- (−) Hard delete da pessoa no GH apaga o CPF (`ON DELETE CASCADE` no relato `406356e8`). O log permanece, sem o documento.

## Banco compartilhado

- Dependência de coluna: `plpgsql` não registra dependência. `BEGIN ATOMIC` registra. Um `DROP COLUMN` no GH, numa coluna citada, falha enquanto `eventos.ler_passageiro_colunas` existir. A ciência ao GH sobre esse efeito, junto do `GRANT` nas 4 colunas e da policy `FOR SELECT`, está registrada: decisão do usuário (responsável pelo produto), 08/12/2026, 09:39 (UTC-3), no chat do agente Mourinho, repassada pelo Gerente de Projetos. Opção escolhida pelo usuário no cartão de pergunta (texto da opção): "Sim, sou eu ou ele já concorda". Paráfrase repassada pelo agente Mourinho: "Sim, eu sou o responsável pelo GH ou ele já sabe e concorda. Registrem como decisão minha". O teste de contrato falha se a fixture divergir do schema confirmado.
- Fonte do schema de produção: o ADR 0001 diz que `core` foi aplicado a partir de `feat/banco-iam-pessoas`, branch local, sem push. O commit `b5026dd` não está no remoto. O `main` em `406356e8` ainda modela `public.pessoa`. Um `db:migrate` desse `main` no `iam-pessoas` criaria `public.pessoa` ao lado de `core.pessoa`. Mitigação ao GH, fora deste PR: publicar essa branch e a `gh_0004`, fixar `schemaFilter` nos schemas dela (sem `eventos`) e não usar `push`. No drizzle-kit 0.31.10, filtro omitido olha `public`; um upgrade pode ver `eventos` e propor `DROP`. A migration da PR-16 não entra na `main` antes do catálogo confirmar `core`. A ciência ao GH sobre o `GRANT` nas 4 colunas, a policy `FOR SELECT` e o `DROP COLUMN` com `BEGIN ATOMIC` está registrada acima.
- Dono: a recomendação condicionada é (B). (A) não é o caminho. A tabela de log tem `FORCE ROW LEVEL SECURITY`. O filtro de voo, janela e `deleted_at` está no SQL da função, não numa policy da tabela de pessoa.
- Privilégio: sem `GRANT` e com RLS sem policy, o dono dedicado não lê. (B) cria o `GRANT` de cada coluna usada e a policy `FOR SELECT`. Se o papel da migration não for dono nem tiver `GRANT OPTION`, a migration da PR-16 fica bloqueada. Não há fallback. A SDC vê erro, não CPF.
- Como detectar: teste de contrato no `eventos_local` contra o schema confirmado. Não se sonda o `iam-pessoas` daqui. As duas consultas de catálogo da seção do dono são do usuário ou do DevOps.

## Performance / latência

A lista faz uma chamada com no máximo 50 ids, não uma por passageiro. O log interno da função vai na mesma execução. O log durável de tentativa é um `COMMIT` anterior, uma ida a mais (~115 ms) de propósito: se fosse na mesma transação, o `ROLLBACK` apagaria o rastro. A revelação, **risco aceito pelo usuário** (decisão do usuário (responsável pelo produto), 08/12/2026, 09:36 (UTC-3), no chat do agente Mourinho, repassada pelo Gerente de Projetos), é outra chamada, de um id, não um laço. Cada revelação será registrada (a implementar no PR-16): a linha em `eventos.acesso_dado_pessoal` desfaz com o `ROLLBACK` da chamada; o rastro durável é `eventos.tentativa_leitura_sdc`, commitada antes da chamada com `modo = REVELACAO`, mais o pgaudit quando o DevOps ligar a extensão (ver seção Teto, taxa e rastro). Não há 2FA. O CPF não vai para logs de aplicação (requisito do PR-16: redator e teste do CPF sentinela). Telefone e cidade não geram consulta extra fora da função.

## Ordem por especialista

1. **Usuário** — catálogo core **PENDENTE** (decisão do usuário ainda não tomada): confirmar o schema no `iam-pessoas` e responder as duas consultas de catálogo (ou pedir isso ao DevOps); aviso ao staff **PENDENTE** (decisão do usuário ainda não tomada); contrato com a agência **PENDENTE** (decisão do usuário ainda não tomada); colunas da exportação **PENDENTE** (decisão do usuário ainda não tomada); quem exporta **PENDENTE** (decisão do usuário ainda não tomada). A revelação do CPF é **risco aceito pelo usuário** (decisão do usuário (responsável pelo produto), 08/12/2026, 09:36 (UTC-3), no chat do agente Mourinho, repassada pelo Gerente de Projetos). Opção escolhida pelo usuário no cartão de pergunta (texto da opção): "Basta estar logado, com registro no log". Paráfrase repassada pelo agente Mourinho: "Basta estar logado para revelar o CPF completo, com registro no log". Cada revelação será registrada (a implementar no PR-16): a linha em `eventos.acesso_dado_pessoal` desfaz com o `ROLLBACK` da chamada; o rastro durável é `eventos.tentativa_leitura_sdc`, commitada antes da chamada com `modo = REVELACAO`, mais o pgaudit quando o DevOps ligar a extensão (ver seção Teto, taxa e rastro). Não há 2FA. O CPF não vai para logs de aplicação (requisito do PR-16: redator e teste do CPF sentinela). A ciência ao GH está registrada (decisão do usuário (responsável pelo produto), 08/12/2026, 09:39 (UTC-3), no chat do agente Mourinho, repassada pelo Gerente de Projetos): `GRANT` nas 4 colunas, policy `FOR SELECT` nos schemas do GH e o efeito de `BEGIN ATOMIC` fazer um `DROP COLUMN` do GH falhar. A conferência jurídica dos 5 anos fica como recomendação futura e não bloqueia o PR-16 (o CDC conta da ciência do dano; se o jurídico pedir margem, o próximo degrau é 10 anos, Código Civil, art. 205, que não é adotado hoje); a nomeação do encarregado, advogado da empresa, a nomear, também não bloqueia PR. O prazo de 30 dias depois da data do voo já está decidido.
2. **Segurança** — rever este texto. A PR-16 segue bloqueada até esse aceite e até o schema confirmado.
3. **Dados** — não escrever a migration da PR-16 antes do schema confirmado. Seguem levantando a origem de `core.pessoa` na fixture. Com o schema em mãos, a migration e o `.down.sql` levam o próximo número livre na fila serial na hora do PR, depois da 0027 (PR #59), com dono dedicado (B) se a consulta mostrar que o papel da migration pode dar `GRANT` e policy. Testar no `eventos_local`. Não aplicar no `iam-pessoas`. Handoff seguinte: `GRANT` por coluna de `app_eventos_leitura` em `pessoa_evento`.
4. **Dev** — modos `LISTA` e `REVELACAO` (revelação aceita: ator SDC ativo, sem 2FA. Cada revelação será registrada (a implementar no PR-16): a linha em `eventos.acesso_dado_pessoal` desfaz com o `ROLLBACK` da chamada; o rastro durável é `eventos.tentativa_leitura_sdc`, commitada antes da chamada com `modo = REVELACAO`, mais o pgaudit quando o DevOps ligar a extensão (ver seção Teto, taxa e rastro). Não há 2FA. O CPF não vai para logs de aplicação (requisito do PR-16: redator e teste do CPF sentinela).); log de tentativa commitado antes; redator; teste do “Entrar como”; teste do CPF sentinela `90000000191`. Atualizar a lista fechada de campos de propósito.
5. **DevOps** — conferir `pgaudit.log = 'function'` e o alerta do log do Postgres **antes** de dar `LOGIN` a `app_eventos_sdc`. Sem essa conferência o papel fica `NOLOGIN`. Pool só dessa chamada, `statement_timeout`, `CONNECTION LIMIT`, confirmação de que o schema `eventos` não está exposto no PostgREST, e os alertas do job de expurgo (falha antes do recibo, mês em hold, `DETACH` ou `DROP` que não conclui).
6. **Gate** — merge só com confirmação explícita, porque a `main` migra o `iam-pessoas` sozinha.
