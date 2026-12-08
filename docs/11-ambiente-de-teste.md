# Ambiente de teste — "Entrar como" para outras pessoas testarem (v0.1, 11/11/2026)

Um segundo site, separado da produção, para o time testar o fluxo inteiro sem risco: banco próprio com **pessoas
fictícias** e os eventos copiados da produção, e a tela **"Entrar como"** com Líder, Time A, Time B, Staff e "sem
acesso". Tudo o que for gravado fica só nesse banco, e ele pode ser recriado quando quiser zerar.

- **Endereço sugerido:** `https://eventos-teste.iamcontrol.com.br`.
- **Porta de entrada:** Cloudflare Access (lista de e-mails de quem vai testar). É obrigatório: o "Entrar como" não pede
  senha, então sem o Access qualquer pessoa com o link entra e grava no banco de teste.
- **Na produção nada muda:** o "Entrar como" não existe lá e não tem como ser ligado por engano (ver "Travas").

O que dá para testar: tudo o que o time e a líder fazem (calendário, escala, aprovação, comunicação, disponibilidade,
pessoas, logística, custos, configurações). O **staff** hoje só tem o "Meu cadastro"; ver as próprias escalas, confirmar
presença e pedir custo pelo celular ainda não existem.

## Como funciona

`EVENTOS_MODO=teste` liga o modo teste. Nele:

- não há login com Google nem com a conta do IAM Control: a entrada é o "Entrar como" (`/entrar-local`);
- a escrita usa a `DATABASE_URL` no papel `app_eventos`; a leitura das telas usa a `DATABASE_URL_LEITURA` no papel
  `app_eventos_leitura`, no mesmo banco (um acesso faltando aparece aqui antes de aparecer lá);
- o cabeçalho mostra o selo **"Ambiente de teste"** em todas as telas.

### Travas (por que não vaza para a produção)

O "Entrar como" e a escrita do modo teste só abrem com as três condições abaixo. Qualquer uma falhando, a tela de
entrada mostra "O banco de teste não está pronto" e ninguém entra.

| Trava | O que confere | O que isso impede |
|---|---|---|
| 1. Modo | `EVENTOS_MODO=teste`, sem `EVENTOS_ESCRITA=producao` e sem `DATABASE_URL_ESCRITA` | Ligar o teste no serviço da produção, que tem essas duas variáveis |
| 2. Banco próprio | Cada URL sem desvio (`host`, `hostaddr`, `options`) e com host de **loopback** (`127.0.0.1`, `::1`, `localhost` e `localhost.`) ou **nome interno que começa por letra ASCII**, sem ponto e sem `:`. Não são loopback: IPv4-mapped (`::ffff:127.0.0.1`), zona (`::1%eth0`), host vazio e um nome que só parece `localhost` em Unicode. FQDN, IP em qualquer grafia (decimal, hex, octal, `0x` maiúsculo) e IPv6 recusam, inclusive o Supabase com um ponto final no host | Apontar o teste para o `iam-pessoas`, para um IP do pooler (também escrito só com dígitos ou em `::ffff:`) ou para outro domínio |
| 3. Marcador | o banco tem `eventos.ambiente = 'teste'` no catálogo `pg_db_role_setting` (`setrole = 0`, `setdatabase` = oid daquele banco), não em `current_setting`. O `banco:teste` lê o mesmo catálogo, no banco `postgres` do servidor e no banco de destino. O papel não tem o marcador de produção | Usar um banco que não foi montado pelo `banco:teste`, ou um servidor sem a prova de que é de teste |

O marcador `teste` também fecha os outros modos: um banco marcado como teste nunca é aceito como produção nem como local.

## Passo a passo (Vitor)

### 1. Postgres de teste (Easypanel)

No projeto do Eventos, crie um serviço **Postgres** (por exemplo `eventos-teste-db`, versão 15 ou mais nova). Anote:

- a senha do usuário `postgres` desse serviço;
- o **host interno** (o nome que os outros serviços do projeto usam, mostrado em "Internal Connection");
- uma **porta externa** temporária (Expose), só para o passo 2. Pode fechar depois.

### 1.1 Marcador do servidor (DevOps, uma vez)

O `banco:teste` não cria nem apaga nada enquanto o banco de manutenção `postgres` não tiver
`eventos.ambiente=teste` no catálogo. Quem roda é alguém autorizado, com a role de superusuário do Postgres de
**teste** (em geral a role citada em `POSTGRES_USER`; nunca registre o valor). Sem superusuário, o dono do banco
`postgres` precisa antes de `GRANT SET ON PARAMETER eventos.ambiente TO <role>` (PG 15+). Em PG 16+ um parâmetro
custom ainda não carregado é `SUSET`: sem superusuário nem esse `GRANT`, o `ALTER` falha com
`permission denied to set parameter`. Não rode isto em produção.

Pré-checagem, só leitura, conectado em `postgres`:

```bash
psql -U "$POSTGRES_USER" -d postgres
```

```sql
SELECT current_database(), current_user, inet_server_addr(), current_setting('server_version');
SELECT rolsuper FROM pg_roles WHERE rolname = current_user;
SELECT d.datname, coalesce(r.rolname, '(todas)') AS role, s.setconfig
  FROM pg_db_role_setting s
  JOIN pg_database d ON d.oid = s.setdatabase
  LEFT JOIN pg_roles r ON r.oid = s.setrole
 WHERE d.datname = 'postgres';
```

Aplicar (idempotente) e conferir. O esperado é `setrole = 0` e `setconfig` com `eventos.ambiente=teste`. A cópia lê
esse catálogo pela conexão administrativa, não pela role do app.

```sql
ALTER DATABASE postgres SET eventos.ambiente = 'teste';
SELECT s.setrole, s.setconfig
  FROM pg_db_role_setting s
  JOIN pg_database d ON d.oid = s.setdatabase
 WHERE d.datname = 'postgres';
```

Numa sessão nova, `SHOW eventos.ambiente` deve devolver `teste`. O `ALTER` não reinicia o serviço nem mexe em dados.
Rollback, sem restart: `ALTER DATABASE postgres RESET eventos.ambiente;`. A query do catálogo não pode mais mostrar
`eventos.ambiente`. Registre quem rodou, a data e a hora (BRT) e a saída da query. Se um restore recriar o cluster, o
marcador some (só acompanha `pg_dump --create` ou `pg_dumpall`): confira e reaplique.

O `banco:local` grava `ALTER DATABASE postgres SET eventos.ambiente = 'local'` ao criar o cluster. Cluster antigo sem
isso, ou banco de destino antigo sem marcador, o comando aborta e a mensagem traz os `ALTER DATABASE`. Também dá para
apagar a pasta `.banco-local/` ou o banco de destino à mão.

### 2. Montar o banco (da sua máquina)

Só depois do marcador do servidor. No `.env`, `ORIGEM_DATABASE_URL` é obrigatória, com usuário e porta explícitos, no
papel `app_eventos_copia`. O comando não lê `DATABASE_URL`. A URL do destino também precisa de usuário e porta;
`PGUSER` e `PGPORT` não completam o que faltar.

```
TESTE_DATABASE_URL=postgresql://postgres:<senha do Postgres de teste>@<host do Postgres de teste>:<porta>/postgres
TESTE_SENHA_DO_APP=<uma senha nova, só letras e números, 16 ou mais>
ORIGEM_DATABASE_URL=postgresql://app_eventos_copia:<senha da cópia>@<host da origem>:<porta>/<banco>
TESTE_HOST_PERMITIDO=<host do Postgres de teste, só o host, sem usuário nem senha>
```

`<host do Postgres de teste>` é o host interno, ou um IP, somente se o passo 1.1 já marcou o banco `postgres`. Sem
esse marcador o comando aborta, mesmo em `127.0.0.1` e mesmo que `eventos_teste` ainda não exista.

`TESTE_HOST_PERMITIDO` é o único host fora do loopback que o destino aceita. Sem ela, o destino tem de ser `127.0.0.1`,
`localhost` ou `[::1]`. Maiúsculas e um ponto final no fim do host são o mesmo host. IP em decimal, octal ou
hexadecimal, IPv4 escrito dentro de IPv6, caractere que não é ASCII e host vazio são recusados, mesmo se alguém os
colocar na variável. Origem e destino com o mesmo host, a mesma porta e o mesmo banco (já normalizados) também são
recusados: o comando apaga e recria o destino.

Host que, já em minúsculas e sem ponto final, termina em `.supabase.co`, `.supabase.com` ou qualquer `.supabase.<tld>`
(inclusive `pooler.supabase.com` e o pooler regional) é recusado. O mesmo vale para host ou usuário que contenha o ref
de produção `rpnyvqinqdvqwripqlxj`. A recusa acontece mesmo quando `TESTE_HOST_PERMITIDO` repete esse host. A origem da
cópia pode ser esse projeto; o destino, não.

Antes de qualquer `CREATE`, `DROP` ou `ALTER ROLE`, o comando conecta no banco `postgres` e lê
`eventos.ambiente` em `pg_db_role_setting` (`setrole = 0`, `setdatabase` = oid de `postgres`). Sem `local` ou `teste`,
aborta, também quando `eventos_teste` ainda não existe. Em seguida recusa o servidor se `pg_roles` tiver
`supabase_admin`, `supabase_auth_admin`, `authenticator` ou `pgbouncer`.

O banco de destino, se já existe, é lido do mesmo catálogo (não de `current_setting`, que `PGOPTIONS` ou
`ALTER ROLE ... SET` falsificam). Sem `local` ou `teste`, aborta e não apaga nada. A mensagem traz os `ALTER DATABASE`
do servidor e do banco. O banco novo recebe `ALTER DATABASE ... SET eventos.ambiente` (`teste` aqui, `local` no
`banco:local`). Imediatamente antes do `DROP` e do `RENAME`, a mesma conexão administrativa relê o oid e o marcador.
Se o oid mudou ou o marcador sumiu, o comando aborta e só apaga o `eventos_teste_novo` que ele mesmo criou nesta
execução. O `eventos_teste_novo` que já existia também só é apagado se o catálogo dele estiver em `local` ou `teste`.

```bash
npm run banco:teste
```

O comando cria o banco `eventos_teste` com a estrutura, a cópia somente leitura da origem e as pessoas fictícias, grava
o marcador `teste` e dá a `TESTE_SENHA_DO_APP` ao papel `app_eventos` **e** ao `app_eventos_leitura` **desse Postgres**.
O calendário (datas, código, status, cidade e UF) vem como está. Texto livre, rua, número, complemento, bairro, CEP,
coordenada e identificador de pessoa (`lider_id`, `aprovado_por`, `confirmada_por`) saem mascarados, com valor fictício
e estável, ou nulos. Rodar de novo recria o banco (zera os testes); o banco atual só é substituído quando o novo fica
pronto.

Demo só sintética, sem ler a origem (a allowlist do destino continua valendo; `ORIGEM_DATABASE_URL` não é pedida):

```
TESTE_SEM_COPIA=1 npm run banco:teste
```

O banco fica com a estrutura, os cadastros que as migrations semeiam, polos fictícios dos códigos que a semente já usa
e as pessoas fictícias. Não há calendário copiado: os cenários que precisam de um ASM ou Confronto futuro avisam e seguem.

### 3. Serviço web de teste (Easypanel)

Novo serviço de app, mesma origem da produção (GitHub `infinityintelligence07-tech/eventos`, branch `main`, build pelo
`Dockerfile` da raiz). Variáveis:

```
EVENTOS_MODO=teste
DATABASE_URL=postgresql://app_eventos:<TESTE_SENHA_DO_APP>@<host interno do Postgres de teste>:5432/eventos_teste
DATABASE_URL_LEITURA=postgresql://app_eventos_leitura:<TESTE_SENHA_DO_APP>@<host interno do Postgres de teste>:5432/eventos_teste
EVENTOS_URL_PUBLICA=https://eventos-teste.iamcontrol.com.br
LOG_LEVEL=info
```

O processo web não sobe sem `DATABASE_URL_LEITURA`. O `banco:teste` dá `LOGIN` e a mesma senha (`TESTE_SENHA_DO_APP`) ao `app_eventos` e ao `app_eventos_leitura`. O host das duas é loopback ou um nome interno que começa por letra, sem ponto e sem `:`. FQDN, IP e IPv6 recusam o boot. O teste de integração abre um pool próprio com o usuário `app_eventos_leitura` e essa senha, no mesmo host da `TEST_DATABASE_URL`. Sem a variável, o teste é pulado.

**Não** coloque `EVENTOS_ESCRITA`, `DATABASE_URL_ESCRITA`, `EVENTOS_SESSAO_SEGREDO`, `EVENTOS_DONO_EMAIL` nem as
variáveis do Supabase: com `DATABASE_URL_ESCRITA` ou `EVENTOS_ESCRITA=producao` o modo teste se recusa a abrir.
Domínio: `eventos-teste.iamcontrol.com.br` → porta `3000`, HTTPS ligado. Não precisa de worker.

### 4. Cloudflare (igual à demo, docs/10 §5)

1. **DNS:** registro `A` `eventos-teste` → IP do servidor, primeiro como **DNS only**; depois do certificado do
   Easypanel, ligue o proxy.
2. **Access** (Zero Trust › Access › Applications › Self-hosted): domínio `eventos-teste.iamcontrol.com.br`, política
   **Allow** com os e-mails de quem vai testar. **Ligue o Access antes do proxy.**

### 5. Conferir no ar

```bash
curl -sI https://eventos-teste.iamcontrol.com.br/login
```

Sem o cookie do Access, a resposta deve ser um redirecionamento para `*.cloudflareaccess.com`. No navegador, com um
e-mail da lista: abre o "Entrar como"; entrando como Líder aparece o selo "Ambiente de teste"; marque "Montagem" em
alguém numa escala e confira que salvou; entre como Staff e veja o "Meu cadastro".

## Retenção de 30 dias

A pasta `.banco-local/` (cluster, credenciais e o log `copias.log`) e o banco `eventos_teste` não ficam mais de 30 dias.
Apague a pasta, ou rode `banco:local` / `banco:teste` de novo: os dois recriam o banco. O registro de cada cópia traz
`reter_ate`, 30 dias depois de `quando`.

## Registro de cada cópia

No fim da montagem o comando imprime uma linha JSON e anexa a mesma linha em `.banco-local/copias.log` (fora do Git,
modo 0600). A linha diz quem rodou (o usuário do sistema operacional), quando, se foi sem cópia, a origem e o destino
só com host, porta e nome do banco, e quantas linhas foram lidas em cada tabela. Não entram senha, usuário da URL nem
valor de coluna. Na cópia seguinte, a linha com mais de 30 dias sai do arquivo.

## Dia a dia

- **Zerar os testes:** `npm run banco:teste` de novo (precisa da porta externa do passo 1 aberta).
- **Código novo:** o serviço de teste acompanha a `main`; depois de uma migration nova, rode o `banco:teste` para o banco
  ter a estrutura nova (o comando aplica todas as migrations do repositório).
- **Quem entra como quem:** Líder (aprova escala, reabre, muda regras), Time A e Time B (montam, registram, auditam; dois
  para testar "quem registrou não audita"), Staff (só o "Meu cadastro") e "sem perfil" (tela Sem acesso).

## Teste da guarda de produção

`src/fluxos/_base/__tests__/producao.integracao.test.ts` entra de verdade com o papel `app_eventos` (a senha vem de `.banco-local/`, gerada pelo `banco:local`). A migration `0005` cria esse papel **sem** `LOGIN`. Fora do CI, se `pg_roles.rolcanlogin` é falso, ou se a conexão devolve `28P01` (senha recusada), o teste pula com a mensagem `app_eventos sem LOGIN no ambiente de teste; pulando`. No CI (`CI=true`) o mesmo caso falha o teste: a guarda de produção não pode ser pulada. Outro erro da conexão continua falhando o teste. Sem `TEST_DATABASE_URL` a suíte não roda. Sem o arquivo de senha e fora do CI, a suíte também não conecta.

## O que este ambiente não é

- Não tem pessoas reais, PIX nem CPF. Rua, CEP, coordenada, texto livre e id de pessoa da origem saem mascarados. O calendário (evento, data, cidade, UF) pode vir da origem; com `TESTE_SEM_COPIA=1`, nem isso.
- Não envia nada: a Comunicação continua só gerando a copy para copiar.
- Não sincroniza turmas sozinho: os eventos são os do momento em que o banco foi montado.
