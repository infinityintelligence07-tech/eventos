# ADR 0008 — Exportação de custos em CSV e XLS

- **Status:** proposto

## Contexto

Não há biblioteca de planilha no `package.json`. `solicitacao_custo` não tem coluna “data do pedido”. O instante em que a solicitação passa a existir é `criado_em`. `pago_em` é o dia do pagamento, outro fato.

O que se pede é CSV e XLS, com auditoria, e o período filtrando pela data do pedido.

Conferência de CVE em 4 de dezembro de 2026:

- O pacote npm `xlsx` (SheetJS Community) para em 0.18.5. CVE-2023-30533 (prototype pollution na leitura) e CVE-2024-22363 (ReDoS) seguem sem correção publicável por `npm install xlsx`. O projeto aponta correção em tarball do CDN próprio (0.20.2+). GitHub Advisory marca `xlsx` no npm como sem versão corrigida.
- `exceljs` até 4.4.0 tem CVE aberto, entre eles CVE-2026-78207 (prototype pollution por nota de célula, sem correção upstream), CVE-2026-128336 e CVE-2026-128337.

Decisão de produto já confirmada: exportar CSV e XLS dos custos, com auditoria.

## Decisão

Os dois arquivos saem do nosso código, sem `xlsx` e sem `exceljs`.

- **CSV:** texto UTF-8 com BOM (`U+FEFF`), campos separados por ponto e vírgula, quebra CRLF. É o que o Excel em português abre numa coluna por campo.
- **XLS:** SpreadsheetML 2003 (XML que o Excel abre como planilha). Sem zip e sem parser de arquivo recebido. O nome do arquivo termina em `.xls`.

Injeção de fórmula, nos dois formatos: se o valor, depois de tirar espaço à esquerda, começa com `=`, `+`, `-`, `@`, tab ou CR, o arquivo grava um apóstrofo antes. Número negativo legítimo de centavos vai como número, não como texto que a pessoa digitou. O apóstrofo é para texto.

Limite de 10 mil linhas. A consulta pede `LIMIT 10001`. Passou: a ação recusa e pede um período menor. Não se monta arquivo parcial.

Período: `solicitacao_custo.criado_em` no fuso de São Paulo, inclusive nos dois extremos do dia. É a data em que o pedido passou a existir.

Auditoria: uma linha em `registro_acao`, entidade `CONFIGURACAO` (já permitida no `CHECK`), ação `EXPORTACAO_CUSTOS`, `entidade_id` = usuário que exportou, `dados` com início, fim, formato e quantidade. Sem nome, sem valor por pessoa, sem protocolo. Quem exporta é quem já pode ver custos (os dois perfis do time).

## Alternativas

| Opção | Por que não |
|---|---|
| `npm install xlsx` | A versão do npm tem CVE-2023-30533 e CVE-2024-22363 sem correção no registro. O tarball do CDN troca o problema por uma origem que não é o npm e que o advisory ainda trata à parte. |
| `exceljs` | CVE-2026-78207 e outros seguem abertos em 4.4.0, sem correção upstream. A exportação não lê arquivo de fora, mas o critério pedido é não carregar CVE conhecido em aberto. |

## Consequências

- (+) Nenhuma dependência nova e nenhum parser de planilha no processo.
- (+) O log diz quem exportou, qual filtro e quantas linhas, e não copia a planilha.
- (−) O `.xls` é XML 2003, não xlsx zipado. O Excel abre. Quem esperar recurso de xlsx moderno (várias abas, estilo) não encontra.
- (−) O período usa `criado_em`. Pagamento (`pago_em`) e auditoria (`auditado_em`) ficam de fora do filtro até o gerente dizer o contrário.
- (−) O teto de 10 mil linhas é parâmetro deste ADR. Acima disso a pessoa estreita o período.

## Performance / latência

A exportação é um comando só: a seleção das linhas e o `INSERT` do `registro_acao` no mesmo statement (CTE de dados e `INSERT … SELECT count(*)`). Não há uma consulta por solicitação, nem um insert depois do download. Dez mil linhas cabem numa resposta. A ida e volta ao banco continua uma, de cerca de 115 ms, mais o tempo de transferir o arquivo para o navegador.

## Ordem por especialista

1. **Segurança** — conferir o prefixo de fórmula e que `dados` do log não leva linha da planilha.
2. **Dev** — os dois formatos, o teto e o comando único. Sem migration.
3. **Dev** — no `eventos_local`, exportar um período, abrir o CSV no critério do BOM, e ver a linha `EXPORTACAO_CUSTOS`.
