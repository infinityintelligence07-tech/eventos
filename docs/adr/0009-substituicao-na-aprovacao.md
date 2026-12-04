# ADR 0009 — Substituir alguém com a escala em aprovação

- **Status:** proposto

## Contexto

`escalaEditavel` devolve falso para `AGUARDANDO_APROVACAO`, `APROVADA` e `COMUNICADA`. Em evento que não é Masterclass, `travarEventoEditavel` ainda olha a trilha: `trilhaEditavel` só é verdadeiro em `EM_MONTAGEM` ou `DEVOLVIDA`. Pôr ou tirar alguém chama `exigirTrilhaEditavel`. Com a trilha em `AGUARDANDO_APROVACAO`, a mensagem é que a escala está com a líder. Masterclass não tem trilha; a trava é o status da escala inteira. Masterclass em geral não passa por essa fila (`CONCLUIR` vai direto a `APROVADA`).

Conflito de versão já existe: `EscalaMudouError` quando o `UPDATE` não acha o `atualizado_em` ou o status que a tela leu.

`registro_acao.acao` aceita `^[A-Z_]{3,40}$`. `CONVOCACAO` já é uma entidade do `CHECK`.

Decisão de produto já confirmada: um botão substitui alguém durante a aprovação, que hoje está travada. Auditar quem trocou, quem entrou e quem saiu.

## Decisão

`AGUARDANDO_APROVACAO` continua travado para edição geral (vagas, incluir, remover, deslocamento, dados do evento). Existe um comando `substituir`, e só ele, quando a trilha da pessoa está em `AGUARDANDO_APROVACAO`. Na Masterclass, o comando existe quando o status da escala é esse.

O status não muda. A aprovação não volta para `RASCUNHO` nem para `EM_MONTAGEM`, e não se aprova sozinha. A versão (`atualizado_em` do evento e da convocação) muda. A tela de aprovar que estava aberta falha com o conflito de versão que já existe e pede para recarregar. A líder vê a pessoa nova e decide em cima do que está na tela. O briefing não diz se a aprovação recomeça. Ficar no mesmo status e invalidar a tela aberta é a opção conservadora: não desfaz a fila e não deixa aprovar uma lista velha.

Invariantes, todas na mesma transação, antes de gravar:

- a pessoa que entra ocupa a mesma função (a mesma linha de `escala`);
- a que sai está ativa (`convocacaoAtiva`);
- a que entra não está ativa nessa função nem em outra função do evento;
- a que entra respondeu a disponibilidade como `PODE` (não `SEM_RESPOSTA`, não `NAO_PODE`);
- não há conflito de agenda, a mesma regra de `porNaVaga`;
- motivo obrigatório, até 500 caracteres.

“Sem duplicidade” está lido como: a pessoa que entra não fica duas vezes no evento. O fluxo normal de montagem permite acumular função. Aqui não, até o gerente dizer que o acúmulo vale na troca.

Concorrência: a ação manda o `atualizado_em` que a tela mostrou. O `UPDATE` da convocação que sai leva `WHERE id = ? AND atualizado_em = ?`. Zero linhas → `EscalaMudouError`.

Auditoria: uma linha, entidade `CONVOCACAO`, ação `SUBSTITUICAO`, `usuario_id` de quem trocou, `dados` com o id de quem saiu, o id de quem entrou, o código da função e o motivo. Sem nome e sem CPF.

Quem vê o botão é quem já pode aprovar aquela escala. O comando não libera a montagem para o restante do time.

```mermaid
stateDiagram-v2
  [*] --> EM_MONTAGEM
  EM_MONTAGEM --> AGUARDANDO_APROVACAO: enviar
  DEVOLVIDA --> AGUARDANDO_APROVACAO: enviar
  AGUARDANDO_APROVACAO --> APROVADA: aprovar
  AGUARDANDO_APROVACAO --> DEVOLVIDA: devolver
  AGUARDANDO_APROVACAO --> AGUARDANDO_APROVACAO: substituir
  APROVADA --> EM_MONTAGEM: reabrir
```

No estado `AGUARDANDO_APROVACAO`, a seta `substituir` é o único comando de pessoa. Aprovar e devolver continuam como hoje. `APROVADA` não ganha substituição: lá a regra atual é reabrir.

## Alternativas

| Opção | Por que não |
|---|---|
| Voltar a trilha para `EM_MONTAGEM` a cada troca | Reinicia prazo e tira a escala da fila da líder. O briefing não pede isso. A versão nova já impede aprovar a lista velha. |
| Tratar substituição como remover + incluir, reusando `travarEventoEditavel` | Os dois comandos recusam `AGUARDANDO_APROVACAO`. Abrir a trava para eles abre o resto da edição. |

## Consequências

- (+) A fila de aprovação permanece. A líder recarrega e vê a troca no histórico.
- (+) Uma falha no meio desfaz convocação e log juntos.
- (−) Acúmulo de função, permitido na montagem, fica proibido na troca até decisão contrária.
- (−) Disponibilidade `SEM_RESPOSTA` não entra. Na montagem essa pessoa aparece, com peso pior. Aqui ela fica de fora.

## Performance / latência

O botão dispara uma transação: trava o evento, confere a trilha, confere os invariantes nas linhas já travadas, grava a saída, a entrada e o `registro_acao`, renova a versão. Um round-trip do servidor ao banco, cerca de 115 ms, não uma transação para tirar e outra para pôr e uma terceira para o log. A tela não refaz a lista com uma consulta extra antes do comando: os ids e a versão já estão no que ela mostrou.

## Ordem por especialista

1. **Dev** — comando, invariantes, versão e uma linha de auditoria. Sem migration: `SUBSTITUICAO` cabe no `CHECK` de `acao`, e `CONVOCACAO` já é entidade.
2. **Dev** — botão só na aprovação, sumindo nos outros status. Teste de integração no `eventos_local`: troca em `AGUARDANDO_APROVACAO` grava os três ids (quem trocou, quem entrou, quem saiu); incluir alguém por fora do comando continua recusado; duas trocas com a mesma versão, a segunda falha.
3. **Segurança** — o `dados` da linha não leva documento. Motivo é texto livre com teto de 500, como os comentários que o histórico já guarda.
