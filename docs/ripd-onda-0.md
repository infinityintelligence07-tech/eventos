# RIPD — rascunho da onda 0 (ADRs 0006, 0007 e 0008)

Rascunho para o relatório de impacto à proteção de dados. Não substitui o registro oficial. Pontos marcados **a definir** ou **PENDENTE** esperam o usuário. Nenhum item **PENDENTE** vale como decisão. As ADRs [0006](adr/0006-osrm-hospedagem.md) e [0008](adr/0008-exportacao-de-custos.md) estão aprovadas. Este RIPD continua rascunho. O [0007](adr/0007-dados-minimos-da-sdc.md) continua proposto.

Travam o PR-16: a confirmação no catálogo de que a pessoa de produção é `core.pessoa`; a autoria da decisão (quem decidiu a leitura, quando e por qual canal); o aviso ao staff; o contrato com a agência. A pendência (d), sobre as colunas da exportação e quem exporta, trava só a ADR 0008 e não o PR-16.

## Finalidade

- **0006.** Decidir hospedagem pelo tempo de deslocamento entre a residência de quem está na escala e o local do evento.
- **0007.** Entregar à agência (SDC), só para comprar o voo, os dados do passageiro que o bilhete pede. Decisão do usuário: essa leitura está autorizada para a compra, sem pedido de aprovação a outra pessoa. Não serve a outra tela.
- **0008.** Exportar custos do staff para o financeiro, no período pedido.

## Base legal proposta

Execução do contrato de trabalho ou da prestação de serviço de quem viaja a evento da IAM, e o procedimento preparatório dessa compra. A base definitiva fica com o encarregado. **A definir:** se a compra do bilhete exige CPF, data de nascimento e cidade, ou se parte disso pode ficar de fora.

## Dados e titulares

Titulares: pessoas escaladas em evento (staff). No 0007, só quem tem pedido de voo não cancelado, dentro da janela, ativo e não apagado. A hipótese principal da pessoa é `core.pessoa` (nome civil, nascimento) e `sensivel.pessoa_dado_sensivel.cpf`. O Eventos inteiro aponta para `core`; o doc 10 registra `core.pessoa` no `iam-pessoas`. O `main` do GH-System (`public.pessoa`, commit `406356e8`) fica descartado até o catálogo provar o contrário. A confirmação no catálogo continua pendente. CPF e data de nascimento podem ser nulos: a tela mostra «não informado» e não se inventa valor.

| Tratamento | Dados | Fora |
|---|---|---|
| 0006 | Coordenada de residência (`pessoa_evento.lat/lng`) e do local. Dado pessoal. Sai arredondada, para o OSRM na rede nossa. O cache guarda HMAC, não o número. | Endereço por extenso, nome, CPF |
| 0007 | Nome completo, telefone, cidade de origem, CPF, data de nascimento. CPF mascarado na lista; revelação é outra chamada, ainda **proposta, pendente do usuário**. | E-mail, rua, PIX, documento de identidade além do CPF, escala, custos |
| 0008 | Proposta fechada, **decisão final do usuário**: protocolo, função, código do evento, status, nível de exceção, total, `criado_em`, `pago_em`. | CPF, e-mail, telefone, PIX, endereço, nome, parecer |

## Operadores

- IAM, no sistema Eventos (controladora, no que este rascunho alcança).
- SDC, operadora da compra do voo, só no 0007. **A definir:** contrato de operador com a agência.
- OSRM: servidor próprio, rede privada. Não é operador externo se não houver terceiro hospedando a máquina. **A definir** se a máquina for de fornecedor.

## Riscos e medidas

| Risco | Medida já desenhada |
|---|---|
| Coordenada de residência vazar em URL, log ou APM | Allowlist, access log desligado, redator com `latitude`/`longitude`/`coordenadas`, HMAC no cache, `CHECK` nos textos |
| CPF lido em massa ou de pessoa antiga, inativa ou apagada | Decisão do usuário em 07/12/2026, repassada pelo Gerente de Projetos: no máximo 30 dias depois da data do voo. O prazo é fixo. Qualquer valor maior é recusado. O limite é imposto no banco ou no servidor, e não só na interface. `ativo` e `deleted_at` no schema confirmado, no máximo 50 ids, taxa por acesso da SDC, voo cancelado de fora. Isso é requisito de implementação do PR-16, não deste PR |
| Hard delete da pessoa apaga o CPF | `pessoa_dado_sensivel.pessoa_id` é `ON DELETE CASCADE` no GH-System (`406356e8`): apagar a pessoa apaga o CPF. O log do Eventos guarda só `pessoa_id`, sem CPF e sem FK para essa tabela, para o rastro não sumir nem impedir o delete |
| Schema de produção do GH sem fonte no remoto | A branch `feat/banco-iam-pessoas` não foi enviada (ADR 0001). Migrar o `main` atual criaria `public.pessoa` ao lado de `core.pessoa`. Mitigação no GH: subir essa branch, a `gh_0004` e um `schemaFilter` sem `eventos`, e não usar `push` |
| Rastro da leitura desfeito por `ROLLBACK` | Log de aplicação commitado antes da chamada, sem CPF; pgaudit no papel, se o DevOps ligar a extensão. A tabela interna sozinha não basta |
| Planilha com fórmula ou dado pessoal | CSV RFC 4180, XLS só `String`/`Number`, lista fechada, hash do arquivo, `Cache-Control: no-store` |
| Quem exporta além do necessário | **A definir:** só a líder, ou os dois perfis |

## Retenção

O log de acesso da SDC (`eventos.tentativa_leitura_sdc` e `eventos.acesso_dado_pessoal`) fica **5 anos** contados de `criado_em` em `America/Sao_Paulo`. O usuário delegou a decisão ao time com a Segurança. O CDC conta o prazo a partir da ciência do dano. Se o jurídico pedir margem, o próximo degrau é 10 anos (Código Civil, art. 205), e não 3. O art. 205 não é adotado hoje. O desenho (partição mensal, recibo sem dado pessoal, sem `DELETE` nem `TRUNCATE` na tabela pai, `pessoa_id` sem pseudonimização antes do prazo) está no [ADR 0007](adr/0007-dados-minimos-da-sdc.md), seção Retenção. A conferência jurídica dos 5 anos e do termo inicial é recomendação futura e não bloqueia o PR-16 nem nenhum outro. Os direitos do art. 18 se exercem pelo contato do controlador (GH) ou pelo nosso contato, fora do sistema. O produto não ganha funcionalidade para isso. O encarregado é o advogado da empresa, a nomear. No hold, ele ou a líder ativam, só ele encerra, e as duas ações são auditadas. Até a nomeação, o encerramento de um hold fica pendente, e isso não bloqueia nenhum PR. `registro_acao` não entra nesse prazo; as linhas de exportação ficam para um ADR futuro. O cache de rota expira em 90 dias (ADR 0006).

## Governança ainda pendente

Tudo abaixo está **pendente do usuário**. Este rascunho não decide nenhum item. Nenhum **PENDENTE** vale como decisão. As ADRs 0006 e 0008 estão aprovadas. Este RIPD continua rascunho.

- Aviso ao staff de que o CPF (e o nascimento, o telefone e a cidade, quando a leitura existir) vai à agência para a compra do voo.
- Plano de incidente: quem é avisado, em quanto tempo, e o que se faz se o CPF vazou fora da função. O lugar previsto é `docs/INCIDENTES.md`, backlog da Segurança. Este PR não cria esse arquivo.
- Encarregado: advogado da empresa, a nomear. Até a nomeação, o encerramento de um hold legal fica pendente. Isso não bloqueia nenhum PR.
- Quem decidiu a leitura, quando, e por qual canal. O campo fica vazio até o usuário preencher. Esta autoria trava o PR-16.
- 2FA ou reautenticação antes de revelar o CPF: **PENDENTE**. A decisão do usuário ainda não foi tomada.

Dessas pendências, travam o PR-16 o aviso ao staff, a autoria da decisão e, na seção Operadores, o contrato com a agência, mais a confirmação de catálogo de `core.pessoa`. O plano de incidente e a nomeação do encarregado não bloqueiam PR. A pendência (d), colunas da exportação e quem exporta, trava só a ADR 0008 e não o PR-16.

## O que este rascunho não fecha

Necessidade de CPF, nascimento e cidade no bilhete, contrato de operador com a agência, colunas da exportação e quem exporta, e 2FA ou reautenticação antes de revelar o CPF. O 2FA está **PENDENTE**: a decisão do usuário ainda não foi tomada. Decisão do usuário em 07/12/2026, repassada pelo Gerente de Projetos: a agência vê o CPF e a data de nascimento por no máximo 30 dias depois da data do voo. O prazo é fixo. Qualquer valor maior é recusado. O limite é imposto no banco ou no servidor, e não só na interface (constante ou `CHECK`, com o filtro data do voo + 30 dias na função). Isso é requisito de implementação do PR-16, não deste PR. O prazo de 5 anos do log da SDC está decidido no ADR 0007 e não bloqueia. A conferência jurídica dos 5 anos e do termo inicial é recomendação futura e não bloqueia o PR-16: o CDC conta da ciência do dano; se o jurídico pedir margem, o próximo degrau é 10 anos (Código Civil, art. 205), e não 3. O art. 205 não é adotado hoje. As pendências que continuam abertas são o plano de incidente em `docs/INCIDENTES.md` e a nomeação do encarregado (advogado da empresa, a nomear); nenhuma das duas bloqueia PR. Os direitos do art. 18 se exercem pelo contato do controlador (GH) ou pelo nosso contato, fora do sistema, sem funcionalidade nova no produto. Também pendente: a confirmação no catálogo de que a pessoa de produção é `core.pessoa` (hipótese principal; `public.pessoa` só se o catálogo mostrar o contrário) e a ciência ao GH sobre as colunas lidas, o `GRANT`, a policy e a branch `feat/banco-iam-pessoas`.
