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
| 3. Marcador | o banco tem `eventos.ambiente = 'teste'` gravado no catálogo (lido de `pg_db_role_setting`, não da sessão) e o papel não tem o marcador de produção | Usar um banco que não foi montado pelo `banco:teste` |

O marcador `teste` também fecha os outros modos: um banco marcado como teste nunca é aceito como produção nem como local.

## Passo a passo (Vitor)

### 1. Postgres de teste (Easypanel)

No projeto do Eventos, crie um serviço **Postgres** (por exemplo `eventos-teste-db`, versão 15 ou mais nova). Anote:

- a senha do usuário `postgres` desse serviço;
- o **host interno** (o nome que os outros serviços do projeto usam, mostrado em "Internal Connection");
- uma **porta externa** temporária (Expose), só para o passo 2. Pode fechar depois.

### 2. Montar o banco (da sua máquina)

No `.env` do repositório, acrescente (e mantenha a `ORIGEM_DATABASE_URL`, que já lê a produção em somente leitura):

```
TESTE_DATABASE_URL=postgresql://postgres:<senha do Postgres de teste>@<IP do servidor>:<porta externa>/postgres
TESTE_SENHA_DO_APP=<uma senha nova, só letras e números, 16 ou mais>
```

```bash
npm run banco:teste
```

O comando cria o banco `eventos_teste` com a estrutura, a cópia somente leitura da produção (polos, locais, eventos,
vagas e cadastros) e as pessoas fictícias, grava o marcador `teste` e dá a `TESTE_SENHA_DO_APP` ao papel `app_eventos`
**desse Postgres**. Ele recusa rodar contra o Supabase. Rodar de novo recria o banco (zera os testes); o banco atual só
é substituído quando o novo fica pronto.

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

## Dia a dia

- **Zerar os testes:** `npm run banco:teste` de novo (precisa da porta externa do passo 1 aberta).
- **Código novo:** o serviço de teste acompanha a `main`; depois de uma migration nova, rode o `banco:teste` para o banco
  ter a estrutura nova (o comando aplica todas as migrations do repositório).
- **Quem entra como quem:** Líder (aprova escala, reabre, muda regras), Time A e Time B (montam, registram, auditam; dois
  para testar "quem registrou não audita"), Staff (só o "Meu cadastro") e "sem perfil" (tela Sem acesso).

## Teste da guarda de produção

`src/fluxos/_base/__tests__/producao.integracao.test.ts` entra de verdade com o papel `app_eventos` (a senha vem de `.banco-local/`, gerada pelo `banco:local`). A migration `0005` cria esse papel **sem** `LOGIN`. Fora do CI, se `pg_roles.rolcanlogin` é falso, ou se a conexão devolve `28P01` (senha recusada), o teste pula com a mensagem `app_eventos sem LOGIN no ambiente de teste; pulando`. No CI (`CI=true`) o mesmo caso falha o teste: a guarda de produção não pode ser pulada. Outro erro da conexão continua falhando o teste. Sem `TEST_DATABASE_URL` a suíte não roda. Sem o arquivo de senha e fora do CI, a suíte também não conecta.

## O que este ambiente não é

- Não tem pessoas reais, PIX, CPF nem endereço: só os eventos, locais e polos vêm da produção.
- Não envia nada: a Comunicação continua só gerando a copy para copiar.
- Não sincroniza turmas sozinho: os eventos são os do momento em que o banco foi montado.
