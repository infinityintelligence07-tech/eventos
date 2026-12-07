# ADR 0003 — Ordem das funções e a função TREINADOR

- **Status:** proposto

## Contexto

`eventos.funcao` tem `codigo`, `nome`, `ativo` e `cargo_do_evento`. Não tem coluna de ordem. A lista na tela sai de `funcoesAtivas()` e a ordem que aparece é a ordem em que as linhas foram inseridas (0002, 0007, 0013, 0021), que não é a ordem de produto.

Códigos que existem hoje e entram na decisão: `PALESTRANTE`, `COORDENACAO`, `LIDER_EVENTO`, `DJ`, `SOCIAL_MEDIA`, `FOTOGRAFO`, `STAFF_LIDER`, `STAFF`. O trecho sem ordem fixa, pelo nome atual: `LIDER` (Líder de Confronto, renomeado na 0021), `CAMARIM`, `TUTOR`, `PERSONAGEM`, `CUIDADO_ALUNO`, `TRAINEE_LIDER_EVENTO`, `TRAINEE_LIDER_CONFRONTO`. Também existem `LIDER_MC`, `TRAINER` e `MASTER_TRAINER`. `TREINADOR` não existe.

A ordem do array em `tipo_evento.regra_vagas` é a ordem de cálculo (uma fórmula pode usar a função anterior). Não é a ordem de exibição.

Decisão de produto já confirmada: em todo lugar, a ordem é treinador, palestrantes, coordenação, líder de evento, DJ, social media, fotógrafo, staff líder, staff. As demais ficam depois, sem ordem fixa entre elas. TREINADOR é função nova e gera vaga automática pela regra.

## Decisão

A ordem mora numa constante do domínio, por código:

`TREINADOR`, `PALESTRANTE`, `COORDENACAO`, `LIDER_EVENTO`, `DJ`, `SOCIAL_MEDIA`, `FOTOGRAFO`, `STAFF_LIDER`, `STAFF`.

Uma função pura recebe a lista já carregada e devolve essa sequência na frente. Código ausente da constante vai para o fim, ordenado por `nome` em `pt-BR`. Essa ordenação do fim é só para a lista não pular de lugar a cada render; a decisão de produto é que não há ordem de negócio entre elas. Código novo que não esteja na constante cai nesse fim até um ADR o incluir.

TREINADOR entra na constante mesmo antes da linha existir. A linha é um `INSERT` em `eventos.funcao` (`codigo = 'TREINADOR'`, nome “Treinador”), migration só de dado, a **0027** (PR #59), a mesma das colunas `meta_turma` e `publico_origem` (ADR 0002).

Vaga automática: TREINADOR entra em `regra_vagas` como função calculada (não `digitado`, não vaga `MANUAL`). A quantidade não está na decisão nem no código. Até o gerente dizer o fixo ou a fórmula, por tipo de evento, a função existe e aparece na ordem, e a regra não ganha um número inventado.

## Alternativas

| Opção | Por que não |
|---|---|
| Coluna `funcao.ordem` | Obriga um número total, inclusive nas funções que a decisão deixou sem ordem. Mudar a ordem vira migration de dado, e a ordem de cálculo da `regra_vagas` continua sendo outra. Ninguém pediu para editar a ordem em Configurações. |
| Reusar a ordem do array `regra_vagas` | Essa ordem é por tipo de evento e é a ordem em que a fórmula enxerga a função anterior. A ordem de tela é uma só, para todos os tipos. |

## Consequências

- (+) Telas, sugestão e exportação chamam a mesma função. Não há `ORDER BY` novo no banco.
- (+) Incluir TREINADOR não renumera as outras linhas.
- (−) Mudar a ordem pede alteração de código e um teste. É o que se quer: a ordem é decisão registrada.
- (−) A vaga automática de TREINADOR espera a quantidade. Sem isso, nenhum evento ganha a vaga sozinho.

## Performance / latência

`funcoesAtivas()` já é uma consulta. A ordenação é em memória, em cima desse resultado. A tela não passa a consultar `funcao` de novo para ordenar.

## Ordem por especialista

1. **Dev** — constante, função pura e teste da ordem (fixas na frente; duas “demais” só desempatadas pelo nome; código desconhecido no fim).
2. **Dados** — `INSERT` do TREINADOR na migration 0027 (PR #59).
3. **Dev**, depois da quantidade decidida pelo gerente — incluir TREINADOR na `regra_vagas` dos tipos que ele indicar, pela tela de regras ou por dado aditivo. Sem quantidade, esse passo não começa.
