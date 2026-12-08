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
   mão com `npm run sync:colaboradores`. Cada colaborador é uma chamada a `eventos.sincronizar_colaborador` pelo
   `worker.db` (papel `app_eventos_worker`). O job não grava `core.*` nem `pessoa_*`. Não dá perfil do Eventos; perfil
   e função dados à mão não são retirados. Travas: pessoa e depois pessoa_evento, a mesma ordem do salvar do Meu cadastro.
   40P01 (deadlock) e 55P03 (lock_timeout) refazem a transação daquele colaborador uma vez. Se a segunda também falhar, a rodada segue para o próximo e o job termina com erro. O log leva o código, sem o id do IAM. Com `EVENTOS_LOG_HMAC_KEY` no deploy, sai uma marca truncada no lugar do id; sem a chave, o campo nem entra. Qualquer outro código, inclusive 23505 e 54000, não ganha nova tentativa. O 54000 (limite de desativações) para a rodada e gera o evento `sincronizacao.limite_desativacao_atingido`. No log, a falha leva só o código, a constraint e, quando o Postgres mandar, a tabela e a coluna.
   O pg-boss repete a rodada inteira, até 2 vezes (`retryLimit` da fila). Isso é seguro porque a sincronização é idempotente (upsert). O erro gravado no job é só nome, código, constraint, tabela e coluna.
   Login ativo cujo e-mail saiu do IAM não é desativado. O relatório `eventos.logins_ativos_fora_do_iam` não está ligado ao job (N2).
   `eventos.sincronizar_colaborador` está na migration `0031`; o dono e os grants em `core` estão em
   `docs/gh-proposta-worker-core.sql` e ainda não foram aplicados no iam-pessoas.
3. **Login com senha** (`src/app/login/acoes.ts`): o Eventos manda e-mail e senha para `POST /api/auth/login` do IAM
   Control (servidor a servidor), descarta o token dele e guarda só o e-mail num cookie httpOnly assinado
   (`EVENTOS_SESSAO_SEGREDO`, 8 h). Limite: 5 falhas por e-mail e 20 por IP a cada 15 minutos. A senha nunca vai para
   o log. "Esqueci minha senha" leva ao IAM Control. Sem `EVENTOS_SESSAO_SEGREDO`, fica só o Google.

### Variáveis da produção com escrita e login

Web (Easypanel, serviço `eventos`):

```
PORT=3000
DATABASE_URL=postgresql://app_eventos_leitura.rpnyvqinqdvqwripqlxj:<senha>@aws-1-sa-east-1.pooler.supabase.com:6543/postgres
DATABASE_URL_ESCRITA=postgresql://app_eventos.rpnyvqinqdvqwripqlxj:<senha>@aws-1-sa-east-1.pooler.supabase.com:6543/postgres
EVENTOS_ESCRITA=producao
EVENTOS_URL_PUBLICA=https://eventos.iamcontrol.com.br
EVENTOS_SESSAO_SEGREDO=<64 caracteres aleatórios: openssl rand -hex 32>
EVENTOS_DONO_EMAIL=infinityintelligence07@gmail.com
IAM_CONTROL_URL=https://iamcontrol.com.br
NEXT_PUBLIC_SUPABASE_URL=https://rpnyvqinqdvqwripqlxj.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=sb_publishable_6xd4FjpJcUNtKcpUYoRsKg_sctjPGE4
LOG_LEVEL=info
```

Sem `EVENTOS_MODO`. O boot confere `session_user`. `PERMITIR_POSTGRES_ATE_2B=1` só avisa o papel `postgres` na `DATABASE_URL` e na `WORKER_DATABASE_URL`, e só em produção; o DevOps remove essa env na etapa 2b. `DATABASE_URL_LEITURA` e `DATABASE_URL_ESCRITA` não entram nesse aviso. Provisório: o PR #70 troca `papel-da-sessao.ts` por `urls.ts`. Worker (serviço no Easypanel, mesmo repositório, Construção › Dockerfile › Arquivo `Dockerfile.worker`): `WORKER_DATABASE_URL` (session pooler, porta 5432, papel `app_eventos_worker`; até a 2b pode continuar `postgres` com a env acima), `DATABASE_URL`, `IAM_CONTROL_URL`,
`IAM_CONTROL_EVENTOS_TOKEN` e `LOG_LEVEL`. A imagem do worker define `EVENTOS_PROCESSO=worker`, que dispensa as variáveis do
login (o worker não tem tela). Trocar o `EVENTOS_SESSAO_SEGREDO` desloga todo mundo que entrou com senha.

## Meu cadastro do staff (10/11)

Link para mandar ao staff: **https://eventos.iamcontrol.com.br/meu-cadastro**. A pessoa entra com a conta do IAM
Control (e-mail e senha ou Google) e completa só os próprios dados, num formulário feito para celular. Quem é staff e
não é do time cai direto aqui depois do login (a tela "Sem acesso" leva para cá).

- **Polo:** a pessoa escolhe; grava em `eventos.pessoa_evento.polo_id` (migration 0006), sem mexer no vínculo do GH.
  As telas do time usam esse polo primeiro e, sem ele, o do vínculo. A enquete de disponibilidade usa o mesmo critério.
- **Nome, e-mail e telefone:** vêm da consulta da ficha, só leitura. Vazio aparece como "não informado". Não dá para editar.
- **Sexo e camiseta:** gravam no perfil do staff. O tamanho vai de PP a G1. Fez Confronto, CNPJ e "já tem camiseta"
  continuam com o time, na seção "Dados que o time confirma", só para leitura, e salvar não os altera. Campo vazio
  mostra "Aguardando confirmação do time", sem sufixo. Campo preenchido mostra "Sim" ou "Não" seguido de " confirmado pelo time".
- **Funções:** o grupo se chama "Sua função". A pessoa sugere; o que ela marca entra como TRAINEE e o time muda para
  HABILITADO na ficha. As já habilitadas aparecem travadas e nunca saem por ela.
- **Endereço:** CEP (com preenchimento automático pelo ViaCEP), rua, número, bairro, cidade e UF. O servidor converte em
  coordenada **sem custo e sem chave**: primeiro o endereço no Nominatim (OpenStreetMap, até 1 pedido por segundo,
  identificado como `EventosIAM/1.0`); se não achar ou estiver fora do ar, o ponto do CEP na BrasilAPI (aviso de
  "aproximada"). Guarda só CEP, cidade, UF e a coordenada; rua e número não ficam gravados nem vão para o log. Sem rua e
  número, quem já tem localização a mantém; quem não tem recebe o ponto do CEP.
- **Carro:** lugares para passageiros e consumo.
- O histórico (`registro_acao`, ação `CADASTRO_REVISADO`) guarda só os nomes dos campos que mudaram.
- **Travas:** `core.pessoa` e depois `eventos.pessoa_evento`, a mesma ordem de `eventos.sincronizar_colaborador`.
  40P01 e 55P03 refazem o salvar inteiro uma vez.

A localização não precisa de configuração (nenhuma chave ou variável).

## Falta (Vitor)

### 1. Senha do papel de leitura (Supabase › SQL Editor)

```sql
ALTER ROLE app_eventos_leitura WITH LOGIN PASSWORD '<senha forte, gerada por você>';
```

A `DATABASE_URL` da web fica (Transaction pooler, porta 6543; o usuário leva o ref do projeto):

```
postgresql://app_eventos_leitura.rpnyvqinqdvqwripqlxj:<senha>@aws-1-sa-east-1.pooler.supabase.com:6543/postgres
```

A senha fica só no Easypanel. `app_eventos` e `app_eventos_copia` continuam sem login.

### 2. Google no Supabase Auth (depois; não precisa para a demo sem login)

1. Google Cloud › APIs e serviços › Credenciais › Criar ID do cliente OAuth › "Aplicativo da Web".
   URI de redirecionamento autorizado: `https://rpnyvqinqdvqwripqlxj.supabase.co/auth/v1/callback`.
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
  EVENTOS_URL_PUBLICA=https://eventos.iamcontrol.com.br
  LOG_LEVEL=info
  ```

  Quando ligar o login (passos 2 e 3): tirar `EVENTOS_MODO=demo` e incluir
  `NEXT_PUBLIC_SUPABASE_URL=https://rpnyvqinqdvqwripqlxj.supabase.co` e
  `NEXT_PUBLIC_SUPABASE_ANON_KEY=sb_publishable_6xd4FjpJcUNtKcpUYoRsKg_sctjPGE4` (chave pública).
  Nunca `EVENTOS_ESCRITA`, `DATABASE_URL_ESCRITA` nem a `service_role`.

  Para ligar o anexo de comprovantes no formulário de custo do staff (doc 08 §11.4; sem elas o formulário funciona sem o
  campo): `COMPROVANTES_S3_ENDPOINT`, `COMPROVANTES_S3_REGIAO`, `COMPROVANTES_S3_BUCKET`, `COMPROVANTES_S3_CHAVE_ID` e
  `COMPROVANTES_S3_CHAVE_SEGREDO`. Passo a passo no README ("Comprovantes de custo").
- **Domínio:** `eventos.iamcontrol.com.br` → porta `3000`, HTTPS ligado.
- **Worker:** não precisa para a demo. A sincronização de turmas pode continuar à mão (`npm run sync:turmas`).
  O serviço worker, quando existir, usa `WORKER_DATABASE_URL` no papel `app_eventos_worker` (porta 5432). A demo não leva essa variável.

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
