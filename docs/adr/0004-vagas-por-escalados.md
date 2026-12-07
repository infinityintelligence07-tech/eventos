# ADR 0004 — Sugestão de STAFF a partir de quem está escalado

- **Status:** proposto

## Contexto

`calcularVagas` (`src/modules/escala/domain/vagas.ts`) avalia `tipo_evento.regra_vagas` com `expectativa_publico` e `pessoas_na_fila`. Quando uma fórmula cita outra função (`2 * STAFF_LIDER`), o valor usado é a **quantidade de vagas** já calculada, não quantas pessoas estão na escala. O resultado negativo vira zero (`Math.max(0, ceil(...))`). Falta de variável vira pendência, não zero.

No ASM a regra gravada é `STAFF = 2 * STAFF_LIDER`, mais DJ, social media e fotógrafo fixos. O domínio não lê `convocacao`. Quem está na vaga é `convocacaoAtiva`: `SUGERIDA`, `CONVIDADA` e `ACEITA`. `RECUSADA` e `CANCELADA` não ocupam vaga. Hoje quem entra na escala entra `ACEITA`.

`gerarVagasDoEvento` não recalcula escala em `AGUARDANDO_APROVACAO`, `APROVADA` ou `COMUNICADA`. Linha já confirmada não é reescrita; a tela mostra “sugerido” diferente do confirmado (`sugestoesMudadas`).

O lint de `src/modules/*/domain` barra banco, HTTP e relógio. Não existe `test/architecture-boundaries.spec.ts`; o limite do domínio é esse lint.

Decisão de produto já confirmada: a sugestão de **STAFF, e só STAFF**, é a fórmula atual menos a quantidade de DJ, fotógrafo, social media e palestrante efetivamente escalados.

## Decisão

O contexto do motor ganha um mapa `escalados`, código da função → quantidade de convocações ativas. Nome na fórmula: `escalados_` mais o código (`escalados_DJ`, `escalados_FOTOGRAFO`, `escalados_SOCIAL_MEDIA`, `escalados_PALESTRANTE`). O compilador aceita esse prefixo seguido de um código válido. Chave ausente continua sendo `VariavelAusente`: quem chama sempre manda o mapa, com zero quando ninguém está na função. Zero escondido esconderia consulta que esqueceu o mapa.

A fórmula gravada de STAFF não é reescrita. Depois de avaliá-la como hoje, o domínio desconta esses quatro mapas e aplica o mesmo piso zero. Se a fórmula de STAFF já citar `escalados_`, o desconto automático não roda de novo. Outras funções não levam esse desconto. STAFF `digitado` também não: o número é o que o time digitou.

“Escalado” é `convocacaoAtiva`. A quantidade confirmada da linha não muda sozinha. Muda o sugerido. Quem monta a escala vê a diferença e confirma de novo, como já acontece quando o público muda.

O recálculo do sugerido ocorre na mesma transação que põe ou tira alguém, e na leitura da escala. Escala fechada para geração de vagas continua fechada: o desconto não reabre `AGUARDANDO_APROVACAO`.

## Alternativas

| Opção | Por que não |
|---|---|
| Gravar o desconto dentro do JSON da `regra_vagas` | A tela de Configurações edita essa fórmula. Um salvamento apaga o desconto, ou o desconto fica duplicado se o código também descontar. |
| Contar as vagas de DJ, fotógrafo, social media e palestrante | É o que o motor já faz. A decisão é contar quem está na função. |

## Consequências

- (+) A fórmula de STAFF que o time edita continua sendo “a fórmula atual”.
- (+) Piso zero reusa a regra que já impede vaga negativa.
- (−) O sugerido de STAFF muda quando a escala muda, e pode divergir do número confirmado. A tela já tem esse aviso; ele passa a aparecer também por causa de escalação, não só de público.
- (−) `SUGERIDA` conta como escalado, porque ocupa vaga no domínio. Se no futuro alguém gravar convocação `SUGERIDA` sem ser pessoa escalada, o desconto fica largo.

## Performance / latência

Cada consulta sequencial a mais custa cerca de 115 ms. A contagem de escalados entra na consulta que já carrega as linhas da escala: um `count` das convocações ativas agrupado por função, no mesmo comando, não um `SELECT` por função e não um comando depois do outro. Na transação que põe ou tira alguém, a contagem usa as linhas que a transação já travou. A tela não espera um segundo round-trip para “atualizar o STAFF”.

## Ordem por especialista

1. **Dev** — mapa no contexto, desconto só de STAFF, piso zero, teste com fórmula `2 * STAFF_LIDER` e com fórmula que já cita `escalados_DJ`.
2. **Dev** — a consulta da escala e a transação de pôr/tirar passam o mapa. Sem migration: não há coluna nova.
3. **Dev** — conferir na tela de montagem que o sugerido cai quando um DJ ativo entra e que a linha confirmada não é reescrita.
