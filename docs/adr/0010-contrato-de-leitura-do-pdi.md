# ADR 0010 — Contrato de leitura do PDI

- **Status:** proposto

## Contexto

Não há PDI no código. A busca por “PDI” não acha porta, tabela nem tela. `compararCandidatos` (`src/modules/escala/domain/sugestao.ts`) deixa um comentário no meio da ordenação: o desempenho entra ali quando o rastreio existir. A disponibilidade continua sendo filtro; o PDI não é filtro.

A planilha que seria a fonte não chegou. Este ADR não define nota, faixa, peso nem quem fica de fora da sugestão.

O cliente do IAM Control (`src/core/integrations/iam-control/client.ts`) é o desenho a repetir: uma função recebe URL, token, `fetch` e prazo, e devolve métodos. O domínio não importa essa função. O lint de `domain/` barra HTTP.

Decisão de produto já confirmada: definir só o contrato de leitura, o estado “sem nota” e os pontos de encaixe.

## Decisão

Porta de leitura, na aplicação, não no domínio:

```ts
type NotaDePdi =
  | { pessoaId: string; estado: "COM_NOTA"; nota: number }
  | { pessoaId: string; estado: "SEM_NOTA" };

type PortaDePdi = {
  lerNotas(pessoaIds: readonly string[]): Promise<NotaDePdi[]>;
};
```

`SEM_NOTA` é a ausência de nota: a fonte não tem a pessoa, a célula vem vazia, o prazo estourou ou a porta ainda não tem adaptador. Não é zero. Zero, se um dia a planilha usar zero, será `COM_NOTA` com valor 0, e só quando a regra existir.

Adaptador: nenhum, enquanto a planilha não tiver colunas combinadas. A implementação de espera devolve `SEM_NOTA` para cada id, sem rede. Quando a planilha existir, o adaptador segue o cliente do IAM Control (Zod, prazo, `fetch` injetável) e continua devolvendo este DTO. A regra que transforma nota em ordem de sugestão será outro ADR.

Pontos de encaixe, sem ligar a nota na ordenação agora:

1. `compararCandidatos`, no comentário do desempenho. A assinatura não muda neste ADR. A nota não entra no `sort`.
2. A ficha da pessoa, só para mostrar “sem nota” ou, no futuro, o número. Sem botão que decida escala a partir disso.

## Alternativas

| Opção | Por que não |
|---|---|
| Coluna `nota_pdi` em `pessoa_evento` já nesta onda | Grava um número sem definição de origem, vigência e o que “sem nota” significa na tabela. A fonte ainda não existe. |
| Chamar uma planilha célula a célula | Não há adaptador estável, e uma chamada por pessoa fura a latência. O contrato já é em lote. |

## Consequências

- (+) Dá para montar a tela “sem nota” e a porta sem inventar regra.
- (+) Trocar a planilha por outra fonte não mexe no domínio.
- (−) A sugestão de escala não muda com o PDI. É o limite deste ADR.
- (−) O formato da planilha (qual coluna é a pessoa, qual é a nota) continua em aberto. O adaptador não começa antes disso.

## Performance / latência

Quando a fonte existir, `lerNotas` recebe a lista de ids da tela numa chamada, em paralelo com a consulta de pessoas e distância (`Promise.all`), não depois e não uma vez por pessoa. Cada ida em sequência custaria cerca de 115 ms. O adaptador vazio resolve na memória. Se o prazo da fonte estourar, a tela da sugestão segue com `SEM_NOTA` para todo mundo daquela resposta: o PDI ainda não filtra nem ordena, então a tela não fica esperando.

## Ordem por especialista

1. **Dev** — o tipo e o adaptador vazio, com teste de que a ordenação atual não lê a nota.
2. **Dev** — na ficha, o texto “sem nota”, lendo a porta em paralelo com o resto da ficha.
3. Parar. A planilha e a regra ficam com o gerente. Sem migration.
