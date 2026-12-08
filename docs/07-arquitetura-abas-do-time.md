# Sistema Eventos — Arquitetura das abas do time (v0.1, 28/10/2026)

Desenho técnico para implementar as 8 abas que faltam no app do time de eventos (Início, Escalas, Comunicação,
Disponibilidade, Pessoas, Logística e SDC, Custos, Configurações) e testar os fluxos de ponta a ponta no
**banco local**. Não contém código de produção: os trechos de código são contratos e pseudocódigo.

- **Regras de negócio:** `docs/04-planejamento-front.md` e `docs/03-regras-de-custo.md`.
- **Telas, rotas e componentes:** `docs/08-telas-do-time.md` (UI/UX). Este documento segue as rotas de lá.
- **Banco local:** `npm run banco:local` (Postgres em `.banco-local/`, porta 55432, banco `eventos_local`) e
  `npm run dev:local` (Next com `EVENTOS_MODO=local`). A configuração já recusa `EVENTOS_MODO=local` com
  `DATABASE_URL` fora de `localhost`.

**Sumário**

1. Decisões desta rodada
2. Fronteiras e onde fica cada coisa
3. Guarda de escrita, usuário atual e "registrado pelo time"
4. Máquinas de estado
5. Mudanças de banco (migration 0004, só no banco local)
6. As abas, uma a uma
7. Contratos entre frentes
8. Plano em ondas e donos de arquivos compartilhados
9. Testes e roteiro ponta a ponta
10. Riscos e dívida técnica
11. Decisões que precisam do usuário

---

## 1. Decisões desta rodada

| # | Decisão | Por quê |
|---|---|---|
| D1 | Nova camada **`src/fluxos/`** (raiz de composição): combina módulos, abre a transação e liga os repositórios ao banco. As páginas e as server actions chamam só `@/fluxos/<aba>`. | `src/app` não pode importar banco, e módulo não importa módulo. Hoje não há lugar para um caso de uso que escreve em dois módulos **na mesma transação** (ex.: marcar a copy como enviada também muda a convocação e a escala). |
| D2 | **Cada tabela (ou coluna) tem um módulo dono que escreve.** Repositórios podem **ler** tabelas de outros módulos (consulta), nunca gravar nelas. | Evita dependência de código entre frentes: a Comunicação lê a equipe direto das tabelas, sem esperar a frente de Escalas. |
| D3 | **Escrita só com três travas** (modo local na configuração, `DATABASE_URL` em localhost e marcador gravado no próprio banco local). Fora disso as telas abrem **somente leitura**. | Decisão 1 do usuário: produção não recebe escrita destas telas. Fail-closed. |
| D4 | **Usuário atual = usuário de teste semeado** (`7e570000-0000-7000-8000-000000000001`), lido por uma única função `usuarioAtual()`. Fora do modo local ela devolve `null` e toda escrita é recusada. | O login real troca só a implementação dessa função. |
| D5 | Ações que seriam do staff ou da SDC são **"Registrar …"** e gravam `registrado_por` (o usuário do time). `registrado_por` nulo = a própria pessoa, pelo portal futuro. | Decisão 3 do usuário e selo "Registrado pelo time" da doc 08. |
| D6 | Tabela **`eventos.registro_acao`** (histórico só de inclusão): envio, aprovação, devolução e reabertura da escala, auditoria de custos, pedidos da SDC e tudo que foi registrado em nome de alguém. | Guarda o comentário da devolução, o motivo da reprovação e quem fez o quê, sem colunas soltas em cada tabela. |
| D7 | `evento.status_escala` ganha **`AGUARDANDO_APROVACAO`** e **`DEVOLVIDA`** (valores da doc 08). | A fila da líder e o filtro "Devolvidas" viram consulta simples; o `CHECK` continua protegendo os valores. |
| D8 | `convocacao.status` ganha `CHECK` com `SUGERIDA`, `CONVIDADA`, `ACEITA`, `RECUSADA`, `CANCELADA`. | A coluna não tem `CHECK` (nasceu no GH). Os valores já estão documentados no schema. |
| D9 | Mudança de status sempre por **compare-and-set** (`UPDATE … WHERE status = <esperado>`); 0 linhas = "a escala mudou, recarregue". | Sem Realtime no banco local; evita duas pessoas aprovarem/devolverem por cima uma da outra. |
| D10 | **Realtime fica para depois.** As telas são `force-dynamic` e recarregam após cada ação (`revalidatePath`). | O Postgres local não tem Supabase Realtime. |

Esta seção tem o peso de uma ADR. Proposta: o gerente extrai D1 a D3 para `docs/adr/0002-fluxos-e-guarda-de-escrita.md`
quando aprovar (Status: proposta).

### 1.1 Alternativas consideradas para combinar módulos (D1)

| Opção | Prós | Contras |
|---|---|---|
| **A. `src/fluxos/` como raiz de composição** (recomendada) | Uma transação para o caso de uso inteiro; módulos continuam independentes; mesmo papel que `src/jobs/` já tem no lint | Uma pasta e uma regra de lint novas |
| B. Página chama dois serviços, cada um com a sua transação | Nada novo | Não é atômico: a copy fica "enviada" e a convocação não, se a segunda falhar |
| C. Juntar escala, comunicação e logística num módulo só | Transação fácil | Módulo grande, quatro frentes no mesmo `index.ts`, conflito de arquivo em toda onda |

---

## 2. Fronteiras e onde fica cada coisa

### 2.1 Camadas

```mermaid
flowchart TB
  subgraph app["src/app/(time) — páginas e server actions (sem banco)"]
    P[page.tsx<br/>server component]
    A[acoes.ts<br/>'use server' + Zod]
  end
  subgraph fluxos["src/fluxos/&lt;aba&gt; — raiz de composição"]
    F[carregar… / registrar… / aprovar…]
    B[_base: bancoParaLeitura, bancoParaEscrita, transacao]
  end
  subgraph modulos["src/modules/&lt;nome&gt;"]
    D[domain/ puro<br/>regras, máquinas de estado, schemas Zod]
    S[service/ casos de uso<br/>recebem portas]
    R[repository/ Drizzle<br/>criarRepositorioX(executor)]
  end
  C[(src/core: config, db, ambiente, registro de ação)]

  P --> F
  A --> F
  A -. tipos e schemas Zod .-> D
  P -. tipos e rótulos .-> D
  F --> S
  F --> R
  F --> B
  S --> D
  R --> C
  B --> C
```

Regras (as três primeiras já estão no `eslint.config.js`; a quarta é nova):

1. `src/app/**` não importa banco nem `@/modules/*/*`. Pode importar `@/modules/<nome>` (tipos, rótulos, schemas Zod) e `@/fluxos/<aba>`.
2. `src/modules/<nome>/**` não importa outro módulo. `domain/` é puro (sem relógio, sem ambiente, sem I/O).
3. Só `repository/` (e `src/core/db`) usa Drizzle.
4. **Novo:** `src/fluxos/**` segue a mesma regra de `src/jobs/**` (pode importar banco e vários módulos, só pela interface pública).
   Fluxo pode importar outro fluxo só para leitura (o Início lê os resumos das outras abas); sem ciclos.

### 2.2 Como uma página combina dois módulos

```text
src/app/(time)/eventos/[eventoId]/comunicacao/page.tsx
  └─ carregarComunicacaoDoEvento(eventoId, agora)          @/fluxos/comunicacao
       ├─ bancoParaLeitura()                                @/fluxos/_base  (import do cliente sob demanda)
       ├─ criarRepositorioComunicacao(db).equipeDoEvento()  @/modules/comunicacao (lê convocacao/escala/pessoa/hospedagem)
       └─ situacaoDasCopys(...)                             @/modules/comunicacao (domínio puro)

src/app/(time)/eventos/[eventoId]/comunicacao/acoes.ts  ('use server')
  └─ marcarCopyComoEnviada(form)
       ├─ marcarCopyComoEnviadaSchema.safeParse(...)        @/modules/comunicacao
       ├─ usuarioAtual()                                     src/app/(time)/_servidor
       └─ registrarEnvioDaCopy({ ... , usuarioId })          @/fluxos/comunicacao
            └─ bancoParaEscrita() → transacao(tx => {
                 comunicacao.registrarEnvio(criarRepositorioComunicacao(tx), ...)   // mensagem
                 escala.registrarConvite(criarRepositorioEscala(tx), ...)           // convocacao → CONVIDADA
                 escala.concluirComunicacao(criarRepositorioEscala(tx), ...)        // evento → COMUNICADA
               })
```

Os repositórios passam a receber um **`Executor`** (`Db` ou a transação do Drizzle), definido em
`src/core/db/database.ts`: `type Executor = Db | Parameters<Parameters<Db["transaction"]>[0]>[0]`. Os repositórios atuais
(`criarRepositorioVagas(db)`) continuam funcionando: `tx.transaction` vira savepoint.

O import do cliente do banco continua **sob demanda** (`await import("@/core/db/client")`) dentro de
`src/fluxos/_base/banco.ts`, pelo mesmo motivo de `padrao.ts`: o build do Next não pode exigir `DATABASE_URL`.
É a única exceção documentada à regra de imports no topo.

### 2.3 Dono de cada tabela (quem escreve)

| Módulo | Escreve | Lê de outros (só consulta) |
|---|---|---|
| `eventos` (existe) | `evento` (dados: `expectativa_publico`, `publico_origem` só como `MANUAL` na tela, `pessoas_na_fila`, `local_id`, sincronização, e os marcadores `sem_voo` / `sem_hospedagem` da 0015, decididos na logística). `meta_turma` é só da sincronização. `local`, `tipo_evento` (menos `regra_vagas`) | — |
| `escala` (existe) | `escala`, `convocacao` (menos `carona_id`), `evento.status_escala` / `aprovado_por` / `aprovado_em`, `tipo_evento.regra_vagas` | `pessoa_evento`, `pessoa_funcao`, `disponibilidade`, `local`, `mensagem` (para COMUNICADA) |
| `comunicacao` (existe) | `mensagem`, `modelo_copy` | `convocacao`, `escala`, `evento`, `local`, `core.pessoa`, `pessoa_evento`, `hospedagem`, `quarto*`, `trecho_voo` |
| `disponibilidade` (novo) | `enquete`, `enquete_evento`, `disponibilidade` | `evento`, `core.pessoa`, `pessoa_evento` |
| `pessoas` (novo) | `pessoa_evento`, `pessoa_funcao`, `pessoa_veiculo` | `core.pessoa`, `convocacao` (histórico) |
| `logistica` (novo) | `pedido_sdc`, `trecho_voo`, `hospedagem`, `quarto`, `quarto_ocupante`, `hospedagem_pessoa` (0017), `carona`, `convocacao.carona_id`; e, quando a pessoa entra na escala já na lista de hotel, `convocacao.precisa_hotel` (`vincularHotelDaPessoa`, chamado pelo fluxo da escala) | `convocacao`, `evento`, `local`, `pessoa_evento` |
| `logistica` — acesso da SDC (0016) | `acesso_sdc` (a lista de e-mails da agência, pelo fluxo `@/fluxos/sdc`; só a líder); a SDC, na área dela, escreve em `pedido_sdc`, `trecho_voo`, `hospedagem` e cria `local` do tipo `HOTEL`, sempre pelo mesmo serviço do retorno | só `pedido_sdc`, `trecho_voo`, `hospedagem`, `quarto*`, `evento`, `local` e os **nomes** de `core.pessoa` (consultas próprias, docs/09 §15.4) |
| `custos` (novo) | `regra_custo`, `solicitacao_custo`, `deslocamento`, `custo_item`, `rota_cache`, `protocolo_sequencia` (pela função `eventos.proximo_protocolo()`) | `convocacao`, `evento`, `pessoa_veiculo`, `tipo_evento` |
| `src/core/db/registro-acao.ts` (infra) | `registro_acao` (chamado pelos repositórios de cada módulo, dentro da mesma transação) | — |

`core.*` é só leitura (ADR 0001, regra 3). O app **não cria pessoa**: "Incluir pessoa como staff" escolhe uma
`core.pessoa` existente e cria a `pessoa_evento` dela (ADR 0001, regra 1). O lint não verifica quem escreve em
qual tabela: isso fica na revisão de código (e, depois, num teste que procura `insert(`/`update(` por tabela).

### 2.4 Estrutura de pastas (alvo)

```text
src/app/(time)/
  _componentes/            painel.tsx + componentes da doc 08 §3 (Cabecalho, Cartao, Botao, Chip, Tabela, Campo, SecaoRecolhivel, ...)
  _servidor/               usuario-atual.ts, acao.ts (lerFormulario + ResultadoAcao), sem rota
  inicio/                  page.tsx
  eventos/[eventoId]/      layout.tsx (cabeçalho + abas), page.tsx (Resumo), acoes.ts
    escala/  comunicacao/  logistica/  custos/          page.tsx, acoes.ts, _componentes/
  escalas/                 page.tsx (lista), aprovacao/page.tsx
  comunicacao/             page.tsx (lista entre eventos)
  disponibilidade/         page.tsx, nova/, [enqueteId]/
  pessoas/                 page.tsx, [pessoaId]/
  logistica/               voos/, hospedagem/, caronas/, creditos/ (em breve)
  custos/                  page.tsx (+ ?protocolo=), nova/
  configuracoes/           regras-de-custo/, vagas/, modelos-de-copy/, locais/

src/fluxos/
  _base/                   banco.ts (bancoParaLeitura, bancoParaEscrita, transacao), erros.ts
  inicio/  eventos/  escalas/  comunicacao/  disponibilidade/  pessoas/  logistica/  custos/
  (cada pasta: index.ts + um arquivo por caso de uso; *.integracao.test.ts no banco local)
  (sem pasta "configuracoes": cada sub-tela usa o fluxo do módulo dono — custos, escalas, comunicacao, eventos)

src/modules/
  eventos/  escala/  comunicacao/            (existem)
  disponibilidade/  pessoas/  logistica/  custos/   (novos: domain/, repository/, service/, index.ts)

src/core/
  ambiente/                modoLocal(), escritaLiberada(), USUARIO_TESTE (id e nome)
  db/registro-acao.ts      registrarAcao(executor, entrada)
```

### 2.5 Padrão de server action

- Arquivo `acoes.ts` com `"use server"` ao lado da página. Assinatura para `useActionState`:
  `(estado: ResultadoAcao, form: FormData) => Promise<ResultadoAcao>`.
- `ResultadoAcao = { ok: true; mensagem?: string } | { ok: false; erro: string; campos?: Record<string, string[]> }`.
- Sequência fixa: `lerFormulario(form, schema)` (Zod; erro vira `campos`) → `usuarioAtual()` (nulo = "Escrita desligada
  neste ambiente") → fluxo → `revalidatePath` das rotas afetadas.
- **Schemas Zod ficam no `domain/` do módulo dono** (`<acao>Schema`), exportados pelo `index.ts`, e são reaproveitados
  nos testes. IDs com `z.uuid()` (o id de teste `7e57…-7000-8000-…` é UUID v7 válido para o Zod 4).
- Erros de domínio são classes (`TransicaoInvalidaError`, `VagasEsgotadasError`, `CopyDesatualizadaError`…) e o fluxo
  traduz para mensagem. Violação de `CHECK`/`UNIQUE` do Postgres vira mensagem genérica e vai para o log (pino), sem
  vazar SQL para a tela.

---

## 3. Guarda de escrita, usuário atual e "registrado pelo time"

### 3.1 Guarda de escrita (fail-closed)

`bancoParaEscrita()` em `src/fluxos/_base/banco.ts` é **o único caminho** para uma transação de escrita. Ela libera
o banco só se as três travas passarem; senão lança `EscritaDesligadaError`:

| Trava | Onde | O que verifica |
|---|---|---|
| 1. Modo local | `src/core/ambiente` (lê `config.EVENTOS_MODO`, já criado) | `EVENTOS_MODO === "local"` e `NODE_ENV !== "production"` |
| 2. Host local | `src/core/config` (o `refine` já existe) | `DATABASE_URL` aponta para `localhost`, `127.0.0.1` ou `[::1]` |
| 3. Marcador no banco | `bancoParaEscrita()` (consulta uma vez por processo e guarda o resultado) | `select current_setting('eventos.ambiente', true)` devolve `'local'` |

A trava 3 protege contra o caso "variáveis certas, banco errado" (ex.: túnel para a produção em localhost). O
`banco:local` grava o marcador com `ALTER DATABASE eventos_local SET eventos.ambiente = 'local'` (handoff para o
especialista de dados). Produção nunca tem esse parâmetro.

`escritaLiberada()` (travas 1 e 2, síncrona) é usada pelas páginas só para **esconder ou desabilitar** botões e mostrar
a faixa "Somente leitura: escrita desligada neste ambiente". A decisão de verdade é sempre a de `bancoParaEscrita()`.
Leitura (`bancoParaLeitura()`) não tem trava: o Calendário já lê produção hoje.

Testes obrigatórios (Vitest, sem banco): cada trava falhando sozinha recusa a escrita; as três passando liberam.

### 3.2 Usuário atual

- `USUARIO_TESTE = { id: "7e570000-0000-7000-8000-000000000001", nome: "Usuário de teste" }` em `src/core/ambiente`
  (o mesmo id que `scripts/banco-local/semear.ts` já grava em `core.usuario`).
- `usuarioAtual()` em `src/app/(time)/_servidor/usuario-atual.ts`: no modo local devolve `USUARIO_TESTE`; fora dele, `null`.
- Os fluxos **recebem** `usuarioId` como parâmetro (não leem cookie nem sessão). Vai para `aprovado_por`, `criado_por`,
  `confirmada_por`, `enviada_por`, `auditado_por`, `registrado_por` e `registro_acao.usuario_id`.
- O cabeçalho troca "Versão local, sem login" por "Versão local · Usuário de teste" (modo local) ou "Somente leitura".
- Login real (depois): `usuarioAtual()` passa a ler a sessão do Supabase Auth e o acesso de `core.perfil`. **Não basta
  trocar essa função** (revisão de segurança de 28/10): a guarda de escrita também bloqueia a produção, e será preciso
  redesenhar a guarda, a autorização por ação/objeto/polo e a segregação de funções (ver §12).
- Aprovação: sem perfis ainda, o mesmo usuário de teste monta e aprova. Não há bloqueio de "aprovar a própria escala".

### 3.3 "Registrado pelo time"

| Ação do staff/SDC | Onde grava | Marca |
|---|---|---|
| Confirmar / não poder na escala | `convocacao.status`, `respondida_em`, `motivo_recusa` | `convocacao.registrado_por` |
| Responder a enquete | `disponibilidade` (por evento) | `disponibilidade.registrado_por` |
| Enviar solicitação de custo (e corrigir e reenviar) | `solicitacao_custo` + `deslocamento` + `custo_item` | `solicitacao_custo.registrado_por` |
| SDC informar voo emitido / reserva | `pedido_sdc`, `trecho_voo`, `hospedagem` | `pedido_sdc.retorno_registrado_por` |

Regra: coluna preenchida = registrado pelo time (mostra o selo com o nome e a data); nula = feito pela própria pessoa
(portal futuro). Toda ação dessas também grava `registro_acao` com `em_nome_de_pessoa_id`.

---

## 4. Máquinas de estado

Cada máquina vira uma função pura no `domain/` do módulo dono, no formato
`transicao(atual, acao) → { para } | { erro }`, com `switch` exaustivo (caso `default` com `never`). O repositório
aplica com compare-and-set e grava `registro_acao`.

### 4.1 `evento.status_escala` (módulo `escala`)

Valores reais hoje: `SEM_ESCALA`, `RASCUNHO`, `APROVADA`, `COMUNICADA` (`evento_status_escala_check`) e
`evento_aprovacao_check`: `(status_escala IN ('APROVADA','COMUNICADA')) = (aprovado_em IS NOT NULL)`.
A migration 0004 acrescenta `AGUARDANDO_APROVACAO` e `DEVOLVIDA`; o `evento_aprovacao_check` não muda.

```mermaid
stateDiagram-v2
  [*] --> SEM_ESCALA
  SEM_ESCALA --> RASCUNHO: gerar vagas (sincronização ou "Montar escala")
  RASCUNHO --> AGUARDANDO_APROVACAO: enviar para aprovação
  DEVOLVIDA --> AGUARDANDO_APROVACAO: reenviar
  AGUARDANDO_APROVACAO --> APROVADA: aprovar (aprovado_por/em)
  AGUARDANDO_APROVACAO --> DEVOLVIDA: devolver (comentário opcional)
  APROVADA --> COMUNICADA: última pessoa ativa com copy de escalação enviada
  APROVADA --> RASCUNHO: reabrir (limpa aprovado_por/em)
  COMUNICADA --> RASCUNHO: reabrir (limpa aprovado_por/em)
```

| Ação | De | Pré-condições | Efeito |
|---|---|---|---|
| Gerar/recalcular vagas | `SEM_ESCALA`, `RASCUNHO`, `DEVOLVIDA` | evento não `CANCELADO`/`CONCLUIDO` | já existe em `gerarVagasDoEvento`; o conjunto `ESCALA_FECHADA` passa a incluir `AGUARDANDO_APROVACAO` |
| Editar escala (vagas, pessoas) | `RASCUNHO`, `DEVOLVIDA` | — | — |
| Enviar para aprovação | `RASCUNHO`, `DEVOLVIDA` | toda linha de vaga com número confirmado; sem pendência de fila (Confronto) | `AGUARDANDO_APROVACAO`; `registro_acao` ENVIADA |
| Aprovar | `AGUARDANDO_APROVACAO` | — | `APROVADA`, `aprovado_por`, `aprovado_em`; `registro_acao` APROVADA |
| Devolver | `AGUARDANDO_APROVACAO` | comentário opcional (até 1.000 caracteres) | `DEVOLVIDA`; comentário no `registro_acao` |
| Concluir comunicação | `APROVADA` | toda convocação ativa (não `RECUSADA`/`CANCELADA`) tem `mensagem` `ENVIADA` do modelo `ESCALACAO` | `COMUNICADA` (automático, na mesma transação do último envio) |
| Reabrir | `APROVADA`, `COMUNICADA` | motivo opcional | `RASCUNHO`, `aprovado_por`/`aprovado_em` nulos; convocações e mensagens ficam |

- Hipótese conservadora (ver §11): **qualquer mudança depois de aprovada exige reabrir** e aprovar de novo, inclusive
  trocar quem não pode. Em `AGUARDANDO_APROVACAO` a escala fica travada (a doc 08 sugere permitir edição; ver §11).
- Enviar com vagas sem pessoa é permitido; a aprovação mostra "N vagas sem pessoa" no resumo de atenção.
- `COMUNICADA` não volta para `APROVADA` quando uma copy fica desatualizada: a Comunicação e o Início mostram o alerta.
- Impacto no que já existe: `StatusEscala` e `SituacaoNoCalendario` (`eventos/domain/calendario.ts`), `rotuloDaSituacao`
  (o `never` acusa os valores novos), legenda e classes `.situacao-*` em `globals.css`. Fica na onda 0.

### 4.2 `convocacao.status` (módulo `escala`)

Sem `CHECK` hoje (tabela nascida no GH, que usa `ACEITA`/`RECUSADA`). A 0004 cria
`convocacao_status_check`: `SUGERIDA`, `CONVIDADA`, `ACEITA`, `RECUSADA`, `CANCELADA`.

```mermaid
stateDiagram-v2
  [*] --> SUGERIDA: pôr na vaga (escala editável)
  SUGERIDA --> [*]: tirar da vaga (apaga a linha)
  SUGERIDA --> CONVIDADA: copy de escalação enviada (convidada_em)
  CONVIDADA --> ACEITA: registrar "confirmou"
  CONVIDADA --> RECUSADA: registrar "não pode" (motivo opcional)
  ACEITA --> RECUSADA: mudou de ideia
  RECUSADA --> ACEITA: mudou de ideia
  CONVIDADA --> CANCELADA: tirar da escala (reaberta)
  ACEITA --> CANCELADA: tirar da escala (reaberta)
  CANCELADA --> SUGERIDA: pôr de volta (mesma linha, pelo UNIQUE escala+pessoa)
  RECUSADA --> SUGERIDA: pôr de volta
```

- **Ativa** = `SUGERIDA`, `CONVIDADA` ou `ACEITA`. Conta para a vaga; `RECUSADA` e `CANCELADA` liberam a vaga.
- Pôr na vaga trava a linha de `escala` (`FOR UPDATE`) e recusa se ativas ≥ `quantidade_vagas` (`VagasEsgotadasError`).
  Também recusa se a pessoa já está ativa em outra linha do mesmo evento ou num evento com datas sobrepostas (aviso na
  sugestão, erro na gravação).
- Tirar da vaga: `SUGERIDA` apaga a linha (nunca foi avisada); depois de avisada vira `CANCELADA` (guarda o histórico).
- Registrar resposta: só com a escala `APROVADA` ou `COMUNICADA`; grava `respondida_em`, `motivo_recusa`,
  `registrado_por` e `registro_acao` com `em_nome_de_pessoa_id`.
- `UNIQUE (escala_id, pessoa_id)` já existe: pôr de volta reaproveita a linha em vez de inserir outra.

### 4.3 `mensagem.status` e situação da copy (módulo `comunicacao`)

Valores reais: `status IN ('GERADA','ENVIADA','FALHOU','DESATUALIZADA')`, `canal IS NULL OR IN ('WHATSAPP','COPIADO')`.

Sem WhatsApp, só três valores são gravados: **`ENVIADA`** (canal `COPIADO`), **`DESATUALIZADA`** (um envio anterior
superado por um novo) e, no futuro, `GERADA`/`FALHOU` (fila do WAHA). "Copiar" não grava nada.

A **situação na tela** é calculada por uma função pura `situacaoDaCopy(copyAtual, ultimaEnviada)`:

| Situação | Regra |
|---|---|
| `FALTA_DADO` | `gerarCopy(...).pronta === false` → envio bloqueado, lista de `faltando` destacada |
| `PRONTA` | pronta e nenhuma mensagem `ENVIADA` deste modelo para a convocação |
| `ENVIADA` | última `ENVIADA` tem `dados_hash` igual ao atual |
| `DESATUALIZADA` | última `ENVIADA` tem `dados_hash` diferente do atual (reenviar) |
| `FALHOU` | reservado para o WAHA |

```mermaid
stateDiagram-v2
  [*] --> ENVIADA: marcar como enviada (canal COPIADO, enviada_em, enviada_por)
  ENVIADA --> DESATUALIZADA: novo envio do mesmo modelo para a mesma convocação
```

Marcar como enviada recebe o `dados_hash` que estava na tela. O fluxo gera a copy de novo; se o hash mudou, recusa
com `CopyDesatualizadaError` ("A copy mudou desde que você copiou. Copie de novo."). Se ainda falta dado, recusa.
Só com a escala `APROVADA`/`COMUNICADA` e convocação ativa. A 0004 acrescenta
`mensagem_enviada_check`: `status <> 'ENVIADA' OR (enviada_em IS NOT NULL AND canal IS NOT NULL)`.

### 4.4 `solicitacao_custo` — auditoria (módulo `custos`)

Valores reais: `status_auditoria IN ('PENDENTE','APROVADO','REPROVADO')`;
`status_financeiro IN ('AGUARDANDO_AUDITORIA','AGUARDANDO_PAGAMENTO','PENDENTE_CADASTRO','PAGO','REJEITADO')`;
`solicitacao_custo_pago_check`: `(status_financeiro = 'PAGO') = (pago_em IS NOT NULL)`.

```mermaid
stateDiagram-v2
  [*] --> PENDENTE: registrar solicitação (protocolo STF-AAAAMM-NNNN)
  PENDENTE --> APROVADO: aprovar → financeiro AGUARDANDO_PAGAMENTO
  PENDENTE --> REPROVADO: reprovar (motivo obrigatório) → financeiro continua AGUARDANDO_AUDITORIA
  REPROVADO --> PENDENTE: registrar correção e reenviar (recalcula)
  APROVADO --> PENDENTE: reabrir auditoria (só se financeiro = AGUARDANDO_PAGAMENTO) → AGUARDANDO_AUDITORIA
```

- Aprovar/reprovar grava `auditado_por`, `auditado_em`, `parecer` (motivo) e `registro_acao`. O `parecer` mostra a última
  decisão; o histórico completo fica no `registro_acao`.
- `PENDENTE_CADASTRO` (sem PIX) não é usado agora: o PIX está em `sensivel` (GH), que o Eventos não lê. Fica para o financeiro.
- `PAGO` e `REJEITADO` são do financeiro, fora do escopo: nenhuma tela desta rodada grava esses valores.

### 4.5 Pedido à SDC — voo e hospedagem (módulo `logistica`)

Valores novos (`pedido_sdc_situacao_check`): `PEDIDO`, `EMITIDO`, `ALTERADO`, `CANCELADO`.
"A pedir" (doc 08) **não é gravado**: é só um lembrete de quem está na escala com `deslocamento = 'VOO'` e sem pedido ativo.

**Nós solicitamos, a SDC compra (24/11/2026, migration 0015).** O pedido de voo é da **pessoa no evento** (`evento_id` +
`pessoa_id`) e não depende da escala, porque o voo é pedido até 3 meses antes, em geral antes de ela existir:
`registrarPedidoDeVoo({ eventoId, pessoaId, trechos, outraCompra? })` aceita qualquer evento futuro não cancelado e
qualquer pessoa ativa do staff (`core.pessoa.ativo` com `pessoa_evento`), sem exigir convocação nem deslocamento "Avião".
`convocacao_id` é um vínculo opcional: preenchido na hora se a pessoa já está na escala e, se ela entrar depois, por
`vincularPedidosDeVooDaPessoa` (chamado pelo fluxo `porNaVaga`, na mesma transação). A pessoa pode ter **mais de um
pedido ativo no mesmo evento** (o índice único `pedido_sdc_voo_ativo_unique` saiu): o serviço recusa o segundo com a
explicação, a não ser que venha `outraCompra` (a caixa "É outra compra para a mesma pessoa" do formulário).
Na hospedagem a ordem é a mesma: o time monta os quartos e pede; **o hotel entra no retorno da SDC** (§5.3).

```mermaid
stateDiagram-v2
  [*] --> PEDIDO: registrar pedido (gera referência)
  PEDIDO --> PEDIDO: alterar antes da emissão
  PEDIDO --> EMITIDO: registrar retorno da SDC (localizador, horários, valor)
  EMITIDO --> ALTERADO: time altera o pedido depois de emitido
  ALTERADO --> EMITIDO: registrar novo retorno da SDC
  PEDIDO --> CANCELADO: cancelar (motivo)
  EMITIDO --> CANCELADO: cancelar (motivo)
  ALTERADO --> CANCELADO: cancelar (motivo)
```

- `EMITIDO` exige, no serviço: voo com `localizador`, `companhia`, `numero_voo`, `partida_em` e `chegada_em` em cada
  trecho; hospedagem com `numero_reserva`. O banco garante `emitido_em` (ver §5.3).
- Janela de compra **D-90 por padrão, configurável** (24/11/2026): função pura
  `janelaDeCompra(dataDoEvento, hoje, diasDoAviso = 90)` → `FORA_DA_JANELA | NA_JANELA | ATRASADO`. Os dias do aviso vêm
  de `eventos.configuracao` (chave `dias_aviso_voos`, inteiro de 7 a 365; vazio ou inválido = 90) e são lidos pelo
  **fluxo** (`src/fluxos/logistica/aviso.ts`), que os passa ao domínio por parâmetro. O "atrasado" acompanha o aviso:
  `diasDoAtraso(diasDoAviso) = min(60, ⌊2/3 · diasDoAviso⌋)` (90 ou mais → 60; 45 → 30), para sempre sobrar um trecho
  "na janela". O aviso da tela é **por evento** (`eventosSemPedidoDeVoo`): evento que entrou no prazo, fora as
  Masterclasses, sem nenhum pedido de voo ativo e que o time não marcou como "não precisa de voo" (`evento.sem_voo`).
  Alimenta Voos e o Início. O marcador (e o `evento.sem_hospedagem`, o "Sem hospedagem" da planilha) é gravado pelo
  repositório do módulo `eventos`, dono da tabela, a partir do fluxo `dispensarLogisticaDoEvento`, com `registro_acao`
  (`SEM_VOO_MARCADO` / `SEM_VOO_DESFEITO` / `SEM_HOSPEDAGEM_MARCADO` / `SEM_HOSPEDAGEM_DESFEITO`); registrar o primeiro
  pedido de voo ou abrir a hospedagem do evento desfaz o marcador correspondente.
- Cancelar não apaga: o pedido continua na lista da SDC e na conciliação futura da fatura.

**Compra pela SDC e aprovação do pagamento (25/11/2026, migration 0016; docs/09 §15).** O fluxo da planilha: o time
solicita, a SDC registra a compra e o valor, o time aprova depois dizendo que usou.

- **Quem registra o retorno:** o time, em nome da SDC (como antes), ou a própria SDC na área `/sdc`
  (`registrarRetornoDeVooPelaSdc`, `registrarRetornoDeHospedagemPelaSdc`, mesmo serviço e mesmas validações). O serviço
  recebe `{ autor: { usuarioId } | { acessoSdcId }, instante }`; o pedido guarda `retorno_registrado_por` **ou**
  `retorno_registrado_pela_sdc`.
- **Corrigir a compra:** `EMITIDO` + registrar retorno continua `EMITIDO` (antes era recusado). Vale para a SDC enquanto
  o pagamento não foi aprovado e para o time sempre.
- **Pagamento** é um estado derivado (função pura `situacaoDoPagamento`, `domain/pagamento.ts`), não uma coluna:

```mermaid
stateDiagram-v2
  SEM_COMPRA --> A_APROVAR: compra registrada com valor (pedido EMITIDO)
  A_APROVAR --> A_APROVAR: SDC ou time corrige a compra
  A_APROVAR --> APROVADO: time aprova ("usamos, pode pagar")
  APROVADO --> A_APROVAR: time desfaz a aprovação ou corrige a compra
  APROVADO --> SEM_COMPRA: time altera o pedido (volta para a SDC comprar)
  A_APROVAR --> SEM_COMPRA: time altera o pedido
  SEM_COMPRA --> CANCELADO: cancelar
  A_APROVAR --> CANCELADO: cancelar
  APROVADO --> CANCELADO: cancelar (a aprovação cai)
```

- `podeAprovarPagamento`: só `A_APROVAR` (recusas `SEM_COMPRA`, `CANCELADO`, `JA_APROVADO`). `efeitoNaAprovacao(pedido,
  "TIME" | "SDC")`: com o pagamento aprovado a SDC não mexe; quando o time mexe, a aprovação cai e o serviço grava
  `APROVACAO_DESFEITA` além do registro da própria mudança. `aprovarPagamento` grava `PAGAMENTO_APROVADO`.
- `aprovacaoValeParaACompra(pedido, visto)`: a aprovação só vale para o valor e a versão (`atualizado_em`) que o
  aprovador viu; senão, "A compra mudou depois que você abriu a tela. Confira de novo."
- A SDC tem schemas próprios (`registrarCompraDeVooPelaSdcSchema`, `registrarReservaPelaSdcSchema`): lista fechada de
  campos, sem `cartaoEmbarqueUrl`, companhia de lista curta, textos sem link nem quebra de linha (docs/09 §15.4).
- `totaisDoPagamento`: quantidade e soma "a aprovar" e "aprovado" (Voos do time, área da SDC).

### 4.6 Quem precisa de hotel — sem depender da escala (25/11/2026, migration 0017)

"Precisamos que os hotéis também possam ser pedidos juntos com os voos, não apenas na escala." O hotel é pedido à SDC
até 3 meses antes do evento, quando a escala ainda não existe. Por isso "precisa de hotel" deixou de ser só da escala.

**Três origens, uma lista.** A lista de quem precisa de hotel num evento é a **união** (uma linha por pessoa, com as
origens que ela tem; funções puras em `domain/hotel.ts`, leitura em `precisamDeHotel` / `origensDoHotel`):

| Origem | Onde fica | Como entra | Na tela |
|---|---|---|---|
| `ESCALA` | `convocacao.precisa_hotel` (convocação principal ativa) | a caixa "Hotel" na linha da pessoa na escala, como antes | "da escala" |
| `VOO` | `pedido_sdc.precisa_hotel` (pedido de voo não cancelado) | "Também precisa de hotel" no Novo pedido de voo (marcada por padrão) ou no painel do pedido | "do pedido de voo" |
| `AVULSA` | `hospedagem_pessoa` | "Acrescentar pessoa" na tela de Hospedagem | "acrescentada aqui" |

Vale a mesma regra do pedido de voo para acrescentar: qualquer pessoa ativa do cadastro de staff, qualquer evento futuro
não cancelado. **Só quem está na lista entra em quarto**; a escala não é exigida.

**Regras de conflito entre origens** (uma regra só: *ninguém sai de um quarto sem alguém tirar*):

1. **Tirar uma origem à mão** (desmarcar "Hotel" na escala, desmarcar "Também precisa de hotel" no voo, "Tirar da lista"
   na Hospedagem) — `podeTirarOrigem`:
   - a pessoa tem outra origem → passa; ela continua na lista (e no quarto) pela outra;
   - era a única origem e ela **não** está num quarto → passa; ela sai da lista;
   - era a única origem e ela **está num quarto** → **recusado** ("…já está num quarto. Tire a pessoa do quarto em
     Hospedagem antes…"). É a recusa que já existia na escala, agora só quando a escala é a única origem.
2. **Origem que some por consequência** (a pessoa sai da escala — removida, cancelada ou recusou; o pedido de voo é
   cancelado) — `precisaManterComoAvulsa` / `manterNoQuartoSemOrigem`: se ela está num quarto e ficou sem nenhuma
   origem, **continua no quarto** e passa a constar como acrescentada na Hospedagem (`hospedagem_pessoa` + registro
   `HOSPEDE_MANTIDO_NO_QUARTO` com o motivo). A mensagem da ação avisa o time, que decide na Hospedagem se tira. Fora de
   quarto, ela só sai da lista. (Antes da 0017, apagar a convocação apagava o ocupante junto, em silêncio.)
3. **Entrar na escala depois** (`porNaVaga` → `vincularHotelDaPessoa`, na mesma transação, como os pedidos de voo): o
   quarto que a pessoa já tinha se liga à convocação principal (`quarto_ocupante.convocacao_id`) e, se ela já estava na
   lista por outra origem, a caixa "Hotel" da escala **nasce marcada**, para a escala mostrar o que já vale. O período
   próprio e o quarto não mudam.
4. **Segunda função / troca de principal:** o quarto é da pessoa no evento; `transferirLogisticaDaConvocacao` só troca o
   vínculo.

**Consumidores do ocupante** (todos por pessoa no evento): rooming list e texto do pedido de hospedagem, "Distribuir
por sexo", "Mover para…" e troca de lugar, período próprio, a copy de hospedagem (`comunicacao-repository.hospedagens`
casa a convocação com o quarto pela pessoa e pelo evento, e os colegas de quarto são todos os ocupantes) e a área
`/sdc` (nomes na lista de quartos; nenhum campo novo). Registros: `OCUPANTE_*` passam a levar `pessoaId`;
`HOSPEDE_ACRESCENTADO` / `HOSPEDE_RETIRADO` / `HOSPEDE_MANTIDO_NO_QUARTO` são do evento (entidade `EVENTO`, com a
pessoa em `em_nome_de_pessoa_id`); `HOTEL_MARCADO` / `HOTEL_DESMARCADO` são do pedido de voo.

### 4.7 Masterclass (turnê) e data real da solicitação e da compra (25/11/2026, migration 0019)

A planilha do time tem abas próprias para Masterclass (VOOS MASTERCLASS e HOSPEDAGEM MASTERCLASS). Masterclass é evento do
tipo `MC` (uma palestra); o que muda é o voo.

**Turnê: o menor modelo.** Na Masterclass a pessoa vai para a **primeira** palestra e volta da **última**, passando por
várias no meio. O pedido de voo **continua sendo de um evento** — a primeira palestra (`pedido_sdc.evento_id`, onde a ida
chega) — e ganha um **evento da volta opcional** (`pedido_sdc.evento_volta_id`, a última palestra, de onde a volta sai).
Uma palestra só (ou a mesma na ida e na volta) = sem evento da volta. As palestras do meio não entram no pedido. Tudo o
mais (trechos, situação, compra, aprovação, "também precisa de hotel", que vale para a primeira palestra) é igual ao voo
de evento. Função pura `validarTurne` (`domain/turne.ts`): com volta por outra palestra, as duas pontas são Masterclass,
a última não vem antes da primeira e não está cancelada. O banco reforça: evento da volta só em pedido de voo e
diferente do evento do pedido (`pedido_sdc_evento_volta_check`). `alterarPedido` não troca a última palestra (para
isso, cancela-se e pede-se de novo).

- **Recorte "Eventos | Masterclass"** (`recorteDaLogistica`, `?recorte=masterclass`; `EventoDaLogistica.masterclass`):
  Voos, Hospedagem e as duas telas da SDC separam os dois lados, como as abas da planilha. Com um evento escolhido,
  vale o recorte dele. Em Voos, o recorte de Masterclass mostra uma tabela por mês (pela data da primeira palestra) com
  "Local 1ª palestra" e "Local última palestra" no lugar da escala/evento e a coluna "Pagamento".
- **Período:** na turnê vale a data da **última** palestra: o pedido fica nas listas (do time e da SDC) e aceita a
  compra da SDC até ela passar. Filtrando por evento, a turnê aparece na primeira e na última palestra.
- **Aviso de voos por evento:** continua sem as Masterclasses (nada mudou).
- **Hospedagem de Masterclass:** já funcionava com o que existe desde a 0017 e continua sem modelo próprio — uma
  hospedagem por palestra (datas de entrada e saída), quem dorme entra pela lista de hotel sem escala ("Acrescentar
  pessoa" ou "Também precisa de hotel" no voo), pedido à SDC e retorno com hotel, valor e forma de pagamento. O
  palestrante precisa estar no cadastro de staff (a mesma regra do voo). A **"pré-reserva"** da planilha é a situação
  `PEDIDO` (pedido feito à SDC, ainda sem emissão): não há situação nova.

**Data real.** "Solicitação" e "Compra" eram sempre a hora do lançamento. Agora cada pedido tem `data_solicitacao`
(dia em que foi feito à SDC) e `data_compra` (dia em que ela comprou), informados por quem lança, para compras antigas
(da planilha) e compras feitas fora do sistema. `dataRealDoLancamento` (pura): sem data informada vale hoje (fuso de São
Paulo); **não aceita data futura**; a **compra não pode ser antes da solicitação** (também `CHECK` no banco). O time
informa as duas; a SDC, só a da compra. `solicitado_em`, `emitido_em` e o `registro_acao` continuam com a hora real do
lançamento (a data informada vai em `dados.dataSolicitacao` / `dados.dataCompra`). Corrigir a compra regrava a data;
pedido `ALTERADO` guarda a data da compra anterior (como o `emitido_em`), e a SDC a vê vazia.

**Forma de pagamento também no voo** (a planilha anota "Faturado SDC" por voo): `pedido_sdc.forma_pagamento` passa a
ser gravada no retorno de voo (opcional; obrigatória só na hospedagem), pelo time e pela SDC, com a mesma validação de
texto (uma linha, sem link).

### 4.8 Pedido de voo sem aeroporto (26/11/2026, migration 0020)

"Pedido de voo: tirar qual aeroporto." O time deixa de informar aeroporto. **Pede por cidade:** de onde a pessoa sai e
a cidade do evento, em texto ("Porto Alegre (RS)"). **Quem escolhe o aeroporto é a SDC**, que informa o código (3
letras, opcional) ao registrar ou corrigir a compra; o time, registrando em nome dela, informa do mesmo jeito.

- **Modelo:** `trecho_voo.origem_cidade` e `destino_cidade` (texto); `origem_iata` e `destino_iata` passam a ser
  opcionais. Cada ponta do trecho tem a cidade ou o aeroporto (`trecho_voo_pontas_check`). Pedido novo nasce com as
  cidades e sem aeroporto. **Pedido anterior à 0020 fica como está** (só aeroporto, sem cidade): a migration não mexe em
  nenhuma linha, e as telas mostram o aeroporto quando não há cidade.
- **Sugestões do formulário:** a cidade de origem vem do cadastro da pessoa (`pessoa_evento.cidade` e `uf`) e a do
  evento, do local do evento; as duas são editáveis e obrigatórias (2 a 80 caracteres, uma linha, sem link: a cidade
  vai para a SDC e pode ir para a copy do staff). Na ida, origem = cidade da pessoa e destino = cidade do evento; a
  volta inverte. Na **turnê de Masterclass** a volta sai da cidade da **última** palestra, que tem um campo próprio.
  Origem e destino de um trecho não podem ser a mesma cidade (`mesmaCidade`: sem maiúsculas, acentos e pontuação).
- **O que aparece** (`domain/pedido.ts`): `rotaDoTrecho` dá, em cada ponta, o aeroporto quando há e a cidade quando
  não ("Porto Alegre (RS) → Manaus (AM)" e, depois da compra, "POA → MAO"); é o que vai na tabela de Voos e na copy do
  staff. `rotaPorExtenso` (texto de "Copiar pedido") diz as cidades e, quando já há, os aeroportos. O painel do pedido
  e a área da SDC mostram as cidades e, numa linha própria, os aeroportos.
- **O aeroporto ao longo do pedido** (funções puras): na compra, vale o que foi informado; em branco, a ponta fica sem
  aeroporto, a não ser que o trecho não tenha cidade (pedido antigo), em que fica o que ele já tinha
  (`aeroportoAoRegistrar`). Ao alterar o pedido, o aeroporto de uma ponta continua se a cidade dela não mudou (ou se o
  trecho ainda não tinha cidade) e sai se mudou (`aeroportoAoAlterar`). Dois aeroportos iguais num trecho são
  recusados pelo schema, pelo serviço e pelo `CHECK`.
- **Turnê e outras regras:** `validarTurne` e as demais regras de `domain/turne.ts` nunca compararam aeroportos
  (comparam eventos e datas): não mudaram. A única comparação de aeroporto era "origem diferente do destino", que agora
  vale para as cidades no pedido e para os aeroportos na compra.
- **SDC:** o que ela recebe ganhou `origemCidade` e `destinoCidade` de cada trecho (a cidade do trecho, nunca o
  endereço da pessoa); o que ela grava ganhou `origemIata` e `destinoIata` (docs/09 §15.4).

### 4.9 Trilhas da escala e prazos (30/11/2026, migration 0023)

O evento passa a ter **até duas trilhas**, cada uma com os seus prazos. Os marcos são contados do **começo do evento**,
em dias corridos, no dia de São Paulo (o prazo vale até o fim do dia):

| Trilha | Quem | Liberação | Envio (quem monta) | Aprovação (a líder) |
|---|---|---|---|---|
| `COM_VOO` | quem vai de avião | D-100 | D-95 | D-90 |
| `SEM_VOO` | os demais | D-40 | D-37 | D-35 |

- **Decisões do Vitor (30/11/2026):** vale esta leitura dos marcos (D-100 é a liberação, não o prazo de quem monta);
  **Masterclass fica fora** (não tem trilha, prazo nem aprovação: segue a §4.1); o pedido de voo continua podendo ser
  feito antes da escala (§4.5), e a aprovação da trilha com voo passará a gerar os pedidos que faltam; os indicadores de
  prazo vão para abas por perfil na Dashboard. O prazo da agência ainda não foi definido.
- **Modelo:** `eventos.trilha_escala` (`evento_id`, `tipo`, `status`, `enviada_em/por`, `aprovada_em/por`; uma linha por
  evento e tipo). Status: `EM_MONTAGEM`, `AGUARDANDO_APROVACAO`, `DEVOLVIDA`, `APROVADA`. **Trilha sem linha está em
  montagem**: a linha nasce quando a escala é enviada pela primeira vez. As datas dos marcos **não são gravadas**:
  saem de `evento.inicio` e dos dias configurados, então mudar a data do evento muda os marcos sem migração de dado.
- **Dias configuráveis:** chaves em `eventos.configuracao` (`prazo_com_voo_liberacao`, `prazo_com_voo_envio`,
  `prazo_com_voo_aprovacao`, as três de `prazo_sem_voo_*` e `prazo_dias_de_atencao`). Sem valor vale o padrão do código.
  Os três marcos de uma trilha valem juntos: faltando um, ou fora de ordem, a trilha inteira fica no padrão
  (`prazosConfigurados`). Ainda não há tela para editar.
- **De quem é cada trilha:** pelo deslocamento da convocação **principal** da pessoa no evento. `VOO` → com voo; outro
  deslocamento → sem voo; **sem deslocamento informado não é "sem voo"**: fica sem classificação e aparece como
  pendência (`semClassificacao`), contando por enquanto na trilha sem voo.
- **Quando a trilha existe** (`trilhaAplicavel`): a sem voo, sempre. A com voo, quando alguém da escala vai de avião ou
  quando o evento ainda pode precisar de voo (não está marcado "não precisa de voo" e não é do polo de casa, como no
  aviso de voos). Trilha que não se aplica não gera pendência.
- **Estado e prazo são coisas separadas** (`situacaoDaTrilha`). Estado: não se aplica, aguardando liberação, pendente
  de criação (liberada, sem ninguém), em preenchimento, aguardando aprovação, não aprovada, aprovada. Situação de
  prazo da etapa que falta: no prazo (faltam mais de 2 dias), atenção (de 2 a 0) e atrasado. Uma trilha pode estar
  aguardando aprovação **e** atrasada. Antes da liberação não há pendência. A devolução **não reinicia** o prazo: volta
  para quem monta com o prazo de envio original. Evento cadastrado depois de um marco já nasce liberado e atrasado
  pelos dias reais. Evento cancelado ou terminado fica sem pendência.
- **Nesta fase a escala continua sendo enviada e aprovada por inteiro.** `evento.status_escala` segue valendo para as
  telas, e cada ação do evento (enviar, aprovar, não aprovar, reabrir) é levada para as duas trilhas na mesma transação
  (`service/aprovacao.ts`, `levarParaAsTrilhas`). `COMUNICADA` é do evento: para a trilha, continua aprovada.
- **Histórico:** cada trilha ganha a sua linha em `registro_acao` (entidade `TRILHA_ESCALA`). Quando a ação conclui uma
  etapa, `dados` guarda `etapa`, `prazo`, `noPrazo` e `diasDeAtraso` **do dia em que aconteceu**: o atraso continua
  visível depois de resolvido, mesmo que a data do evento ou os dias configurados mudem depois.
- **Carga da 0023:** escalas que já saíram da montagem ganham as duas trilhas no status do evento, com a aprovação do
  evento e o último envio do histórico. Em montagem, Masterclass e evento apagado ficam sem linha.
- **Leitura:** `carregarTrilhasDoEvento(eventoId, agora)` em `@/fluxos/escalas`. Nenhuma tela usa ainda.
- **Próximas fases:** montar, enviar e aprovar por trilha (com `status_escala` virando resumo); aprovação da trilha
  liberando voo e hotel para a agência e o estado "escala e logística concluídas"; Painel de controle e Dashboard por
  prazo; notificações; mudança de data, cancelamento e troca de pessoa depois da aprovação.

### 4.10 Enviar, aprovar e reabrir por trilha (30/11/2026, sem migration)

A fase 2 das trilhas: cada trilha anda sozinha e `evento.status_escala` vira o **resumo** delas.

- **Ações por trilha** (`service/aprovacao.ts`): `enviarTrilha`, `aprovarTrilha`, `devolverTrilha` (o **motivo é
  obrigatório**) e `reabrirTrilha`. Transições em `transicaoDaTrilha`: em montagem ou não aprovada → com a líder →
  aprovada ou não aprovada; aprovada → em montagem (reabrir). Não aprovar não reinicia o prazo de envio.
- **Resumo do evento** (`statusDoEvento`): não aprovada se alguma trilha voltou; com a líder se alguma espera; aprovada
  só com **todas as que contam** aprovadas (comunicada continua comunicada); senão, em montagem. A aprovação do evento
  (`aprovado_por/em`) é a da última trilha aprovada e é limpa quando a escala deixa de estar aprovada. Como as copys só
  saem com a escala aprovada, **a comunicação espera as duas trilhas**.
- **Qual trilha conta** (`trilhaContaNoEvento`): a sem voo, sempre. A com voo, quando alguém da escala vai de avião ou
  quando ela já saiu da montagem. Evento em que ninguém voa não fica preso esperando uma trilha vazia: o prazo dela
  continua como pendência na tela (até marcarem "não precisa de voo"), mas não impede a aprovação. Por isso entrar ou
  sair gente de avião refaz o resumo (`recalcularStatusDoEvento`, registrado como `STATUS_RECALCULADO`).
- **Ações "da escala"** (sem trilha: `enviarParaAprovacao`, `aprovarEscala`...): continuam existindo e valem para todas
  as trilhas que podem fazer aquela transição. Masterclass segue sem trilha, com a escala inteira.
- **Trava por trilha na montagem** (`service/montar-escala.ts`): as vagas mudam enquanto **alguma** trilha está em
  montagem; pôr ou tirar alguém exige a trilha daquela pessoa em montagem ou não aprovada. Trocar o deslocamento de ou
  para Avião muda a pessoa de trilha, então as **duas** precisam estar em montagem. Montagem e hotel continuam livres,
  menos com a trilha da pessoa na mão da líder. Quem entra pelo bloco com voo já entra marcado como Avião
  (`porNaVaga` com `deslocamento: "VOO"`); quem volta para a escala não herda o deslocamento antigo.
- **Envio:** as conferências de vagas são as da escala inteira; a trilha precisa ter ao menos uma pessoa. Vaga aberta
  e gente sem deslocamento não impedem (a tela pede confirmação).
- **Histórico:** cada ação grava a linha da escala do evento (com `dados.trilhas`) e uma linha por trilha
  (`TRILHA_ESCALA`), como na §4.9.
- **Leituras:** `carregarTrilhasDoEvento` (estado, marcos, etapas feitas e motivo da devolução de cada trilha),
  `equipePorTrilha` (a equipe em dois blocos, por função) e `carregarAprovacaoPorTrilha` (a fila da líder e as trilhas
  com gente que ainda não foram enviadas e já estão com o envio vencendo).
- **Ainda não faz** (fase 3): aprovar a trilha não gera pedido de voo nem libera hotel para a agência.

### 4.11 Liberação para a agência: voo previsto, andamento e evento concluído (30/11/2026, migration 0024)

A fase 3 das trilhas. Decisões do Vitor (30/11/2026): **quem monta preenche o voo antes** e a aprovação manda para a
agência; no hotel a aprovação **só sinaliza** (pedir a hospedagem continua livre, como na §4.6); a agência informa
**andamento e impedimento**; e o evento fica **concluído** com trilhas aprovadas, voos emitidos e hotel reservado.

- **Voo previsto** (`eventos.voo_previsto`, um por pessoa no evento): cidade de saída e de chegada, ida, volta
  (opcional), preferência de horário e observação. **Não é pedido e a agência não vê.** Só para quem está na escala
  como Avião, sem pedido de voo ativo, e com a trilha com voo em montagem ou não aprovada
  (`fluxos/logistica/voos-previstos.ts`). O formulário sugere ida na véspera, volta no último dia e a cidade do
  cadastro (`vooSugerido`).
- **Envio:** a trilha com voo só é enviada com o voo de todo mundo preenchido, previsto ou já pedido
  (`quemEstaSemDadosDeVoo`): "Preencha o voo de … antes de enviar a trilha com voo." A ação da escala inteira
  (`enviarParaAprovacao`) não faz essa conferência.
- **Aprovação:** aprovar a trilha com voo (ou a escala inteira) chama `liberarVoosDaTrilha` na mesma transação: o voo
  previsto de quem não tem pedido vira `pedido_sdc` pelo serviço de sempre (`registrarPedidoDeVoo`), com a data da
  aprovação, e a linha de `voo_previsto` é apagada. Quem já tinha pedido (feito por fora da escala) fica com ele.
  **Repetir não duplica:** depois da primeira vez não há mais voo previsto, e quem tem pedido é pulado.
- **Andamento na agência** (`pedido_sdc.andamento`, `andamento_em`, `andamento_motivo`): `EM_ANDAMENTO` ("estou
  cuidando") ou `IMPEDIDO` (com motivo obrigatório, de 3 a 500 caracteres). Só enquanto o pedido espera a compra
  (`PEDIDO` ou `ALTERADO`; o banco garante). A agência informa pela área dela (`fluxos/sdc`, pela referência do
  pedido) e o time pode informar em nome dela. **Qualquer mudança do pedido limpa o andamento** (alterar, registrar a
  compra, cancelar: `mudarPedido`). Histórico: `ANDAMENTO_INFORMADO`, `IMPEDIMENTO_INFORMADO` (o motivo vai no
  comentário) e `ANDAMENTO_LIMPO`. As listas de pedidos do time e da agência passam a trazer os dois campos.
- **Evento concluído** (`carregarConclusaoDoEvento`, `logisticaConcluida`): todas as trilhas que contam aprovadas
  (Masterclass: a escala concluída), todo mundo de avião com todos os pedidos emitidos e, se alguém precisa de hotel
  (as três origens da §4.6) e o evento não está marcado como sem hospedagem, cada pessoa num quarto de hospedagem com a
  reserva registrada pela agência. É calculado na hora, não é coluna. Evento cancelado nunca está concluído.
- **Telas** (aprovadas pelo Vitor em 30/11/2026, docs/08 §4, §5, §6.2, §6.3, §10.1, §10.2 e §10.5): o voo na Montar
  escala (`salvarVooPrevisto`, `removerVooPrevisto`, permissão `escala.montar`), "Ao aprovar, vai para a agência" na
  fila da líder (`carregarAprovacaoPorTrilha().paraAAgencia`; por isso "voo sem pedido" deixou de ser ponto de atenção
  da fila), os botões da agência (`informarAndamentoAcao`), o bloco "Escala e logística" no Resumo, o impedimento no
  Painel de controle (item `pedidos-com-impedimento` de `resumoParaInicio`) e o selo da trilha na Hospedagem
  (`carregarHospedagem().trilhaDe`, só aviso).

### 4.12 Quadro das trilhas: Painel de controle e Dashboard por prazo (30/11/2026, sem migration)

A fase 4 das trilhas (docs/08 §4 e §4.3 a §4.6). Não cria estado nem tabela: é leitura sobre o que as fases 1 a 3
já gravam. Uma leitura só alimenta o Painel de controle e o Dashboard, para os dois mostrarem os mesmos números.

- **Quadro** (`criarRepositorioTrilhas().quadro`, `montarQuadro`, `carregarQuadroDasTrilhas` em `fluxos/escalas`):
  os eventos que ainda não terminaram, fora Masterclass, cancelados e concluídos, com as duas trilhas, as pessoas de
  cada uma (quem não tem deslocamento informado conta na sem voo), os voos que faltam preencher, os emitidos, o hotel
  e os pedidos abertos. Cada trilha que se aplica sai com o estado (§4.9) e o prazo da etapa que falta. Evento sem
  código entra (o Início é que tira as linhas dele).
- **Operacional** (`numerosDoOperacional`, `trilhasDoOperacional`): os estados não se sobrepõem (para criar, em
  preenchimento, não aprovada, aguardando liberação) e o prazo de envio é outro recorte das mesmas trilhas.
- **Tático** (`numerosDoTatico`, `trilhasDoTatico`): aguardando aprovação pelo prazo da líder e, à parte, **em risco**
  (`emRisco`): trilha editável, que conta para a aprovação do evento, ainda não enviada, com o prazo da líder em
  atenção ou vencido.
- **Gestão** (`gestaoDosEventos`, `eventoConcluido`): eventos distintos com escala pendente, com escala atrasada, com
  logística pendente e concluídos. `eventoConcluido` repete, sobre a linha do quadro, a regra de
  `carregarConclusaoDoEvento` (§4.11); mudar uma pede mudar a outra.
- **Histórico** (`criarRepositorioTrilhas().etapasFeitas`, `cumprimentoDosPrazos`): vem de `registro_acao` com
  entidade `TRILHA_ESCALA` (ações `ENVIADA_APROVACAO`, `APROVADA`, `DEVOLVIDA`), que desde a §4.10 guarda em `dados` a
  etapa, o prazo que valia e se foi cumprido. O período é o dia em que a etapa foi feita (`criado_em`, São Paulo), não
  a data do evento. Cada trilha conta uma vez por ação no período (a primeira). Registro sem prazo conta no total, mas
  não no percentual; sem nada para medir, `percentualNoPrazo` devolve nulo ("sem dados").
- **Agência** (`criarConsultaIndicadores().pedidosDaAgencia`, `montarIndicadoresDaAgencia`, em `modules/indicadores`):
  pedidos não cancelados. Sem `inicio` e `fim`, dos eventos que ainda vão acontecer (o fim em São Paulo é hoje ou
  depois; na turnê de Masterclass, a última palestra). `periodo` e `ref` são ignorados (`lerIntervalo` com
  `mesAno: false`): um link só com mês/ano fica no mesmo padrão. Com início e fim válidos, a **mesma** SELECT corta
  no `WHERE` pela data de referência, inclusive evento já encerrado. Nesta tela o campo é `dataInicio` (início do
  evento em `America/Sao_Paulo`). `dataSolicitacao` fica no repositório para Custos e Voos, que ainda não usam o
  seletor e podem ligar `mesAno: true`. Datas inválidas não viram filtro.
  A carga continua em duas ondas: `opcoes()` (polos, tipos e funções em paralelo) e, depois, uma SELECT de pedidos.
  Os números saem dessas linhas (`filtrarPedidosDaAgencia` só repete a regra em memória). Sem prazo da agência
  definido, mede só o tempo em aberto.
- **Painel de controle** (`fluxos/escalas/inicio.ts`): os itens `trilhas-a-enviar` e `trilhas-a-aprovar` trazem uma
  `LinhaDaFila` por trilha, com `trilha: { tipo, etapa }` e `tom` (a cor pela regra dos prazos: o dia do prazo é
  atenção, não atraso). `trilhas-liberam-em-breve` não é pendência (quantidade 0, só `agenda`). A logística entrega
  `pedidos-com-a-agencia` (só o número do topo). `montarInicio` tira da fila as trilhas de evento sem código e a linha
  "sem pedido de voo" de quem já tem a trilha com voo pendente.

### 4.13 Avisos dentro do sistema (01/12/2026, migration 0025)

A fase 5 das trilhas (docs/08 §4.7). Decisões do Vitor (01/12/2026): os avisos ficam **dentro do sistema** (sino; e-mail
e WhatsApp ficam para depois); os de quem monta vão para **todo o time** e os de aprovação para a líder (não há
responsável por evento); cada prazo tem **três lembretes** (faltando os dias de atenção, no dia e no dia seguinte) e para.

- **Um aviso por público, lido por pessoa.** `eventos.aviso` guarda o aviso uma vez, com a audiência (`TIME`, `LIDER`,
  `TIME_E_LIDER` ou `AGENCIA`); `eventos.aviso_lido` guarda quem leu (alguém do time ou da agência). É assim porque o
  worker, que gera os avisos de prazo, não enxerga a lista de usuários (só lê `core.polo`). Quem lê é resolvido na
  consulta: os perfis de quem entrou dizem quais audiências ele vê (`audienciasDoLeitor`).
- **Sem repetição:** `chave` é única. Os de prazo levam o prazo na chave (`prazo:<evento>:<trilha>:<etapa>:<data>:<marco>`):
  se a data do evento mudar, o prazo novo tem os lembretes dele. Os de ação levam o instante: reenviar avisa de novo.
- **Quem fez não recebe:** `autor_usuario_id` tira o aviso da lista de quem fez a ação.
- **Avisos de ação** (`fluxos/avisos/emitir.ts`), gravados na mesma transação da ação: trilha enviada (líder), aprovada
  e não aprovada (time), pedidos liberados para a agência (os voos da trilha aprovada, voo ou hospedagem pedidos à
  parte) e impedimento informado pela agência (time e líder). As ações da escala inteira avisam só das trilhas que
  mudaram (`comAvisoDasTrilhas`).
- **Avisos do dia** (`jobs/avisos-do-dia`, todo dia às 6h de São Paulo, `gerarAvisosDoDia`): trilha que liberou (no dia
  ou no seguinte; o que já estava liberado antes não gera aviso atrasado), os três lembretes de cada prazo e evento que
  ficou concluído. Lê o quadro das trilhas (§4.12) com `semNomes`, que é o que o papel do worker enxerga.
- **Ligar e desligar:** `eventos.configuracao`, chave `aviso_<tipo>` com o valor `nao` (sem a chave, ligado). Desligar
  vale dali em diante; o que já saiu continua no sino.
- **Guarda:** avisos com mais de 90 dias são apagados pelo job, com as marcas de lido. Aviso não é histórico: o que
  aconteceu continua em `registro_acao`.
- **Marcar como lido não entra no histórico** (exceção registrada na docs/09 §7.2): passa pelas travas de escrita
  (`bancoParaEscrita`), mas fora de `transacao`. Com a escrita desligada o aviso abre do mesmo jeito, só não fica lido.
- **Privilégios (0025):** o app grava e apaga avisos e marcas de lido; a leitura só lê; o worker grava e apaga avisos e
  passa a ler `trilha_escala`, `pedido_sdc`, `voo_previsto`, `hospedagem`, `hospedagem_pessoa`, `quarto`,
  `quarto_ocupante` e `configuracao`. Não escreve em nenhuma delas e continua sem ler o core.

### 4.14 Exceções: reabrir, pedidos para revisar, data alterada e evento cancelado (01/12/2026, migration 0026)

A fase 6 das trilhas (docs/08 §6.2, §10.6 e §5). Decisões do Vitor (01/12/2026): trocar gente depois da aprovação é
**reabrir a trilha** (com motivo); pedido à agência que deixa de valer é **só sinalizado** (nada é cancelado sozinho);
quando a data do evento muda, **a aprovação continua valendo**.

- **Reabrir pede o motivo.** `reabrirTrilha` e `reabrirEscala` recusam sem motivo ("Escreva o motivo para reabrir.",
  mínimo de 3 letras), no serviço e no schema da ação. O motivo vai para o `registro_acao` e para o aviso
  `TRILHA_REABERTA` (time). `detalhes()` das trilhas devolve `reabertura {em, motivo, por}` enquanto a trilha não é
  aprovada de novo: é o que acende "Alterada depois da aprovação" na tela. O prazo de envio não recomeça.
- **A marca "Revisar"** são três colunas em `eventos.pedido_sdc`: `revisar_motivo` (`SAIU_DA_ESCALA`, `DEIXOU_DE_VOAR`,
  `DATA_DO_EVENTO_MUDOU`, `EVENTO_CANCELADO`), `revisar_detalhe` (o que mudou, até 300 letras) e `revisar_em`. O CHECK
  `pedido_sdc_revisar_check` exige motivo e data juntos, motivo da lista e nenhuma marca em pedido cancelado. A marca
  não muda a situação nem a versão (`atualizado_em`) do pedido.
- **Quem marca:** tirar a pessoa da escala (`tirarDaVaga`, quando ela não fica em outra função do evento) e trocar o
  deslocamento de avião para outro (`atualizarConvocacao`) marcam os pedidos de voo ativos dela, na mesma transação, e
  devolvem `pedidosParaRevisar` (as referências) para a tela avisar. A sincronização marca os do evento inteiro quando
  a data muda ou o evento é cancelado (abaixo).
- **Quem tira a marca:** o time, de três jeitos: **alterar** o pedido, **cancelar** o pedido ou **manter como está**
  (`manterPedido`, justificativa obrigatória, registro `REVISAO_MANTIDA`). Alterar e cancelar passam a avisar a agência
  no sino (`PEDIDO_ALTERADO`, `PEDIDO_CANCELADO`). Evento que deixa de estar cancelado perde sozinho a marca
  `EVENTO_CANCELADO`. A marca entra no histórico como `REVISAO_PEDIDA`.
- **O que a agência vê:** `revisarMotivo` e `revisarDetalhe` entram na lista fechada do que ela recebe (docs/09 §15):
  um aviso no cartão do pedido. Só no `EVENTO_CANCELADO` a compra fica **suspensa** (`compraSuspensa`): o serviço recusa
  o registro da compra e da reserva feito por ela ("a compra está suspensa até o time de eventos decidir"). Nos outros
  motivos ela vê o aviso e pode comprar.
- **Sincronização com o IAM Control** (`jobs/excecoes-do-evento.ts`): `salvarEventoDaTurma` compara o que tinha com o
  que chegou e devolve `excecao {data: {de, para} | null, cancelou, voltou}` (dias em São Paulo; mudar só a hora não
  conta). O job passa `aoMudar`, que roda **na mesma transação que grava o evento**: se a marca ou o aviso falhar, a
  mudança do evento também não é gravada, a turma entra em `falhas` e a próxima rodada encontra a exceção de novo.
  - **Data alterada:** registro `DATA_ALTERADA` no evento (origem SISTEMA, com `de` e `para`; antes a data era trocada
    sem registro), marca `DATA_DO_EVENTO_MUDOU` em todos os pedidos ativos do evento, com "Era de 10/04 a 12/04, agora
    é de 17/04 a 19/04.", e aviso `DATA_DO_EVENTO_MUDOU` (time). As trilhas não mudam de estado; os prazos das etapas
    que faltam saem da data nova (são calculados na leitura) e os lembretes do prazo novo têm chave própria (§4.13).
  - **Cancelado:** registro `EVENTO_CANCELADO`, marca `EVENTO_CANCELADO` nos pedidos ativos (vale sobre a marca da
    data), aviso `EVENTO_CANCELADO` para a agência (só se ela tem pedido do evento) e `PEDIDO_PARA_REVISAR` para o time.
  - **Voltou a valer:** registro `EVENTO_REATIVADO` e a marca `EVENTO_CANCELADO` sai.
- **Leituras:** `carregarPedidosParaRevisar({eventoId?})` (Voos, Hospedagem, Resumo do evento e bloco da trilha),
  `carregarExcecoesDoEvento` (a faixa do Resumo: a última mudança de data, com os prazos antes e depois, enquanto houver
  pedido para revisar por causa dela ou por 30 dias) e a linha `pedidos-para-revisar` do Painel de controle (uma por
  evento, em Voos, sempre em "Hoje").
- **Privilégios (0026):** o worker ganha `UPDATE` só nas três colunas da marca (`GRANT UPDATE (revisar_motivo,
  revisar_detalhe, revisar_em)`), com a política `app_eventos_worker_revisar`. Não muda situação, valor nem versão do
  pedido, e continua sem apagar.

### 4.15 Turma de controle e turma de mentoria não são eventos (01/12/2026, sem migration)

A sincronização ignora, com o motivo `TURMA_DE_CONTROLE` (`modules/eventos/domain/turma.ts`), a turma do IAM Control que
não é evento:

- edição `CANCELADA`, `SEM_TURMA`, `INADIMPLENTE` ou `JURIDICO` (onde ficam os alunos fora de turma);
- **início ou fim** em 2900 ou depois. O fim entrou em 01/12/2026: a turma de **mentoria** do Liberty (turma 193) começa
  numa data normal e "termina" em 31/12/2999, porque cada mentorado tem o próprio período. Só com o início na regra, ela
  virou um evento "em andamento" até 2999 e ocupou todas as semanas do Calendário. A API do IAM Control não diz se a
  turma é de mentoria (manda `tipo_evento` e `tipo_palestra`), e a mentoria e os encontros dela usam o mesmo
  treinamento. Os encontros são outras turmas, com data de verdade, e continuam virando evento.

**Evento que já existia.** No fim de cada rodada, `removerEventosDeTurmasDeControle` olha as turmas de controle da
rodada: a que já tinha virado evento sai das telas (`deleted_at`, código liberado), com o registro `EVENTO_REMOVIDO`
(origem SISTEMA, com o motivo, a turma e as datas que estavam gravadas). Só sai o evento em que ninguém trabalhou: sem
escala começada, sem pessoa escalada, sem pedido à agência, sem voo previsto e sem hospedagem. O que o time já usou fica
como está e aparece no resumo (`eventosDeControle.comTrabalho`) e no log, para alguém decidir. Uma falha aqui entra em
`falhas` e não derruba a rodada.

**Limite conhecido:** evento removido assim não volta sozinho se a turma ganhar uma data de verdade depois (a
sincronização não recria evento com `deleted_at`, §6.1). Para trazer de volta, limpa-se o `deleted_at` do evento.

### 4.16 Filas do worker: as opções valem também para a fila que já existe (01/12/2026, sem migration)

Os três jobs (`sincronizar-turmas`, `sincronizar-colaboradores`, `avisos-do-dia`) registram a fila por `garantirFila`
(`jobs/fila.ts`): cria a fila e, em seguida, aplica as opções com `updateQueue`. Só `createQueue` não basta, porque ele
não altera uma fila que já existe. Foi assim que a fila da sincronização de turmas ficou em produção com o limite de
10 minutos com que foi criada em 09/11, mesmo depois de o código pedir 25: como a rodada leva uns 17 minutos, toda
tentativa era marcada como falha aos 10 ("handler execution exceeded 600s"), o job tentava 3 vezes por hora e a
tentativa seguinte começava com a anterior ainda rodando. Os eventos eram gravados mesmo assim; o que ficava errado era
o job sempre falho e as rodadas encavaladas. A política da fila (`exclusive`) não muda depois de criada.

### 4.17 Vagas de conexão: cada pool tem limite (01/12/2026, sem migration)

Em produção o site, o worker e o passo de migrations do deploy entram pelo pooler do Supabase em **modo sessão**, que
tem 15 vagas no total (painel do projeto: Database › Connection pooling) e **recusa** a conexão seguinte, em vez de
enfileirar. Sem limite nos pools, o site podia abrir 23 conexões (o padrão do `pg` é 10 por pool) e o worker 6. Em
01/12/2026 as vagas esgotaram: páginas respondiam "Não foi possível carregar", o worker não conectava (nem para anotar a
versão, e por isso o deploy era dado como falho) e o deploy seguinte parava em "Aplicar migrations pendentes".

`core/db/vagas.ts` é o orçamento, e todo pool de produção é criado com o limite dele:

| Pool | Quem usa | Limite |
|---|---|---|
| `eventos-web-leitura` | leituras das telas | 4 |
| `eventos-web-escrita` | ações do time | 2 |
| `eventos-web` | saúde, versão do worker e a sincronização de colaboradores (no worker) | 2 |
| `eventos-worker` | jobs com o papel do worker | 2 |
| `eventos-worker` (pg-boss) | a fila | 2 |

Pior caso: site 8 + worker 6 = 14, com uma vaga para as migrations. O que passa do limite de um pool espera na fila do
próprio pool, em vez de falhar. No banco local não há pooler e o pool do ambiente fica com 10. O teste
`core/db/__tests__/vagas.test.ts` trava a soma e a lista de quem abre pool. **Limite conhecido:** na troca de versão o
processo antigo e o novo ficam no ar juntos por instantes, e as conexões paradas do antigo só fecham quando ele sai; com
o site em uso nessa hora ainda pode faltar vaga. Aumentar o pool no Supabase dá essa folga, e aí os números de
`vagas.ts` podem subir junto.

**Conexões aquecidas (02/12/2026).** O pool fecha a conexão que fica 5 minutos parada, e reabrir custa ~700 ms (o
servidor do app fica longe do banco): era o que pesava no primeiro clique depois de uma pausa. `core/db/aquecimento.ts`
manda um `select 1` a cada 4 minutos em 2 conexões do pool de leitura (`AQUECIMENTO` em `vagas.ts`), que por isso não
fecham. Elas contam dentro das 4 de leitura: o pior caso não muda. Duas regras protegem as vagas: nada é aberto antes
do primeiro uso de verdade (processo que acabou de subir no deploy não ocupa vaga sozinho) e, depois de 2 horas sem
ninguém usar o site, o aquecimento para e o pool esvazia. Desde 03/12/2026 o pool de escrita também mantém **1**
conexão aquecida (`AQUECIMENTO.escrita`), pelas mesmas regras: o primeiro "salvar" depois de uma pausa não paga a
reabertura. Ambiente e worker seguem como antes.

**Quanto custa um clique que grava (medido em 03/12/2026).** Adicionar uma pessoa na escala faz 2 idas ao banco para
identificar quem clicou, 27 em fila dentro da transação (`begin`, limite, 24 leituras e gravações, `commit`) e cerca
de 50 para redesenhar a tela, que com 4 conexões de leitura viram pelo menos 13 esperas. A ~115 ms por ida (o
servidor do app está na Hostinger dos EUA e o banco em São Paulo), dá de 4 a 5 segundos. O banco responde cada
consulta em menos de 1 ms: quase todo o tempo é a distância. Por isso a tela mostra na hora que o clique foi recebido
(doc 08 §3.12), e o que resolve de vez é pôr o servidor do app perto do banco.

**Consulta única por renderização (02/12/2026).** Uma tela é montada por vários fluxos (layout, página, trilha,
caronas, voos), e cada um relê o que precisa: na Escala do evento, 12 das 31 consultas de um clique eram repetição
exata de outra. `core/db/consulta-unica.ts` fica na frente do pool de leitura (`bancoParaLeitura()`): mesmo texto,
mesmos parâmetros e mesmo formato de linha = uma ida ao banco, inclusive para quem pede com a primeira ainda a
caminho; cada leitora recebe a própria cópia das linhas. A memória é da renderização (o `cache()` do React em
`leitura.ts`): nada passa de uma requisição para outra, e numa server action, num job ou num teste não há memória e
tudo vai direto ao banco. `bancoParaEscrita()` desliga a memória da renderização em curso antes de entregar o banco de
escrita. Transação (`connect`) passa direto. Falha não fica guardada.

**Leituras em paralelo, não em fila.** Como cada ida ao banco custa ~115 ms a partir do servidor, leitura que não
depende de outra não espera por ela: `Promise.all`, ou encadeada só no que precisa (`aTrilha.then(...)`). Vale para as
telas do evento (Resumo, Escala, Comunicação, Logística), para `carregarTrilhasDoEvento`, `carregarConclusaoDoEvento`,
`carregarEtapasDoEvento` e para as copys (`gerarCopysDaEquipe`). Para poderem ser chamadas junto com a leitura que
confere o evento, `carregarTrilhasDoEvento` e `carregarConclusaoDoEvento` devolvem nulo para id que não é uuid. Na
Escala e na Logística do evento, o endereço sem `?etapa=` só redireciona para a etapa do evento: essa decisão sai
antes das outras leituras da tela (antes a tela era montada inteira duas vezes). O teto agora é o pool de 4 conexões:
com mais de 4 leituras ao mesmo tempo, as outras esperam vaga.

O Meu cadastro lê o próprio nascimento e a própria foto dentro do `Promise.all` de `carregarMeuCadastro`, na mesma
leva da ficha, das opções e do local. Não há um `await` novo depois desse bloco. A função é `core.meu_nascimento_e_foto()`
(do GH, fora das migrations do Eventos), numa transação explícita com dois comandos: o setting de transação com
`is_local` verdadeiro e o `SELECT`. O id vem só de `staffDaIdentidade`. Sem a função ou sem linha, a tela mostra
"indisponível". Foto só entra em `<img src>` com https e host na allowlist; hoje essa lista está vazia (não há host de
foto do GH em `leitura.ts`, na CSP nem no `.env.example`), então a foto aparece como "não informado" e a CSP fica
`img-src 'self'`.

Medido no banco local com 115 ms por ida: os ramos que já existiam no `Promise.all` levam 2 idas (233 ms). O ramo novo
leva 4 (abrir transação, gravar o setting, ler a função, fechar): 465 ms. Ele passa a ser o caminho crítico. Com a
consulta do staff antes da página, a tela vai de 3 esperas (~348 ms) para 5 (~580 ms). A variante com parâmetro não foi
usada.

**Cadastros lembrados por 30 segundos (02/12/2026).** Polos, tipos de evento, funções, modelos de copy, regras de
custo e a configuração mudam raramente e eram relidos a cada clique (2 ou 3 das 5 a 7 consultas de um clique no
Calendário, em Escalas ou em Pessoas). `core/db/cadastros-lembrados.ts` guarda a resposta por 30 s entre uma
requisição e outra, só para a consulta que lê **uma** tabela da lista `CADASTROS_LEMBRADOS.tabelas`, com esquema, sem
junção, subconsulta, CTE nem função que muda com o tempo (`ehLeituraDeCadastro`); todo o resto vai ao banco como
sempre. Só vale dentro de uma renderização: server action e job leem direto. O que pode ficar velho: (1) gravação
pelo site: `bancoParaEscrita()` apaga a memória e nada é guardado nos 10 s seguintes, então a tela redesenhada depois
da ação já lê do banco; (2) gravação por fora do processo do site (worker, sincronização, SQL na mão, outra réplica
do site se um dia houver): as telas veem em até 30 s. A memória é uma só por processo, no `globalThis`: o Next
empacota telas e server actions em camadas separadas, cada uma com a própria cópia do módulo, e com uma variável
comum a action apagaria uma cópia e a tela leria a outra. Nos testes (`NODE_ENV=test`) fica desligado. Tabela nova de
cadastro entra na lista só se ninguém a grava fora de `bancoParaEscrita()` ou se 30 s de atraso não fazem diferença.

**Lista de Escalas: uma espera só e link direto para a etapa (02/12/2026).** `listarEscalas` lê os eventos aguardando
aprovação junto com as outras leituras da lista (antes vinha depois, numa segunda espera). Cada evento da lista leva
`trilha.abertas` (a etapa atual e as que andam em paralelo), e o link da linha já aponta para a etapa da tela de
Escala (`hrefDaEscalaDoEvento`, em `eventos/[eventoId]/_etapas/rotas.ts`): o clique monta a tela uma vez, sem passar
pelo redirecionamento de `/escala` sem `?etapa=`. A página da Escala usa a mesma função para redirecionar, então o
destino do link e o do redirecionamento não divergem. Os links do Painel, do Dashboard e da Aprovação ainda passam
pelo redirecionamento. Busca e filtros seguem no servidor, pela URL (doc 08 §3.7).

### 4.18 Trilha em etapas do evento (02/12/2026, sem migration)

Decisões do Vitor (01 e 02/12/2026). O evento anda uma etapa de cada vez e a etapa só abre quando a anterior está
concluída. Evento do polo de casa: **Vagas → Escala → Aprovação → Comunicação → Logística**. Com gente de avião
(decisão de 03/12/2026, no lugar das duas frentes lado a lado): a trilha continua **numa linha só**, **Vagas → Escala →
Aprovação → Escala de avião → Aprovação do avião → Voos → Comunicação → Logística**. Masterclass não tem trilha.

- **Uma linha, dois envios (03/12/2026).** A Escala mostra todo mundo, inclusive quem vai de avião; a Escala de avião é
  a etapa seguinte, onde se preenche o voo de cada pessoa. Por baixo nada mudou: continuam as duas trilhas de
  `trilha_escala` (`SEM_VOO` e `COM_VOO`), cada uma com envio, aprovação e prazo próprios. Como o prazo do avião vence
  antes (D-95) que o da Escala (D-37), a **Escala de avião não espera a etapa anterior**: abre com as Vagas
  confirmadas (`depoisDe: ["VAGAS"]`). A Comunicação continua pedindo as duas aprovações. `EtapaDoEvento.frente`
  deixou de existir; `emParalelo` passou a ser "as outras etapas abertas".
- **Quem só tem gente de avião na escala** não envia a Escala (o servidor recusa a trilha `SEM_VOO` vazia, como antes):
  a conferência diz "Só quem vai de avião até agora. Adicione quem não vai de avião para enviar."

- **Nada é gravado.** `modules/escala/domain/etapas.ts` (`etapasDoEvento`) calcula a trilha do que o sistema já guarda,
  e `fluxos/escalas/etapas.ts` (`carregarEtapasDoEvento`) junta os dados. No código, "etapas" é esta trilha; "trilha"
  (`trilha.ts`, tabela `trilha_escala`) continua sendo a frente com voo ou sem voo da escala.
- **De onde vem o check de cada etapa:**

  | Etapa | Concluída quando | Como |
  |---|---|---|
  | Vagas | todas as funções com número confirmado (a mesma conferência do envio) | sozinha |
  | Escala de avião / Escala | a frente foi enviada para a líder | clique de enviar |
  | Aprovação do avião / Aprovação | a frente foi aprovada | clique da líder |
  | Voos | todo mundo de avião com o voo emitido | sozinha |
  | Comunicação | todo mundo recebeu a copy de escalação (`status_escala = COMUNICADA`) | sozinha |
  | Logística | quem precisa de hotel tem reserva registrada, ou ninguém precisa | sozinha |

- **Travada** é a etapa que ainda não foi feita e espera outra. O que foi enviado ou aprovado continua com o check mesmo
  que uma etapa anterior reabra (alguém mudou o número de vagas depois). Nas etapas de check automático, o check só vale
  com as anteriores concluídas (sem isso, um evento em que ninguém precisa de hotel nasceria com a Logística feita).
- **Um voo travado na agência não segura a Escala nem a Comunicação.** A Comunicação abre com as duas aprovações, com
  os voos ainda abertos; o evento só fica concluído com todas as etapas, Voos inclusive. A "etapa atual" é a aberta que
  depende do time (a que já liberou; entre elas, o prazo mais apertado; se nenhuma liberou, a que libera primeiro); as
  outras abertas aparecem como "também abertas".
- **Vaga aberta e pessoa sem deslocamento não impedem concluir a Escala**, como antes: aparecem na conferência, com ok.
- **Trava nova no servidor:** `porNaVaga` recusa enquanto as vagas não estão confirmadas ("A etapa Escala abre quando as
  vagas estiverem confirmadas. …"). Tirar gente e mudar deslocamento continuam livres. As outras travas já existiam:
  aprovar só o que foi enviado, comunicar só com tudo aprovado.
- **Continua livre de propósito:** pedido de voo e hotel fora da etapa (a compra antecipada). A data de liberação de
  cada frente continua sendo só informação: dá para montar antes.
- **Lista de Escalas:** `etapasDoEventoDoQuadro(evento, contexto)` (`quadro.ts`) monta a mesma trilha com o que o
  quadro traz de todos os eventos numa consulta só (o quadro ganhou `vagasSemConfirmar` e `comunicada`). Uma diferença,
  de propósito: na lista a etapa Vagas olha só o número confirmado; função esperando dado para calcular (fila, público)
  aparece na tela do evento. `listarEscalas` devolve `trilha` por evento (nulo na Masterclass).
- **Vocabulário na tela (o código não mudou de nome):** "trilha" passou a ser o caminho de etapas do evento. As duas
  frentes que o código chama de trilha `COM_VOO` e `SEM_VOO` aparecem como **"escala de avião"** e **"escala"**
  (`nomeDaTrilha`), em blocos, toasts, erros, avisos, Painel de controle e Dashboard. Os tipos de aviso (`TRILHA_*`), a
  tabela `trilha_escala` e o parâmetro `?trilha=` do Dashboard continuam com o nome antigo. "Evento marcado como sem voo"
  continua: é o evento em que ninguém voa, não o nome de uma frente.
- **Evento concluído:** `eventoConcluido` (Dashboard · Geral e o aviso "Evento concluído") é a trilha inteira com o
  check: vagas confirmadas, frentes aprovadas, voos emitidos, **escala comunicada** e hotel reservado. Antes não pedia
  a Comunicação. Um teste garante que dá o mesmo resultado que `etapasDoEventoDoQuadro(...).concluido`. A Masterclass
  não entra no quadro; o cartão "Escala e logística" dela segue pela regra antiga (`carregarConclusaoDoEvento`).

### 4.19 Dashboard · Staff: eventos seguidos sem servir (04/12/2026, sem migration)

Bloco da dash do staff (docs/08 §4.2). Não cria tabela nem mexe em vaga ou escala: é leitura. A conta mora em
`quemEstaHaEventosSeguidosSemServir` (`modules/indicadores/domain/staff.ts`); a tela só mostra o que a função devolve.

- **Polo da pessoa:** `eventos.pessoa_evento.polo_id`. Vazio: o `core.vinculo.polo_id` do vínculo `ATIVO` não apagado
  com a `data_inicio` mais recente (o mesmo desempate da lista de staff). Com os dois preenchidos, vale o do cadastro.
  Sem nenhum dos dois, a pessoa não entra. Servir num evento de outro polo não quebra a sequência nem preenche a data.
- **Evento que conta:** do polo da pessoa, não apagado, não cancelado, com início anterior ou igual a `agora`. O
  início é um instante (comparado com `agora`), e o dia exibido é esse instante em `America/Sao_Paulo`. Evento futuro
  — inclusive o que começa mais tarde no mesmo dia — não soma, não quebra e não é "último serviço", mesmo com a pessoa
  já na escala. Cancelado não soma e não quebra, mesmo que ela estivesse escalada nele. Apagado não sai na consulta.
- **Serviu, na tabela do período e na sequência:** o mesmo critério, `STATUS_QUE_CONTA_COMO_SERVIU` /
  `contaComoServiu`. Só `ACEITA`. `SUGERIDA` e `CONVIDADA` não entram na coluna "Serviu" nem no último evento
  dessa linha. Ocupar vaga (vagas preenchidas, pessoas na escala, desmarcou) continua `SUGERIDA`, `CONVIDADA` ou
  `ACEITA`. Não é a presença (`eventos.presenca`).
- **Sequência atual:** do evento mais recente para trás, até um em que a pessoa serviu. Serviu = aceitou (`ACEITA`)
  numa escala não apagada. `SUGERIDA` e `CONVIDADA` não contam, nem `RECUSADA` nem
  `CANCELADA`. Não é a presença (`eventos.presenca`). No mesmo
  instante, o id maior é o mais recente. Quem nunca serviu no polo acumula todos os que contam (`ultimoServico` nulo,
  a tela diz "Nunca serviu" ou "serviu em dd/mm/aaaa"). A ordem (`ordenarSemServir`) é a maior sequência primeiro; no
  empate, o último serviço mais antigo — quem nunca serviu é o mais antigo e vem antes; o nome em pt-BR fecha. A tela
  corta em 8 (`TETO_DO_BLOCO_SEM_SERVIR`). A sentença também aplica `limit` com essa constante, salvo `semServir=todos`.
  O `count(*) over ()` é calculado antes do limite, então o chip continua com o total do recorte.
- **Filtros:** polo e função da dash limitam o bloco no servidor, como os outros números. O período e a busca por nome
  não: a sequência é a de agora, com o histórico inteiro do polo. Polo e função não vão na linha que a página recebe.
- **Leitura e dado pessoal:** uma sentença (`sequenciaSemServir`), no mesmo `Promise.all` de `staff` e `opcoes`.
  Ela calcula a sequência e devolve só quem entra: id, nome (social, senão completo), quantidade e a data. O total do
  recorte vem de `count(*) over ()` na mesma sentença. Polo e função da URL entram nessa sentença (código que não
  existe não filtra, como o resto da dash). Não saem eventos, pares de convocação, polo, função, e-mail, telefone nem
  CPF. A função pura `quemEstaHaEventosSeguidosSemServir` continua sendo a especificação: o teste de integração
  compara o SQL com ela, e `ordenarSemServir` reordena as linhas que a página recebe. Sem `semServir=todos`, a sentença
  devolve no máximo 8 linhas; o total do chip não muda.
- **Consultas da função da dash** (`carregarDashboardDoStaff`), fora o layout comum do time, que não mudou: antes da
  feature, 4 selects em paralelo (o `staff` e, dentro de `opcoes`, polos, tipos e funções). Depois, 5: esses quatro e
  a sentença da sequência, ainda no mesmo `Promise.all`. Nenhuma espera a anterior.

---

## 5. Mudanças de banco (migration 0004, só no banco local)

Dono: **especialista de dados**. Uma migration Drizzle nova (`0004_abas-do-time`, com `.down.sql`), aplicada pelo
`banco:local`. **Não aplicar no `iam-pessoas`** nesta rodada (ver risco R2).

Obrigatório em toda tabela nova: `ALTER TABLE … ENABLE ROW LEVEL SECURITY` (o laço da 0002 só pegou as tabelas que
existiam), `id uuid DEFAULT public.uuid_v7()`, `criado_em`/`atualizado_em timestamptz`, índice em **toda** FK.

### 5.1 Alterações em tabelas existentes

| Tabela | Mudança |
|---|---|
| `evento` | `evento_status_escala_check` passa a aceitar também `AGUARDANDO_APROVACAO` e `DEVOLVIDA`. `evento_aprovacao_check` igual. |
| `escala` | `+ confirmada_em timestamptz`, `+ confirmada_por uuid → core.usuario ON DELETE SET NULL` (índice `escala_confirmada_por_idx`). `CHECK (confirmada_por IS NULL OR confirmada_em IS NOT NULL)`. |
| `convocacao` | `convocacao_status_check` (§4.2). `+ registrado_por uuid → core.usuario ON DELETE SET NULL` (índice). |
| `disponibilidade` | `+ registrado_por uuid → core.usuario ON DELETE SET NULL` (índice). |
| `solicitacao_custo` | `+ registrado_por uuid → core.usuario ON DELETE SET NULL` (índice). |
| `mensagem` | `mensagem_enviada_check` (§4.3). |
| `tipo_evento` (dado) | Regra do Confronto ganha `{"funcao": "STAFF", "digitado": true}` (vaga sem número, quem monta digita). O domínio de vagas (`escala/domain/vagas.ts`) passa a aceitar `digitado` e devolve a função como pendência do tipo "digitar". |

Antes de criar o `convocacao_status_check`: `SELECT DISTINCT status FROM eventos.convocacao` no banco local (cópia da
produção) para garantir que nenhum valor do GH fica de fora.

### 5.2 `eventos.registro_acao` (histórico só de inclusão)

| Coluna | Tipo | Regra |
|---|---|---|
| `id` | uuid PK | `uuid_v7()` |
| `entidade` | text not null | `CHECK IN ('ESCALA_DO_EVENTO','CONVOCACAO','MENSAGEM','DISPONIBILIDADE','SOLICITACAO_CUSTO','PEDIDO_SDC','HOSPEDAGEM')` |
| `entidade_id` | uuid not null | sem FK (polimórfica) |
| `evento_id` | uuid → `evento` ON DELETE SET NULL | filtro por evento |
| `acao` | text not null | `CHECK (acao ~ '^[A-Z_]{3,40}$')` (ex.: `ENVIADA_APROVACAO`, `APROVADA`, `DEVOLVIDA`, `REABERTA`, `RESPOSTA_REGISTRADA`, `AUDITORIA_APROVADA`) |
| `status_de`, `status_para` | text | opcionais |
| `comentario` | text | `CHECK (comentario IS NULL OR length(comentario) <= 2000)` |
| `em_nome_de_pessoa_id` | uuid → `core.pessoa` ON DELETE SET NULL | preenchido = registrado pelo time em nome desta pessoa |
| `usuario_id` | uuid → `core.usuario` ON DELETE SET NULL | quem fez |
| `dados` | jsonb not null default `'{}'` | detalhes (ex.: números de vagas aprovados) |
| `criado_em` | timestamptz not null default now() | |

Índices: `(entidade, entidade_id, criado_em)`, `evento_id`, `em_nome_de_pessoa_id`, `usuario_id`.
Só inclusão: trigger `BEFORE UPDATE OR DELETE` que lança erro (ou `REVOKE UPDATE, DELETE` no papel do app, quando existir).
Avaliar depois se migra para o schema `auditoria` do GH.

### 5.3 Logística: pedidos à SDC, voos e hospedagem

```mermaid
erDiagram
  evento ||--o{ pedido_sdc : ""
  pessoa ||--o{ pedido_sdc : "passageiro (VOO)"
  convocacao |o--o{ pedido_sdc : ""
  pedido_sdc ||--|{ trecho_voo : "IDA / VOLTA"
  evento ||--o{ hospedagem : ""
  local ||--o{ hospedagem : "hotel"
  pedido_sdc |o--o| hospedagem : "reserva pela SDC"
  hospedagem ||--|{ quarto : ""
  quarto ||--o{ quarto_ocupante : ""
  convocacao |o--o| quarto_ocupante : "vínculo opcional (0017)"
```

Referência única: sequência `eventos.pedido_sdc_referencia_seq`, formato **`SDC-000001`** (uma numeração para voo e
hotel, que a fatura da SDC vai citar). Formato a confirmar (§11).

**`eventos.pedido_sdc`** — o que a IAM pede à SDC (um passageiro com ida e/ou volta, ou uma reserva de hotel).

| Coluna | Tipo | Regra |
|---|---|---|
| `id` | uuid PK | |
| `referencia` | text not null unique | default `'SDC-' \|\| lpad(nextval('eventos.pedido_sdc_referencia_seq')::text, 6, '0')`; `CHECK (referencia ~ '^SDC-[0-9]{6,}$')` |
| `tipo` | text not null | `CHECK IN ('VOO','HOSPEDAGEM')` |
| `evento_id` | uuid not null → `evento` ON DELETE RESTRICT | |
| `pessoa_id` | uuid → `core.pessoa` ON DELETE RESTRICT | `CHECK ((tipo = 'VOO') = (pessoa_id IS NOT NULL))` |
| `convocacao_id` | uuid → `convocacao` ON DELETE SET NULL | vínculo opcional com a escala (o pedido vale sem ele; 0015) |
| `situacao` | text not null default `'PEDIDO'` | `CHECK IN ('PEDIDO','EMITIDO','ALTERADO','CANCELADO')` |
| `valor_centavos` | integer | `CHECK (valor_centavos IS NULL OR valor_centavos >= 0)`; informado pela SDC |
| `observacao_time` | text | o que a IAM pediu (horário preferido, bagagem) |
| `observacao_sdc` | text | o que a SDC respondeu |
| `solicitado_por` | uuid → `core.usuario` ON DELETE SET NULL | |
| `solicitado_em` | timestamptz not null default now() | |
| `emitido_em` | timestamptz | `CHECK (situacao <> 'EMITIDO' OR emitido_em IS NOT NULL)` (em `ALTERADO` o `emitido_em` da emissão anterior fica) |
| `retorno_registrado_por` | uuid → `core.usuario` ON DELETE SET NULL | quem lançou o retorno da SDC (selo "Registrado pelo time") |
| `cancelado_em` | timestamptz | `CHECK ((situacao = 'CANCELADO') = (cancelado_em IS NOT NULL))` |
| `cancelado_por` | uuid → `core.usuario` ON DELETE SET NULL | |
| `motivo_cancelamento` | text | |
| `forma_pagamento` | text | 0015. Informada no retorno da SDC (ex.: "Faturado SDC"); `CHECK` de 1 a 60 caracteres. Obrigatória na hospedagem; no voo, opcional desde a 0019 |
| `evento_volta_id` | uuid → `evento` ON DELETE RESTRICT | 0019. Só no voo de Masterclass em turnê: a última palestra (a volta sai de lá). `CHECK`: nulo, ou pedido de voo e diferente de `evento_id`. Índice |
| `data_solicitacao` | date not null default hoje (São Paulo) | 0019. Dia em que o pedido foi feito à SDC, informado por quem lança |
| `data_compra` | date | 0019. Dia em que a SDC comprou. `CHECK`: nula ou `>= data_solicitacao` |
| `retorno_registrado_pela_sdc` | uuid → `acesso_sdc` ON DELETE RESTRICT | 0016. Quem da SDC lançou a compra; vazio quando foi o time (`retorno_registrado_por`). `CHECK pedido_sdc_retorno_autor_check`: nunca os dois preenchidos |
| `aprovado_em` | timestamptz | 0016. Preenchido = pagamento aprovado pelo time. `CHECK`: só com `situacao = 'EMITIDO'` e `valor_centavos` preenchido |
| `aprovado_por` | uuid → `core.usuario` ON DELETE SET NULL | 0016 |
| `observacao_aprovacao` | text | 0016. Até 500 caracteres, só junto da aprovação |
| `criado_em`, `atualizado_em` | timestamptz not null default now() | |

Índices: `evento_id`, `pessoa_id`, `convocacao_id`, `solicitado_por`, `retorno_registrado_por`, `cancelado_por`,
`situacao`. O único parcial `pedido_sdc_voo_ativo_unique` (um pedido de voo ativo por pessoa por evento) **saiu na 0015**:
a planilha do time tem mais de uma compra da mesma pessoa no mesmo evento.

**`eventos.acesso_sdc` (0016):** `id`, `email` (único; `CHECK` minúsculas, sem espaços, formato e até 254), `nome` (2 a 120),
`ativo` (default true), `criado_por` → `core.usuario` (SET NULL), `criado_em`, `atualizado_em`. RLS e privilégios em
docs/09 §15.7. **`eventos.registro_acao` (0016):** coluna `acesso_sdc_id` → `acesso_sdc` (RESTRICT), origem `'SDC'` e
`CHECK` de autoria `(origem = 'USUARIO') = (usuario_id IS NOT NULL) AND (origem = 'SDC') = (acesso_sdc_id IS NOT NULL)`.

**`eventos.trecho_voo`** — ida e volta de um pedido de voo.

| Coluna | Tipo | Regra |
|---|---|---|
| `id` | uuid PK | |
| `pedido_id` | uuid not null → `pedido_sdc` ON DELETE CASCADE | `UNIQUE (pedido_id, sentido)` (cobre o índice da FK) |
| `sentido` | text not null | `CHECK IN ('IDA','VOLTA')` |
| `origem_cidade`, `destino_cidade` | text | 0020. O que o time pede: de que cidade a pessoa sai e a que cidade chega ("Porto Alegre (RS)"). Nulas nos trechos anteriores à 0020. `CHECK` de 2 a 80 caracteres |
| `origem_iata`, `destino_iata` | text | Opcionais desde a 0020: o aeroporto que a SDC informa na compra (ou o do pedido antigo). `CHECK`: cada um nulo ou `~ '^[A-Z]{3}$'`, e diferentes quando vêm os dois. `trecho_voo_pontas_check`: cada ponta tem a cidade ou o aeroporto |
| `data_desejada` | date not null | |
| `preferencia_horario` | text | `CHECK IN ('MANHA','TARDE','NOITE','QUALQUER')` ou nulo |
| `companhia` | text | preenchido pela SDC |
| `numero_voo` | text | `CHECK (numero_voo IS NULL OR numero_voo ~ '^[A-Z0-9]{2}[0-9]{1,4}$')` |
| `localizador` | text | `CHECK (localizador IS NULL OR localizador ~ '^[A-Z0-9]{5,8}$')` |
| `partida_em`, `chegada_em` | timestamptz | `CHECK (partida_em IS NULL OR chegada_em IS NULL OR chegada_em > partida_em)` |
| `cartao_embarque_url` | text | `CHECK (cartao_embarque_url IS NULL OR cartao_embarque_url ~ '^https://')` (upload fica para depois) |
| `criado_em`, `atualizado_em` | timestamptz | |

**`eventos.hospedagem`** — onde a equipe dorme num evento. O time monta os quartos e a SDC escolhe o hotel: a
hospedagem nasce sem hotel e ele entra no retorno do pedido. Apartamento da IAM é o caminho sem pedido.

| Coluna | Tipo | Regra |
|---|---|---|
| `id` | uuid PK | |
| `evento_id` | uuid not null → `evento` ON DELETE RESTRICT | índice |
| `local_id` | uuid → `local` ON DELETE RESTRICT | índice. **Opcional desde a 0015**: vazio = hotel a definir pela SDC, preenchido em `registrarRetornoDeHospedagem` (hotel já cadastrado ou criado na hora em `eventos.local`). Quando preenchido, o serviço exige `local.tipo IN ('HOTEL','APARTAMENTO')` |
| `pedido_id` | uuid → `pedido_sdc` ON DELETE RESTRICT, **unique** | nulo = sem SDC (AP IAM); o serviço exige `pedido_sdc.tipo = 'HOSPEDAGEM'` e o mesmo `evento_id` |
| `check_in`, `check_out` | date not null | `CHECK (check_out > check_in)` |
| `numero_reserva` | text | confirmação da SDC/hotel |
| `observacao` | text | |
| `criado_por` | uuid → `core.usuario` ON DELETE SET NULL | índice |
| `criado_em`, `atualizado_em` | timestamptz | |

**`eventos.quarto`** — rooming list.

| Coluna | Tipo | Regra |
|---|---|---|
| `id` | uuid PK | |
| `hospedagem_id` | uuid not null → `hospedagem` ON DELETE CASCADE | `UNIQUE (hospedagem_id, nome)` (cobre o índice da FK) |
| `nome` | text not null | "Quarto 1" |
| `capacidade` | smallint not null | `CHECK (capacidade BETWEEN 1 AND 4)` (single a quádruplo) |
| `sexo` | text | `CHECK (sexo IS NULL OR sexo IN ('F','M'))`; nulo = misto/família |
| `valor_diaria_centavos` | integer | `CHECK (valor_diaria_centavos IS NULL OR valor_diaria_centavos >= 0)` |
| `criado_em`, `atualizado_em` | timestamptz | |

**`eventos.quarto_ocupante`** (desde a 0017 o ocupante é a **pessoa no evento**; a convocação é só um vínculo)

| Coluna | Tipo | Regra |
|---|---|---|
| `quarto_id` | uuid not null → `quarto` ON DELETE CASCADE | PK `(quarto_id, pessoa_id)` |
| `evento_id` | uuid not null → `evento` ON DELETE RESTRICT | 0017. Repete o evento do quarto (quarto → hospedagem) para o banco garantir **`UNIQUE (evento_id, pessoa_id)`**: uma cama por pessoa no evento |
| `pessoa_id` | uuid not null → `core.pessoa` ON DELETE RESTRICT | 0017. Quem ocupa a cama |
| `convocacao_id` | uuid → `convocacao` ON DELETE **SET NULL** | opcional desde a 0017 (era obrigatória, com CASCADE); **unique**. Preenchido quando a pessoa está na escala; sair da escala não tira do quarto |
| `check_in`, `check_out` | date | período próprio do ocupante (0007); nulos = o da hospedagem |
| `criado_em` | timestamptz not null default now() | |

**`eventos.hospedagem_pessoa`** (0017): quem foi acrescentado à lista de hotel direto na Hospedagem. `evento_id` → `evento`
(RESTRICT), `pessoa_id` → `core.pessoa` (RESTRICT), PK `(evento_id, pessoa_id)`, `criado_por` → `core.usuario` (SET NULL),
`criado_em`. RLS ligada; `app_eventos`: `SELECT, INSERT, DELETE`; `app_eventos_leitura`: `SELECT`; cópia e worker: nada.

**`eventos.pedido_sdc.precisa_hotel`** (0017): boolean not null default false. Só vale no voo: "também precisa de hotel".

Regras no serviço (com `FOR UPDATE` no quarto e na `pessoa_evento` da pessoa): ocupantes < `capacidade`; sexo da pessoa
igual ao do quarto quando o quarto tem sexo; pessoa na lista de quem precisa de hotel do evento (§4.6).

Fora desta migration: **créditos de hotel** e **fatura da SDC** (aba "Créditos de hotel" fica "em breve"; ver §11).

### 5.4 Semente do banco local (`banco:local`)

Além do que já existe (cópia da produção + staff fictício + usuário de teste):
- `ALTER DATABASE eventos_local SET eventos.ambiente = 'local'` (trava 3).
- Staff fictício com `pessoa_evento` (sexo, coordenadas), `pessoa_funcao`, `pessoa_veiculo`, alguns sem sexo ou sem coordenada (para testar "falta dado").
- Pelo menos 1 hotel e 1 apartamento em `local` com coordenadas; locais de evento com coordenadas.
- Um cenário pronto por frente, para as frentes não dependerem umas das outras: (a) um Confronto em `RASCUNHO` com fila;
  (b) um ASM `APROVADA` com convocações `SUGERIDA`, uma pessoa com `deslocamento = 'VOO'`; (c) uma enquete aberta com
  respostas; (d) uma solicitação de custo `PENDENTE` com deslocamento em alerta; (e) uma hospedagem com quarto e ocupantes.

---

## 6. As abas, uma a uma

Convenção: `L` = lê, `E` = escreve. Cada rota tem `page.tsx` (server component, `dynamic = "force-dynamic"`),
`error.tsx` e, quando escreve, `acoes.ts`. Nome de fluxo = nome da função exportada por `@/fluxos/<aba>`.

### 6.1 Evento (porta de entrada) — `/eventos/[eventoId]` e abas

Não é item do menu, mas é onde o trabalho acontece (doc 08 §2). O `layout.tsx` (cabeçalho + abas Resumo · Escala ·
Comunicação · Logística · Custos) é compartilhado; cada aba é da frente da aba correspondente.

| | |
|---|---|
| Rota | `src/app/(time)/eventos/[eventoId]/page.tsx` (Resumo) + `layout.tsx` |
| Lê | evento, tipo, polo, local, expectativa, fila, vagas (resumo), andamento da escala |
| Escreve | `evento.expectativa_publico`, `evento.publico_origem = MANUAL` (a tela não grava `META` nem `INSCRITOS`), `evento.pessoas_na_fila`, `evento.local_id` e, em seguida, recalcula as vagas. O `registro_acao` `DADOS_DO_EVENTO_ALTERADOS` leva a origem em `dados.de`/`dados.para`. A sincronização não mexe no público nem na origem quando `publico_origem` já é `MANUAL`, e não gera esse registro só porque a meta mudou |
| Módulos | `eventos` (dados) + `escala` (`gerarVagasDoEvento`) |
| Fluxo | `carregarResumoDoEvento(eventoId)`, `salvarDadosDoEvento(entrada, usuarioId)` (uma transação: grava os dados e chama `gerarVagasDoEvento`) |
| Novo no módulo | `eventos/repository/evento-repository.ts` (`dadosDoEvento`, `atualizarDadosDoEvento` com compare-and-set em `atualizado_em`), `eventos/domain/schemas.ts` |
| Server action (Zod) | `salvarDadosDoEvento` ← `salvarDadosDoEventoSchema = { eventoId: uuid, expectativaPublico: int ≥ 0 \| null, pessoasNaFila: int ≥ 0 \| null, localId: uuid \| null, atualizadoEm: iso }` |

### 6.2 Escalas — `/escalas`, `/escalas/aprovacao`, `/eventos/[eventoId]/escala`

| | |
|---|---|
| Rotas | `escalas/page.tsx` (lista entre eventos, filtros `situacao`, `polo`, `tipo`, `periodo`), `escalas/aprovacao/page.tsx` (fila da líder), `eventos/[eventoId]/escala/page.tsx` (montar + aprovar/devolver + registrar resposta) |
| Lê | eventos com `status_escala`, linhas de `escala` (número atual, sugerido pela regra calculado na hora com `calcularVagas`, confirmação), convocações com pessoa e função, sugestões, histórico de aprovação (`registro_acao`). A sugestão de Staff desconta as pessoas distintas na escala final (convocação ACEITA) em DJ, fotógrafo, social media e palestrante (piso zero). Sugestão e convite não descontam. Os ids ativos e os aceitos viajam na consulta das linhas que já existia; não há uma segunda ida ao banco. |
| Escreve | `escala` (confirmação, linha manual), `convocacao`, `evento.status_escala`/`aprovado_*`, `registro_acao` |
| Módulo | `escala` |
| Fluxos | `listarEscalas(filtros, agora)`, `carregarFilaDeAprovacao(agora)`, `carregarMontagem(eventoId, agora)`, `sugerirPessoas(escalaId, agora)`, `confirmarVagas`, `adicionarVagaManual`, `removerVagaManual`, `porNaVaga`, `tirarDaVaga`, `atualizarConvocacao`, `enviarParaAprovacao`, `aprovarEscala`, `devolverEscala`, `reabrirEscala`, `registrarRespostaDoStaff` |
| Novo no domínio | `status-escala.ts` (§4.1), `convocacao.ts` (§4.2), `sugestao.ts` (ordenação), `distancia.ts` (haversine), `schemas.ts`; `vagas.ts` aceita `digitado`; `plano-vagas.ts` **não mexe em linha confirmada** (como já faz com `MANUAL`) |
| Novo em repository | `montagem-repository.ts` (leitura da escala, gravações com `FOR UPDATE` e compare-and-set), `candidatos-repository.ts` (lê `pessoa_evento`, `pessoa_funcao`, `disponibilidade`, convocações recentes e sobrepostas, `local`) |
| Novo em service | `montar-escala.ts`, `aprovacao.ts`, `resposta-do-staff.ts`, `convite.ts` (`registrarConvite`, `concluirComunicacao`, usados pela Comunicação) |

Server actions (Zod):

| Action | Schema |
|---|---|
| `confirmarVagas` | `{ eventoId, linhas: [{ escalaId: uuid, quantidade: int 1..500 }] }` — grava número + `confirmada_em/por`; mudar o número depois desfaz a confirmação (doc 08) |
| `adicionarVagaManual` / `removerVagaManual` | `{ eventoId, funcaoId, quantidade }` / `{ escalaId }` (origem `MANUAL`, já confirmada) |
| `porNaVaga` | `{ escalaId, pessoaId, sugestaoScore?: number }` |
| `tirarDaVaga` | `{ convocacaoId }` |
| `atualizarConvocacao` | `{ convocacaoId, campo: deslocamento \| montagem \| hotel, deslocamento?: enum do CHECK (carro próprio, carona, carro da IAM, Uber, ônibus e voo; Moto, A pé e Não se aplica saíram na 0013), montagem?: "sim", hotel?: "sim" }` — um campo por envio; os outros não mudam. `hotel` grava `convocacao.precisa_hotel` (quem a Hospedagem aloca). A observação saiu da tela na 0013 (a coluna fica) |
| `enviarParaAprovacao` | `{ eventoId, statusEsperado: 'RASCUNHO' \| 'DEVOLVIDA' }` |
| `aprovarEscala` | `{ eventoId }` (esperado `AGUARDANDO_APROVACAO`) |
| `devolverEscala` | `{ eventoId, comentario?: string ≤ 1000 }` |
| `reabrirEscala` | `{ eventoId, motivo?: string ≤ 1000 }` |
| `registrarRespostaDoStaff` | `{ convocacaoId, resposta: 'ACEITA' \| 'RECUSADA', motivoRecusa?: string ≤ 500 }` — sem tela nem server action desde a 0013 (quem entra na escala já entra `ACEITA`); o fluxo ficou no código |

**Sugestão de pessoas** (`escala/domain/sugestao.ts`, pura). Entrada por candidato: disponibilidade para o evento
(`PODE`, `SEM_RESPOSTA`, `NAO_PODE`), nível na função (`HABILITADO`, `TRAINEE`, sem a função), distância em km até o
local (haversine com `pessoa_evento.lat/lng` e `local.lat/lng`; sem coordenada = fim da fila e aviso), convocações nos
últimos 90 dias e dias desde a última. Ordem **lexicográfica**: disponibilidade → função → distância (faixas de 50 km) →
rodízio (menos convocações, depois mais tempo parado). Espaço reservado para "desempenho" (entra entre disponibilidade e
função quando existir). Exclui quem já está ativo no evento; marca (sem excluir) conflito de datas e "não pode".
`sugestao_score` grava uma pontuação só para explicar ("por que sugeriu"); a ordem vem do comparador. "Polo da pessoa"
não existe no schema do Eventos (está no GH): a distância substitui o polo por enquanto.

**Ordem de exibição das funções** (`escala/domain/ordem-das-funcoes.ts`). Onde uma tela, a copy ou a mensagem lista
funções, a ordem é uma constante por código: `TREINADOR`, `PALESTRANTE`, `COORDENACAO`, `LIDER_EVENTO` (rótulo do banco: "Líder do evento"), `LIDER`, `DJ`,
`SOCIAL_MEDIA`, `FOTOGRAFO`, `STAFF_LIDER`, `STAFF`. Código fora da constante vai para o fim, por nome em pt-BR
(sem distinguir maiúscula nem acento) e, no empate, pelo código. A ordenação é em memória, em cima da consulta que a tela já fazia: nenhuma tela ganha ida ao
banco para ordenar. A ordem do array `regra_vagas` continua sendo a ordem de cálculo (uma fórmula pode usar a função
anterior), não a de tela. `TREINADOR` entra na constante antes da linha existir; a linha é migration de dado de outra
equipe. Sem ela, a função simplesmente não aparece.

**Funções habilitadas (ADR 0013, migration 0029) e Treinador (ADR 0012, migration 0028).** O `SELECT` que já traz o
tipo também traz `funcoes_habilitadas`. Função fora da lista não entra em `vagas` nem em `pendencias`; o número
continua valendo para a fórmula seguinte. Lista vazia (`{}`) não gera vaga nenhuma: é o estado de função criada
depois do seed e de tipo que estava inativo no seed e foi reativado. Não há habilitação automática. O plano que já
existia remove a linha `REGRA` sem convocação e sem confirmação, e mantém, com aviso, a linha confirmada ou com
gente. Treinador não vem de `regra_vagas`: a vaga é `evento.vagas_treinador` entre 1 e 500, e só se a lista contém
`TREINADOR`. Fora disso não há vaga nova. Quem tem `evento.editar` grava essa quantidade (decisão (c) do usuário em
08/12/2026, 09:32 UTC-3: o time define as vagas de Treinador, como já está). Com a função desligada, o valor gravado permanece. "Adicionar função"
oferece a interseção das funções ativas com a lista; `adicionarVagaManual` recusa o código que não está nela. A
gravação da lista tira código inativo, não recusa escala aberta e registra `TIPO_EVENTO` /
`FUNCOES_DO_TIPO_ALTERADAS` com `{ antes, depois }`. A ordem de tela não muda. Configurações mostra "Nenhuma função
habilitada neste tipo." quando a interseção com as funções ativas está vazia.

**Resumo de atenção da aprovação:** vagas sem pessoa, funções sem confirmação, pessoas com `deslocamento = 'VOO'` sem
pedido, pessoas sem resposta na enquete. "Sem PIX" fica fora (dado em `sensivel`).

### 6.3 Comunicação — `/comunicacao`, `/eventos/[eventoId]/comunicacao`

| | |
|---|---|
| Rotas | `comunicacao/page.tsx` (lista entre eventos `APROVADA`/`COMUNICADA`, filtro `situacao`: `falta-dado`, `desatualizada`, `pronta`), `eventos/[eventoId]/comunicacao/page.tsx` (por pessoa, `?modelo=ESCALACAO\|HOSPEDAGEM`) |
| Lê | equipe ativa do evento (convocação, pessoa, sexo, função, horário, deslocamento), evento/local/tipo, hospedagem e colegas de quarto, trechos de voo, modelos ativos, últimas mensagens por convocação e modelo |
| Escreve | `mensagem` (ENVIADA / DESATUALIZADA); pela escala: `convocacao` → `CONVIDADA` e `evento` → `COMUNICADA` |
| Módulos | `comunicacao` + `escala` (`registrarConvite`, `concluirComunicacao`) |
| Fluxos | `listarComunicacao(filtros, agora)`, `carregarComunicacaoDoEvento(eventoId, modelo, agora)`, `registrarEnvioDaCopy(entrada, usuarioId, agora)` |
| Novo no domínio | `contexto-da-copy.ts` (`dadosDaCopy(contexto) → DadosCopy`, pura: monta `evento.*`, `pessoa.*`, `hospedagem.*`, `voo.*`), `situacao.ts` (§4.3), `schemas.ts`; `VARIAVEIS_COPY` ganha `voo.ida` e `voo.volta` |
| Novo em repository | `comunicacao-repository.ts` (`equipeDoEvento`, `ultimasMensagens`, `registrarEnvio`), `modelo-repository.ts` |
| Server action (Zod) | `marcarCopyComoEnviada` ← `{ convocacaoId: uuid, modeloId: uuid, dadosHash: string(64) }` |

- "Copiar" é só no navegador (`navigator.clipboard`), sem gravar. Não existe "marcar todas".
- `{{link_custos}}`: o valor vem de configuração (decisão em §11); vazio, a copy de escalação fica bloqueada. Desde 24/11/2026 o
  sistema tem o formulário próprio (`/solicitar-custo`, doc 08 §11.4): a líder copia o endereço em Configurações › Modelos de copy
  e salva no campo. Nenhuma migration muda o valor configurado.
- Alerta "falta dado" no Início e na lista: contagem de convocações ativas com situação `FALTA_DADO`.

### 6.4 Disponibilidade — `/disponibilidade`, `/disponibilidade/nova`, `/disponibilidade/[enqueteId]`

| | |
|---|---|
| Lê | enquetes (aberta = `fecha_em` no futuro), eventos de cada enquete, matriz pessoa × evento com respostas e selo "registrado pelo time" |
| Escreve | `enquete`, `enquete_evento`, `disponibilidade` (+ `registrado_por`, `registro_acao`) |
| Módulo | `disponibilidade` (novo) |
| Fluxos | `listarEnquetes(agora)`, `carregarEnquete(enqueteId, agora)`, `abrirEnquete`, `alterarEnquete`, `encerrarEnquete`, `registrarDisponibilidade` |
| Domínio | `enquete.ts` (aberta/encerrada, validações), `schemas.ts` |
| Repository | `enquete-repository.ts`, `disponibilidade-repository.ts` |

Server actions (Zod): `abrirEnquete` ← `{ titulo: 3..120, fechaEm: iso futuro, eventoIds: uuid[] ≥ 1 }`;
`alterarEnquete` ← `{ enqueteId, titulo?, fechaEm?, eventoIds? }`; `encerrarEnquete` ← `{ enqueteId }` (grava `fecha_em = agora`;
"Reabrir" = `alterarEnquete` com nova data); `registrarDisponibilidade` ← `{ enqueteId, pessoaId, respostas: [{ eventoId, disponivel: boolean }] ≥ 1 }`.

- Quem aparece na enquete: toda pessoa com `pessoa_evento` e `core.pessoa.ativo` (não há lista de convidados).
- Polo de cada pessoa: `eventos.pessoa_evento.polo_id` (o que ela escolheu no Meu cadastro). Vazio: o `core.vinculo.polo_id`
  do vínculo `ATIVO` não apagado com a `data_inicio` mais recente. O mesmo critério da lista de staff.
- A chave de `disponibilidade` é `(evento_id, pessoa_id)`: se o evento estiver em duas enquetes, a resposta é uma só
  (upsert troca o `enquete_id`). O time pode registrar depois de encerrada (aviso "fora do prazo").
- Evento `CANCELADO` sai na leitura de `enquete(id)`, no `where` da consulta que já lista os eventos (sem ida a mais ao banco).
  Não aparece em `/disponibilidade/[enqueteId]`, no convite nem em `/responder/[enqueteId]`. A coluna "N eventos" de
  `/disponibilidade` usa o mesmo status, na subconsulta da listagem que já existia — tanto no "N eventos" quanto em quem respondeu
  (quem só marcou evento cancelado não entra no "X de Y"). `CONCLUIDO` continua na conta e na matriz. Se não resta evento
  ativo, as duas telas mostram estado vazio e a resposta vazia é recusada, sem gravar.
- `responderEnquete` e `registrarDisponibilidade` recusam evento cancelado com o status que `travarEnquete` já traz no mesmo
  `select` dos eventos. A linha de `disponibilidade` e o `registro_acao` já gravados não são apagados nem regravados.

### 6.5 Pessoas — `/pessoas`, `/pessoas/[pessoaId]`

| | |
|---|---|
| Lê | `core.pessoa` (nome, e-mail, telefone, ativo), `pessoa_evento`, `pessoa_funcao`, `pessoa_veiculo`, histórico de convocações (eventos, função, resposta) |
| Escreve | `pessoa_evento`, `pessoa_funcao`, `pessoa_veiculo` |
| Módulo | `pessoas` (novo) |
| Fluxos | `listarPessoas(filtros)`, `carregarPessoa(pessoaId)`, `buscarPessoaDoCadastro(texto)`, `incluirComoStaff`, `salvarPerfilDoStaff`, `definirFuncoes`, `salvarVeiculo`, `removerVeiculo`, `salvarCoordenadas` |
| Domínio | `cadastro.ts` (o que falta: sexo, camiseta, função, coordenada, veículo sem consumo), `schemas.ts` |
| Repository | `pessoas-repository.ts` |

Server actions (Zod): `incluirComoStaff` ← `{ pessoaId }`; `salvarPerfilDoStaff` ← `{ pessoaId, sexo?: 'F'|'M'|null,
camisetaModelo?: 'CAMISETA'|'BABY_LOOK'|null, camisetaTamanho?: 'PP'…'G1'|null, possuiCamiseta?: { antes, depois },
fezConfronto?: { antes, depois }, temCnpj?: { antes, depois } }` (ADR 0015, em revisão). Os três booleanos são PATCH:
só o campo em que `antes` difere de `depois` entra no `UPDATE`, com `IS NOT DISTINCT FROM` no `antes`. 0 linhas = 409
e a transação desfaz, inclusive o `registro_acao`. A borda usa `patchDosBooleanosSchema`: corpo vazio e campo desconhecido são recusados (422). Omitir um booleano significa não mexer nele.
`antes === depois` não grava e não registra. O `registro_acao` (`PERFIL_ALTERADO`) leva só os nomes dos campos, nunca
os valores nem o `antes`. `atualizado_em` não é versão.
`definirFuncoes` ← `{ pessoaId, funcoes: [{ funcaoId, nivel: 'TRAINEE'|'HABILITADO' }] }` (substitui o conjunto);
`salvarVeiculo` ← `{ pessoaId, lugares: 1..8, consumoKmL?: > 0 }`; `removerVeiculo` ← `{ pessoaId }`;
`salvarCoordenadas` ← `{ pessoaId, lat: -90..90, lng: -180..180 }` (manual até existir geocodificação).
Endereço, CPF e PIX ficam no `sensivel` (GH) e não aparecem nesta rodada.

### 6.6 Logística e SDC — `/logistica/voos`, `/logistica/hospedagem`, `/logistica/caronas`, `/eventos/[eventoId]/logistica`

| | |
|---|---|
| Rotas | `logistica/voos` (pedidos agrupados por mês e por evento, como na planilha + aviso por evento no prazo configurado, padrão D-90; painel do pedido `?ref=SDC-…`; novo pedido com `?novo=1&evento=…&pessoa=…`), `logistica/hospedagem` (rooming e, logo abaixo, as caronas do mesmo evento), `logistica/caronas` (redireciona para a hospedagem, na seção de caronas), `logistica/creditos` ("em breve"), `eventos/[eventoId]/logistica` (o mesmo, filtrado), `configuracoes/voos` (dias do aviso). No menu são dois itens, Voos (`voos`) e Hospedagem (`hospedagem` com quartos e caronas, `creditos`); a escala do evento tem o atalho "Montar quartos e caronas" |
| Lê | eventos futuros (com ou sem escala), staff ativo, convocações ativas com deslocamento, pedidos e trechos, hospedagens, quartos e ocupantes, locais `HOTEL`/`APARTAMENTO`, caronas |
| Escreve | `pedido_sdc`, `trecho_voo`, `hospedagem`, `quarto`, `quarto_ocupante`, `carona`, `convocacao.carona_id`, `registro_acao`; pelo repositório do módulo `eventos`: `evento.sem_voo` / `evento.sem_hospedagem` e o hotel novo em `local` (retorno da SDC) |
| Módulo | `logistica` (novo) |
| Fluxos | `carregarVoos(filtros, agora)`, `carregarPedido(referencia)`, `registrarPedidoDeVoo`, `alterarPedido`, `cancelarPedido`, `registrarRetornoDaSdc`, `carregarHospedagem(eventoId)`, `criarHospedagem`, `alterarHospedagem`, `registrarPedidoDeHospedagem`, `adicionarQuarto`, `removerQuarto`, `porNoQuarto`, `trocarDeQuarto` (duas pessoas trocam de lugar em um passo), `tirarDoQuarto`, `removerHospedagem`, `registrarRetornoDeHospedagem` (hotel cadastrado ou novo, reserva, valor e forma de pagamento), `dispensarLogisticaDoEvento` ("não precisa de voo" / "sem hospedagem", com desfazer), `carregarAvisoDeVoos`, `salvarAvisoDeVoos` (grava em `configuracao` pelo repositório da Comunicação, dono da tabela); onda 2: `sugerirRooming`, `criarCarona`, `definirCarona` |
| Domínio | `pedido.ts` (§4.5), `janela.ts` (janela do aviso, padrão D-90, atrasado e aviso por evento), `planilha-de-voos.ts` (trajeto e agrupamento mês → evento), `rooming.ts` (sugestão por sexo e `podeTrocar`, puras), `schemas.ts` |
| Repository | `pedidos-repository.ts`, `hospedagem-repository.ts`, `caronas-repository.ts` |

Server actions (Zod):

| Action | Schema |
|---|---|
| `registrarPedidoDeVoo` | `{ convocacaoId, trechos: [{ sentido: 'IDA'\|'VOLTA', origemCidade: 2..80, destinoCidade: 2..80 (cidades diferentes), dataDesejada: date, preferenciaHorario? }] 1..2 (sem sentido repetido), observacaoTime? }` (até a 0020 o trecho levava `origemIata` e `destinoIata`) |
| `alterarPedido` | `{ pedidoId, trechos?, observacaoTime?, atualizadoEm }` (EMITIDO → ALTERADO) |
| `cancelarPedido` | `{ pedidoId, motivo: 3..500 }` |
| `registrarRetornoDaSdc` | voo: `{ pedidoId, valorCentavos ≥ 0, observacaoSdc?, trechos: [{ sentido, companhia, numeroVoo, localizador, partidaEm, chegadaEm, cartaoEmbarqueUrl? }] }`; hotel: `{ pedidoId, valorCentavos, numeroReserva }` |
| (desde a 0019) | `registrarPedidoDeVoo` aceita `eventoVoltaId?` (última palestra da turnê) e `dataSolicitacao?`; `registrarPedidoDeHospedagem` aceita `dataSolicitacao?`; os retornos de voo e de hospedagem aceitam `dataCompra?`, e o de voo, `formaPagamento?`. Os schemas da SDC têm `dataCompra?` e `formaPagamento` (sem `dataSolicitacao` nem `eventoVoltaId`). |
| (desde a 0020) | Os trechos do retorno de voo, do time e da SDC, aceitam `origemIata?` e `destinoIata?` (3 letras, diferentes quando vêm os dois): é na compra que o aeroporto entra. |
| `criarHospedagem` / `alterarHospedagem` | `{ eventoId, localId, checkIn, checkOut, observacao? }` |
| `registrarPedidoDeHospedagem` | `{ hospedagemId, observacaoTime? }` (cria `pedido_sdc` tipo HOSPEDAGEM e liga) |
| `adicionarQuarto` / `removerQuarto` | `{ hospedagemId, nome, capacidade: 1..4, sexo?, valorDiariaCentavos? }` / `{ quartoId }` (só vazio) |
| `porNoQuarto` / `tirarDoQuarto` | `{ quartoId, convocacaoId }` / `{ quartoId, convocacaoId }` |

**Desde 25/11/2026 a SDC tem uma área própria** (`/sdc/voos`, `/sdc/hospedagem`, fora de `(time)`; fluxos em
`@/fluxos/sdc`: `carregarVoosDaSdc`, `carregarHospedagensDaSdc`, `registrarCompraDeVoo`, `registrarReservaDeHospedagem`,
`listarAcessoDaSdc`, `incluirAcessoDaSdc`, `definirAcessoDaSdc`; repositórios `sdc-repository.ts` e
`acesso-sdc-repository.ts`). A SDC identifica o pedido pela referência `SDC-…`, nunca por id. No time, as actions novas
são `aprovarPagamentoAcao` (`{ pedidoId, valorCentavos, atualizadoEm, confirmo: true, observacao? }`: o valor e a versão que a tela mostrou entram no compare-and-set) e `desfazerAprovacaoAcao` (`{ pedidoId }`).
"Copiar pedido" (texto pronto para o canal de hoje) continua, para quando a agência preferir receber por fora. Toda mudança de voo/quarto muda o `dados_hash` da copy de hospedagem → a Comunicação mostra "Desatualizada".

### 6.7 Custos — `/custos`, `/custos/nova`, `/eventos/[eventoId]/custos`

| | |
|---|---|
| Rotas | `custos/page.tsx` (fila de auditoria, filtros evento/situação/alerta; painel lateral `?protocolo=STF-…`), `custos/nova/page.tsx` (registrar em nome do staff, `?evento=&pessoa=`), `eventos/[eventoId]/custos` (o mesmo, filtrado) |
| Lê | solicitações com deslocamentos, itens, alertas, regras de custo vigentes, convocações do evento, veículo da pessoa; `core.pessoa.telefone` só para o link do WhatsApp da mensagem de aprovado (doc 08 §11.2) |
| Escreve | `solicitacao_custo` (+ `registrado_por`), `deslocamento`, `custo_item`, `registro_acao` |
| Módulo | `custos` (novo) |
| Fluxos | `carregarFilaDeAuditoria(filtros)`, `carregarSolicitacao(protocolo)`, `prepararSolicitacao(eventoId, pessoaId)` (pré-cálculo pela regra), `registrarSolicitacao`, `corrigirSolicitacao`, `aprovarSolicitacao`, `reprovarSolicitacao`, `reabrirAuditoria` |
| Domínio | `calculo.ts` (combustível = km ÷ consumo × preço do litro; ida e volta conta os dois trechos; depreciação por faixa **por deslocamento**; nível de exceção pelas regras `LIMITE`; total), `regra-vigente.ts` (maior `vigente_desde` ≤ data do evento, por tipo e UF), `auditoria.ts` (§4.4), `schemas.ts` |
| Repository | `solicitacoes-repository.ts` (protocolo por `select eventos.proximo_protocolo()` na mesma transação), `regras-repository.ts` |

Server actions (Zod): `registrarSolicitacao` ← `{ eventoId, pessoaId, deslocamentos: [{ origem, destino, idaVolta, km ≥ 0,
consumoKmL > 0, precoLitroCentavos ≥ 0, pedagioCentavos ≥ 0 }], itens: [{ categoria: enum do CHECK, regraCustoId?, descricao,
quantidade > 0, valorCentavos ≥ 0 }] }` (o servidor **recalcula** combustível, depreciação, exceção e total; não confia no
navegador); `corrigirSolicitacao` ← o mesmo + `solicitacaoId` (só `REPROVADO`); `aprovarSolicitacao` ← `{ solicitacaoId, parecer? }`;
`reprovarSolicitacao` ← `{ solicitacaoId, motivo: 3..1000 }`; `reabrirAuditoria` ← `{ solicitacaoId }`.

- Km digitado (sem Google Maps ainda; `rota_cache_id` nulo). Preço do litro digitado enquanto não houver regra
  `COMBUSTIVEL` por UF. Consumo vem de `pessoa_veiculo`, editável.
- Remuneração e alimentação vêm pré-preenchidas da `regra_custo` do tipo do evento.
- `UNIQUE (evento_id, pessoa_id)`: uma solicitação por pessoa por evento; "Registrar" vira "Abrir" quando já existe.
- **Formulário do próprio staff** (`src/app/solicitar-custo`, fora do `(time)`; doc 08 §11.4): `carregarCustosDoStaff(pessoaId)`,
  `carregarFormularioDoStaff(eventoId, pessoaId)`, `solicitarCusto` e `corrigirMeuCusto` (em `src/fluxos/custos/staff.ts`). Usa o mesmo
  serviço de registro, com `propria: true` no contexto: grava sem `registrado_por`, o `registro_acao` leva `propria: true` e vale o
  prazo de `domain/prazo.ts` (do primeiro dia do evento até 5 dias depois do último, em São Paulo). As despesas do staff viram
  `custo_item` "OUTRO"; a pessoa não escolhe categoria. Remuneração e alimentação fixas entram sozinhas, por
  `itensFixosDasRegras` (`domain/regras.ts`), a mesma função que sugere os itens no registro do time.
- **Comprovantes** (migration 0014, doc 08 §11.4): tabela `eventos.comprovante_custo` (anexo da solicitação; antes de ela existir,
  da pessoa no evento) e arquivo no armazenamento. `src/core/integrations/armazenamento`: uma interface (`guardar`,
  `linkTemporario`, `ler`, `apagar`) e três implementações — S3 do Storage do Supabase com AWS Signature V4 em `node:crypto`
  (`sigv4.ts`, sem dependência nova), disco em `.banco-local/comprovantes` (só `EVENTOS_MODO=local`) e memória (testes). Sem as
  variáveis `COMPROVANTES_S3_*` (`src/core/config/comprovantes.ts`) o anexo fica desligado. Envio por route handler, um arquivo
  por pedido (`/solicitar-custo/[eventoId]/comprovantes`): server action tem limite de 1 MB e o corpo que passa pelo middleware
  é cortado em 10 MB. Fluxos em `src/fluxos/custos/comprovantes.ts`; histórico com a entidade `COMPROVANTE_CUSTO`.
- **Mensagem de custo aprovado:** `domain/mensagens.ts` (`mensagemDeCustoAprovado`), copiada pelo time no painel da solicitação aprovada.

### 6.8 Configurações — `/configuracoes/regras-de-custo`, `/vagas`, `/modelos-de-copy`, `/locais`

Cada sub-tela é do módulo dono do dado (e da frente dona desse módulo). O `layout.tsx` com as abas é compartilhado.

| Sub-tela | Módulo | Lê / escreve | Fluxos e actions (Zod) |
|---|---|---|---|
| Regras de custo | `custos` | `regra_custo` | `listarRegrasDeCusto`; `criarVigenciaDeRegra` ← `{ regraId, valorCentavos?, parametros?, vigenteDesde: date }` (nova linha; nunca edita a antiga, porque solicitações apontam para ela); `desativarRegra` ← `{ regraId }` |
| Regras de vagas | `escala` | `tipo_evento.regra_vagas` e, quando a migration existir, `tipo_evento.funcoes_habilitadas` no mesmo `SELECT` | `listarRegrasDeVagas` (`Promise.all` de tipos e funções ativas, as duas consultas de hoje); `salvarRegraDeVagas` ← `{ tipoEventoId, funcoes: [{ funcao, formula? \| fixo? \| digitado? }] }` (validado por `compilarRegraVagas`; prévia com público de exemplo); `recalcularVagasDoTipo` ← `{ tipoEventoId }` (chama `gerarVagasDoEvento` nos eventos futuros em `SEM_ESCALA`/`RASCUNHO`/`DEVOLVIDA`; linhas confirmadas não mudam). A lista habilitada se grava à parte: código inativo sai, desligar avisa que a geração para, escala aberta não recusa, auditoria `FUNCOES_DO_TIPO_ALTERADAS` |
| Modelos de copy | `comunicacao` | `modelo_copy` | `listarModelos`; `salvarModelo` ← `{ modeloId?, tipo: enum do CHECK, nome, corpo }` (recusa se `validarModelo` devolver erro); `ativarModelo`/`desativarModelo` ← `{ modeloId }`. Mudar o texto não deixa copy enviada "desatualizada" (o hash é dos dados) |
| Locais e hotéis | `eventos` | `local` | `listarLocais` ← `{ tipo?, origem?, busca? }`; `salvarLocal` ← `{ localId?, nome, tipo: 'EVENTO'\|'HOTEL'\|'APARTAMENTO', endereço…, cidade, uf: /^[A-Z]{2}$/, lat?, lng?, capacidade? }` (só cadastro do Eventos); `ajustarLocalDoIamControl` ← `{ localId, tipo: 'EVENTO'\|'HOTEL', complemento?, lat?, lng?, capacidade? }` (só local vindo do IAM Control); `arquivarLocal` ← `{ localId }` (`deleted_at`) |

#### 6.8.1 Locais e hotéis vindos do IAM Control (25/11/2026, migration 0018)

Pedido do Vitor: "locais e hotéis devem pegar de IAM Control". A base do cadastro passa a vir de lá; o time só cadastra
à mão o que não existe lá (hotéis que a SDC reserva fora do local do evento, apartamentos da IAM).

**O que o IAM Control tem e o que ele expõe** (IAM-Control-Backend, `origin/main` em 25/11/2026):

- Uma entidade só, `endereco_eventos` (`src/modules/config/entities/enderecoEventos.entity.ts`): `id`, `id_polo`,
  `local_evento` (o nome: "P7 Eventos", "Hotel Sibara"), `logradouro`, `numero`, `bairro`, `cidade`, `estado`, `cep`,
  `capacidade` (lugares da sala). Lá não existe "hotel de hospedagem" separado de "local do evento": o que a tela
  chama de hotel é o local onde a turma acontece. Não há complemento, tipo nem latitude/longitude.
- A turma aponta para o local por `turmas.id_endereco_evento` (opcional) e tem um endereço próprio digitado.
- A rota de cadastro, `GET /api/endereco-eventos` (`src/modules/api/endereco-eventos`), exige login de usuário
  (`JwtAuthGuard` + permissão `enderecosEventos.view`). **O token do Eventos não a alcança.**
- O token do Eventos (`IntegracaoEventosTokenGuard`, env `EVENTOS_WEBHOOK_TOKENS`) só abre duas rotas, em
  `src/modules/api/integracao-eventos`: `GET /api/webhooks/eventos/turmas` e `GET /api/webhooks/eventos/colaboradores`.
- Na turma, o local chega **embutido**, em `local: { nome, logradouro, numero, complemento, bairro, cidade, estado, cep }`
  (`IntegracaoEventosService.mapTurma`): do `endereco_eventos` quando a turma tem um, senão do endereço digitado na
  turma (com `nome: null`). **Não vêm o `id` nem a `capacidade` do local**; vem a `capacidade` da turma, que o IAM
  Control preenche com a do local quando o hotel é escolhido na agenda.

**Desenho adotado** (não há rota de locais, então o Eventos aproveita o que já chega na turma):

- `eventos.local` ganha `origem` (`EVENTOS` | `IAM_CONTROL`) e `iam_control_endereco_id` (o `endereco_eventos.id`;
  fica vazio até o IAM Control mandar o id na turma, e o cliente já aceita `local.id` e `local.capacidade` opcionais).
- **Sincronização** (o mesmo job das turmas, `src/jobs/sincronizar-turmas.ts`): antes de gravar o evento, cada local
  da rodada é gravado **uma vez** por `salvarLocalDoIamControl` (`sincronizacao-repository.ts`). A identidade é o id do
  IAM Control quando vier; hoje é a chave nome + cidade + UF comparada sem maiúsculas, acentos e espaços repetidos
  (`chaveDoLocal`, a mesma regra do hotel informado pela SDC). O resumo da rodada conta `locais: { criados,
  vinculados, atualizados }`.
- **Ligar em vez de duplicar** (`correspondentesDoIamControl`): se já existe cadastro ativo com a mesma chave, de tipo
  local de evento **ou hotel**, ele passa a `IAM_CONTROL` (histórico `LOCAL_VINCULADO`, origem `SISTEMA`, com o de/para)
  e recebe nome e endereço de lá. O evento usa o local de evento, se houver; senão, o hotel. Só nasce cadastro novo
  (tipo local de evento) quando nenhum corresponde. Apartamento da IAM nunca corresponde.
- **De quem é cada campo:** do IAM Control: nome, logradouro, número, bairro, cidade, UF e CEP
  (`CAMPOS_DO_IAM_CONTROL`). Do Eventos, editáveis na tela: **tipo** (local de evento ou hotel), **complemento**,
  **capacidade** e **latitude/longitude**. A capacidade é sugerida uma vez (lugares da turma, só em local de evento e
  só enquanto está vazia); depois é do time.
- **Tipo é do Eventos:** o local chega como "local de evento". Para hospedar o staff nele, o time muda o tipo para
  Hotel (um cadastro só serve ao evento e à hospedagem). No "Registrar reserva" feito pelo time, informar um hotel que
  já veio do IAM Control como local de evento usa esse cadastro e o marca como hotel. Com hospedagem, o tipo não muda.
- **Endereço digitado na turma** (sem local cadastrado lá): vira local `IAM_CONTROL` com o nome montado pelo Eventos
  ("Rua X, Cidade" ou "Local a definir — Cidade"); só casa com local de evento e não é regravado a cada rodada.
- **Nunca apaga:** a sincronização não apaga nem arquiva local. O que deixa de vir nas turmas continua no cadastro
  (com os eventos antigos e as hospedagens); o time arquiva o que não está em uso. Local arquivado não é reaproveitado.
- **SDC** (docs/09 §15.4): nada muda no que ela vê e faz. O hotel que ela informa é reaproveitado pelo nome ou nasce
  como cadastro do Eventos; se corresponder a um local do IAM Control, a rodada seguinte o liga, e a partir daí ela
  não o corrige mais (corrigir a reserva com outro nome cria outro hotel).
- **Banco:** o papel do app não tem `UPDATE` em `origem` nem em `iam_control_endereco_id` (privilégio por coluna da
  0005): só a sincronização (`app_eventos_worker`) liga um cadastro ao IAM Control.

**Migration 0018 sobre os dados existentes:** acrescenta as duas colunas (`origem` nasce `EVENTOS` em toda linha), os
dois `CHECK`s e um índice. Marca como `IAM_CONTROL` os locais (de evento ou hotel) apontados por evento que veio de
turma, que é onde a sincronização já os punha. Não apaga linha, não muda nome, tipo, endereço nem `atualizado_em`. Os
hotéis cadastrados à mão com o mesmo nome de um local do IAM Control são ligados pela primeira sincronização depois do
deploy. O `.down.sql` só remove as colunas.

**Limites de hoje e o que pedir ao time do IAM Control:**

1. **`id` e `capacidade` do local dentro da turma** (`mapTurma`, em `integracao-eventos.service.ts`):
   `local.id = endereco.id` e `local.capacidade = endereco.capacidade` (nulos quando a turma não tem
   `id_endereco_evento`). Sem o id, local renomeado no IAM Control vira cadastro novo no Eventos (o antigo fica, sem
   uso, e o que o time preencheu nele não acompanha) e dois locais de lá com o mesmo nome na mesma cidade viram um só.
2. **Rota de locais para o token do Eventos**: `GET /api/webhooks/eventos/locais`, com o mesmo guard das turmas,
   devolvendo todos os `endereco_eventos` (inclusive excluídos): `{ total, locais: [{ id, nome, logradouro, numero,
   bairro, cidade, estado, cep, capacidade, polo: { id, sigla } | null, atualizado_em, excluido_em }] }`. Sem ela, o
   Eventos só conhece os locais usados por turmas presenciais que viram evento e que terminam de 30 dias atrás em
   diante, e não fica sabendo de local excluído lá.

Nada disso exige mudança de banco no Eventos: o cliente e a sincronização já tratam o id e a capacidade quando vierem
(testado com dublê). A rota de locais, quando existir, pede um método novo no cliente e um passo a mais no job.

### 6.9 Início — `/inicio`

| | |
|---|---|
| Rota | `inicio/page.tsx`; `src/app/page.tsx` passa a redirecionar para `/inicio` |
| Lê | trilhas a enviar e a aprovar, pelo prazo de cada etapa (§4.12; até a fase 4 eram escalas a montar em 30 dias, aguardando aprovação e devolvidas), Masterclasses a montar (30 dias), eventos sem código ("Confronto sem fila" saiu do Início em 24/11/2026), copys bloqueadas e desatualizadas, voos na janela D-90 sem pedido, custos para auditar (com críticos) |
| Escreve | nada |
| Fluxo | `carregarInicio(agora)` combina os `resumoParaInicio(agora)` de cada fluxo (contrato em §7.1) |

---

## 7. Contratos entre frentes

Fixados aqui para as frentes trabalharem em paralelo. Mudar um contrato passa pelo gerente.

### 7.1 Base (onda 0)

```ts
// src/core/db/database.ts
export type Executor = Db | Parameters<Parameters<Db["transaction"]>[0]>[0];

// src/core/db/registro-acao.ts — chamado pelos repositórios, dentro da transação do caso de uso
registrarAcao(executor: Executor, entrada: {
  entidade: EntidadeRegistrada; entidadeId: string; eventoId?: string | null;
  acao: string; statusDe?: string | null; statusPara?: string | null; comentario?: string | null;
  emNomeDePessoaId?: string | null; usuarioId: string; dados?: Record<string, unknown>;
}): Promise<void>

// src/core/ambiente
modoLocal(): boolean; escritaLiberada(): boolean; USUARIO_TESTE: { id: string; nome: string }

// src/fluxos/_base
bancoParaLeitura(): Promise<Db>
transacao<T>(trabalho: (tx: Executor) => Promise<T>): Promise<T>   // passa por bancoParaEscrita (3 travas)
class EscritaDesligadaError; class ConflitoDeVersaoError; class RegraDeNegocioError { mensagem }

// src/app/(time)/_servidor
usuarioAtual(): Promise<{ id: string; nome: string } | null>
lerFormulario<T>(form: FormData, schema: ZodType<T>): { ok: true; dados: T } | ResultadoAcao
type ResultadoAcao = { ok: true; mensagem?: string } | { ok: false; erro: string; campos?: Record<string, string[]> }
```

### 7.2 Escala → Comunicação (entregue pela frente B nos primeiros dias da onda 1)

```ts
// exportado por @/modules/escala
criarRepositorioConvite(executor: Executor): RepositorioConvite
registrarConvite(repo, { convocacaoId: string; instante: Date }): Promise<"CONVIDADA" | "SEM_MUDANCA">
  // SUGERIDA → CONVIDADA e convidada_em; outros status ativos: SEM_MUDANCA (idempotente); inativa: erro
concluirComunicacao(repo, { eventoId: string; usuarioId: string; instante: Date }): Promise<"COMUNICADA" | "SEM_MUDANCA">
  // APROVADA → COMUNICADA se toda convocação ativa tem mensagem ENVIADA do modelo ESCALACAO (idempotente)
podeComunicar(statusEscala: StatusEscala): boolean   // APROVADA ou COMUNICADA (domínio)
```

Até a entrega, a frente C trabalha a tela e a leitura com o cenário (b) da semente e deixa o fluxo de envio por último.

### 7.3 Resumo para o Início (cada frente entrega na onda 1, B consome na onda 2)

Cada `@/fluxos/<aba>` exporta `resumoParaInicio(agora: Date)` com itens no mesmo formato:

```ts
type ItemDoInicio = { chave: string; titulo: string; quantidade: number; href: string;
  exemplos: { rotulo: string; detalhe?: string; href: string }[] /* até 6 */ };
```

| Fluxo | Itens |
|---|---|
| `escalas` (B) | desde a fase 4 das trilhas (§4.12): `trilhas-a-enviar` e `trilhas-a-aprovar` (uma linha por trilha e etapa, no prazo dela), `escalas-a-montar-masterclass` (30 dias, por semana) e `trilhas-liberam-em-breve` (só agenda). Antes: escalas a montar (30 dias), aguardando aprovação e devolvidas, por evento |
| `logistica` (D), desde a fase 4 | `pedidos-com-a-agencia`: quantos pedidos a agência ainda não confirmou (só o número do topo) |
| `eventos` (B) | eventos sem código (reaproveita `pendenciasDosEventos`). "Confronto sem fila" saiu do Início em 24/11/2026; a falta da fila aparece só na escala do evento |
| `comunicacao` (C) | copys com falta de dado, copys desatualizadas |
| `logistica` (D) | eventos no prazo do aviso (padrão D-90, configurável) ainda sem nenhum pedido de voo, fora os marcados como "não precisa de voo" e as Masterclasses: por evento, dias que faltam; pedidos alterados sem novo retorno da SDC |
| `logistica` (D), desde 25/11/2026 | "Compras da SDC a aprovar" (`compras-a-aprovar`): pedidos de voo e de hospedagem com compra registrada e pagamento ainda não aprovado, inclusive de eventos que já passaram: referência, passageiro (ou "Hospedagem"), evento e valor |
| `custos` (D) | solicitações para auditar (destaque para as críticas) |
| `disponibilidade` (A) | enquetes que fecham em até 3 dias |

### 7.4 O que se lê direto das tabelas (sem depender do código de outra frente)

Pela regra D2, estas leituras ficam no repositório de quem precisa, usando o schema Drizzle da onda 0:
Comunicação lê convocação, escala, pessoa, hospedagem, quartos e trechos de voo; Escalas lê disponibilidade, funções e
coordenadas; Logística lê convocações com deslocamento; Custos lê convocações e veículo; Pessoas lê o histórico de
convocações. Se uma consulta ficar repetida em dois módulos, ela continua duplicada (é leitura, muda pouco) até a
segunda mudança pedir uma visão no banco.

---

## 8. Plano em ondas e donos de arquivos compartilhados

### 8.1 Ondas

```mermaid
flowchart LR
  subgraph O0[Onda 0 · fundação]
    D0[0a dados: migration 0004, schema, semente]
    F0[0b dev: lint, core/ambiente, fluxos/_base, _servidor, componentes, painel, rotas-esqueleto, calendário]
  end
  subgraph O1[Onda 1 · 4 frentes em paralelo]
    A1[A Pessoas + Disponibilidade]
    B1[B Evento Resumo + Escalas + Aprovação]
    C1[C Comunicação + Modelos de copy]
    D1[D Logística voos/hospedagem + Custos + Regras de custo]
  end
  subgraph O2[Onda 2]
    B2[B Início + Regras de vagas]
    C2[C Locais e hotéis + copy de hospedagem/voo]
    D2[D Caronas + rooming sugerido]
    A2[A Testes ponta a ponta + histórico da pessoa]
  end
  O3[Onda 3 · revisão de segurança e UI/UX, validação com o usuário]
  D0 --> F0
  O0 --> O1 --> O2 --> O3
  B1 -. 7.2 convite .-> C1
```

**Onda 0 — fundação (bloqueia as outras; 2 pessoas).**
- *0a, especialista de dados:* migration 0004 (§5) e `.down.sql`; schema Drizzle (`schema/eventos/logistica.ts` e
  `registro-acao.ts` novos; `evento.ts`, `disponibilidade.ts`, `custos.ts`, `comunicacao.ts`, `index.ts` alterados);
  semente (§5.4) e marcador `eventos.ambiente`.
- *0b, dev-fullstack:* regra de lint de `src/fluxos/**`; `src/core/ambiente`; `Executor` e `registrarAcao`
  (depois do schema da 0a); `src/fluxos/_base`; `src/app/(time)/_servidor`; componentes da doc 08 §3 em
  `_componentes/`; `painel.tsx` com todos os links, item ativo nas rotas `/eventos/[id]/…`, logo → `/inicio` e o texto do
  cabeçalho (§3.2); `eventos/[eventoId]/layout.tsx` e `configuracoes/layout.tsx`; **páginas-esqueleto** ("em construção")
  de todas as rotas da §6, para nenhuma frente criar pasta que outra também cria; `index.ts` vazios dos módulos novos e
  das pastas de `src/fluxos/`; ajustes do Calendário (valores novos de `status_escala`, rótulos, legenda, `.situacao-*`,
  `CartaoDoEvento` como link) e `ESCALA_FECHADA` em `gerar-vagas.ts`.
- Pronto quando: `npm run lint`, `typecheck`, `test` verdes; `banco:local` sobe com a 0004; os testes da guarda passam;
  todas as rotas abrem (esqueleto) em `dev:local` e em modo somente leitura.

**Onda 1 — quatro frentes (pastas exclusivas).**

| Frente | Pastas e arquivos que só ela toca |
|---|---|
| A · Pessoas + Disponibilidade | `src/modules/pessoas/**`, `src/modules/disponibilidade/**`, `src/fluxos/pessoas/**`, `src/fluxos/disponibilidade/**`, `src/app/(time)/pessoas/**`, `src/app/(time)/disponibilidade/**` |
| B · Evento + Escalas + Aprovação | `src/modules/escala/**`, `src/modules/eventos/**` (menos os arquivos do Calendário, congelados), `src/fluxos/eventos/**`, `src/fluxos/escalas/**`, `src/app/(time)/eventos/[eventoId]/page.tsx` e `acoes.ts`, `…/eventos/[eventoId]/escala/**`, `src/app/(time)/escalas/**` |
| C · Comunicação + Modelos de copy | `src/modules/comunicacao/**`, `src/fluxos/comunicacao/**`, `src/app/(time)/comunicacao/**`, `…/eventos/[eventoId]/comunicacao/**`, `src/app/(time)/configuracoes/modelos-de-copy/**` |
| D · Logística + Custos + Regras de custo | `src/modules/logistica/**`, `src/modules/custos/**`, `src/fluxos/logistica/**`, `src/fluxos/custos/**`, `src/app/(time)/logistica/**`, `src/app/(time)/custos/**`, `…/eventos/[eventoId]/logistica/**`, `…/eventos/[eventoId]/custos/**`, `src/app/(time)/configuracoes/regras-de-custo/**` |

Ordem dentro de cada frente: domínio com testes → repositório → fluxo (teste de integração no banco local) → página →
actions. B entrega primeiro o contrato 7.2. Todas entregam `resumoParaInicio` (7.3) antes de fechar a onda.

**Onda 2.**

| Frente | O quê | Pastas |
|---|---|---|
| B | Início; `/` → `/inicio`; Configurações › Regras de vagas (+ recalcular) | `src/app/(time)/inicio/**`, `src/fluxos/inicio/**`, `src/app/page.tsx`, `src/app/(time)/configuracoes/vagas/**`, `src/modules/escala/**`, `src/fluxos/escalas/**` |
| C | Configurações › Locais e hotéis; copy de hospedagem e `voo.*` (se não fechou na onda 1) | `src/app/(time)/configuracoes/locais/**`, `src/modules/eventos/**` (dono passa de B para C), `src/fluxos/eventos/**`, `src/modules/comunicacao/**`, `src/fluxos/comunicacao/**` |
| D | Caronas (`/logistica/caronas`), rooming sugerido por sexo | as mesmas da onda 1 |
| A | Testes ponta a ponta dos fluxos (§9), histórico na ficha da pessoa | `src/test/ponta-a-ponta/**` (novo), as mesmas da onda 1 |

**Onda 3.** Revisão de segurança (guarda de escrita, validação das actions, dados pessoais na cópia local) e de UI/UX
(estados, acessibilidade), validação dos fluxos com o usuário, correções pontuais com dono definido pelo gerente.

### 8.2 Arquivos compartilhados e dono por onda

Fora da onda do dono, o arquivo fica **congelado**; quem precisar mudar pede ao gerente.

| Arquivo | Onda 0 | Onda 1 | Onda 2 |
|---|---|---|---|
| `src/app/(time)/_componentes/painel.tsx` | 0b | congelado | B (só se o Início pedir ajuste) |
| `src/app/(time)/_componentes/*` (componentes da doc 08 §3) | 0b | congelado (componente novo e local vai em `_componentes/` da própria rota) | congelado |
| `src/app/(time)/_servidor/*` | 0b | congelado | congelado |
| `src/app/(time)/eventos/[eventoId]/layout.tsx` | 0b | congelado | congelado |
| `src/app/(time)/configuracoes/layout.tsx` | 0b | congelado | congelado |
| `src/app/page.tsx` | — | congelado | B |
| `src/app/globals.css`, `src/app/estilos/design-system.css` | 0b | congelado | congelado |
| `src/app/(time)/calendario/**` | 0b | congelado | congelado |
| `src/modules/eventos/index.ts` | 0b (só Calendário) | B | C |
| `src/modules/escala/index.ts` | 0b (só `ESCALA_FECHADA`) | B | B |
| `src/modules/comunicacao/index.ts` | — | C | C |
| `src/modules/pessoas/index.ts`, `src/modules/disponibilidade/index.ts` | 0b (vazio) | A | A |
| `src/modules/logistica/index.ts`, `src/modules/custos/index.ts` | 0b (vazio) | D | D |
| `src/fluxos/_base/*` | 0b | congelado | congelado |
| `src/fluxos/<aba>/index.ts` | 0b (vazio) | frente da aba | frente da aba (`inicio`: B; `eventos`: C) |
| `src/core/config/index.ts`, `src/core/ambiente/*` | 0b | congelado | congelado |
| `src/core/db/database.ts`, `src/core/db/registro-acao.ts` | 0b | congelado | congelado |
| `src/core/db/schema/**`, `src/core/db/migrations/**`, `scripts/banco-local/**`, `src/test/banco.ts` | 0a | especialista de dados (a pedido) | especialista de dados (a pedido) |
| `eslint.config.js`, `package.json`, `package-lock.json` | 0b | congelado | congelado |

Dependência nova de pacote: nenhuma prevista (Zod, Drizzle, lucide e Tailwind bastam; cópia para a área de
transferência é API do navegador).

---

## 9. Testes e roteiro ponta a ponta

| Camada | O quê | Como |
|---|---|---|
| Domínio | máquinas de estado (§4), sugestão, cálculo de custo, janela D-90, situação da copy, rooming | Vitest puro, tabela de casos; toda transição inválida testada |
| Serviço | casos de uso com repositório falso | Vitest (padrão de `gerar-vagas.test.ts`) |
| Fluxo | transação real, compare-and-set, travas, `registro_acao` | `*.integracao.test.ts` no banco local (padrão de `sincronizar-turmas.integracao.test.ts`) |
| Guarda | as três travas | Vitest sem banco + um teste de integração com o marcador ausente |
| Ponta a ponta (onda 2, A) | o roteiro abaixo encadeado pelos fluxos | `src/test/ponta-a-ponta/*.integracao.test.ts` |

**Roteiro que o usuário vai testar no `dev:local`:**
1. Pessoas: completar o perfil de uma pessoa (sexo, funções, veículo, coordenadas).
2. Disponibilidade: abrir enquete com dois eventos; registrar respostas em nome de três pessoas (selo aparece).
3. Evento (Confronto): informar a fila → vagas de pai/mãe aparecem; digitar o número de Staff; confirmar todas as funções.
4. Montar escala: sugestões ordenadas por disponibilidade; pôr pessoas; tentar passar do número de vagas (recusa).
5. Enviar para aprovação → Aprovação: devolver com comentário → corrigir → reenviar → aprovar.
6. Comunicação: uma pessoa sem sexo aparece "Falta dado"; corrigir em Pessoas; copiar e marcar como enviada; ao enviar
   a última, a escala fica "Comunicada". (Desde a 0013 quem está na escala já conta como confirmado: não há mais
   "Aguardando resposta".)
7. Escala: reabrir para trocar quem avisou que não pode (lixeira na linha da pessoa); aprovar de novo; comunicar o substituto.
8. Logística: registrar pedido de voo (ida e volta) → registrar retorno da SDC → copy de hospedagem fica "Desatualizada".
   Montar quartos por sexo e alocar.
9. Custos: registrar solicitação em nome do staff (alerta de consumo aparece); reprovar com motivo; corrigir; aprovar.
10. Início: cada pendência criada acima aparece e some depois de resolvida.
11. Rodar `npm run dev` (sem modo local): telas abrem somente leitura, nenhuma ação grava.

---

## 10. Riscos e dívida técnica

| # | Risco | Mitigação / o que monitorar |
|---|---|---|
| R1 | Escrita chegar à produção por configuração errada (túnel em localhost, variável copiada) | Três travas (§3.1), a terceira no próprio banco; testes da guarda no CI |
| R2 | A 0004 está no repositório: um `npm run db:migrate` com o `.env` de produção a aplicaria no `iam-pessoas` | Decidir antes da onda 0 como a 0004 fica fora da produção (ex.: `db:migrate` recusar rodar sem confirmação explícita, ou manter a 0004 fora da `main` até a liberação). Handoff dados/DevOps |
| R3 | `convocacao_status_check` e `AGUARDANDO_APROVACAO`/`DEVOLVIDA` em tabelas nascidas no GH | O GH grava `ACEITA`/`RECUSADA` (cobertos) e não usa `status_escala`; conferir com o Lucas antes de levar à produção |
| R4 | Sem Realtime: duas pessoas editando a mesma escala | Compare-and-set nas transições e `FOR UPDATE` nas vagas; a tela pede recarregar. Realtime volta com o Supabase |
| R5 | Dados pessoais da produção copiados para o disco local (`.banco-local/`) | A cópia não traz `core.pessoa`. Nas 8 tabelas, texto livre, endereço e identificador de pessoa são mascarados (`src/core/db/copia-segura.ts`); o calendário vem como está. `.banco-local/` está no `.gitignore` e, com o banco `eventos_teste`, se apaga em 30 dias. O log da cópia não tem senha nem valor de coluna |
| R6 | `{{link_custos}}` sem portal bloqueia toda copy de escalação | Decisão do usuário (§11) |
| R7 | Km, preço do litro e coordenadas digitados à mão | Aceito para o teste local; Google Maps (ADR 0001) depois. Os campos já existem (`rota_cache_id`) |
| R8 | `src/fluxos` virar "serviço de tudo" | Regra: fluxo só orquestra (transação, ordem, tradução de erro). Regra de negócio fica no `domain/` do módulo; revisão recusa `if` de negócio em fluxo |
| R9 | Quem escreve em qual tabela não é verificado pelo lint | Tabela 2.3 na revisão; depois, teste que procura `insert/update/delete` por tabela fora do módulo dono |
| R10 | PIX, endereço e polo da pessoa ficam no GH | "Sem PIX" e "endereço no mapa" fora desta rodada; doc 08 §14 propõe uma visão no `sensivel` (PR no GH) |
| Dívida | `padrao.ts` e o Calendário usam o padrão antigo (página → módulo) | Funciona; migrar para `@/fluxos/calendario` quando alguém mexer no Calendário |

---

## 11. Decisões que precisam do usuário

Hipótese adotada entre parênteses; dá para seguir com ela, mas muda telas e regras.

1. **Mudança depois de aprovada:** trocar quem disse "não pode" exige reabrir e aprovar de novo? (Sim, sempre reabrir.)
2. **Escala aguardando aprovação:** quem monta ainda pode mexer? (Não: fica travada até aprovar ou devolver. A doc 08 supunha que sim.)
3. **`{{link_custos}}` enquanto o staff não tem portal:** usar o link do formulário de hoje (configurável) ou tirar a variável do modelo? (Bloquear até decidir.)
4. **Referência do pedido à SDC:** `SDC-000001`, uma numeração para voo e hotel? E um pedido de voo = um passageiro com ida e volta? (Sim aos dois.)
5. **Créditos de hotel e fatura da SDC:** ficam para a próxima rodada? (Sim; aba "Créditos" como "em breve".)
6. **Enviar para aprovação com vagas sem pessoa:** permitir, com aviso para a líder? (Sim.)
7. **Janela de voo:** D-90 abre a compra; a partir de quantos dias o pedido conta como "atrasado"? (D-60.)
8. **Staff do Confronto digitado:** a regra do tipo `CONF` ganha `STAFF` com `digitado` (vale também quando levar à produção)? (Sim.)

### 11.1 Decisões provisórias do gerente (28/10, para os testes no banco local)

Valem para esta rodada; validar com o Vitor e a Patricia antes de levar à produção.
Onde a doc 08 diverge, vale o que está aqui.

| Tema | Decisão provisória |
|---|---|
| Itens 1, 2, 4, 5, 6, 7 e 8 acima | Seguem a hipótese entre parênteses. |
| Item 3, `{{link_custos}}` | Vira um valor configurável em Configurações. Vazio = copy bloqueada (regra do dado faltando). A semente local preenche `https://exemplo.test/custos` para o fluxo ser testável. |
| `convocacao.status` | `SUGERIDA`, `CONVIDADA`, `ACEITA`, `RECUSADA`, `CANCELADA` (§4.2). `ACEITA` coincide com o GH. A semente local troca `ESCALADA`→`SUGERIDA` e `CONFIRMADA`→`ACEITA`. Avisar o Lucas antes do CHECK ir à produção. |
| `regra_custo.vigente_desde` | Fixar `2026-10-22` (data da carga na produção) na semente local; migration de correção fica para quando for à produção. |
| Escala comunicada | Passa a `COMUNICADA` sozinha quando todas as copys de escalação forem marcadas como enviadas. |
| Aprovação sem login | Registra data/hora e o usuário de teste. |
| Motivo em custos | Obrigatório para reprovar e para aprovar com alerta crítico; opcional no resto. |
| Item 7, janela de voo (24/11/2026) | O D-90 virou configurável em Configurações › Aviso de voos (7 a 365 dias, padrão 90). O "atrasado" deixou de ser 60 fixo: é dois terços do aviso, no máximo 60 (§4.5). O aviso é só na tela, para a líder e o time. |
| Voos e hotel pela SDC (24/11/2026, migration 0015) | "Nós solicitamos e eles compram." Voo: pedido por evento + pessoa do staff, sem depender da escala; mais de um pedido ativo por pessoa no evento, com confirmação; tela agrupada por mês e evento como a planilha; aviso por evento, com "não precisa de voo". Hospedagem: o time monta os quartos sem hotel, pede à SDC e registra no retorno o hotel, a reserva, o valor e a forma de pagamento; apartamento da IAM continua sem pedido; "sem hospedagem" por evento. Datas de solicitação e de compra são as do registro no sistema. Sem login nem perfil para a SDC (não decidido). |
| Acesso da SDC e aprovação do pagamento (25/11/2026, migration 0016) | "Time solicita, SDC coloca o valor e nosso time aprova falando que usamos." A SDC entra pelo Google com um e-mail da lista mantida pela líder (nada no cadastro do GH), vê só pedidos de voo e de hospedagem e registra tudo da compra. O time aprova **depois** da compra; a aprovação cai se a compra mudar. Detalhes e riscos em docs/09 §15. |
| Hotel sem depender da escala (25/11/2026, migration 0017) | "Precisamos que os hotéis também possam ser pedidos juntos com os voos, não apenas na escala." Quem precisa de hotel é a união de três origens (escala, "Também precisa de hotel" no pedido de voo, acrescentada na Hospedagem); o ocupante do quarto passou a ser a pessoa no evento, com a convocação opcional. Regras de conflito e consumidores em §4.6. |
| Masterclass e data real (25/11/2026, migration 0019) | O voo de Masterclass é uma turnê: o pedido é da primeira palestra e guarda a última como "evento da volta". Voos e Hospedagem (e a SDC) ganham o recorte Eventos \| Masterclass. A hospedagem de Masterclass usa o que já existia; "pré-reserva" = pedido feito e não emitido. Solicitação e compra têm data real, informada por quem lança (não futura; compra não antes da solicitação); o histórico guarda a hora do lançamento. Forma de pagamento também no voo. Detalhes em §4.7. |
| Pedido de voo sem aeroporto (26/11/2026, migration 0020) | "Pedido de voo: tirar qual aeroporto." O time pede por cidade (a de origem, sugerida pelo cadastro da pessoa, e a do evento, sugerida pelo local); a SDC escolhe o aeroporto e informa o código na compra, se quiser. Pedido antigo continua só com o aeroporto. Detalhes em §4.8. |
| Formulário de custo do staff (24/11/2026) | `/solicitar-custo` substitui o Google Forms: aberto do primeiro dia do evento até 5 dias depois do último (inclusive, fuso de São Paulo); fora do prazo, só o time registra. A pessoa informa só deslocamento e despesas; remuneração e alimentação são fixas e entram sozinhas pela regra (quantidade 1, como a tela do time sugere). Tipo de combustível e data do evento ficam de fora. Correção pelo staff só da reprovada, até 5 dias depois da reprovação. Detalhe na doc 08 §11.4. |
| Comprovante do custo (24/11/2026) | Anexo no formulário do staff: até 3 arquivos de 8 MB (JPEG, PNG, WebP ou PDF, conferidos pelos bytes), obrigatório quando há deslocamento ou despesa. Storage do Supabase, bucket privado `eventos-comprovantes`, pelo protocolo S3 com chave de acesso S3 (nunca a `service_role`); leitura por rota autenticada que redireciona para URL pré-assinada de 5 minutos. Sem as variáveis, o anexo fica desligado e o formulário funciona sem o campo. |
| Custo aprovado (24/11/2026) | Mensagem pronta para copiar e mandar no WhatsApp (primeiro nome, evento, protocolo, valor). O sistema não envia. **Construção futura:** envio automático pelo WhatsApp. |
| Pessoa nova | Sem botão "Nova pessoa" (cadastro é do GH); no local, usar as 60 pessoas semeadas. |
| WhatsApp | Só copiar e marcar como enviada; botão do WhatsApp inativo com "em breve". |
| Permissões por papel | Fora desta rodada (sem login). |
| Proteção da migration 0004 | `npm run db:migrate` recusa rodar contra host que não seja localhost sem confirmação explícita. |
| Copy desatualizada × COMUNICADA | A escala vira COMUNICADA quando toda pessoa ativa recebeu a copy ao menos uma vez; copy desatualizada depois disso aparece como pendência (Comunicação e Início), sem voltar o status. |
| Mudar o link de custos | Deixa as copys de escalação já enviadas como desatualizadas (o link é dado da copy). |
| Modelos ativos do mesmo tipo | Ativar um modelo desativa os outros do mesmo tipo (um ativo por tipo). |
| Polo da pessoa | O que a pessoa escolheu no Meu cadastro (`pessoa_evento.polo_id`). Vazio: o vínculo ativo mais recente do GH (`core.vinculo`). Lista, ficha, dashboard e enquete usam esse critério. |
| Alterar eventos de uma enquete criada | Fora desta rodada (remover evento apagaria as respostas). |
| "Último evento" da pessoa | Conta só convocações ACEITAS em eventos já iniciados (quem de fato serviu). |
| Deslocamento depois de aprovada | Editável sem reabrir (não muda quem está na escala); travado só enquanto a escala está com a líder. |
| Mesma pessoa em mais de uma função do evento (10/11/2026) | Permitido (planilhas: staff num dia e fotógrafo nos outros; DJ e som na Masterclass). `convocacao.principal` marca a convocação que carrega o que é da pessoa no evento: deslocamento, carona, quarto, pedido de voo, solicitação de custo e copy. Logística, comunicação e custos listam só a principal; a copy leva todas as funções. Se a pessoa sai da principal e segue em outra função, a mais antiga herda a principal e os vínculos vão junto (`passarPrincipalAdiante` + `AoTrocarPrincipal` no fluxo). Migration 0008. O total de pessoas (resumo, quadro, dashboard e aprovação) conta essa pessoa uma vez (`contarPessoas` ou `count(distinct)`, pela convocação principal). As vagas preenchidas continuam somadas por função. A sugestão de Staff usa a mesma contagem única, só da escala final: DJ + fotógrafo + social media + palestrante com convocação ACEITA entram uma vez por pessoa (piso zero). Sugerida, convidada, recusada e cancelada não descontam. |
| Conflito de agenda | Recusa incluir a pessoa (§4.2). Validar com a Patricia se há casos legítimos (ex.: Masterclass e evento no mesmo dia). |
| "Desfazer" ao aprovar | Não nesta rodada; o caminho é reabrir e aprovar de novo. |
| Trocar o tipo de um modelo ativo | Recusado ("desative antes"). |
| Local com nome repetido | Recusado no mesmo tipo, cidade e UF (sem diferenciar maiúsculas). Desde a 0018, também é recusado cadastrar à mão (como local de evento ou hotel) um lugar que já veio do IAM Control, comparando sem maiúsculas, acentos e espaços repetidos (§6.8.1). |
| Masterclasses nas listas | Escalas abre escondendo Masterclasses; o Início agrupa ("+N Masterclasses"). |
| Alerta de custo por km | Texto "acima do limite de R$ 0,95" (sem arredondamento enganoso); o modal de aprovar com crítico lista todos os alertas. |
| Lugares do veículo | `pessoa_veiculo.lugares` = lugares para passageiros (sem o motorista). |
| Cálculo de custo (doc 03, a confirmar com o financeiro) | Pedágio digitado é de um sentido (×2 na ida e volta); custo por km dos alertas = preço do litro ÷ consumo; `custo_item` é unitário × quantidade; faixa de depreciação sobre os km de ida e volta somados. |



## 12. Antes de publicar (revisão de segurança de 28/10)

Corrigido nesta rodada: servidor de desenvolvimento só em `127.0.0.1` (A1), travas que não aceitam `host`/`options`
na URL e marcador lido do banco e não da sessão (M1), limite de tamanho nos formulários (M2), logs de erro sem os
valores das consultas (M3).

Pendente, obrigatório antes de publicar:

- **Login e autorização** por papel, objeto e polo, com segregação de funções (quem monta não aprova; quem registra
  custo não audita) — M7.
- **Papel de banco com o mínimo de privilégio** para o app (sem `sensivel`/`gh`), leitura em transação somente
  leitura fora do modo local — M4; papel da cópia local só com SELECT nas 8 tabelas.
- **Trilha de auditoria completa**: registrar quem fez em perfil/coordenadas, locais, enquete, evento, vagas e
  convocação; entidades `PESSOA`, `LOCAL`, `ENQUETE`, `EVENTO` no `registro_acao` — M5.
- **`registro_acao` só-inclusão de verdade** (papel sem UPDATE/DELETE/TRUNCATE) e decisão sobre as FKs com
  `ON DELETE SET NULL`, que hoje conflitam com o trigger e afetam apagar pessoa/usuário no banco compartilhado com
  o GH — M6 (decisão de produto: pseudonimizar ou anular a referência).
- **Privacidade**: base legal e finalidade das coordenadas e do sexo, retenção de `registro_acao`/`mensagem`/
  `pedido_sdc`, caminho de eliminação, avaliar RIPD (geolocalização de casa do staff); Postgres local sem `trust` — B2.
