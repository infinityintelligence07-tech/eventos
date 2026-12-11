# Eventos

Sistema do time de eventos da IAM: escala de eventos e Masterclass, comunicação com o staff,
logística (carona, voo, hotel) e custos. Fase atual: backend e banco.

- Banco: Supabase `iam-pessoas` (sa-east-1), compartilhado com o GH (repo GH-System).
  Este repo só cria migrations do schema `eventos`; `core` e `sensivel` são lidos (ver `src/core/db/schema/core.ts`).
- Decisões: [docs/adr/0001-banco-pessoas-gh-eventos.md](docs/adr/0001-banco-pessoas-gh-eventos.md). Onda 0 (propostas): [docs/adr/README.md](docs/adr/README.md)
- Requisitos: [docs/01-requisitos-e-viabilidade.md](docs/01-requisitos-e-viabilidade.md)
- Regras de custo: [docs/03-regras-de-custo.md](docs/03-regras-de-custo.md)

## Rodar

```bash
npm ci
cp .env.example .env          # DATABASE_URL (o usuário cola; nunca commitar)
npm run dev                   # web em http://localhost:3000 (GET /api/health, /api/health?db=1)
npm run worker                # fila pg-boss no schema pgboss_eventos
npm run sync:turmas           # sincroniza as turmas do IAM Control uma vez (-- --a-partir-de=AAAA-MM-DD); grava onde o .env aponta
npm run sync:turmas:local     # o mesmo, gravando só no banco local (a produção não é tocada)
npm run sync:colaboradores    # sincroniza as contas do IAM Control uma vez (login, time e staff; docs/10)
npm run lint && npm run typecheck && npm test
TEST_DATABASE_URL=local npm test   # inclui integração, no Postgres do banco:local (senha lida de .banco-local/)
# Sem esse arquivo, a guarda de produção usa TEST_APP_EVENTOS_URL (veja .env.example). O CI já define.
```

## Desenvolvimento local (banco de teste)

```bash
npm run banco:local           # recria do zero o banco eventos_local (Postgres 15 em .banco-local/, 127.0.0.1:55432)
                              # monta o novo à parte e só troca no fim: se a leitura da produção falhar, o atual fica
npm run dev:local             # next dev com esse banco (EVENTOS_MODO=local); outra porta: npm run dev:local -- -p 3001
npm run banco:teste           # monta o banco do ambiente de teste publicado ("Entrar como" para o time testar; docs/11)
```

- `banco:local` copia da origem, **só leitura** (transação `READ ONLY` conferida), polos, locais, eventos, escalas,
  tipos de evento, funções, regras de custo e modelos de copy (com os mesmos ids). A origem é **só**
  `ORIGEM_DATABASE_URL` com o papel `app_eventos_copia` (só `SELECT` nas tabelas copiadas). Sem ela o comando falha
  e não usa a `DATABASE_URL` do app. Texto livre, endereço (rua, número, complemento, bairro, CEP, coordenada) e
  identificador de pessoa saem mascarados; o calendário (datas, código, status, cidade e UF) vem como está. O destino
  tem de ser loopback (no `banco:teste`, também o host de `TESTE_HOST_PERMITIDO`) e não pode ser o mesmo banco da origem.
  Supabase e o projeto de produção são recusados mesmo nesse host explícito. Antes de qualquer escrita, o banco
  `postgres` do servidor precisa ter `eventos.ambiente` em `local` ou `teste` no catálogo. Banco de destino que já
  existe só é apagado se o catálogo dele também estiver em `local` ou `teste`. Cada cópia grava uma linha em `.banco-local/copias.log`
  (quem, quando, host, porta e banco sem senha, linhas por tabela). A pasta `.banco-local/` e o banco `eventos_teste`
  não passam de 30 dias. Aplica todas as migrations do repositório (inclusive as que ainda não foram à produção),
  grava o marcador `eventos.ambiente = 'local'` no banco e semeia ~60 pessoas fictícias (`@exemplo.test`, telefones
  `90000-xxxx`, sem CPF/PIX) nos 8 polos, uma enquete aberta e um cenário por frente nos próximos ASM/Confronto com vagas:
  escala `APROVADA` (convocações em todos os status, copys enviadas e desatualizada, pedidos à SDC, hotel com quartos,
  solicitações de custo com e sem alerta), `AGUARDANDO_APROVACAO`, `DEVOLVIDA` (com comentário) e `RASCUNHO` com fila.
  `link_custos` fica em `https://exemplo.test/custos`.
- Postgres local com senha (scram-sha-256), escutando só em `127.0.0.1` e com socket em `.banco-local/socket`.
  As senhas (`postgres` e `app_eventos`) são geradas na criação do cluster e ficam em `.banco-local/credenciais.json`
  (0600, fora do Git); nenhum comando as exibe. Um cluster antigo sem senha é apagado e recriado no próximo `banco:local`.
- O app local conecta como **`app_eventos`** (papel da 0005, com os grants e as políticas de verdade). O banco também
  recebe a proposta de acesso do GH ao `core` (`docs/gh-proposta-papeis-do-eventos.sql`: perfis, grants e políticas).
- Usuários do "Entrar como" (ids fixos): Time A `7e570000-0000-7000-8000-000000000001` (`EVENTOS_TIME`),
  Time B `…0003` (`EVENTOS_TIME`; é também o staff da primeira solicitação de custo), Líder `…0005` (`EVENTOS_LIDER`)
  e Sem perfil `…0007`.
- `dev:local` sobe o Postgres local se estiver parado e sobrescreve `DATABASE_URL` sem tocar no `.env`.
  Postgres em outro caminho: `PG_BIN=/caminho/bin npm run banco:local`.

## Login (docs/09)

- **Produção:** só Google, pelo Supabase Auth do `iam-pessoas` (o mesmo do GH). Entra quem tem `core.usuario` ativo
  com o mesmo e-mail **e** perfil `EVENTOS_TIME` ou `EVENTOS_LIDER` (escopo `GLOBAL`) em `core.usuario_perfil`.
  Sem cadastro: a sessão é encerrada e o login mostra o aviso. Sem perfil: `/sem-acesso`.
- **Modo local (`dev:local`):** sem Google. Sem sessão vai para `/entrar-local` ("Entrar como"), que lista os usuários
  do banco local e só existe com as três travas do banco local abertas. "Sair" no cabeçalho.
- O `middleware.ts` só renova a sessão e manda para `/login`; quem decide o acesso é o layout do `(time)` e as actions.
  A sessão é conferida no Supabase Auth uma vez por requisição, no servidor (docs/09 §2.3.1).
- Variáveis (opcionais fora de produção, **obrigatórias em produção**): `NEXT_PUBLIC_SUPABASE_URL`,
  `NEXT_PUBLIC_SUPABASE_ANON_KEY` (chave pública; o Eventos não usa `service_role`) e `EVENTOS_URL_PUBLICA`
  (endereço público do Eventos, usado no retorno do Google e no destino do callback; nunca o `Host` da requisição).
  No Supabase, `EVENTOS_URL_PUBLICA/auth/callback` precisa estar nas Redirect URLs.

## Estrutura

```
src/
  app/                 Next.js (rotas). Interface ainda não aprovada: só API por enquanto.
  core/                infraestrutura: config (env validado com Zod), db, logging (pino), jobs (pg-boss)
  modules/<nome>/
    domain/            regras puras, sem banco, sem relógio, sem ambiente (o lint barra)
    index.ts           interface pública do módulo
  jobs/                junta módulos e infraestrutura (sincronização de turmas)
  worker.ts            processo do pg-boss
```

Arquitetura das abas: [docs/07-arquitetura-abas-do-time.md](docs/07-arquitetura-abas-do-time.md).
Telas: [docs/08-telas-do-time.md](docs/08-telas-do-time.md).

No menu lateral, o bloco Operação lista Calendário, Disponibilidade e Escalas, nesta ordem (`ROTAS_DO_MENU`).
Os históricos de tela abrem recolhidos (`SecaoRecolhivel`, doc 08 §3.14): escala do evento, detalhe do custo, ficha da pessoa e valores anteriores da regra de custo.

O seletor de período (início e fim, fuso `America/Sao_Paulo`) fica em `modules/indicadores/domain/intervalo.ts`
e no componente `SeletorDePeriodo`. A dashboard da agência aplica o intervalo no `WHERE` da consulta de pedidos
que já existia (pelo início do evento) e ignora `periodo`/`ref` (`lerIntervalo` com `mesAno: false`).
O mês/ano da aba Geral (`lerPeriodo`) não lê `inicio`/`fim`. Custos e Voos podem ligar `mesAno: true` (docs/08 §4.5).

## Turmas do IAM Control → eventos → vagas

O worker roda `sincronizar-turmas` a cada 30 min (6h–23h, Brasília):

1. Lê `GET /api/webhooks/eventos/turmas` do IAM Control (módulo `integracao-eventos` do
   IAM-Control-Backend, token exclusivo `EVENTOS_WEBHOOK_TOKENS` lá = `IAM_CONTROL_EVENTOS_TOKEN` aqui).
2. Converte cada turma (`modules/eventos/domain/turma.ts`): tipo pelo treinamento (IPR vira ASM a partir
   da edição 230), código `SIGLA_POLO_EDIÇÃO`, datas em Brasília, status, público e local.
3. Cria ou atualiza o evento pela `iam_control_turma_id`. O IAM Control manda em datas, edição, polo,
   local e cancelamento. Expectativa de público só é preenchida se estiver vazia; pessoas na fila é do time.
   Evento apagado no Eventos não volta. Código já usado por outro evento fica em branco e é avisado.
4. Gera as vagas da regra do tipo (`modules/escala`): linhas `origem = REGRA`, das 08:00 às 18:00 no primeiro
   dia, escala em `RASCUNHO`, sem pessoas. Linhas `MANUAL` não são tocadas; vaga com convocação não é
   removida; escala `APROVADA`/`COMUNICADA` e evento cancelado/concluído não são recalculados.

O resumo (criados, atualizados, ignoradas e por quê, conflitos, avisos) vai para o log.

Regras puras já prontas, com testes:

| Módulo | Regra |
|---|---|
| `escala` | Vagas por tipo de evento a partir de `tipo_evento.regra_vagas` (Confronto, ASM). Fórmulas editáveis, avaliadas sem `eval`; dado faltando vira pendência, não 0. A sugestão de Staff é a fórmula atual menos DJ, fotógrafo, social media e palestrante aceitos na escala (convocação ACEITA), com piso zero; sugerida e convidada não descontam, e a mesma pessoa aceita em duas dessas funções conta uma vez. Pessoa em duas funções conta uma vez no total de pessoas; a vaga preenchida continua por função. A ordem de exibição das funções é a constante `ORDEM_DAS_FUNCOES` (treinador, palestrante, coordenação, líder do evento, líder, DJ, social media, fotógrafo, staff líder, staff); o resto vai depois, por nome, sem distinguir maiúscula nem acento. TREINADOR já está na constante: sem a linha no banco, as telas seguem e não inventam a função. A ordem do array `regra_vagas` continua sendo a de cálculo. Com `funcoesHabilitadas` (ADR 0013, migration 0029), a função fora da lista do tipo não gera vaga; lista vazia não gera nenhuma. A fórmula seguinte ainda usa o número. Treinador gera vaga só se o tipo contém `TREINADOR` e `vagasTreinador` é inteiro de 1 a 500 (ADR 0012, migration 0028). Quem tem `evento.editar` define essa quantidade (decisão do usuário em 08/12/2026). |
| `comunicacao` | Motor de copy: `{{evento.cidade}}`, `{{genero:ESCALADO\|ESCALADA}}`, lista do que falta, hash dos dados para marcar copy desatualizada, saudação e período em português. |
| `eventos` | Código `SIGLA_POLO_EDIÇÃO`: montar, separar e normalizar o que foi digitado nas planilhas. |
| `indicadores` | Sequência atual de eventos do polo sem servir (2 ou mais) e a coluna Serviu do período. Serviu = aceitou (`ACEITA`); sugerida e convidada não contam. Polo do cadastro, com fallback no vínculo, só no cálculo. Cancelado fica de fora. Só entra evento cujo início já passou (`America/Sao_Paulo` na data mostrada). Ordem: maior sequência, depois o último serviço mais antigo (quem nunca serviu vem antes), depois o nome. A tela mostra nome, quantidade e data, no máximo 8, com `semServir=todos` para abrir o resto. |
| `disponibilidade` | Evento cancelado sai da enquete e do link. Resposta nova para ele é recusada; a já gravada permanece no histórico. O polo da pessoa é o do Meu cadastro (`pessoa_evento.polo_id`); vazio, cai no vínculo ativo mais recente do GH. |

Os testes leem os tipos de evento e os modelos de copy direto da migration `0002`, então um dado inicial inválido quebra o CI.

A guarda de produção (`src/fluxos/_base/__tests__/producao.integracao.test.ts`) entra como `app_eventos`.
No `banco:local`, a senha fica em `.banco-local/credenciais.json`. Sem o arquivo, `TEST_APP_EVENTOS_URL` aponta para
o mesmo papel num Postgres só de teste em `127.0.0.1` (no CI o valor é literal no workflow, não é secret do GitHub).
A senha não é a do usuário `postgres`, nem a `TESTE_SENHA_DO_APP`, nem senha de produção. Sem arquivo e sem essa URL,
a guarda fica de fora.

Testes de integração (`*.integracao.test.ts`) rodam com `TEST_DATABASE_URL`: criam um banco descartável com a
estrutura do GH (`src/test/fixtures/gh-schema.sql`, gerada por `pg_dump --schema-only` das migrations do GH-System)
e aplicam as migrations do Eventos e a proposta de acesso do GH por cima. Regere a fixture quando o GH mudar `core` ou
as tabelas de evento. `TEST_DATABASE_URL=local` usa o Postgres do `banco:local`; `BancoDeTeste.comoPapel` roda SQL como
`app_eventos`/`app_eventos_leitura`/`app_eventos_copia` (grants e RLS de verdade).

## Camiseta, Confronto e CNPJ (ADR 0015, em revisão)

O staff, no Meu cadastro, e o time, na ficha com `pessoas.editar`, gravam `possui_camiseta`, `fez_confronto` e `tem_cnpj`
por PATCH: só o campo alterado, `{ antes, depois }`. O `UPDATE` compara com `IS NOT DISTINCT FROM`. Zero linhas vira 409
e a transação desfaz (inclusive o `registro_acao`). O aviso do titular fala "o seu cadastro"; o do time fala "o cadastro
de {nome}" (sem nome, "o cadastro desta pessoa"). O 409 devolve só o sim/não atual desses três campos, para atualizar o
`antes` sem apagar o rascunho, e só a quem já pode ver a ficha (o titular, ou quem tem `pessoas.editar`). `antes` igual a
`depois` não grava e não registra. O registro leva só o nome do campo. `atualizado_em` não serve de versão. No Meu
cadastro o `pessoa_id` sai da sessão (`staffDaIdentidade`), nunca do corpo. Não há rota HTTP: o contrato é o das server
actions. A borda chama `patchDosBooleanosSchema`: corpo vazio e campo desconhecido são recusados (422). Omitir um booleano não é corpo vazio: significa não mexer nele.

## Deploy (EasyPanel)

Merge na `main` publica sozinho: quando o CI passa, o fluxo `Deploy` (`.github/workflows/deploy.yml`) aplica as
migrations pendentes, chama os gatilhos do Easypanel (site e worker) e espera os dois responderem em `/api/versao` com a
impressão digital do commit (`scripts/impressao-do-codigo.sh`). Se um serviço não subir com o código novo, o fluxo fica
vermelho. Migration tem de ser compatível com o código anterior (só acrescentar), porque ele fica no ar durante o deploy.

Demo somente leitura em `eventos.iamcontrol.com.br` (Easypanel + Cloudflare Access): [docs/10-publicar-demo.md](docs/10-publicar-demo.md).

### Backlog de operação do CI

1. **Bypasses residuais de `scripts/ci/verificar-docker-pr.sh`.** O script roda no job `verify`. Ele é um alarme contra regressão ou erro de configuração dos workflows. Não é barreira contra um PR hostil: quem tem escrita no repositório pode alterar o próprio check. Esse risco foi aceito. A barreira real (Environment `producao` e a proteção da `main`) continua no backlog, adiada pelo usuário em 08/12/2026.

   O alarme ainda deixa passar estes casos, e o registro deles é este único item: `docker image push` (o texto procurado é `docker push`); `skopeo`; `podman`; `push` com valor `1`, `t` ou `TRUE` (em `outputs`, o texto procurado é `push=true`); um guard negado ou com `&& false` (o `if` é lido como texto e não é avaliado); um job novo disparado por `workflow_run` que o script não classifica como push ou deploy.

Um `Dockerfile`, duas imagens:

```bash
docker build --target web    -t eventos-web .     # (padrão sem --target) Next standalone, porta 3000, healthcheck /api/health
docker build --target worker -t eventos-worker .  # pg-boss
```

Variáveis: `DATABASE_URL`, `WORKER_DATABASE_URL` (opcional, conexão direta para o worker),
`IAM_CONTROL_URL`, `IAM_CONTROL_EVENTOS_TOKEN` (worker), `LOG_LEVEL`; no web, também `NEXT_PUBLIC_SUPABASE_URL`,
`NEXT_PUBLIC_SUPABASE_ANON_KEY` e `EVENTOS_URL_PUBLICA` (ver "Login"). Nunca `EVENTOS_MODO=local` nem `SUPABASE_SERVICE_ROLE_KEY`; `EVENTOS_MODO=demo` só na demo sem login (docs/10).
Opcionais no web, para o anexo de comprovantes: as cinco `COMPROVANTES_S3_*` (abaixo).

### Comprovantes de custo

O formulário de custo do staff (`/solicitar-custo`) aceita foto ou PDF do comprovante. Os arquivos ficam no Storage do
Supabase, num bucket privado, e o servidor fala com ele pelo protocolo S3 (assinatura feita no próprio código, sem
biblioteca nova). **Sem as variáveis, o anexo fica desligado** e o formulário funciona sem o campo.

Para ligar em produção:

1. Supabase › Storage › New bucket: nome `eventos-comprovantes`, **privado** (Public bucket desligado). Sem política
   nenhuma: só a chave S3 acessa.
2. Supabase › Storage › S3 Connection (em Settings): anote o **Endpoint** e a **Region**, e crie uma **access key**.
   O segredo aparece só nessa hora. É uma chave do Storage: não é a `service_role` e não acessa o banco.
3. No serviço web (Easypanel), defina:
   - `COMPROVANTES_S3_ENDPOINT`: o endpoint S3 do projeto, sem o bucket;
   - `COMPROVANTES_S3_REGIAO`: a região mostrada na mesma tela;
   - `COMPROVANTES_S3_BUCKET`: `eventos-comprovantes`;
   - `COMPROVANTES_S3_CHAVE_ID` e `COMPROVANTES_S3_CHAVE_SEGREDO`: a access key criada.
4. Aplique a migration `0014_comprovante-custo` (`npm run db:migrate`) antes de publicar o código.
5. Confira a credencial, com as mesmas variáveis no ambiente: `npm run comprovantes:testar`. Ele grava, lê pela URL
   pré-assinada, confere que o bucket é privado e apaga um arquivo de teste. Imprime só `ok` ou a etapa que falhou.
6. Reinicie o serviço web. O campo "Comprovantes" aparece no formulário do staff.

No `npm run dev:local` não precisa de nada disso: os arquivos vão para `.banco-local/comprovantes`.

### Meu cadastro

Em `/meu-cadastro`, o bloco "Seus dados" mostra nome, e-mail, telefone e, só para leitura, a data de nascimento completa e a foto da própria pessoa. A leitura usa a função `core.meu_nascimento_e_foto()` do GH (não há migration neste repositório). A identidade é a da sessão. Sem a função, a tela mostra "indisponível". Hoje não há host de foto e nenhuma pessoa tem foto no iam-pessoas: `HOSTS_DE_FOTO` fica vazio de propósito, a CSP fica `img-src 'self'` e a foto aparece como "não informado". Acrescentar um host exige decisão do time e entra na CSP pelo mesmo `HOSTS_DE_FOTO`, validado como hostname.

A leitura das telas usa só `DATABASE_URL_LEITURA`, no papel `app_eventos_leitura` (o único com `EXECUTE` na função). No processo web essa variável é obrigatória: não há fallback para a `DATABASE_URL`. O worker não a exige. Hoje a `DATABASE_URL` de produção ainda é a do `postgres`; tirá-la de lá é a etapa 2b do DevOps, não um fato deste repositório. No `dev:local` a variável aponta para o `app_eventos` do loopback, que não executa a função, e nascimento e foto ficam "indisponível". O `app_eventos` não recebe `EXECUTE`. As quatro URLs (`DATABASE_URL`, `DATABASE_URL_LEITURA`, `DATABASE_URL_ESCRITA`, `WORKER_DATABASE_URL`) passam por `urlSemDesvio`. No modo local, host fora de loopback derruba o boot. No modo teste, cada URL só aceita loopback ou nome interno que começa por letra, sem ponto e sem `:` (como `eventos-teste-db`); FQDN, IP (também numérico) e host do Supabase — inclusive com um ponto final — recusam, e `DATABASE_URL_ESCRITA` também. Em produção as URLs definidas são normalizadas e distintas, e nenhuma aponta para loopback. O boot confere `session_user`: leitura = `app_eventos_leitura`, escrita = `app_eventos`. A demo publicada (`EVENTOS_MODO=demo` com `NODE_ENV=production`) faz a mesma conferência, sem a exceção do `postgres`. `PERMITIR_POSTGRES_ATE_2B=1` só em produção de verdade transforma o papel `postgres` na `DATABASE_URL` e na `WORKER_DATABASE_URL` em aviso, sem URL, senha nem host no log. Sem essa env, na demo, ou fora de produção, o boot recusa. `NEXT_PHASE=phase-production-build` só dispensa a leitura durante o `next build`, quando não há `NEXT_RUNTIME` de servidor; gravada no serviço, ela não desliga o boot. O DevOps remove a env na etapa 2b.

## Demonstração em produção

`npm run demo:semear` e `npm run demo:limpar` enriquecem eventos e pessoas que já existem e desfazem isso pelo manifesto. O runbook (parar o worker, semear, verificar, limpar, religar e o item de go-live) está em [docs/10-publicar-demo.md](docs/10-publicar-demo.md). A decisão é o [ADR 0019](docs/adr/0019-dados-demo-producao.md). `SEED_DATABASE_URL` e `SEED_REF_ESPERADA` ficam só no ambiente de quem executa.

## Banco

```bash
npm run db:migrate            # aplica as migrations do schema eventos
npm run db:generate           # gera migration a partir de src/core/db/schema/eventos
npm run journal:verificar     # compara o journal do HEAD com o da main (guarda do CI)
```

Um PR de migration usa o próximo número livre do journal da main. Depois de cada merge na main,
o PR que ainda tiver migration se rebaseia e roda `npm run db:generate` de novo. O CI recusa uma
entrada nova cujo `when` seja menor ou igual ao da main — o drizzle-orm 0.45.4 pularia essa
migration em silêncio. Detalhe: [docs/runbook-migrations.md](docs/runbook-migrations.md).

- **Trava:** `db:migrate` (e `drizzle-kit push/drop/up/studio`) recusa rodar quando o host da `DATABASE_URL` não é
  `localhost`/`127.0.0.1`/`[::1]`, antes de conectar. Para migrar um banco remoto de propósito:
  `EVENTOS_CONFIRMO_MIGRAR_REMOTO=sim npm run db:migrate`. A `0004_abas-do-time` ainda **não** vai para o `iam-pessoas`.
- Ordem para levar a 0004 à produção: (1) aplicar a 0004 (só acrescenta; também corrige a copy de escalação para
  `{{genero:ESCALADO|ESCALADA}}` e deixa um modelo ativo por tipo); (2) publicar o código; (3) só então incluir
  `{"funcao": "STAFF", "digitado": true}` na regra do Confronto (migration de dados à parte ou pela tela
  Configurações › Vagas). Com a regra antes do código, a sincronização antiga recusa a regra do Confronto.
- Localmente, aplique antes as migrations do GH-System (criam `core`, `sensivel` e as tabelas de evento adotadas).
- O histórico de migrations deste repo fica em `drizzle.__drizzle_migrations_eventos`.
- Toda migration manual tem `.down.sql`. Valores de dinheiro sempre em centavos.
- Papéis (`0005_papeis-do-app`, doc 09 §6): `app_eventos` (escrita mínima; `registro_acao` só `SELECT`/`INSERT`;
  `DELETE` só onde o código apaga), `app_eventos_leitura` (só `SELECT`, transação somente leitura) e `app_eventos_copia`
  (só as tabelas copiadas pelo `banco:local`). Nascem sem `LOGIN` e sem senha (ação manual no `iam-pessoas`).
  **Tabela nova em `eventos` precisa, na própria migration, do `GRANT` e das políticas** dos papéis (não há privilégio padrão).
- O acesso ao `core` é do GH: proposta em `docs/gh-proposta-papeis-do-eventos.sql`, aplicada depois da 0005.
  Em `core.pessoa` o app só vê quem tem `pessoa_evento`, quem tem perfil do Eventos ou quem já agiu no `registro_acao`;
  `evento`, `tipo_evento` e `local` têm `UPDATE` só nas colunas que as telas mudam, e o app não cria evento nem função.
