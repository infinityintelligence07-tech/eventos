# ADRs

Decisões registradas. Reverter uma decisão pede outro ADR. O [0001](0001-banco-pessoas-gh-eventos.md) está aceito. Os demais estão propostos: ainda não há código nem migration deles neste repositório.

O site e o worker rodam numa VPS nos EUA. O banco fica em São Paulo (`iam-pessoas`). Cada consulta sequencial custa cerca de 115 ms. Nenhum desenho abaixo aumenta o número de consultas sequenciais de uma tela: ou a coluna entra na consulta que já existe, ou as leituras vão em paralelo, ou o trabalho pesado fica no worker.

Fila de migrations já reservada: **0027 = PR #59** (TREINADOR, `meta_turma`, `publico_origem`), **0028 = PR-6**, **0029 = PR-16** (ADR 0007), **0030 = PR-15**. Outra migration citada nos ADRs tem o número **a definir pelo gerente** e não reusa esses quatro. Migration sobe no deploy antes do código e só acrescenta.

Tratamento de dado pessoal desta onda: [RIPD (rascunho)](../ripd-onda-0.md).

## Onda 0

| ADR | Decisão em uma linha |
|---|---|
| [0002](0002-meta-da-turma.md) | O público segue editável; a sugestão passa a ser a meta (`meta_turma`), com origem `META`, `INSCRITOS` ou `MANUAL`, e o sync deixa de gravar o maior entre meta e inscritos. |
| [0003](0003-ordem-das-funcoes.md) | A ordem fixa é uma constante no domínio; o resto vai depois, sem ordem de negócio; TREINADOR entra na lista e a quantidade da vaga automática espera o gerente. |
| [0004](0004-vagas-por-escalados.md) | O motor recebe quantos estão escalados e a sugestão de STAFF desconta DJ, fotógrafo, social media e palestrante, com piso zero. |
| [0005](0005-geocodificacao-de-locais.md) | Local sem coordenada é geocodificado no worker (pg-boss, Nominatim, 1 pedido/s); coordenada digitada não é sobrescrita. |
| [0006](0006-osrm-hospedagem.md) | Hotel usa o tempo do OSRM próprio na rede privada, com cache HMAC em `rota_cache`, limite por treinamento e falha fechada: sem rota não marca hotel. |
| [0007](0007-dados-minimos-da-sdc.md) | Os cinco dados saem de uma função no schema `eventos` (0029 / PR-16), com janela, teto de 50 ids e rastro que sobrevive a `ROLLBACK`. Pendência: confirmar no `iam-pessoas` se a pessoa está em `core` ou em `public`; a 0029 não sai antes disso. |
| [0008](0008-exportacao-de-custos.md) | CSV (RFC 4180, `;` e BOM) e planilha XML sem biblioteca; período por `criado_em` e teto de 10 mil linhas decididos; lista de colunas e quem exporta ainda pendentes. |
| [0009](0009-substituicao-na-aprovacao.md) | Em aprovação a escala segue travada, exceto o comando substituir, na mesma transação do log, sem reiniciar o status. |
| [0010](0010-contrato-de-leitura-do-pdi.md) | PDI é uma porta de leitura em lote com estado “sem nota”; nenhuma regra de nota fica definida. |
| [0011](0011-menu-gestao-de-eventos.md) | “Gestão Eventos” vira dropdown no `IAM-Control-Frontend`, que já monta esse link no cliente. |

## Ordem entre os ADRs

Dá para andar em paralelo, com estes encontros:

1. **0003** (constante) e **0009** e **0008** e **0010** (porta vazia) não têm migration. Começam quando o dev pegar.
2. **0002** destrava o número que o **0004** lê (`expectativa_publico`). O desconto de escalados não depende da meta, então os dois códigos podem seguir juntos; a conferência junta os dois no fim.
3. **0005** antes do **0006** no que depende de coordenada de local. O adaptador do OSRM pode existir antes, desligado, sem marcar hotel.
4. **0007** é a 0029. Espera o schema da pessoa confirmado no `iam-pessoas`, a 0027 (PR #59) e a 0028 (PR-6), e **não entra na `main` sem confirmação explícita**: o deploy aplica a migration no `iam-pessoas` sozinho. Teste só no `eventos_local` (`127.0.0.1:55432`).
5. **0011** é outro repositório (`IAM-Control-Frontend`). PDI no menu espera uma URL; a porta está no 0010.
