# ADR 0008 — Exportação de custos em CSV e XLS

- **Status:** proposto. Segurança aprovou com as exigências desta revisão, incorporadas abaixo.
- **RIPD:** [docs/ripd-onda-0.md](../ripd-onda-0.md)

## Contexto

Não há biblioteca de planilha no `package.json`. `solicitacao_custo` não tem coluna “data do pedido”. O instante em que a solicitação passa a existir é `criado_em`. `pago_em` é o dia do pagamento, outro fato.

Conferência de CVE em 4 de dezembro de 2026:

- O pacote npm `xlsx` (SheetJS Community) para em 0.18.5. CVE-2023-30533 e CVE-2024-22363 seguem sem correção publicável por `npm install xlsx`.
- `exceljs` até 4.4.0 tem CVE aberto, entre eles CVE-2026-78207, CVE-2026-128336 e CVE-2026-128337.

O `CHECK` de `registro_acao.entidade`, na migration 0023, tem **19** valores: `ESCALA_DO_EVENTO`, `CONVOCACAO`, `MENSAGEM`, `DISPONIBILIDADE`, `SOLICITACAO_CUSTO`, `COMPROVANTE_CUSTO`, `PEDIDO_SDC`, `HOSPEDAGEM`, `CARONA`, `REGRA_CUSTO`, `MODELO_COPY`, `TIPO_EVENTO`, `CONFIGURACAO`, `PESSOA`, `LOCAL`, `ENQUETE`, `EVENTO`, `VAGA`, `TRILHA_ESCALA`. `CONFIGURACAO` já é aceito. A auditoria da exportação usa esse valor. Não há `CHECK` novo.

Decisão de produto já confirmada, e o gerente fechou o filtro: exportar CSV e XLS, período por `criado_em`, teto de 10 mil linhas, CSV com `;` e BOM.

## Decisão

Os dois arquivos saem do nosso código, sem `xlsx` e sem `exceljs`.

### CSV (RFC 4180)

UTF-8 com BOM (`U+FEFF`). Separador `;`. Cada registro termina em CRLF. Todo campo vai entre aspas duplas. Aspas internas duplicam (`"` vira `""`). CR e LF dentro do valor viram espaço antes do escape, para o campo não quebrar o registro.

Ordem, obrigatória: normalizar CR/LF; escapar aspas; só então aplicar o prefixo anti-fórmula; por último envolver em aspas. O teste gera o arquivo e o lê de volta com um leitor RFC 4180. O valor reparseado é o valor de origem, sem aspas dobradas e sem o apóstrofo de proteção contado como dado de negócio (o apóstrofo faz parte do texto gravado quando a célula era perigosa).

### XLS (SpreadsheetML 2003)

Texto sempre `ss:Type="String"`. Nunca `ss:Formula`. Número sai `ss:Type="Number"` pelo tipo da coluna, inclusive negativo: o prefixo anti-fórmula não mexe em coluna numérica. Antes de gravar texto, escapar `&`, `<`, `>` e `"` e remover caracteres de controle inválidos em XML (categoria C0, inclusive `\u0000`, e os outros que o XML 1.0 recusa). O teste grava `</Data>`, `&` e `\u0000` e confere que o XML continua bem formado, que `</Data>` aparece escapado e que não existe `ss:Formula`.

### Prefixo anti-fórmula

Vale para texto, nos dois formatos. Antes de olhar o primeiro caractere, tirar espaço à esquerda: espaço, tab, NBSP (`U+00A0`), espaços de largura zero (`U+200B`, `U+200C`, `U+200D`, `U+FEFF`) e os outros separadores Unicode de espaço. Se o que sobra começa com `=`, `+`, `-`, `@`, tab, CR ou LF, gravar um apóstrofo antes. Coluna numérica (centavos, totais) não passa por esse prefixo: no CSV vai como dígitos entre aspas; no XLS vai como `Number`.

### Colunas

Lista **fechada**, marcada como **proposta, decisão final do usuário**. Fora, em qualquer hipótese: CPF, e-mail, telefone, PIX e endereço. Nome de pessoa fica de fora desta proposta: protocolo e função identificam a linha para o financeiro sem levar o nome. Parecer fica de fora (texto livre). Se um dia entrar, passa pelo escape e pelo prefixo.

Proposta:

| Coluna | Tipo | Origem |
|---|---|---|
| `protocolo` | texto | `solicitacao_custo.protocolo` |
| `funcao` | texto | código da função da convocação, não o nome da pessoa |
| `evento` | texto | `evento.codigo` |
| `status_auditoria` | texto | |
| `status_financeiro` | texto | |
| `nivel_excecao` | texto | |
| `total_centavos` | número | |
| `criado_em` | texto ISO no fuso de São Paulo | filtro do período |
| `pago_em` | texto data ou vazio | não filtra |

### Período, teto e cabeçalhos

Período: `criado_em` no fuso de São Paulo, inclusive nos dois extremos do dia. Decidido pelo gerente.

Teto: 10 mil linhas. A consulta pede `LIMIT 10001`. Passou: não há arquivo. A ação grava a recusa (abaixo). Decidido pelo gerente.

Cabeçalhos da resposta: `Cache-Control: no-store`, `Content-Disposition: attachment`, `X-Content-Type-Options: nosniff`. O nome do arquivo só leva o período: `custos-AAAA-MM-DD-AAAA-MM-DD.csv` ou `.xls`. Sem nome de pessoa, sem protocolo.

Quem exporta está **pendente do usuário**, entre (i) só a líder (`EVENTOS_LIDER`) e (ii) os dois perfis do time. Até a escolha, o caminho não é implementado. A suposição anterior deste ADR (os dois perfis) deixa de valer.

Limite de taxa, junto da auditoria: 10 exportações por usuário a cada 60 minutos, contadas no `registro_acao`. A 11ª é recusa, também registrada, sem arquivo.

### Auditoria

Uma linha em `registro_acao`, entidade `CONFIGURACAO` (já no `CHECK`), ação `EXPORTACAO_CUSTOS` ou `EXPORTACAO_CUSTOS_RECUSADA`. `entidade_id` é o usuário. `dados` leva:

- filtros completos (início, fim, formato, e qualquer outro filtro que a tela tenha mandado);
- origem: IP só do proxy confiável, o mesmo critério do ADR 0007; sem proxy confiável, origem nula;
- SHA-256 do arquivo gerado, quando houve arquivo;
- na recusa pelo teto: a quantidade que a consulta viu (`10001` ou a contagem) e o motivo `TETO`;
- na recusa por taxa: motivo `TAXA`.

Sem nome, sem CPF, sem linha da planilha, sem parecer.

## Alternativas

| Opção | Por que não |
|---|---|
| `npm install xlsx` | A versão do npm tem CVE-2023-30533 e CVE-2024-22363 sem correção no registro. |
| `exceljs` | CVE-2026-78207 e outros seguem abertos em 4.4.0, sem correção upstream. |

## Consequências

- (+) Nenhuma dependência nova e nenhum parser de planilha no processo.
- (+) O CSV reabre igual ao que foi gerado. O XLS não executa fórmula.
- (+) O log diz quem exportou, qual filtro, a origem, o hash do arquivo, e também a recusa.
- (−) O `.xls` é XML 2003, não xlsx zipado.
- (−) A lista de colunas e quem exporta esperam o usuário. Sem isso o Dev não grava o arquivo.
- (−) Nome de pessoa não está na proposta. Quem precisar do nome abre o protocolo no sistema.

## Performance / latência

Não há consulta por solicitação. A recusa pelo teto é um comando: conta as linhas e insere `EXPORTACAO_CUSTOS_RECUSADA`. A exportação que gera arquivo lê as linhas (no máximo 10 mil) numa ida. O arquivo e o SHA-256 são montados na memória do processo, sem outra consulta. O `INSERT` da auditoria, com filtros, origem e hash, vai na mesma conexão, em seguida, não numa segunda tela e não num laço. São duas idas ao banco (~230 ms) porque o hash só existe depois dos bytes, e não dá para calculá-lo dentro do `SELECT` sem montar o arquivo no Postgres. A resposta ao navegador sai depois disso, com `Cache-Control: no-store`. Se o `INSERT` da auditoria falhar, o arquivo não é entregue: a ação responde erro e não manda o corpo. Falha fechada.

## Ordem por especialista

1. **Usuário** — fechar a lista de colunas e quem exporta (líder, ou os dois perfis).
2. **Segurança** — conferir a ordem escape-depois-prefixo, o tipo `String`/`Number` e que `dados` não leva linha da planilha.
3. **Dev** — os dois formatos, o teto, os cabeçalhos, a taxa e o comando de auditoria. Sem migration.
4. **Dev** — no `eventos_local`, reparsear o CSV; abrir o XML com `</Data>`, `&` e `\u0000`; ver `EXPORTACAO_CUSTOS` e `EXPORTACAO_CUSTOS_RECUSADA`.
