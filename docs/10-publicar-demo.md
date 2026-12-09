# Publicar a demo — Easypanel + Cloudflare (v0.1, 29/10/2026)

Demo **somente leitura** em `https://eventos.iamcontrol.com.br`, apontada para o Supabase `iam-pessoas`, **sem login
no app** (`EVENTOS_MODO=demo`): todos entram como "Visitante (demo)", com a visão da líder. A porta é o **Cloudflare
Access** (lista de e-mails) e é obrigatório: sem ele, qualquer pessoa com o link vê os dados.

Nada grava, por três motivos independentes: a guarda de escrita fecha na demo (e recusa `EVENTOS_ESCRITA=producao`
junto), o ator `DEMO` não passa na trava 4 em nenhum modo, e o papel `app_eventos_leitura` é somente leitura no banco.
O login com Google (passos 2 e 3) fica para quando a demo virar a P3 de verdade: basta tirar `EVENTOS_MODO=demo`.

O que a demo mostra hoje: os 850 eventos, os 8 polos e as vagas geradas pela sincronização. `core.pessoa` está vazia
no `iam-pessoas`, então Pessoas, Escalas com nomes, Comunicação e Custos aparecem vazios até o GH cadastrar o staff.

## Feito em 29/10 (pelo Claude, no `iam-pessoas`)

| Passo da doc 09 §11.0 | O que foi feito | Registro em `supabase_migrations` |
|---|---|---|
| 6 | Migration `0004_abas-do-time` (também em `drizzle.__drizzle_migrations_eventos`, mesmo hash do arquivo) | `eventos_0004_abas_do_time` |
| 6 | Migration `0005_papeis-do-app`: papéis `app_eventos`, `app_eventos_leitura`, `app_eventos_copia` (NOLOGIN) | `eventos_0005_papeis_do_app` |
| 1 e 2 | `docs/gh-proposta-papeis-do-eventos.sql`: perfis `EVENTOS_TIME`/`EVENTOS_LIDER`, grants e políticas em `core` | `gh_0004_perfis_e_papeis_do_eventos` |

- Antes da 0004: os dados passavam nos CHECKs novos (`status_escala` só `SEM_ESCALA`/`RASCUNHO`, nenhuma convocação,
  nenhuma mensagem `ENVIADA` sem data). A 0004 só mudou dados em `modelo_copy` (`ESCALADO(A)` → `{{genero:…}}`);
  o `.down.sql` desfaz a estrutura.
- **GH-System:** copiar a `gh_0004_perfis_e_papeis_do_eventos` (versão `20261029215622`, conteúdo igual ao arquivo da
  proposta) para as migrations do GH, para o repositório não divergir do banco.
- Conferido com `has_table_privilege`: os dois papéis do app leem `eventos` e `core` como previsto; nenhum tem `INSERT`
  em `eventos.evento`.

## Marcador de produção no Supabase (resolvido em 09/11)

O passo 8 da doc 09 (`ALTER ROLE app_eventos SET eventos.ambiente = 'producao'`) não roda no Supabase: o `postgres`
de lá não é superusuário e não grava parâmetro próprio num papel. A trava 3 (`marcadorDoBanco`, em
`src/fluxos/_base/banco.ts`) passou a aceitar também o comentário do papel, exatamente `eventos.ambiente=producao`:

```sql
COMMENT ON ROLE app_eventos IS 'eventos.ambiente=producao';
```

O próprio `app_eventos` (NOCREATEROLE) não consegue mudar o comentário. Não vai em migration: o comentário vale para o
cluster inteiro, e no banco local ele fecharia o modo LOCAL.

## Dono do sistema (EVENTOS_DONO_EMAIL)

Para o dono testar o fluxo inteiro sozinho, `EVENTOS_DONO_EMAIL` (só no Easypanel) dispensa para esse e-mail a
segregação de funções dos custos: auditar o que ele mesmo registrou (SoD-2) e o próprio custo (SoD-3). Vale só para o
e-mail configurado, comparado sem maiúsculas com o do login (confirmado pelo Google). Cada dispensa fica no
`registro_acao`, em `dados.segregacaoDispensada`. As permissões por perfil (só a líder aprova escala, reabre auditoria e
muda regras) continuam valendo; o dono tem os dois perfis.

## Contas do IAM Control (09/11)

Quem tem conta ativa no IAM Control entra no Eventos com o mesmo e-mail e senha, ou com o Google. As decisões:

- **Acesso de time** (`EVENTOS_TIME` e `EVENTOS_LIDER`): **só manual** (decisão de 10/11). O staff também está no
  setor `EVENTOS` do IAM Control, e a primeira regra (setor EVENTOS dá acesso de time) liberou 148 pessoas, 69 delas só
  STAFF; os 147 perfis automáticos foram retirados. Para liberar alguém, use o SQL do passo 3 abaixo.
- **Staff escalável** (`eventos.pessoa_evento`): conta ativa com alguma função de evento (STAFF, DJ, FOTOGRAFO,
  SOCIAL_MEDIA, LIDER_DE_EVENTOS, LIDER_DE_CONFRONTO, LIDER_DE_MASTERCLASS, PALESTRANTE, LOGISTICA).
- **Quem saiu** (não aprovado, excluído ou com demissão): fica inativo e perde o login. Nada é apagado.

Peças:

1. **IAM Control** (`IAM-Control-Backend`): `GET /api/webhooks/eventos/colaboradores`, com o mesmo token das turmas
   (`EVENTOS_WEBHOOK_TOKENS`). Sem CPF, CNPJ, RG, PIS, CTPS, PIX, nascimento, endereço completo, foto nem senha.
2. **Sincronização** (`src/jobs/sincronizar-colaboradores.ts`): no worker a cada 30 minutos (`15,45 6-23 * * *`) ou à
   mão com `npm run sync:colaboradores`. Grava `core.usuario` (por e-mail), `core.pessoa`,
   `eventos.pessoa_evento` e as funções. Não dá perfil do Eventos; perfil e função dados à mão não são retirados.
3. **Login com senha** (`src/app/login/acoes.ts`): o Eventos manda e-mail e senha para `POST /api/auth/login` do IAM
   Control (servidor a servidor), descarta o token dele e guarda só o e-mail num cookie httpOnly assinado
   (`EVENTOS_SESSAO_SEGREDO`, 8 h). Limite: 5 falhas por e-mail e 20 por IP a cada 15 minutos. A senha nunca vai para
   o log. "Esqueci minha senha" leva ao IAM Control. Sem `EVENTOS_SESSAO_SEGREDO`, fica só o Google.

### Variáveis da produção com escrita e login

Web (Easypanel, serviço `eventos`):

```
PORT=3000
DATABASE_URL=postgresql://app_eventos_leitura.<PROJECT_REF>:<senha>@<POOLER_HOST>:6543/postgres
DATABASE_URL_ESCRITA=postgresql://app_eventos.<PROJECT_REF>:<senha>@<POOLER_HOST>:6543/postgres
EVENTOS_ESCRITA=producao
EVENTOS_URL_PUBLICA=https://eventos.iamcontrol.com.br
EVENTOS_SESSAO_SEGREDO=<64 caracteres aleatórios: openssl rand -hex 32>
EVENTOS_DONO_EMAIL=infinityintelligence07@gmail.com
IAM_CONTROL_URL=https://iamcontrol.com.br
NEXT_PUBLIC_SUPABASE_URL=https://<PROJECT_REF>.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=<PUBLISHABLE_KEY>
LOG_LEVEL=info
```

Sem `EVENTOS_MODO`. Worker (serviço novo no Easypanel, mesmo repositório, Construção › Dockerfile › Arquivo `Dockerfile.worker`): `DATABASE_URL` (conexão
direta ou session pooler, papel `postgres` até existir o `app_eventos_worker`), `IAM_CONTROL_URL`,
`IAM_CONTROL_EVENTOS_TOKEN` e `LOG_LEVEL`. A imagem do worker define `EVENTOS_PROCESSO=worker`, que dispensa as variáveis do
login (o worker não tem tela); antes disso (até 09/11) ele morria ao subir pedindo `NEXT_PUBLIC_SUPABASE_*`. Trocar o `EVENTOS_SESSAO_SEGREDO` desloga todo mundo que entrou com senha.

## Meu cadastro do staff (10/11)

Link para mandar ao staff: **https://eventos.iamcontrol.com.br/meu-cadastro**. A pessoa entra com a conta do IAM
Control (e-mail e senha ou Google) e completa só os próprios dados, num formulário feito para celular. Quem é staff e
não é do time cai direto aqui depois do login (a tela "Sem acesso" leva para cá).

- **Polo:** a pessoa escolhe; grava em `eventos.pessoa_evento.polo_id` (migration 0006), sem mexer no vínculo do GH.
  As telas do time usam esse polo primeiro e, sem ele, o do vínculo. A enquete de disponibilidade usa o mesmo critério.
- **Nome, e-mail e telefone:** vêm da consulta da ficha, só leitura. Vazio aparece como "não informado". Não dá para editar.
- **Nascimento e foto:** no mesmo bloco "Seus dados", só leitura. A data sai completa (dia/mês/ano). Hoje não há host de foto e nenhuma pessoa tem foto no iam-pessoas: `HOSTS_DE_FOTO` fica vazio de propósito, a CSP fica `img-src 'self'` e a foto aparece como "não informado". Acrescentar um host exige decisão do time e entra na CSP pelo mesmo `HOSTS_DE_FOTO`, validado como hostname. Se a função do GH não estiver disponível, os dois mostram "indisponível" e o formulário segue. O CPF não entra aqui.
  A leitura das telas, inclusive o "Entrar como", usa só `DATABASE_URL_LEITURA` (papel `app_eventos_leitura`), sem
  fallback para a `DATABASE_URL`. No processo web ela é obrigatória; o worker não a exige. A `DATABASE_URL` de produção
  ainda é a do `postgres` (etapa 2b). As quatro URLs passam pelas travas de `urls.ts`: sem `options`/`host`/`hostaddr`,
  loopback no modo local, loopback ou nome interno sem ponto no modo teste, distintas e fora de loopback em produção.
  O boot confere `session_user`. Na demo publicada a conferência é a mesma e é estrita: a leitura tem de ser
  `app_eventos_leitura` e `PERMITIR_POSTGRES_ATE_2B` não relaxa o `postgres`. Fora da demo, `PERMITIR_POSTGRES_ATE_2B=1`
  só avisa o papel `postgres` na `DATABASE_URL` e na `WORKER_DATABASE_URL`, e só em produção de verdade; o DevOps remove
  essa env na etapa 2b. `NEXT_PHASE=phase-production-build` no serviço não desliga o boot.
- **Sexo e modelo/tamanho da camiseta:** gravam no perfil do staff. O tamanho vai de PP a G1.
- **Já tem camiseta, Fez o Confronto e Tem CNPJ** (ADR 0015, em revisão): rádios Sim/Não no Meu cadastro e na ficha.
  Enquanto o valor é nulo, a tela mostra "não informado" e nenhum rádio marcado. Depois de responder, não volta a nulo
  (o servidor recusa `depois: null` quando `antes` é booleano, 422). O PATCH manda só o que mudou, com `antes` e `depois`.
  O `UPDATE` usa `IS NOT DISTINCT FROM`. 0 linhas = 409 e a transação desfaz (inclusive o `registro_acao`). O aviso do
  titular é "Outra pessoa alterou o seu cadastro enquanto você editava, então nada foi salvo. Confira os dados atuais e
  salve de novo. O que você escolheu continua na tela." Na ficha, "o seu cadastro" vira "o cadastro de {nome}" (sem nome,
  "o cadastro desta pessoa"). A resposta traz só o sim/não atual desses três, para o `antes` acompanhar o banco sem
  apagar o que a pessoa escolheu. O `pessoa_id` do Meu cadastro sai só da sessão.
- **Funções:** o grupo se chama "Sua função". A pessoa sugere; o que ela marca entra como TRAINEE e o time muda para
  HABILITADO na ficha. As já habilitadas aparecem travadas e nunca saem por ela.
- **Endereço:** CEP (com preenchimento automático pelo ViaCEP), rua, número, bairro, cidade e UF. O servidor converte em
  coordenada **sem custo e sem chave**: primeiro o endereço no Nominatim (OpenStreetMap, até 1 pedido por segundo,
  identificado como `EventosIAM/1.0`); se não achar ou estiver fora do ar, o ponto do CEP na BrasilAPI (aviso de
  "aproximada"). Guarda só CEP, cidade, UF e a coordenada; rua e número não ficam gravados nem vão para o log. Sem rua e
  número, quem já tem localização a mantém; quem não tem recebe o ponto do CEP.
- **Carro:** lugares para passageiros e consumo.
- O histórico (`registro_acao`, ação `CADASTRO_REVISADO`, com `pelaPropriaPessoa: true`) guarda só os nomes dos campos
  que mudaram (`possuiCamiseta`, `fezConfronto`, `temCnpj` entre eles), nunca o `antes` nem o `depois`.

A localização não precisa de configuração (nenhuma chave ou variável).

## Falta (Vitor)

### 1. Senha do papel de leitura (Supabase › SQL Editor)

```sql
ALTER ROLE app_eventos_leitura WITH LOGIN PASSWORD '<senha forte, gerada por você>';
```

A `DATABASE_URL` da web fica (Transaction pooler, porta 6543; o usuário leva o ref do projeto):

```
postgresql://app_eventos_leitura.<PROJECT_REF>:<senha>@<POOLER_HOST>:6543/postgres
```

A senha fica só no Easypanel. `app_eventos` e `app_eventos_copia` continuam sem login.

### 2. Google no Supabase Auth (depois; não precisa para a demo sem login)

1. Google Cloud › APIs e serviços › Credenciais › Criar ID do cliente OAuth › "Aplicativo da Web".
   URI de redirecionamento autorizado: `https://<PROJECT_REF>.supabase.co/auth/v1/callback`.
2. Supabase › Authentication › Sign In / Providers › Google: ligar e colar o ID e o segredo do cliente.
3. Supabase › Authentication › URL Configuration › Redirect URLs: incluir `https://eventos.iamcontrol.com.br/auth/callback`
   (sem curinga). **Não trocar a Site URL** se o GH já usa.
4. Decidir "Allow new users to sign up" (doc 09 §2.4). Conta nova sem `core.usuario` não entra no Eventos de qualquer jeito.

### 3. Quem entra (depois; não precisa para a demo sem login)

O login procura `core.usuario` pelo e-mail da conta Google (ativo, sem `deleted_at`) e exige o perfil com escopo
`GLOBAL`. Hoje `core.usuario` está vazia. Para cada pessoa da demo (troque e-mail e nome):

```sql
WITH u AS (
  INSERT INTO core.usuario (email, nome_usuario, ativo) VALUES ('pessoa@exemplo.com', 'Nome', true)
  ON CONFLICT (email) DO UPDATE SET ativo = true RETURNING id
)
INSERT INTO core.usuario_perfil (usuario_id, perfil_id, escopo)
SELECT u.id, p.id, 'GLOBAL' FROM u, core.perfil p WHERE p.codigo = 'EVENTOS_LIDER'  -- ou EVENTOS_TIME
ON CONFLICT DO NOTHING;
```

Só a Patricia recebe `EVENTOS_LIDER` (doc 09 §13.1). Na demo somente leitura o perfil só decide o que aparece.

### 4. Easypanel (serviço `eventos-web`)

- **Origem:** GitHub `infinityintelligence07-tech/eventos`, branch `claude/loving-allen-hw93eh`, build por **Dockerfile**
  (`Dockerfile` na raiz; o último estágio é a web, então não precisa de target).
- **Variáveis** (o Easypanel também as passa como build args; `EVENTOS_URL_PUBLICA` é lida no build):

  ```
  EVENTOS_MODO=demo
  DATABASE_URL=<a do passo 1>
  DATABASE_URL_LEITURA=<o papel app_eventos_leitura, host e porta distintos da DATABASE_URL>
  EVENTOS_URL_PUBLICA=https://eventos.iamcontrol.com.br
  LOG_LEVEL=info
  ```

  Com `NODE_ENV=production`, o boot lê `session_user`. `DATABASE_URL_LEITURA` tem de estar em `app_eventos_leitura`.
  O papel `postgres` na `DATABASE_URL` recusa, mesmo com `PERMITIR_POSTGRES_ATE_2B=1` (essa env não vale na demo).

  Quando ligar o login (passos 2 e 3): tirar `EVENTOS_MODO=demo` e incluir
  `NEXT_PUBLIC_SUPABASE_URL=https://<PROJECT_REF>.supabase.co` e
  `NEXT_PUBLIC_SUPABASE_ANON_KEY=<PUBLISHABLE_KEY>` (chave pública).
  Nunca `EVENTOS_ESCRITA`, `DATABASE_URL_ESCRITA` nem a `service_role`.

  Para ligar o anexo de comprovantes no formulário de custo do staff (doc 08 §11.4; sem elas o formulário funciona sem o
  campo): `COMPROVANTES_S3_ENDPOINT`, `COMPROVANTES_S3_REGIAO`, `COMPROVANTES_S3_BUCKET`, `COMPROVANTES_S3_CHAVE_ID` e
  `COMPROVANTES_S3_CHAVE_SEGREDO`. Passo a passo no README ("Comprovantes de custo").
- **Domínio:** `eventos.iamcontrol.com.br` → porta `3000`, HTTPS ligado.
- **Worker:** não precisa para a demo. A sincronização de turmas pode continuar à mão (`npm run sync:turmas`).
  O worker com papel próprio (`app_eventos_worker`, R7) fica para a próxima rodada.

### 5. Cloudflare (zona `iamcontrol.com.br`)

1. **DNS:** registro `A` `eventos` → IP do servidor do Easypanel. Crie como **DNS only** (nuvem cinza), espere o
   Easypanel emitir o certificado (Let's Encrypt) e só então ligue o **proxy** (nuvem laranja).
2. **SSL/TLS:** modo **Full (strict)** (o Easypanel já tem certificado válido).
3. **Access** (Zero Trust › Access › Applications › Add › Self-hosted):
   - domínio `eventos.iamcontrol.com.br`, caminho vazio (o site inteiro);
   - política **Allow** com *Include › Emails* (a lista da demo: Patricia, time, Vitor);
   - método de login: One-time PIN (código por e-mail; não precisa configurar nada) ou Google.
   **Ligue o Access antes de ligar o proxy do DNS**: sem ele a demo fica aberta.
4. Deixe desligados o Rocket Loader e o "Email Address Obfuscation" (mexem no HTML do Next).

### 6. Conferir no ar (doc 09 §11.0, passo 12)

```bash
curl -sI https://eventos.iamcontrol.com.br/login
```

Sem o cookie do Access, a resposta deve ser um redirecionamento para `*.cloudflareaccess.com`. No navegador:

- e-mail da lista → código do Access → `/inicio`, com "Visitante (demo)" e o selo "Demo · somente leitura";
- e-mail fora da lista → o Access recusa;
- botões de gravar aparecem desabilitados (somente leitura);
- no SQL Editor, `SELECT usename, application_name FROM pg_stat_activity WHERE usename = 'app_eventos_leitura';`
  mostra as conexões da web com o papel de leitura.

## Seed de demonstração (ADR 0019)

Enriquece eventos e pessoas que já existem. Não cria pessoa, usuário, evento nem escala. A migration `0030_seed-demo` é a do Dados (fail closed: sem `app_eventos` ou `app_eventos_worker`, up e down lançam `42704` antes de qualquer DDL). sha256 do SQL: `a37052ac2e99d1a046ea809388990b42ae3ca67ac4586d9407e80149e8c2c476`. sha256 do down: `dc4b04bc51b287fa2c701717bced88acdc046f82c3c5cddd5d658b115df3c21a`. Aplicar no iam-pessoas continua **pendente** de OK explícito do usuário: este runbook não autoriza o merge.

A 0030 só entra pelo migrator do Drizzle (`npm run db:migrate`), que executa as migrations pendentes dentro de uma transação (`session.transaction` em `drizzle-orm`, `pg-core/dialect.js`), ou por `psql -v ON_ERROR_STOP=1 --single-transaction -f src/core/db/migrations/0030_seed-demo.sql`. Com a 0030 sozinha pendente, essa transação é a migration inteira: ou entra, ou não deixa resto. Nenhum script da demo aplica esse arquivo de outro jeito. O GRANT só de contagem em `core` e `sensivel` (arquivo do GH, com `.down`) é aplicado pelo DevOps na mesma janela, fora deste repositório. O usuário autorizou: "Autorizo o GRANT só de contagem em core e sensivel junto com a 0030, com .down".

`SEED_DATABASE_URL` é a conexão como `app_eventos_seed` (direta: usuário `app_eventos_seed` em `db.<PROJECT_REF>.supabase.co`; pooler: usuário `app_eventos_seed.<PROJECT_REF>` em `aws-*-*.pooler.supabase.com`). `SEED_REF_ESPERADA` é a ref que `--ref` tem de repetir. Os dois nomes ficam no ambiente de quem executa; o valor não fica no repositório. O ator da auditoria é `--ator`, o `core.usuario` do dono, passado na hora. Nada disto roda sem o OK explícito do usuário. Quem executa a janela é o DevOps.

Durante a janela o serviço **worker fica parado no Easypanel**. Não há flag de pausa: os três agendamentos sobem no boot. Não rode `sync:turmas` nem `sync:colaboradores` à mão. Confirme a pausa pelo serviço parado e por nenhum job `active`.

A ordem da janela, com o backup primeiro: parar o worker, snapshot cifrado, 0030, arquivo de GRANT do GH, comentário do papel, login, seed, fechar o login e o comentário, religar o worker.

1. Parar o worker.
2. Snapshot cifrado, pelo DevOps, antes de qualquer DDL (comando à parte, fora deste repositório; retenção de 30 dias).
3. Aplicar a 0030 pelo migrator do Drizzle ou por `psql -v ON_ERROR_STOP=1 --single-transaction --echo-all`. A v6 concede `GRANT app_eventos_seed_precheck TO CURRENT_USER WITH SET TRUE` e revoga essa associação na mesma transação (`REVOKE app_eventos_seed_precheck FROM CURRENT_USER`). Depois de aplicada, conferir que o migrador não ficou com SET nesse papel. Se sobrou: `REVOKE app_eventos_seed_precheck FROM CURRENT_USER;`.
4. Aplicar o arquivo de GRANT do GH (só contagem em `core` e `sensivel`), com o `.down` correspondente. Fora deste repositório. Quem executa é o DevOps. O log de DDL da janela (0030, GRANT do GH, COMMENT e LOGIN/NOLOGIN) sai do psql com `--echo-all`, gravado em arquivo junto da evidência da janela, sem senha e sem URL.
5. Ainda como `postgres`, gravar o ator no papel: `COMMENT ON ROLE app_eventos_seed IS 'ator=<uuid do dono>';`. Conferir: `select shobj_description(oid, 'pg_authid') from pg_roles where rolname = 'app_eventos_seed';`.
6. Abrir o login só até o fim da janela. A senha é gerada fora do repositório e não entra no chat nem no git:
   `ALTER ROLE app_eventos_seed LOGIN PASSWORD '<gerada-fora-do-repositorio>' VALID UNTIL '<fim-da-janela>' CONNECTION LIMIT 1;`
7. `npm run demo:semear -- --alvo=producao --ref=<ref digitada> --ator=<uuid do dono>`. Se o usuário decidir pela opção A, o comando leva também `--aceitar-pessoas-iam=<N> --aprovacao="<texto da decisão>"`. Os dois valores são da hora da execução e entram na auditoria (`aceitar_pessoas_iam` e `pessoas_com_iam`). A flag só vale com `--alvo=producao`. No alvo local, ou com marcador `local`/`teste`, ela é ignorada e o resultado é o de rodar sem ela. Sem a flag, `pessoas_com_iam > 0` aborta e contagem 0 segue. Com a flag em produção, qualquer contagem diferente de N aborta, maior ou menor, e a flag sem `--aprovacao` aborta. Opção B (09/12, o usuário confirmou que o uso recente da base é teste): `--aceitar-mensagens-enviadas=<N>` e `--aceitar-registro-usuario=<N>` seguem a mesma regra para mensagem `ENVIADA` fora do manifesto e para ação de `USUARIO` nos últimos 30 dias. Só valem junto de `--aceitar-pessoas-iam` e de `--aprovacao`; sem a flag, aquele sinal continua tendo de ser 0. `sensivel` não tem flag. Sem `--alvo=producao` o comando só aceita loopback e exige o marcador `eventos.ambiente` = `local` ou `teste` no catálogo do banco (`pg_db_role_setting`, `setrole = 0`). Em produção a URL é a direta ou o pooler, o usuário é `app_eventos_seed` (outro papel, inclusive `postgres`, é recusado antes de conectar), o comentário de `app_eventos` é `eventos.ambiente=producao`, e a sessão não pode ser superusuário, BYPASSRLS nem CREATEROLE. A pré-checagem chama `eventos.seed_precheck()` (seis inteiros). Tudo numa transação, com `lock_timeout` 5s e `statement_timeout` 60s. A idempotência vale para o mesmo conjunto de alvos: a janela anda com `now()`.
8. Verificar: segunda execução insere 0; manifesto em `eventos.seed_item`; uma linha `SEED_DEMO_EXECUTADO` com `session_user`, host e `dados.aprovacao`. Com a opção A, `dados` traz a contagem lida dentro da transação (`pessoas_com_iam`), o N (`aceitar_pessoas_iam`), o texto de `--aprovacao`, o ator e `contado_em` (`now()` do banco). Com a opção B, `dados` traz também `aceitar_mensagens_enviadas` e `mensagens_enviadas_fora_do_seed`, `aceitar_registro_usuario` e `registro_usuario_recente` (o aceito e o contado na transação). A flag não é lida de variável de ambiente. Dentro da transação, antes do primeiro INSERT, o seed trava `eventos.pessoa_evento` em `ACCESS SHARE` e chama `eventos.seed_precheck()` de novo. `SHARE` e `ROW SHARE` dão 42501 com o GRANT da 0030, que é só SELECT. Se a contagem mudou desde a leitura prévia, desfaz tudo.
9. Fechar o login e apagar o comentário, ainda pelo DevOps: `ALTER ROLE app_eventos_seed NOLOGIN PASSWORD NULL;` e `COMMENT ON ROLE app_eventos_seed IS NULL;`. Conferir `select rolcanlogin, rolpassword is null from pg_roles where rolname = 'app_eventos_seed';` (`false` e `true`) e o `shobj_description` nulo. `RESET ROLE` na sessão que executou, se ela ainda estiver aberta.
10. Religar o worker. Confirmar pelo log de boot e pela próxima rodada concluída.
11. Para limpar, parar o worker de novo. `npm run demo:limpar` é dry-run (contagem e bloqueios, inclusive `bloqueio notificacao=N`). `npm run demo:limpar -- --alvo=producao --ref=<ref digitada> --aplicar --ator=<uuid>` apaga só o manifesto. Bloqueio, incluindo notificação em convocação semeada, aborta com `55000` e não apaga nada. A auditoria cita as execuções de origem. Verificar 0 itens vivos e as linhas que já existiam intactas. Religar o worker.
12. Rolar as datas é limpar e semear de novo, com a janela aberta de novo.
13. Go-live (R6), antes de pessoa real: limpeza verificada, PR que tira os filtros de aviso e de wa.me, e o rollback do DDL na ordem inversa da janela: primeiro o `.down` do arquivo do GH, depois o `.down` da 0030, que recusa se ainda houver item vivo.
