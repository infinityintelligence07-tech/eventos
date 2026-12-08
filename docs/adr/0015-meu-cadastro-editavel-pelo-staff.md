# ADR 0015 — Meu cadastro editável pelo staff (contato no GH e dados do Eventos)

- **Status:** Aceito em 2026-12-08 pelo Gerente de Projetos, com respostas às perguntas 1 a 5. Aprovado com condições pela Segurança em 08/12/2026 (parecer M1 a M14, sem achado Crítico ou Alto). **Aplicar no GH segue PENDENTE** e só acontece depois de, nesta ordem: (1) **V9** (web e worker do Eventos fora do `postgres`, ver CDG-20); (2) **revisão do responsável pelo GH** (regra 3 do ADR 0001), que confirma se `core.pessoa.email` é usado para login, recuperação de senha ou notificação: se for, o achado sobe para **ALTO** e o e-mail de contato **deixa de ser editável**; (3) **OK explícito do usuário**. O prazo de retenção da `registro_acao` e a confirmação do uso de `core.pessoa.email` no GH vão na **pergunta única ao usuário**, junto com a revisão do GH (levada pelo Gerente). O dono dedicado da função (E10) é **condição**. O SQL é proposta e precisa de revisão do Dados (dono do SQL) e da Segurança.
- **Arquivo sugerido:** `docs/adr/0015-meu-cadastro-editavel-pelo-staff.md`, com `docs/gh-proposta-editar-meu-cadastro.sql` e `docs/gh-proposta-editar-meu-cadastro.down.sql`.
- **Relaciona:** [ADR 0001](0001-banco-pessoas-gh-eventos.md) (exceção às regras 3, 4 e 6), [ADR 0014](0014-leitura-do-proprio-dado-pessoal.md) (mesmo padrão de identidade), [ADR 0007](0007-dados-minimos-da-sdc.md) (CPF fora daqui; a SDC lê `nome_completo` como nome civil), [ADR 0016](0016-papel-do-job-colaboradores.md) (o sync grava em `core` só pela função `eventos.sincronizar_colaborador`).

## Contexto

Decisões do usuário (responsável pelo produto) em 08/12/2026, todas repassadas pelo Gerente de Projetos:

- 11:52 (UTC-3): "tem que ser possivel editar essas info como telefone, camiseta e etc. cadastro é completo e o staff pode mexer". Reverte a opção A das 10:31 (campos só para leitura).
- 11:55 (UTC-3): "O staff edita e vale na hora; o time continua podendo corrigir e cada mudança fica registrada com quem alterou e quando".
- 12:04 (UTC-3): "eles podem editar as informaçoes sobre si, ue". Fecha P2 e P3: o staff edita só o **e-mail de contato** (`core.pessoa.email`), o login não muda; **vale a edição do staff e o IAM Control só preenche campo vazio**. Esclarecimento do Gerente de Projetos (resposta à pergunta 1, 08/12/2026): o IAM Control atualiza todo campo que o staff nunca editou, esteja ele vazio ou preenchido, e nunca toca no campo com `*_editado_em` preenchido.

Decisões do Gerente de Projetos registradas como dadas: escrita em `core.pessoa` por função `SECURITY DEFINER` amarrada à sessão (no espírito do 0014), avaliando a alternativa de `GRANT UPDATE` por coluna; telefone normalizado ao salvar; nome completo vazio recusado e nome social vazio vira `NULL`; trilha com ator, quando e campo, sem o valor em claro (HMAC com chave só do servidor, M4 do parecer), em `eventos.registro_acao`; concorrência entre staff e time com 409; abrir não ganha ida ao banco e salvar não ganha ida sequencial.

Fatos do repositório (`main` 22cbe1b):

- Grupo A — `possui_camiseta`, `fez_confronto`, `tem_cnpj` em `eventos.pessoa_evento`. `app_eventos` já tem `UPDATE` na tabela (`src/core/db/migrations/0005_papeis-do-app.sql:53-59`, policy `USING (true)` em `:112`). Hoje o Meu cadastro regrava os três com o instantâneo lido (`src/modules/pessoas/service/meu-cadastro.ts:41-50`): um save do staff apaga a correção concorrente do time.
- Grupo B — `nome_completo` (NOT NULL), `nome_social`, `email`, `telefone` em `core.pessoa` (GH). Os papéis do Eventos só têm `SELECT` por coluna e a única policy é `eventos_select FOR SELECT` (`docs/gh-proposta-papeis-do-eventos.sql:18-19` e `:52-64`). `atualizado_em` não está no grant.
- Sync do IAM Control, a cada 30 min, com o papel do dono (`src/modules/pessoas/repository/colaboradores-repository.ts`): `nome_completo = plano.nome`, `email = plano.email`, `telefone = coalesce(plano.telefone, telefone)` e `atualizado_em = agora` em toda pessoa existente, sempre; e `pessoa_evento.atualizado_em = agora` no `on conflict`, também sempre. `nome_social` não é escrito.
- Papel e credencial do sync: o job de colaboradores grava em `core` só pela função `eventos.sincronizar_colaborador` (ADR 0016, C-mínima); o `app_eventos_worker` só recebe `EXECUTE`, sem UPDATE direto em `core`.
- Escrita do caso de uso: `transacao(ator, …)` em `src/fluxos/_base/banco.ts:179-197` (pool de escrita, `set local statement_timeout` como 1º comando, exige ao menos um `registrarAcao`). O `set_config('app.usuario_id')` **não** entra aí: vive no módulo único do C1 (PR #70, `src/modules/pessoas/repository/nascimento-e-foto-repository.ts`, com o teste de fronteira `src/test/architecture-boundaries.test.ts`).
- Trilha: `eventos.registro_acao`, só inclusão (`0004_abas-do-time.sql:108-126` e gatilho `registro_acao_somente_inclusao`), dado pessoal só como nome de campo (`src/core/db/registro-acao.ts`). Não há coluna de correlação nem prova do conteúdo. Para `core.pessoa` não há prova de que o `auditoria.audit_log` do GH seja alimentado (no fixture não há gatilho): esta ADR não depende dele.
- Telefone: não há E.164 no repo; o leitor `telefoneParaWhatsApp` (`src/modules/pessoas/domain/whatsapp.ts`) aceita máscara, `+55`, zero no DDD e devolve dígitos com país.

## Decisão

### 1. Escrita do grupo B: função `core.editar_meu_contato(...)`

- `SECURITY DEFINER`, `VOLATILE`, `search_path = pg_catalog, pg_temp`, **dono dedicado** `gh_dono_editar_meu_contato` (nome provisório, do Dados), igual em tipo ao dono do 0016: `NOLOGIN`, `NOINHERIT`, sem `SUPERUSER`, sem `BYPASSRLS`, com grants por coluna e policies só no que a função lê e grava (condição **E10**). Não é o dono de `core.pessoa`.
- Identidade só por `app.usuario_id` (setting de transação); exige pessoa e usuário ativos, sem `deleted_at`, e com `eventos.pessoa_evento`. Setting ausente ou inválido devolve `SEM_PESSOA`.
- Recebe `p_alterar text[]` (só os campos mudados), os valores novos e os `p_antes_*`: o valor **cru** que a tela leu do banco. Trava a linha, compara valor a valor e devolve `CONFLITO` sem gravar (e sem o valor atual) se algum `antes` divergir; senão grava só os campos que de fato mudaram.
- **Devolve o alvo real** (M4): `(resultado, campos, alvo_pessoa_id, alvo_usuario_id)`. O app grava `registro_acao.entidade_id` com `alvo_pessoa_id` e **falha, desfazendo a transação**, se divergir da pessoa esperada da sessão.
- Validação dentro da função (M2/M8), com mensagens que nunca trazem o valor:
  - nome completo e nome social: sem caractere de controle, sem invisível ou bidi (U+0080–009F, U+00AD, U+034F, U+115F, U+1160, U+180E, U+200B–200F, U+2028–202E, U+2060–2064, U+2066–2069, U+3164, U+FEFF, U+FFA0, U+FFF9–FFFB; P1 do parecer da Segurança sobre o PR #71), ao menos uma letra (`[[:alpha:]]`; NBSP e U+3000 não contam) e até 200 caracteres;
  - **P8 (parecer v2 da Segurança, BAIXO): coberto** (emenda de 2026-12-08, segundo o gerente). A classe recusada de nome completo e nome social no SQL de `core.editar_meu_contato` passou a incluir NBSP (U+00A0) no meio do nome, U+2007, U+202F e os demais controles de formato/bidi da lista do P8, mais U+1D173–1D17A e U+1BCA0–1BCA3. Para o app, a correção prevista continua sendo a regra única (recusa por categoria Unicode e normalização de `\p{Zs}`), que ainda não está registrada como feita. O caminho do sync (0031) ainda não tem a regra de nome (P8-L2 da Segurança): fica no backlog. Aplicar no GH continua **PENDENTE**, como no Status.
    - **Falsos positivos aceitos (P8-D3 da Segurança; segundo o gerente, 2026-12-08):** ZWNJ/ZWJ (U+200C/200D), o combining grapheme joiner (U+034F), o VS16 (U+FE0F, por exemplo "Ana ❤️") e os seletores de variação ideográfica (IVS, U+E0100–E01EF) continuam recusados (22023). É aceitável para o público do Eventos (staff brasileiro); se um nome legítimo for recusado, o suporte corrige por fora.
    - **Normalização do nome armazenado (P8-L1 da Segurança; segundo o gerente, 2026-12-08):** nome completo e nome social passam a ser gravados em **NFC**, na aplicação (regra única M8, antes do trim e do colapso de espaços) e no SQL (`pg_catalog.normalize(..., 'NFC')`, que exige `server_encoding = 'UTF8'`, conferido na pré-checagem). **NFKC** vale só como chave de comparação e deduplicação, nunca como valor gravado, porque é destrutivo para nomes (largura total, ligaduras). Nomes já gravados em NFD continuam assim até serem editados; a normalização no envio pode então contar como mudança, e a trilha registra o campo, sem o valor.
  - nome completo vazio, só com espaços ou invisíveis, ou sem letra é **recusado** (22023); nome social vazio vira `NULL`;
  - e-mail: ASCII, sem `..`, sem ponto no fim da parte local, sem começar por `=`, `+`, `-` ou `@`, TLD alfabético, até 254;
  - telefone: E.164 (`^\+[1-9][0-9]{7,14}$`).
  - A pré-checagem do APLICAR barra um banco cujo locale não classifica letras Unicode.
- `EXECUTE` só para `app_eventos` (papel de escrita); `REVOKE` de `PUBLIC`, `anon`, `authenticated`, `service_role`, `app_eventos_leitura`, `app_eventos_worker`, `app_eventos_copia`. Nenhum papel do **app** (`app_eventos` e os demais) ganha `GRANT UPDATE` de coluna nem policy nova. O **dono dedicado** da função (E10) é outra coisa: ele recebe grants por coluna e 5 policies, só para ele (E10). O V1b **assere** que a ACL é exatamente {dono, `app_eventos`} e o V3 olha também `anon`, `authenticated`, `service_role` e `PUBLIC` (M9).
- Não toca `core.usuario` (login). Uma função para os quatro campos de contato: a regra "uma função por dado" do 0014 é para leitura de dado sensível (nascimento, foto, CPF); estes quatro já são legíveis pelo Eventos e mudam juntos no mesmo formulário.
- **Limite assumido (M6), nas mesmas palavras do comentário do SQL:** A identidade vem de um GUC (app.usuario_id) que o chamador grava e que pode ser forjado: a função protege contra escrita acidental em outra pessoa, não contra código malicioso nem injeção de SQL com o papel app_eventos.

### 2. Marca de edição pelo staff (P3) e mudança no sync

Recomendado: quatro colunas novas, aditivas, em **`eventos.pessoa_evento`** (migration do Eventos, próximo número livre da fila serial, do Dados): `nome_completo_editado_em`, `nome_social_editado_em`, `email_editado_em`, `telefone_editado_em` (`timestamptz NULL`). O `UPDATE` de `pessoa_evento` que o salvar já faz grava a marca dos campos que a função devolveu em `campos` (inclusive `nome_completo_editado_em`, M2), sem comando a mais. A coluna só diz "o staff já mexeu"; quem, quando e o conteúdo (HMAC) ficam no `registro_acao`.

Por que aí: a marca só interessa ao Eventos, então pela regra 4 do 0001 ela mora em `eventos`, sem migration no GH. Toda pessoa que usa o Meu cadastro tem `pessoa_evento`.

**Onde mora a regra do sync.** A regra do Gerente de Projetos (resposta à pergunta 1, que esclarece a decisão de 12:04), "o IAM Control **atualiza todo campo que o staff nunca editou, vazio ou preenchido, e nunca toca no campo editado**" (inclusive o que o staff esvaziou de propósito; valor nulo do IAM não apaga o que já está gravado), passa a morar **dentro da função `eventos.sincronizar_colaborador`** (ADR 0016, opção C-mínima, regra **R3**), e não mais no `UPDATE` do repositório. O repositório só chama a função, uma vez por colaborador. O SQL abaixo é **ilustração da lógica** que a função executa; o SQL real é do Dados, no 0016.

```sql
-- ILUSTRAÇÃO da lógica das marcas (R3). NÃO COPIAR: o SQL real é o da função eventos.sincronizar_colaborador (Dados, 0016).
-- usuario_id NÃO aparece aqui: o vínculo é tratado pela R2 do 0016 (se a pessoa já tem usuario_id diferente do usuário
-- do e-mail, a função não religa e devolve CONFLITO_DE_VINCULO). Copiar "usuario_id = ..." reabriria o J1.
update core.pessoa p set
  nome_completo = case when pe.nome_completo_editado_em is null
                       then coalesce(${plano.nome}, p.nome_completo) else p.nome_completo end,
  email         = case when pe.email_editado_em is null
                       then coalesce(${plano.email}, p.email) else p.email end,
  telefone      = case when pe.telefone_editado_em is null
                       then coalesce(${plano.telefone}, p.telefone) else p.telefone end,
  ativo = ${plano.ativo}, atualizado_em = ${agora}
  from (select ${pessoaId}::uuid as pessoa_id) alvo
  left join eventos.pessoa_evento pe on pe.pessoa_id = alvo.pessoa_id
 where p.id = alvo.pessoa_id
```

Outras regras do 0016 que tocam esta ADR:

- **R2:** se a pessoa já está ligada a um `usuario_id` diferente do usuário do e-mail do IAM, a função **não religa** e devolve `CONFLITO_DE_VINCULO`. A troca de e-mail de login no IAM Control vira **conflito manual**. O e-mail de contato (`core.pessoa.email`) segue só a regra das marcas e não muda o login.
- **R4:** ex-membro com perfil do Eventos que volta ao IAM **não é reativado** (`REATIVACAO_BLOQUEADA`).
- **R5:** a trilha do sync (`origem = 'SISTEMA'`, nomes de campo, `session_user`) é gravada dentro da função.
- Como a regra mora numa função `DEFINER` de dono dedicado, o teste do sync desta ADR (item E7) passa a ser teste **dessa função** no 0016; o SQL de ilustração acima foi executado como está no roteiro local deste ADR.

**Ordem dos locks (M7/M11 do parecer).** A ordem global é `core.usuario` → `core.pessoa` → `eventos.pessoa_evento`, em todo caminho:

- `eventos.sincronizar_colaborador` (0016) trava nessa ordem; a função `core.editar_meu_contato` trava `core.pessoa` e **depois** a linha de `pessoa_evento`;
- o **salvar chama `core.editar_meu_contato` ANTES do `travarStaff`** (`pessoa_evento FOR UPDATE`). Travar `pessoa_evento` primeiro, como o desenho anterior fazia, deadlocka com a sync (reproduzido: 1 deadlock `40P01` em 1 execução);
- quem só altera o grupo A (sem chamar a função) trava só `pessoa_evento`, o que não inverte nada;
- os locks são por transação: o dono dedicado e o `SECURITY DEFINER` do 0016 não mudam a ordem. O modo das travas e a regra dos filhos de `core.pessoa` estão em **Ordem de travas** (logo abaixo, ainda no §2). Os ramos de R2 e R4 do 0016 não podem travar `pessoa_evento` antes de `core.pessoa`;
- no app, `40P01` e `40001` no salvar viram "tente de novo" (uma repetição, depois o aviso na tela); na sync, o job tenta de novo na rodada seguinte.

### Ordem de travas

Emenda de 2026-12-08, segundo o gerente. Complementa **Ordem dos locks (M7/M11 do parecer)** acima. A regra é a mesma do ADR 0016. A ordem global não muda: `core.usuario` → `core.pessoa` → `eventos.pessoa_evento` → UPDATE de `usuario_id`, quando houver.

- **Filhos de `core.pessoa`.** Toda transação que escreve filhos de `core.pessoa` (por exemplo, INSERT em `eventos.pessoa_funcao` ou `eventos.pessoa_veiculo`, cuja FK pede `FOR KEY SHARE` em `core.pessoa`) trava **primeiro** o `eventos.pessoa_evento` daquela pessoa, antes de escrever esses filhos. Nenhum caminho pode inserir filho de `core.pessoa` antes de travar o `pessoa_evento` dessa pessoa. "Antes" é em relação à escrita do filho, não em relação à trava de `core.pessoa`: quem trava `core.pessoa` continua fazendo isso antes de `pessoa_evento`, na ordem fixa acima.
- **Quem fecha o ciclo.** É a **ordem** que fecha o ciclo de deadlock com o salvar do Meu cadastro, não o modo da trava. O job legado de colaboradores fica como está, sem mudança de código.
- **Modo da trava.** `FOR NO KEY UPDATE` quando nenhuma coluna-chave muda; `FOR UPDATE` quando uma chave muda ou em DELETE. `FOR NO KEY UPDATE` em `core.pessoa` só se mantém enquanto a chave não muda: quando o UPDATE altera `core.pessoa.usuario_id` (coluna de chave única, `pessoa_usuario_id_unique`), o Postgres sobe sozinho a trava da linha para `FOR UPDATE`. Não é preciso `FOR UPDATE` explícito. Nesse momento `pessoa_evento` já está travado, na ordem acima.
- **Rejeitado: `FOR UPDATE` condicional** em `core.pessoa` (só quando `usuario_id` for nulo). Nesse ramo, a trava forte voltaria a conflitar com o `FOR KEY SHARE` do filho e reabriria o ciclo de deadlock com o salvar do Meu cadastro.
- O detalhe do job legado e a exceção de `pessoa.usuario_id` estão no ADR 0016 (Contexto, nota do PR #103).

### 3. Grupo A e concorrência (PATCH + compare-and-set)

Decisão do Gerente de Projetos (resposta à pergunta 2, 08/12/2026): **o time não corrige o grupo B nesta ADR**. "O time continua podendo corrigir", dito pelo usuário às 11:55 e repassado pelo Gerente, vale só para camiseta, Confronto e CNPJ (grupo A). O compare-and-set abaixo cobre a corrida entre o staff e o time no grupo A.

- O formulário manda só os campos alterados, com o valor `antes` de cada um. O servidor valida com Zod (`salvarPerfilDoStaffSchema` para os booleanos) e grava `UPDATE eventos.pessoa_evento SET <só os alterados>, <marcas> WHERE pessoa_id = $1 AND <col> IS NOT DISTINCT FROM <antes>`; 0 linhas = 409. Fecha o bug da regravação dos booleanos.
- A ficha do time (`salvarPerfil`, permissão `pessoas.editar`) passa a usar o mesmo PATCH com `antes`, para o staff não apagar o time nem o time apagar o staff.
- Por que não `atualizado_em`: o sync reescreve `core.pessoa.atualizado_em` e `pessoa_evento.atualizado_em` de todo mundo a cada 30 min, o que daria 409 falso a cada rodada; e `core.pessoa.atualizado_em` nem está no grant de leitura. O compare-and-set por valor é o "mecanismo equivalente" e não pede leitura extra ao abrir (os valores já estão na ficha).
- **Contrato do `antes` (M8):** é o valor **cru** do banco, sem trim, sem caixa, sem normalização; se o app enviar o `antes` normalizado, vira 409 permanente (telefone legado com máscara não casa com E.164). O app compara normalizado contra normalizado e **só lista em `p_alterar` o que o titular mudou**; listar um campo com valor `NULL` **apaga** o campo, e listar telefone legado sem mudar dá 22023.
- `CONFLITO` em qualquer grupo desfaz a transação inteira (A e B juntos). **M13 (aceito pela Segurança, sem veto):** a resposta do servidor (`{ ok: false, codigo: "CONFLITO" }`) não traz valores, `antes` nem `atual`; a trilha (`registro_acao`) e os logs também ficam sem valores em claro (E2, E4). Na tela, o próprio titular vê o valor atual do cadastro, obtido pela releitura da própria ficha que já existe (UI/UX §8), e o rascunho dele é mantido. É o que o titular já podia ler (o formulário mostra os quatro campos ao abrir); não há dado de terceiro, e nenhum outro endpoint devolve o valor atual a quem não é o titular. O texto "No cadastro agora" só aparece quando o campo mudou no servidor.

### 4. Normalização

- Nome completo: `trim` e espaços colapsados (como `src/modules/pessoas/domain/colaborador.ts:62`; tabulação e quebra de linha viram espaço); **vazio, só espaços ou invisíveis, ou sem letra é recusado (422)**. Nome social: igual; vazio vira `NULL`. O nome completo **continua editável** (decisão do Gerente, resposta ao M2) e a edição grava `nome_completo_editado_em`.
- E-mail de contato: `trim`, minúsculas, `z.email`, até 254 (como `src/modules/logistica/domain/schemas.ts:502-508`) **e as mesmas regras da função** (fonte única das regex, M8); vazio vira `NULL`.
- Telefone (regra do Gerente de Projetos, 08/12/2026): gravado em **E.164**.
- **Brasileiro:** normalizado para E.164. Sem DDI recebe `+55` (normalização derivada do leitor `telefoneParaWhatsApp`). Ganha o link do `wa.me`.
- **Exterior:** aceito se vier com `+` e de 8 a 15 dígitos (`^\+[1-9][0-9]{7,14}$`, a mesma checagem da função). É gravado como foi digitado e fica **sem** link do `wa.me`.
- **Decisão do Gerente de Projetos (08/12/2026, resposta ao ajuste 1):** "como foi digitado" quer dizer `+` e os dígitos, sem reformatação; o app tira só espaços, hífens e parênteses, para o valor passar na checagem da função. A função não remove separadores: se o app mandar o telefone com eles, recusa (22023).
- Fora desses casos (sem `+` e não reconhecido como BR, ou `+` com menos de 8 ou mais de 15 dígitos), recusado (422). Vazio vira `NULL`. A tela mostra o BR com máscara.
- O telefone e o e-mail não têm verificação de posse (M12): o time vê, ao lado do campo, "informado pelo próprio staff em dd/mm" (marcas `*_editado_em`), e a mensagem do `wa.me` não leva valores financeiros.

### 5. Idas ao banco

- Abrir: igual a hoje (3 levas, 6 SQL). Os sete campos já vêm na ficha.
- Salvar (caminho do Dev; hoje 14 comandos em série na transação). O `set_config` **não** vai junto do `statement_timeout` nem entra em `transacao()` (M1): é um comando próprio do helper do módulo C1.
  - Só grupo A: `travarStaff` junta os dois `SELECT` (`pessoa_evento FOR UPDATE` com join em `core.pessoa`): −1, e os booleanos e as marcas vão no `UPDATE` de `pessoa_evento` que já existe: **13**.
  - Grupo B alterado: o helper do `set_config` (+1) e a chamada da função (+1) entram **antes** do `travarStaff`: **15**, ou seja, +1 em relação a hoje.
- Numa conexão de transação não há paralelismo real; juntar é o caminho. Juntar a função num CTE com o `UPDATE` de `pessoa_evento` **não** é permitido: a ordem dos locks entre os dois comandos de um mesmo statement não é garantida (M7).

### 6. SoD-3 (`src/modules/custos/domain/segregacao.ts:16-38`)

A SoD-3 compara `core.pessoa.email` da pessoa da solicitação com o e-mail do auditor, que vem de `core.usuario` (login). Com a ficha editável, os dois podem divergir:

- Quem edita pelo Meu cadastro sempre tem `usuario_id` (exigido por `staffDaIdentidade`), então o próprio custo continua pego pela comparação de `usuario_id` (`segregacao.ts:34`). O risco que sobra é **falso positivo**: o staff põe na ficha o e-mail de login de um auditor e bloqueia esse auditor; e **falso negativo/bloqueio** quando a pessoa apaga ou troca o contato e o auditor não tem `pessoaId` (com `emailDaPessoa` nulo, `segregacao.ts:38` devolve `SEM_COMO_CONFERIR_A_PESSOA`).
- **Decisão (M3):** a leitura da SoD-3 (`src/modules/custos/repository/solicitacoes-repository.ts:588-590`) passa a usar `coalesce(core.usuario.email, core.pessoa.email)` como `emailDaPessoa`, **nessa ordem** (login primeiro; contato só quando a pessoa não tem usuário), com `trim` e minúsculas dos dois lados (`normalizarEmail` já faz). O domínio (`segregacao.ts`) não muda; o contrato do campo passa a dizer "e-mail de login da pessoa, ou o de contato sem login".
- **Entra antes de ligar a edição do grupo B** (E6). Testes: (a) pessoa com usuário e contato divergente ou nulo: a comparação usa o e-mail de login; (b) normalização dos dois lados; (c) pessoa sem usuário: cai no contato; (d) a ordem está travada por teste (trocar para `(contato, login)` falha).

### Condições obrigatórias (consumo) — E1 a E9

- **E1 (M1 do parecer).** `set_config('app.usuario_id', $1, true)` vive **só no módulo único do C1** do 0014 (PR #70, `nascimento-e-foto-repository.ts`; teste `src/test/architecture-boundaries.test.ts`). Esse módulo exporta o helper `definirUsuarioDaSessao(tx, usuarioId: UsuarioIdDaSessao)`: comando próprio, `$1` (nunca interpolado), `is_local` `true` literal (S1), valor de `staffDaIdentidade` (S3), nunca de rota, query, body, header ou cookie. O fluxo de salvar chama o helper dentro de `transacao()`, só quando o grupo B mudou, e **não pode haver `set_config` nem `app.usuario_id` em `transacao()` nem em `src/fluxos/_base/banco.ts`**. O teste de fronteira do #70 é estendido: (i) o helper de escrita conta como um comando próprio; (ii) `editar_meu_contato` só é chamado no repositório do contato (entra na allowlist e no padrão proibido); (iii) `_base/banco.ts` não contém `set_config` nem `app.usuario_id`; (iv) teste de mutação: pôr o `set_config` em `banco.ts` e ver o teste falhar; (v) `false` e a ausência do 3º argumento falham (S1).
- **E2 (M4 do parecer): trilha com prova do conteúdo.** A função só é chamada dentro de `transacao()` (que exige `registrarAcao`), com `acao = CADASTRO_REVISADO`, `entidade = PESSOA`, `pelaPropriaPessoa: true`, `entidade_id = alvo_pessoa_id` devolvido pela função (falha se divergir da pessoa esperada) e, em `dados`, os **nomes** dos campos (`nomeCompleto`, `nomeSocial`, `email`, `telefone`, `possuiCamiseta`, `fezConfronto`, `temCnpj`), `chave_v` e `correlacao_id` (ID da requisição). O conteúdo entra como **HMAC-SHA256 do valor novo e do anterior, por campo**: `hmac_depois` e `hmac_antes`, calculados no app sobre `alvo_pessoa_id|campo|valor` (valor ausente usa um marcador fixo), o que amarra o HMAC ao alvo real. A **chave é só do servidor do Eventos** (`.env`; nunca no banco, nunca em log, nunca no cliente), **versionada** (`chave_v`); aposentar uma versão faz crypto-shredding sem tocar a trilha imutável. Hash **sem chave** não serve (um telefone cai por força bruta em segundos). Nunca o valor em claro: `rg` no registro não acha e-mail nem telefone. HMAC é dado **pseudonimizado** e continua sob a LGPD (art. 12 e art. 13 §4º): aviso no RIPD (Handoff). Correção do time: `PERFIL_ALTERADO`, igual.
- **E3 (PATCH).** PATCH com `antes` cru; o servidor recalcula o que mudou; `CONFLITO` ou 0 linhas = 409 com rollback total. A action de conflito devolve só `{ ok: false, codigo: "CONFLITO" }` (M13).
- **E4 (logs).** Os quatro campos já estão no redator (`src/core/logging/redact.ts`); nenhum log imprime o setting, os `antes`, os HMAC nem a resposta da função. CPF não entra no fluxo.
- **E5 (fail-closed e expand/contract).** O Eventos pode subir antes do GH com a edição do grupo B atrás de flag desligada. Se a função não existir (42883), o papel não tiver `EXECUTE` (42501), a validação falhar (22023) ou ela devolver `SEM_PESSOA`, o salvar responde "indisponível" ou a mensagem do campo, e **não grava nada**. `40P01` e `40001` viram "tente de novo".
- **E6 (ordem de entrada em produção).** Antes de ligar a edição do grupo B entram, nesta ordem: a migration das marcas; a mudança do sync (função do 0016, R3); o `coalesce` da SoD-3 (M3); o helper do C1 (E1). Senão a edição dura no máximo 30 min ou a SoD-3 se confunde. A **aplicação da função no iam-pessoas** só depois de V9, da revisão do GH e do OK explícito do usuário (ver Status).
- **E7 (testes).** Só em **banco descartável local** (porta configurável, ex.: 55499), seed sintético; **nunca** na 55432 do usuário nem em banco remoto (M11). Roteiro: `/workspace/briefings/editar-meu-cadastro-testes-local.sh`. Cobrem: identidade (setting ausente, vazio, malformado e injeção → `SEM_PESSOA`; depois do `COMMIT` a mesma conexão volta a `SEM_PESSOA`; inativo ou sem `pessoa_evento` → `SEM_PESSOA`; o alvo devolvido é o do setting e o app o compara); permissões (`PUBLIC` e papéis ≠ `app_eventos` → 42501; V1b e V3); `search_path` sequestrado em `pg_temp`/`public`; `FORCE RLS` com dono comum → `SEM_PESSOA`; nome (vazio, espaços, NBSP, U+3000, ZWSP, RLO, BEL, sem letra, longo; aceita "José da Silva", "Zoë", "李雷"); e-mail e telefone (BR sem DDI com `+55`, exterior com `+` e 8 a 15 dígitos aceito, o resto recusado, `wa.me` só BR); CAS e 409 (antes cru, `NULL` contra `NULL`, tudo ou nada, sem valor na resposta, corrida entre duas sessões); marcas (`nome_completo_editado_em` e as outras); regra do sync (atualiza o nunca editado, vazio ou preenchido; não toca no editado, nem no esvaziado; nulo do IAM não apaga); SoD-3 com `coalesce(login, contato)`; **ordem de locks e deadlock com duas sessões** (a ordem antiga deadlocka; a nova não); `.down.sql`. Os testes de R2 (`CONFLITO_DE_VINCULO`) e R4 (`REATIVACAO_BLOQUEADA`) são da função do 0016.
- **E8 (idas).** Medir no local com latência simulada (~115 ms): salvar com grupo B alterado não passa de **15** comandos (13 só com o grupo A).
- **E9 (aplicação e registro).** Aplicação no GH pelo `apply_migration` do conector, VERIFICAR logo depois (V1 a V9, com V1c, V3b, V3c e V5b) e registro fora do journal do GH (quem, quando, sha256), como S6 e S7 do 0014.
  - **Conferência logo depois de aplicar (pergunta 1 do parecer v2 da Segurança):** rode o VERIFICAR logo depois de aplicar. Se o V1c (ou o V1d) acusar `set=true` numa membership do dono dedicado, rode `REVOKE gh_dono_editar_meu_contato FROM <papel> GRANTED BY <papel>` **como o mesmo papel** (`<papel>` = o papel que aparece como membro) e rode o VERIFICAR de novo. Registre quem aplicou, quando e o sha256 do arquivo aplicado. Hipótese da Segurança, não verificada: o conector pode abrir a sessão com um papel e fazer `SET ROLE postgres`, e aí o `RESET ROLE` do SQL volta ao papel da sessão e a revogação automática da opção SET pode não acontecer.
- **E10 (dono dedicado da função; decisão do Gerente de Projetos, 08/12/2026, 12:44 UTC-3; antes "endurecimento opcional").** A função `core.editar_meu_contato` pertence a um papel **próprio** `gh_dono_editar_meu_contato` (nome provisório; o Dados define): `NOLOGIN`, `NOINHERIT`, sem `SUPERUSER`, sem `BYPASSRLS`, sem `CREATEDB`/`CREATEROLE`, sem membership com outros papéis, sem ser dono de tabela.
  - Grants por coluna, só o necessário: `USAGE` em `core` e `eventos`; `SELECT` em `core.pessoa` (`id, usuario_id, nome_completo, nome_social, email, telefone, ativo, deleted_at`) e em `core.usuario` (`id, ativo, deleted_at`); `UPDATE` nas 4 colunas de contato e em `atualizado_em` de `core.pessoa`; `SELECT` e `UPDATE` em `eventos.pessoa_evento (pessoa_id)` só porque `SELECT ... FOR UPDATE` exige `UPDATE`. Ele **não** lê `core.usuario.email` e **não** grava as marcas.
  - Policies, uma por comando usado, só `TO` o dono: `SELECT` e `UPDATE` em `core.pessoa`, `SELECT` em `core.usuario`, `SELECT` e `UPDATE` (trava) em `eventos.pessoa_evento` (5 policies). O recorte "só a própria linha" continua na função (`WHERE u.id = v_usuario`), não na RLS.
  - **Um papel por função.** O 0016 (Decisão 2) só diz "um papel dedicado, nome a definir pelo Dados" e não define um papel compartilhado; o dono da `eventos.sincronizar_colaborador` precisa de `INSERT`/`UPDATE` em `core.usuario` e da trilha, que esta função não usa. Compartilhar somaria privilégios a quem não precisa deles. O papel NOLOGIN não gasta vaga no pooler.
  - **Passo do SQL (P2 do parecer da Segurança sobre o PR #71; assume que quem aplica NÃO é superusuário).** Todos os atributos do papel dedicado são fixados no **`CREATE ROLE`** (`NOLOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION`). Se o papel já existe, o **`ALTER ROLE` reafirma só `NOLOGIN NOINHERIT`**: um não superusuário não pode alterar `SUPERUSER`, nem `BYPASSRLS`/`CREATEDB`/`REPLICATION` sem ter o próprio atributo. Os demais atributos são conferidos pela pré-checagem e pelo V1c. Esse `ALTER ROLE` só roda se quem aplica puder alterar o papel (superusuário, ou `CREATEROLE` com `ADMIN OPTION` sobre ele); senão é pulado, sem erro. O SQL cria os grants e as policies, e a função **nasce** do dono dedicado (`SET ROLE` nele durante a criação), sem `ALTER FUNCTION ... OWNER TO`. Se o papel já existe limpo, não é recriado.
  - **Membership administrativa automática do criador (P2/P3).** No PG16+, quando um não superusuário com `CREATEROLE` cria um papel, o bootstrap superuser concede sozinho `GRANT dono TO criador WITH ADMIN TRUE, SET FALSE, INHERIT FALSE`. A pré-checagem de membership e o V1c aceitam essa linha como **esperada**. Justificativa: ela é consequência do próprio `CREATE ROLE`, não dá privilégio sobre dado e não permite `SET ROLE`. Para a função nascer do dono, o passo 2b concede a quem aplica a opção `SET` **só durante a transação**, e o passo 6 a revoga (`REVOKE ... GRANTED BY CURRENT_USER`, que não mexe na ADMIN automática).
  - **O que o ADMIN do criador permite (P3):** conceder ou revogar membership do papel a outros papéis e, depois de se dar a opção `SET`, trocar o dono de objetos e assumir o papel (`SET ROLE`), passando a ler e alterar o contato de todas as pessoas pelas policies `USING (true)` do dono. **Não** herda privilégios (`inherit=false`) nem faz `SET ROLE` diretamente (`set=false`). Quem tem `CREATEROLE` já é um papel administrativo; os logins reais de `app_eventos`, `app_eventos_leitura` e `app_eventos_worker` não conseguem `SET ROLE` para o dono (testado pela Segurança). O **V1c** lista todas as memberships do dono com `admin`, `inherit` e `set`, e exige `inherit=false` e `set=false` em todas; o **V1d** assere isso.
  - **Quem aplica:** um não superusuário com `CREATEROLE`, dono dos schemas `core` e `eventos` e das 3 tabelas. O dono dedicado recebe `CREATE` nos schemas só durante a transação (o PG exige para criar a função), revogado no passo 6. Se o papel dedicado foi criado por **outro** papel e quem aplica não tem `ADMIN OPTION` sobre ele, o SQL aborta com mensagem clara.
  - O `.down.sql` remove a função (com `SET ROLE` no dono dedicado), as 5 policies e o papel; a opção `SET` temporária, se concedida, é revogada antes do `COMMIT`. Sem `DROP OWNED BY`.
  - Sem a policy, a função falha fechada (`SEM_PESSOA`) e não grava em silêncio (testado).

### Exceção às regras 3, 4 e 6 do ADR 0001

A regra 4 manda o que só o Eventos precisa para o schema `eventos`; a 6 dá a cada app escrita só nos schemas dele; a 3 manda mudança em `core` por PR no GH-System. Nome, e-mail de contato e telefone não são "só do Eventos": são o cadastro único da pessoa (regra 1). Copiá-los para `eventos` criaria o cadastro paralelo que a regra 1 proíbe. Pela regra 3, a mudança em `core` exige revisão do responsável pelo GH. Essa revisão é **PENDENTE** e é condição para aplicar no iam-pessoas, junto com o V9 e o OK explícito do usuário. A exceção é estreita: uma função, só a própria linha, só quatro colunas, sem grant de tabela. A marca de edição, que é só do Eventos, fica em `eventos`, conforme a regra 4. Como no 0014, a função é aplicada fora do journal do GH: entra no drift e na baseline pendente do GH-System.

**Acoplamento (M10).** A função do `core` referencia `eventos.pessoa_evento` (é o primeiro objeto do `core` que depende do schema do Eventos). Como o plpgsql liga tarde, renomear essa tabela no Eventos só quebra em tempo de execução (`42P01`). A baseline do GH-System deve declarar o acoplamento, e o Eventos ganha um teste de contrato (a função existe e roda com um seed). A alternativa sem acoplamento (passar o "é staff" por outra via) fica registrada e não é adotada.

**Dependência de papel (M5, CDG-20).** Se o Eventos conectar como `postgres`, o `REVOKE`/`GRANT` desta função não protege nada: o dono executa qualquer função e escreve em qualquer tabela. Por isso o V9 é condição bloqueante, e o aceite de risco do usuário de 08/12/2026 **não** cobre a aplicação de permissões no iam-pessoas. O dono dedicado (`NOLOGIN`, `NOINHERIT`, sem `BYPASSRLS`, com grants por coluna e policies próprias) reduz o dano e passou a ser **condição** (E10, decisão do Gerente de 08/12/2026). Ele não substitui o V9: com o Eventos conectado como `postgres`, quem tem a credencial continua podendo tudo. Sem as policies do dono, a função cai em `SEM_PESSOA` (falha fechada).

## Alternativas

| Opção | Por que não |
|---|---|
| `GRANT UPDATE (nome_completo, nome_social, email, telefone, atualizado_em)` a `app_eventos` + policy `FOR UPDATE USING/WITH CHECK (usuario_id = current_setting('app.usuario_id', true)::uuid)` | Sem definer e sem dívida C6, e a RLS vale (o papel não é dono, então `FORCE` não importa). Mas a superfície é qualquer `UPDATE` do app nessas colunas, a validação, o compare-and-set e a regra "só a própria linha" ficam espalhados no código e numa policy que depende de setting, o cast falha com setting inválido (erro em vez de 0 linhas), e a policy de `UPDATE` precisa conviver com a `eventos_select` larga. A função é um ponto único, testável, e mantém o padrão do 0014. |
| Marca de edição em `core.pessoa` (`*_editado_em` ou `jsonb`) | Pede migration no GH (regra 3) para algo que só o Eventos usa. |
| Tabela de proveniência `eventos.pessoa_campo_editado` | Uma linha por campo e um join a mais no sync; as colunas resolvem com menos. |
| Versão por `atualizado_em` | 409 falso a cada rodada do sync (ver Decisão 3). |
| Tirar `nome_completo` do grupo B | A Segurança recomendou (M2: a SDC lê o nome civil). O Gerente manteve editável, com validação por caractere, a marca `nome_completo_editado_em` e o aviso no RIPD. |
| Trilha com antes e depois **em claro** em `registro_acao` | Grava dado pessoal numa tabela imutável (docs/09 §9.1). Adotado o HMAC com chave só do servidor (E2). |
| Hash **sem** chave na trilha | Um telefone de 11 dígitos cai por força bruta em segundos. |
| `auditoria.audit_log` do GH como prova de antes e depois | Não há prova de que seja alimentado para `core.pessoa` (no fixture não há gatilho). |
| P2 com e-mail de login e P3 com o IAM vencendo sempre | Descartadas pelo usuário em 08/12/2026, 12:04 (UTC-3). |

## Upload de foto (só opções, sem decisão)

A pergunta foi ao usuário. Resposta do Gerente de Projetos (pergunta 5, 08/12/2026): continua só como opções, sem decisão. Em qualquer opção vale a S4 do 0014: `<img src>` só depois da allowlist de `https` e do host, `img-src` no CSP restrito a `'self'` e ao host do Storage, e exibição só ao titular por ora. Upload sempre pelo servidor (o navegador não fala com tabelas, regra 6 do 0001), com tipo verificado pelo conteúdo, tamanho máximo, remoção de EXIF e nome aleatório.

| Opção | A favor | Contra |
|---|---|---|
| Bucket público do Supabase Storage | Simples; URL estável cabe em `core.pessoa.foto`; cache de CDN | Quem tiver a URL vê a foto (dado pessoal), sem expiração nem trilha de acesso; difícil apagar de caches |
| Bucket privado com URL assinada gerada no servidor | A foto só sai para quem o servidor autorizou, com expiração curta; combina com "só o titular" | `core.pessoa.foto` passa a guardar o caminho, não a URL (muda o contrato do 0014); uma chamada ao Storage por exibição (pode ir em paralelo à ficha); cache menor |

## Consequências

- (+) O staff mantém o próprio cadastro; a correção do time continua no grupo A (camiseta, Confronto e CNPJ) e nenhum dos dois apaga o outro em silêncio.
- (+) O IAM Control continua atualizando os campos de contato que o staff nunca editou, pela função do 0016.
- (+) A trilha prova quem, quando, quais campos e (por HMAC) o conteúdo, amarrada à pessoa realmente alterada.
- (−) Salvar com o grupo B alterado custa 15 comandos (+1 em relação a hoje); abrir não ganha ida.
- (−) Mais uma função no GH fora do journal (drift), com os grants e as policies do dono dedicado, e um acoplamento com `eventos.pessoa_evento`.
- (+) **C6:** esta função **não soma** à dívida C6 (dono `postgres` com `BYPASSRLS`), porque o dono é dedicado e sem `BYPASSRLS`. O C6 das demais funções e tabelas (dono `postgres`) continua como dívida, como no 0016.
- (−) O HMAC é dado pseudonimizado: pede aviso no RIPD e, para eliminação do titular, a aposentadoria da versão da chave.
- (−) O nome completo editável muda o dado que a SDC usa como nome civil (ADR 0007): a SDC deve ler com a marca e o time ver "informado pelo staff".
- (−) Sem a troca de papel do CDG-20, a garantia desta função não vale (V9).
- Rollback: `.down.sql` remove a função, as 5 policies do dono dedicado e o papel do dono dedicado (sem perda de dado), depois de desligar a flag. As colunas de marca ficam (contract só em outro ADR).

## Condições do parecer da Segurança (08/12/2026) e onde cada uma está

| Item | Tratamento |
|---|---|
| M1 MÉDIO | `set_config` só no módulo do C1, helper próprio, nada em `transacao()` (E1; §5: 15 comandos). |
| M2 MÉDIO | `nome_completo` continua editável; validação por caractere, recusa de vazio e "só espaços", marca `nome_completo_editado_em` (§1, §4, E2). |
| M3 MÉDIO | `coalesce(core.usuario.email, core.pessoa.email)` na SoD-3, ordem travada e testada, antes da flag (§6, E6). |
| M4 MÉDIO | HMAC do conteúdo com chave só do servidor, `entidade_id` = alvo devolvido pela função, correlação; sem depender do `audit_log` (§1, E2, Alternativas). |
| M5 MÉDIO | V9 bloqueante, aceite de risco não cobre a aplicação (Status, Exceção). |
| M6 BAIXO | Frase do GUC idêntica no ADR, no cabeçalho e no `COMMENT ON FUNCTION` do SQL (§1; verificado no roteiro). |
| M7 e M11 BAIXO | Ordem de locks definida (§2); testes só em banco descartável, nunca na 55432 (E7). |
| M8 BAIXO | Validação por caractere, e-mail apertado, contrato do `antes` cru e do PATCH, fonte única das regex (§1, §3, §4). |
| M9 BAIXO | V1b (ACL exata) e V3 (inclui `anon`, `authenticated`, `service_role`, `PUBLIC`) no SQL. |
| M10 BAIXO | Acoplamento com `eventos.pessoa_evento` declarado e teste de contrato (Exceção). |
| M12 BAIXO | Selo "informado pelo próprio staff em dd/mm" e `wa.me` sem valores financeiros (§4). |
| M13 sem achado | O 409 mostra o valor atual ao titular: aceito; confirmado em §3. |
| M14 BAIXO | Texto da tela: "sem os valores em claro" (Handoff para UI/UX). |
| E10 (Gerente, 08/12/2026) | Dono dedicado da função: papel próprio `NOLOGIN`, `NOINHERIT`, sem `BYPASSRLS`, grants por coluna, 5 policies só dele (E10; SQL: passo 2, V1c, V3b, V3c, V5b; `.down`). |

## Risco residual: large objects (`lo_create`)

- **BAIXO residual.** A Segurança mostrou (parecer sobre o PR #71, resposta 2b) que, mesmo depois de `BEGIN READ WRITE`, o papel `app_eventos_leitura` consegue executar `lo_create(0)` e o objeto fica persistente, com dono `app_eventos_leitura`. É escrita de armazenamento fora das tabelas do app, sem leitura de dado do app. Não é criado por esta ADR.
- **Decisão no backlog:** avaliar `REVOKE EXECUTE ON FUNCTION lo_create(oid) FROM PUBLIC`, conferindo antes o impacto no GH. Não é condição desta ADR.

## Handoffs

- **Privacidade/RIPD** (não edito o RIPD): registrar que (a) o HMAC e qualquer máscara são **dado pessoal pseudonimizado** (LGPD art. 12 e art. 13 §4º); (b) o **nome completo editável** muda o dado usado pela SDC; (c) base legal e finalidade da trilha; (d) a eliminação do titular se faz aposentando a versão da chave, sem tocar a trilha imutável; (e) retenção da `registro_acao` **PENDENTE** com o usuário (hoje só a sugestão de `docs/09` §578-580, pendente em §775): a tela não promete prazo.
- **UI/UX:** trocar "sem os valores" por "sem os valores em claro" e dizer a finalidade da trilha (auditoria e prestação de contas), sem prazo (M14); selo "informado pelo próprio staff em dd/mm" no time (M12); o 409 como em §3.
- **Dev:** E1 a E8: helper do C1 e extensão do teste de fronteira, ordem função → `travarStaff`, HMAC e `entidade_id`, PATCH com `antes` cru, regras de validação numa fonte única, mapa de erros 42883/42501/22023/40P01 para a tela, `coalesce` da SoD-3, chamada de `eventos.sincronizar_colaborador`.
- **Dados:** revisar o SQL (função, V1 a V9, `.down`), a migration das marcas, os ramos R2/R4 do 0016 sem inverter a ordem dos locks, e o dono dedicado (E10: nome do papel, grants e policies).
- **Responsável pelo GH:** revisão da regra 3 do ADR 0001 e **confirmação de que `core.pessoa.email` não é usado para login, recuperação de senha ou notificação** (se for: achado ALTO e e-mail de contato não editável).
- **DevOps:** V9 e a troca de papel do CDG-20 (runbook `eventos-troca-papel-banco.md`).

## PENDENTES

- Aplicação no iam-pessoas: V9, revisão do responsável pelo GH (regra 3) e OK explícito do usuário.
- **Pergunta única ao usuário** (levada pelo Gerente), com três itens: (a) a revisão do responsável pelo GH; (b) se `core.pessoa.email` é usado no GH para login, recuperação de senha ou notificação (se for, o achado sobe para ALTO e o e-mail de contato deixa de ser editável); (c) o prazo de retenção da `registro_acao`.
- Dono dedicado (E10): nome definitivo do papel (Dados) e revisão do SQL do dono, dos grants e das policies (Dados e Segurança).
- Baseline do GH-System incorporar a função (com o acoplamento declarado).
- Decisão do upload de foto (usuário).

## Histórico

- 2026-12-08: o `CREATE ROLE` com os atributos substituiu o `ALTER ROLE`, aplicável como não superusuário com `CREATEROLE`, por achado do Dados em 2026-12-08.
- 2026-12-08 (13:13, retrabalho ciclo 1 do PR #71, parecer da Segurança P1 a P7): invisíveis do nome ampliados (P1); `ALTER ROLE` só com `NOLOGIN NOINHERIT` e membership ADMIN automática do criador aceita como esperada (P2); V1c com admin/inherit/set e exigência de `inherit=false` e `set=false` (P3); ilustração do sync sem `usuario_id` (P4); frases de policies e rollback corrigidas (P5); large objects (`lo_create`) como risco BAIXO residual, decisão no backlog.
- 2026-12-08 13:48, fechamento do parecer v2 da Segurança
- 2026-12-08, segundo o gerente: emenda ao §1. O P8 (NBSP, U+2007, U+202F e outros controles de formato/bidi no nome) passa a constar como coberto no SQL de `core.editar_meu_contato`; a lacuna do app e do sync (P8-L2) continua PENDENTE. Registrados os falsos positivos aceitos (P8-D3: ZWNJ/ZWJ, o combining grapheme joiner U+034F, o VS16 U+FE0F e IVS recusados com 22023, aceitável para o público brasileiro) e a decisão de gravar o nome em NFC, na aplicação e no SQL, com NFKC só como chave de comparação. Seção **Ordem de travas**, igual à regra do ADR 0016: `pessoa_evento` é travado primeiro, antes de escrever os filhos de `core.pessoa`, na ordem fixa `core.usuario` → `core.pessoa` → `eventos.pessoa_evento` → UPDATE de `usuario_id`, quando houver. O modo é `FOR NO KEY UPDATE` quando nenhuma coluna-chave muda e `FOR UPDATE` quando uma chave muda ou em DELETE. Quem fecha o ciclo de deadlock é a ordem, não o modo. O job legado fica como está, sem mudança de código. `FOR UPDATE` condicional em `core.pessoa` rejeitado, porque reabriria o ciclo com o salvar do Meu cadastro.
