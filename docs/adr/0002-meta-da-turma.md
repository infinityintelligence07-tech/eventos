# ADR 0002 — Meta da turma, público editável e preenchimento dos eventos existentes

- **Status:** proposto
- **Substitui em parte:** o comentário de `eventoDaTurma` (“o maior entre a meta e os inscritos”) e o `coalesce` da sincronização. O público continua editável.

## Contexto

O IAM Control manda `meta` e `inscritos_ativos` em cada turma. `eventoDaTurma` (`src/modules/eventos/domain/turma.ts`) grava uma sugestão só:

```ts
const publico = Math.max(turma.meta ?? 0, turma.inscritos_ativos);
// expectativaPublico = publico > 0 ? publico : null
```

O teste “público usa os inscritos quando passam da meta” trava esse comportamento (meta 300 e 340 inscritos viram 340).

Na sincronização (`sincronizacao-repository.ts`), evento novo recebe esse número. Evento que já existe só preenche `expectativa_publico` quando está nulo (`coalesce`). Edição do time (`salvarDadosDoEvento`) grava o número, renova `atualizado_em` e deixa `DADOS_DO_EVENTO_ALTERADOS` no `registro_acao`, com o valor anterior e o novo. A fórmula de vagas lê `expectativa_publico` (`VARIAVEIS_DO_EVENTO`). Não existe coluna da meta.

Decisão de produto já confirmada: o público segue editável; o padrão passa a ser a meta, para todos os eventos, com preenchimento dos que já existem. Meta vazia ou zero usa os inscritos e mostra aviso.

## Decisão

Três informações, cada uma no seu lugar.

| Campo | O que é | Quem escreve |
|---|---|---|
| `eventos.evento.meta_turma` (integer, nulo) | Meta que o IAM Control mandou | Só a sincronização, em toda rodada, inclusive quando zera |
| `eventos.evento.expectativa_publico` | Público que a fórmula e a tela usam | A sincronização, enquanto ninguém editou; o time, quando edita |
| `eventos.evento.publico_origem` (`META`, `INSCRITOS` ou `MANUAL`) | De onde veio o público | A sincronização ou a tela |

`eventoDaTurma` deixa de fazer `Math.max`. Passa a devolver a meta e os inscritos separados. Uma função pura escolhe o público:

- meta maior que zero → valor = meta, origem `META`, sem aviso;
- meta nula ou zero e inscritos maiores que zero → valor = inscritos, origem `INSCRITOS`, com aviso;
- os dois vazios ou zero → público nulo, origem `INSCRITOS`, com aviso. A fórmula continua em pendência (`FALTA_PUBLICO`), sem virar 0.

Sincronização, no mesmo `UPDATE` de hoje:

- grava `meta_turma` sempre;
- com origem `MANUAL`, não mexe em `expectativa_publico`;
- sem origem ou com `META`/`INSCRITOS`, aplica a função acima.

`atualizado_em` só muda quando o público (ou outro campo que a tela edita) muda. Atualizar só a meta não derruba quem está com a tela aberta. O mesmo critério já vale para `alunos_confirmados`.

Edição na tela grava o número e `publico_origem = 'MANUAL'`.

Preenchimento dos eventos existentes, idempotente, fora do `UPDATE` cego da migration:

1. Onde já existe `DADOS_DO_EVENTO_ALTERADOS` daquele evento, `publico_origem = 'MANUAL'` e o público fica. Rodar de novo não muda a linha.
2. Os demais ficam com origem nula. A próxima sincronização aplica a meta (ou os inscritos). Rodar de novo com a mesma meta regrava o mesmo número.
3. A migration só acrescenta as colunas. Não copia `expectativa_publico` para cima da meta, porque o banco não guarda a meta antiga: ela foi misturada no `Math.max` e, se alguém editou antes do histórico, não há como separar.

Evento fora da janela do worker continua como está até um `sync:turmas` com `--a-partir-de` que o alcance. Esse comando já existe. Primeiro no `eventos_local`.

`app_eventos` hoje tem `UPDATE` por coluna em `evento`. A tela precisa de `UPDATE` em `publico_origem`. `meta_turma` fica com o worker (`app_eventos_worker` já atualiza a tabela inteira). Esta migration é a **0027** (PR #59), junto com o `INSERT` do TREINADOR (ADR 0003). A 0028 (`vagas_treinador`) e a 0029 (`funcoes_habilitadas`) já saíram no PR #63. PR-6, PR-15 e PR-16 levam o próximo número livre na fila serial na hora do PR.

## Alternativas

| Opção | Por que não |
|---|---|
| Continuar no `coalesce` e só trocar o `Math.max` | Evento já preenchido com o maior valor nunca recebe a meta. Edição manual e sugestão continuam no mesmo número, e o sync não sabe o que pode sobrescrever. |
| Uma coluna `publico_ajustado boolean` | Não distingue “veio da meta” de “veio dos inscritos”, e o aviso fica sem um estado estável. |
| Sobrescrever todo `expectativa_publico` na migration | Apaga edição do time. O histórico só cobre quem editou depois de `DADOS_DO_EVENTO_ALTERADOS`. |

## Consequências

- (+) A fórmula continua lendo `expectativa_publico`. Nada nos tipos de evento muda por causa da meta.
- (+) Meta e edição manual deixam de se apagar.
- (+) O aviso tem um estado (`INSCRITOS`), não um cálculo refeito na tela.
- (−) Evento antigo sem linha no `registro_acao` recebe a meta na próxima sincronização, mesmo que alguém tenha editado o público antes de existir essa auditoria.
- (−) `GRANT UPDATE` por coluna precisa incluir `publico_origem` na mesma migration das colunas. Sem isso a tela quebra no papel `app_eventos`.

## Performance / latência

O site e o worker estão numa VPS nos EUA; cada ida e volta ao banco em São Paulo custa cerca de 115 ms. A tela do evento já lê `expectativa_publico` na consulta do evento: `meta_turma` e `publico_origem` entram nessa mesma lista de colunas. O aviso é calculado na função pura, sem outra consulta. A sincronização continua com um `UPDATE` por evento.

## Ordem por especialista

1. **Dados** — migration 0027 (PR #59), aditiva (colunas, `CHECK`, `GRANT` da tela em `publico_origem`).
2. **Dev** — função pura, sincronização e aviso na tela. O preenchimento dos `MANUAL` pode ir na mesma migration, idempotente.
3. **Dev**, no banco local — sincronizar uma turma com meta, uma com meta zero e uma já editada na tela. Confirmar que a segunda rodada não pisa no `MANUAL` e não renova `atualizado_em` quando só a meta muda.
