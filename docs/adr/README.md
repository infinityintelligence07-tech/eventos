# ADRs

Decisões registradas. Reverter uma decisão pede outro ADR. O [0001](0001-banco-pessoas-gh-eventos.md) está aceito. As ADRs 0006 e 0008 estão aprovadas. O 0007 continua proposto. O RIPD continua rascunho. Nenhum item **PENDENTE** vale como decisão. Os demais desta onda estão propostos: ainda não há código nem migration deles neste repositório.

O site e o worker rodam numa VPS nos EUA. O banco fica em São Paulo (`iam-pessoas`). Cada consulta sequencial custa cerca de 115 ms. Nenhum desenho abaixo aumenta o número de consultas sequenciais de uma tela: ou a coluna entra na consulta que já existe, ou as leituras vão em paralelo, ou o trabalho pesado fica no worker.

Fila de migrations: **0027 = PR #59** (TREINADOR, `meta_turma`, `publico_origem`). A **0028** (`vagas_treinador`) e a **0029** (`funcoes_habilitadas`) já saíram no PR #63. PR-6, PR-15 e PR-16 não têm número fixo: cada um leva o próximo número livre na fila serial na hora do PR. Outra migration citada nos ADRs tem o número **a definir pelo gerente**. Migration sobe no deploy antes do código e só acrescenta.

Tratamento de dado pessoal desta onda: [RIPD (rascunho)](../ripd-onda-0.md).

## Onda 0

| ADR | Decisão em uma linha |
|---|---|
| [0002](0002-meta-da-turma.md) | O público segue editável; a sugestão passa a ser a meta (`meta_turma`), com origem `META`, `INSCRITOS` ou `MANUAL`, e o sync deixa de gravar o maior entre meta e inscritos. |
| [0003](0003-ordem-das-funcoes.md) | A ordem fixa é uma constante no domínio; o resto vai depois, sem ordem de negócio; TREINADOR entra na lista e a quantidade da vaga automática espera o gerente. |
| [0004](0004-vagas-por-escalados.md) | O motor recebe quantos estão escalados e a sugestão de STAFF desconta DJ, fotógrafo, social media e palestrante, com piso zero. |
| [0005](0005-geocodificacao-de-locais.md) | Local sem coordenada é geocodificado no worker (pg-boss, Nominatim, 1 pedido/s); coordenada digitada não é sobrescrita. |
| [0006](0006-osrm-hospedagem.md) | Hotel usa o tempo do OSRM próprio na rede privada, com cache HMAC em `rota_cache`, limite por treinamento e falha fechada: sem rota não marca hotel. |
| [0007](0007-dados-minimos-da-sdc.md) | Os cinco dados saem de uma função no schema `eventos` (PR-16), com `GRANT` e policy se o papel da migration for dono das tabelas do GH ou tiver `GRANT OPTION`; senão a migration da PR-16 fica bloqueada. O número é o próximo número livre na fila serial na hora do PR. Hipótese `core.pessoa`, a confirmar no catálogo. |
| [0008](0008-exportacao-de-custos.md) | CSV (RFC 4180, `;` e BOM) e planilha XML sem biblioteca; período por `criado_em` e teto de 10 mil linhas decididos; lista de colunas e quem exporta ainda pendentes. |
| [0009](0009-substituicao-na-aprovacao.md) | Em aprovação a escala segue travada, exceto o comando substituir, na mesma transação do log, sem reiniciar o status. |
| [0010](0010-contrato-de-leitura-do-pdi.md) | PDI é uma porta de leitura em lote com estado “sem nota”; nenhuma regra de nota fica definida. |
| [0011](0011-menu-gestao-de-eventos.md) | “Gestão Eventos” vira dropdown no `IAM-Control-Frontend`, que já monta esse link no cliente. |
| [0012](0012-vagas-de-treinador.md) | `eventos.evento.vagas_treinador` é inteiro nulo, sem valor padrão; sem valor, não gera vaga, e a vaga só nasce com `TREINADOR` habilitado no tipo e número entre 1 e 500. |
| [0013](0013-funcoes-habilitadas-por-tipo.md) | `eventos.tipo_evento.funcoes_habilitadas` (`text[]`) diz quais funções cada tipo tem; no seed, todas as funções ativas em todo tipo ativo e `TREINADOR` só no ASM; o time define as vagas de Treinador. |
| [0014](0014-leitura-do-proprio-dado-pessoal.md) | Nascimento e foto da própria pessoa saem da função `core.meu_nascimento_e_foto()` (`SECURITY DEFINER`, identidade por `app.usuario_id`, `EXECUTE` só para `app_eventos_leitura`); aceito e aplicado no iam-pessoas em 08/12/2026. O CPF fica para o PR-16. |
| [0015](0015-meu-cadastro-editavel-pelo-staff.md) | O staff edita o próprio cadastro no Meu cadastro: os quatro campos de contato em `core.pessoa` (GH), pela função `core.editar_meu_contato`, e os três booleanos em `eventos.pessoa_evento`, com PATCH e 409 em conflito. O IAM Control só atualiza o campo que o staff nunca editou. Aceito pelo Gerente; aplicar no GH PENDENTE (OK do usuário e revisão do GH). |
| [0016](0016-papel-do-job-colaboradores.md) | A sincronização de colaboradores grava em `core.usuario` e `core.pessoa` só pela função `eventos.sincronizar_colaborador` (C-mínima, regras R1 a R5: sem religar `usuario_id`, sem reativar quem tem perfil, regra do 0015 dentro da função, trilha na função); o `app_eventos_worker` só recebe `EXECUTE`. A opção A (grants por coluna) foi vetada pela Segurança (J1). `WORKER_DATABASE_URL` no serviço worker é pré-condição (J2). A parte da Decisão 9 que leva a `DATABASE_URL` de leitura para a 6543 foi substituída pela ADR 0017, que apaga a `DATABASE_URL` em produção; o worker fica na 5432. Aceito pelo Gerente; aplicar PENDENTE (OK do usuário para a exceção à regra 3 do 0001 e revisão da Segurança sobre o SQL do Dados). |
| [0017](0017-remover-database-url-producao.md) | Em produção, a `DATABASE_URL` deixa de existir na web e no worker (opção (c)): a web usa só `DATABASE_URL_LEITURA` (`app_eventos_leitura`:5432) e `DATABASE_URL_ESCRITA` (`app_eventos`:6543); o worker usa só `WORKER_DATABASE_URL` (`app_eventos_worker`:5432), sem fallback. A 2b passa a ser apagar a `DATABASE_URL` da web e do worker depois do deploy do PR da ADR 0017 e da 2W. Reverte em parte o ADR 0016 (Decisão 9 e item 11.5). Aceito em 2026-12-08 pelo Gerente de Projetos (opção (c), respostas das 13:00 UTC-3). Aplicação **PENDENTE**: depende do PR da ADR 0017, da 2W e da revisão da Segurança. |
| [0018](0018-dominio-puro-cliente.md) | Componente de cliente importa domínio puro só por `@/modules/<modulo>/cliente`; `cliente.ts` só reexporta, com nomes explícitos, de `./domain/<arquivo>` sem imports (opção (b)). Aceito em 2026-12-08 pelo Gerente de Projetos, opção (b). |
| [0019](0019-dados-demo-producao.md) | Dados de demonstração por enriquecimento em produção (iam-pessoas): só INSERT em 9 tabelas operacionais de eventos existentes, sem UPDATE e sem core.*; manifesto `eventos.seed_item`, papel `app_eventos_seed`, guardas `--alvo=producao` + ref digitada, snapshot cifrado, auditoria sem FK; filtros de avisos e wa.me; limpeza fail-closed. Aceito em 2026-12-08, segundo o gerente. Aplicação e M1/M2 (Dados) **PENDENTES** do OK explícito do usuário. |

## Ordem entre os ADRs

Dá para andar em paralelo, com estes encontros:

1. **0003** (constante) e **0009** e **0008** e **0010** (porta vazia) não têm migration. Começam quando o dev pegar.
2. **0002** destrava o número que o **0004** lê (`expectativa_publico`). O desconto de escalados não depende da meta, então os dois códigos podem seguir juntos; a conferência junta os dois no fim.
3. **0005** antes do **0006** no que depende de coordenada de local. O adaptador do OSRM pode existir antes, desligado, sem marcar hotel.
4. **0007** é a PR-16. O número da migration é o próximo número livre na fila serial na hora do PR. Espera o catálogo confirmar `core.pessoa` e a 0027 (PR #59), e **não entra na `main` sem confirmação explícita**: o deploy aplica a migration no `iam-pessoas` sozinho. Teste só no `eventos_local` (`127.0.0.1:55432`).
5. **0011** é outro repositório (`IAM-Control-Frontend`). PDI no menu espera uma URL; a porta está no 0010.
