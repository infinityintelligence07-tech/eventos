# ADR 0012 — Vagas de Treinador por evento

- **Status:** aceito. A quantidade é do evento, sem valor padrão.
- **Complementado pelo** ADR 0013 (a função só existe nos tipos em que a líder a habilita; no seed, só o ASM).

O texto original deste ADR não estava no repositório nem no PR #63. Este arquivo registra a decisão que o #63 e o motor implementam.

## Decisão

1. `eventos.evento.vagas_treinador` é `integer` nulo, sem default. A migration é a `0028_vagas-treinador`.
2. O CHECK é `IS NULL OR BETWEEN 1 AND 500`. Zero e acima de 500 não são gravados.
3. Sem valor, não gera vaga. Não há quantidade padrão na regra do tipo.
4. A vaga só nasce quando o tipo contém `TREINADOR` em `funcoes_habilitadas` (ADR 0013) e o número está entre 1 e 500.
5. Com Treinador desligado no tipo, o campo fica escondido, sem aviso, e o número gravado permanece.
6. `GRANT UPDATE (vagas_treinador)` para `app_eventos`. Sem `INSERT` novo: o app não cria evento.

## Consequências

- A coluna entra no `SELECT` do evento que o Resumo já faz. Não há ida nova ao banco.
- A geração usa o plano que já existe: linha vazia sai; linha confirmada ou com gente fica, com aviso.
