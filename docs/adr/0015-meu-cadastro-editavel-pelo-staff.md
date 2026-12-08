# ADR 0015 — Meu cadastro editável pelo staff (contato no GH e dados do Eventos)

- **Status:** Aceito em 2026-12-08 pelo Gerente de Projetos, com respostas às perguntas 1 a 5. Aplicar no GH segue **PENDENTE**: depende do OK explícito do usuário e da revisão do responsável pelo GH (regra 3 do ADR 0001). O SQL é proposta e precisa de revisão do Dados (dono do SQL) e da Segurança.
- **Arquivo sugerido:** `docs/adr/0015-meu-cadastro-editavel-pelo-staff.md`, com `docs/gh-proposta-editar-meu-cadastro.sql` e `docs/gh-proposta-editar-meu-cadastro.down.sql`.
- **Relaciona:** [ADR 0001](0001-banco-pessoas-gh-eventos.md) (exceção às regras 3, 4 e 6), [ADR 0014](0014-leitura-do-proprio-dado-pessoal.md) (mesmo padrão de identidade), [ADR 0007](0007-dados-minimos-da-sdc.md) (CPF fora daqui).

## Contexto

Decisões do usuário (responsável pelo produto) em 08/12/2026, todas repassadas pelo Gerente de Projetos:

- 11:52 (UTC-3): "tem que ser possivel editar essas info como telefone, camiseta e etc. cadastro é completo e o staff pode mexer". Reverte a opção A das 10:31 (campos só para leitura).
- 11:55 (UTC-3): "O staff edita e vale na hora; o time continua podendo corrigir e cada mudança fica registrada com quem alterou e quando".
- 12:04 (UTC-3): "eles podem editar as informaçoes sobre si, ue". Fecha P2 e P3: o staff edita só o **e-mail de contato** (`core.pessoa.email`), o login não muda; **vale a edição do staff e o IAM Control só preenche campo vazio**. Esclarecimento do Gerente de Projetos (resposta à pergunta 1, 08/12/2026): o IAM Control atualiza todo campo que o staff nunca editou, esteja ele vazio ou preenchido, e nunca toca no campo com `*_editado_em` preenchido.

Decisões do Gerente de Projetos registradas como dadas: escrita em `core.pessoa` por função `SECURITY DEFINER` amarrada à sessão (no espírito do 0014), avaliando a alternativa de `GRANT UPDATE` por coluna; telefone normalizado ao salvar; nome completo vazio recusado e nome social vazio vira `NULL`; trilha com ator, quando e campo, sem valor, em `eventos.registro_acao`; concorrência entre staff e time com 409; abrir não ganha ida ao banco e salvar não ganha ida sequencial.

Fatos do repositório (`main` 22cbe1b):

- Grupo A — `possui_camiseta`, `fez_confronto`, `tem_cnpj` em `eventos.pessoa_evento`. `app_eventos` já tem `UPDATE` na tabela (`src/core/db/migrations/0005_papeis-do-app.sql:53-59`, policy `USING (true)` em `:112`). Hoje o Meu cadastro regrava os três com o instantâneo lido (`src/modules/pessoas/service/meu-cadastro.ts:41-50`): um save do staff apaga a correção concorrente do time.
- Grupo B — `nome_completo` (NOT NULL), `nome_social`, `email`, `telefone` em `core.pessoa` (GH). Os papéis do Eventos só têm `SELECT` por coluna e a única policy é `eventos_select FOR SELECT` (`docs/gh-proposta-papeis-do-eventos.sql:18-19` e `:52-64`). `atualizado_em` não está no grant.
- Sync do IAM Control, a cada 30 min, com o papel do dono (`src/modules/pessoas/repository/colaboradores-repository.ts`): `nome_completo = plano.nome`, `email = plano.email`, `telefone = coalesce(plano.telefone, telefone)` e `atualizado_em = agora` em toda pessoa existente, sempre; e `pessoa_evento.atualizado_em = agora` no `on conflict`, também sempre. `nome_social` não é escrito.
- Papel e credencial do sync: o job de colaboradores passa do pool `db` (`DATABASE_URL`, `postgres`) para `worker.db` (`app_eventos_worker`); ver [ADR 0016](0016-papel-do-job-colaboradores.md), que define os grants.
- Escrita do caso de uso: `transacao(ator, …)` em `src/fluxos/_base/banco.ts:179-197` (pool de escrita, `set local statement_timeout` como 1º comando, exige ao menos um `registrarAcao`).
- Trilha: `eventos.registro_acao`, só inclusão (`0004_abas-do-time.sql:108-126` e gatilho `registro_acao_somente_inclusao`), dado pessoal só como nome de campo (`src/core/db/registro-acao.ts`).
- Telefone: não há E.164 no repo; o leitor `telefoneParaWhatsApp` (`src/modules/pessoas/domain/whatsapp.ts`) aceita máscara, `+55`, zero no DDD e devolve dígitos com país.

## Decisão

### 1. Escrita do grupo B: função `core.editar_meu_contato(...)`

- `SECURITY DEFINER`, `VOLATILE`, `search_path = pg_catalog, pg_temp`, dono herdado de `core.pessoa` (dívida C6 do 0014, repetida).
- Identidade só por `app.usuario_id` (setting de transação); exige pessoa e usuário ativos, sem `deleted_at`, e com `eventos.pessoa_evento`. Setting ausente ou inválido devolve `SEM_PESSOA`.
- Recebe `p_alterar text[]` (só os campos mudados), os valores novos e os `p_antes_*` mostrados na tela. Trava a linha (`FOR UPDATE OF p`), compara valor a valor e devolve `CONFLITO` sem gravar se algum `antes` divergir; senão grava só os campos que de fato mudaram e devolve `OK` com a lista.
- Normaliza de novo por defesa e recusa nome completo vazio; mensagens de erro nunca trazem o valor.
- `EXECUTE` só para `app_eventos` (papel de escrita); `REVOKE` de `PUBLIC`, `anon`, `authenticated`, `service_role`, `app_eventos_leitura`, `app_eventos_worker`, `app_eventos_copia`. Nenhum `GRANT UPDATE` de coluna e nenhuma policy nova.
- Não toca `core.usuario` (login). Uma função para os quatro campos de contato: a regra "uma função por dado" do 0014 é para leitura de dado sensível (nascimento, foto, CPF); estes quatro já são legíveis pelo Eventos e mudam juntos no mesmo formulário.

### 2. Marca de edição pelo staff (P3) e mudança no sync

Recomendado: quatro colunas novas, aditivas, em **`eventos.pessoa_evento`** (migration do Eventos, próximo número livre da fila serial, do Dados): `nome_completo_editado_em`, `nome_social_editado_em`, `email_editado_em`, `telefone_editado_em` (`timestamptz NULL`). O `UPDATE` de `pessoa_evento` que o salvar já faz grava a marca dos campos que a função devolveu em `campos`, sem comando a mais. Quem e quando com autoria ficam no `registro_acao`; a coluna só diz "o staff já mexeu".

Por que aí: a marca só interessa ao Eventos (o sync é código do Eventos), então pela regra 4 do 0001 ela mora em `eventos`, sem migration no GH. Toda pessoa que usa o Meu cadastro tem `pessoa_evento`.

Sync (`salvarPessoa`), regra do Gerente de Projetos (resposta à pergunta 1, que esclarece a decisão de 12:04): o IAM Control **atualiza todo campo que o staff nunca editou, vazio ou preenchido, e nunca toca no campo editado** (inclusive o que o staff esvaziou de propósito). Valor nulo vindo do IAM Control não apaga o que já está gravado.

```sql
update core.pessoa p set
  nome_completo = case when pe.nome_completo_editado_em is null
                       then coalesce(${plano.nome}, p.nome_completo) else p.nome_completo end,
  email         = case when pe.email_editado_em is null
                       then coalesce(${plano.email}, p.email) else p.email end,
  telefone      = case when pe.telefone_editado_em is null
                       then coalesce(${plano.telefone}, p.telefone) else p.telefone end,
  usuario_id = ${usuarioId}, ativo = ${plano.ativo}, atualizado_em = ${agora}
  from (select ${pessoaId}::uuid as pessoa_id) alvo
  left join eventos.pessoa_evento pe on pe.pessoa_id = alvo.pessoa_id
 where p.id = alvo.pessoa_id
```

(O Dev ajusta à forma do Drizzle; a sincronização de `core.usuario` — e-mail de login e telefone — não muda.) Na corrida com o staff, o sync já trava a pessoa com `FOR UPDATE`; depois da espera, o `UPDATE` reavalia a linha e vê a marca `*_editado_em` gravada pelo staff.

### 3. Grupo A e concorrência (PATCH + compare-and-set)

Decisão do Gerente de Projetos (resposta à pergunta 2, 08/12/2026): **o time não corrige o grupo B nesta ADR**. "O time continua podendo corrigir", dito pelo usuário às 11:55 e repassado pelo Gerente, vale só para camiseta, Confronto e CNPJ (grupo A). O compare-and-set abaixo cobre a corrida entre o staff e o time no grupo A.

- O formulário manda só os campos alterados, com o valor `antes` de cada um. O servidor valida com Zod (`salvarPerfilDoStaffSchema` para os booleanos) e grava `UPDATE eventos.pessoa_evento SET <só os alterados>, <marcas> WHERE pessoa_id = $1 AND <col> IS NOT DISTINCT FROM <antes>`; 0 linhas = 409. Fecha o bug da regravação dos booleanos.
- A ficha do time (`salvarPerfil`, permissão `pessoas.editar`) passa a usar o mesmo PATCH com `antes`, para o staff não apagar o time nem o time apagar o staff.
- Por que não `atualizado_em`: o sync reescreve `core.pessoa.atualizado_em` e `pessoa_evento.atualizado_em` de todo mundo a cada 30 min, o que daria 409 falso a cada rodada; e `core.pessoa.atualizado_em` nem está no grant de leitura. O compare-and-set por valor é o "mecanismo equivalente" e não pede leitura extra ao abrir (os valores já estão na ficha).
- `CONFLITO` em qualquer grupo desfaz a transação inteira (A e B juntos). A resposta do servidor (`CONFLITO`) não traz valores, e a trilha (`registro_acao`) e os logs também ficam sem valores (M2, M4). Na tela, o próprio titular vê o valor atual do cadastro, obtido pela releitura da própria ficha que já existe (UI/UX §8), e o rascunho dele é mantido. Isso é o que o titular já podia ler; não sai para trilha nem log.

### 4. Normalização

- Nome completo: `trim` e espaços colapsados (como `src/modules/pessoas/domain/colaborador.ts:62`); vazio recusado (422). Nome social: igual; vazio vira `NULL`.
- E-mail de contato: `trim`, minúsculas, `z.email`, até 254 (como `src/modules/logistica/domain/schemas.ts:502-508`); vazio vira `NULL`.
- Telefone (regra do Gerente de Projetos, 08/12/2026): gravado em **E.164**.
- **Brasileiro:** normalizado para E.164. Sem DDI recebe `+55` (normalização derivada do leitor `telefoneParaWhatsApp`). Ganha o link do `wa.me`.
- **Exterior:** aceito se vier com `+` e de 8 a 15 dígitos (`^\+[1-9][0-9]{7,14}$`, a mesma checagem da função). É gravado como foi digitado e fica **sem** link do `wa.me`.
- **Suposição (conservadora, a confirmar):** "como foi digitado" quer dizer `+` e os dígitos, sem reformatação; só se tiram espaços, hífens e parênteses, para o valor passar na checagem da função.
- Fora desses casos (sem `+` e não reconhecido como BR, ou `+` com menos de 8 ou mais de 15 dígitos), recusado (422). Vazio vira `NULL`. A tela mostra o BR com máscara.

### 5. Idas ao banco

- Abrir: igual a hoje (3 levas, 6 SQL). Os sete campos já vêm na ficha.
- Salvar (caminho do Dev: 14 comandos em série na transação): o `set_config('app.usuario_id', $1, true)` entra no 1º comando, junto do limite (`select set_config('statement_timeout','15s',true), set_config('app.usuario_id',$1,true)`): +0. `travarStaff` junta os dois `SELECT` num só (`pessoa_evento FOR UPDATE` com join em `core.pessoa`): −1. Chamada da função: +1. As marcas e os booleanos vão no `UPDATE` de `pessoa_evento` que já existe: +0. **Total: 14, igual a hoje.**
- Numa conexão de transação não há paralelismo real; juntar é o caminho. Opcional, se a medição pedir: chamar a função num CTE com o `UPDATE` de `pessoa_evento` (`WHERE EXISTS (SELECT 1 FROM c WHERE resultado = 'OK')`) e juntar `perfilAtual` ao `travarStaff` (−2).

### 6. SoD-3 (`src/modules/custos/domain/segregacao.ts:16-38`)

A SoD-3 compara `core.pessoa.email` da pessoa da solicitação com o e-mail do auditor, que vem de `core.usuario` (login). Com a ficha editável, os dois podem divergir:

- Quem edita pelo Meu cadastro sempre tem `usuario_id` (exigido por `staffDaIdentidade`), então o próprio custo continua pego pela comparação de `usuario_id` (`segregacao.ts:34`). O risco que sobra é **falso positivo**: o staff põe na ficha o e-mail de login de um auditor e bloqueia esse auditor; e **falso negativo** quando o auditor não tem `pessoaId` e a pessoa trocou o e-mail.
- Decisão: a leitura da SoD-3 (`src/modules/custos/repository/solicitacoes-repository.ts:588-590`) passa a usar `coalesce(login da pessoa via core.usuario, core.pessoa.email)` como `emailDaPessoa`. O e-mail de contato só vale quando a pessoa não tem usuário. O domínio (`segregacao.ts`) não muda; o contrato do campo `emailDaPessoa` passa a dizer "e-mail de login da pessoa, ou o de contato sem login".

### Condições obrigatórias (consumo)

- **M1.** `set_config('app.usuario_id', …, true)` só no módulo único do C1 do 0014 (o mesmo para leitura e escrita), `is_local` true literal (S1), valor de `staffDaIdentidade` tipado `UsuarioIdDaSessao`, nunca de rota, query, body, header ou cookie (S3). O teste de fronteira do 0014 cobre também este uso.
- **M2.** A função só é chamada dentro de `transacao()` (que exige `registrarAcao`), com `CADASTRO_REVISADO`, `pelaPropriaPessoa: true` e `campos` com os nomes (`nomeCompleto`, `nomeSocial`, `email`, `telefone`, `possuiCamiseta`, `fezConfronto`, `temCnpj`). Nunca valores. Correção do time: `PERFIL_ALTERADO`, igual.
- **M3.** PATCH com `antes`; o servidor recalcula o que mudou; `CONFLITO`/0 linhas = 409 com rollback total.
- **M4.** Logs: os quatro campos já estão no redator (`src/core/logging/redact.ts`); nenhum log imprime o setting, os `antes` nem a resposta da função. CPF não entra no fluxo.
- **M5.** Fail-closed e expand/contract: o Eventos pode subir antes do GH com a edição do grupo B atrás de flag desligada; se a função não existir ou devolver `SEM_PESSOA`, o salvar responde "indisponível" e não grava nada.
- **M6.** Ordem: a mudança do sync e a migration das marcas entram **antes** de ligar a edição do grupo B; senão a edição dura no máximo 30 min.
- **M7.** Testes só no `eventos_local` (127.0.0.1:55432): setting ausente/vazio/malformado → `SEM_PESSOA`; outra pessoa nunca é alterada; inativo ou sem `pessoa_evento` → `SEM_PESSOA`; `PUBLIC` e papéis ≠ `app_eventos` → permission denied; `search_path` sequestrado em `pg_temp`/`public` não muda o alvo; `CONFLITO` não grava; nome completo vazio recusado; social/e-mail/telefone vazios → `NULL`; telefone brasileiro sem DDI gravado com `+55` e com link do `wa.me`; telefone do exterior com `+` e 8 a 15 dígitos aceito e gravado como digitado (só sem espaços, hífens e parênteses), sem link do `wa.me`; telefone do exterior sem `+`, com menos de 8 ou mais de 15 dígitos recusado; 409 sem valores na resposta, na trilha e nos logs, com o valor atual exibido só ao titular; booleanos não alterados ficam intactos com o time salvando no meio; sync atualiza o campo que o staff nunca editou, vazio ou preenchido, não toca no campo com `*_editado_em` preenchido (inclusive o esvaziado pelo staff) e não apaga com valor nulo do IAM Control; depois do `COMMIT`, a mesma conexão sem setting → `SEM_PESSOA` (S2); SoD-3 com e-mail de contato divergente.
- **M8.** Medir no local com latência simulada (~115 ms): a transação de salvar não pode passar de 14 comandos.
- **M9.** Aplicação no GH pelo `apply_migration` do conector, VERIFICAR logo depois (V1 a V8) e registro fora do journal do GH (quem, quando, sha256), como S6 e S7 do 0014.

### Exceção às regras 3, 4 e 6 do ADR 0001

A regra 4 manda o que só o Eventos precisa para o schema `eventos`; a 6 dá a cada app escrita só nos schemas dele; a 3 manda mudança em `core` por PR no GH-System. Nome, e-mail de contato e telefone não são "só do Eventos": são o cadastro único da pessoa (regra 1). Copiá-los para `eventos` criaria o cadastro paralelo que a regra 1 proíbe. Pela regra 3, a mudança em `core` exige revisão do responsável pelo GH. Essa revisão é **PENDENTE** e é condição para aplicar no iam-pessoas, junto com o OK explícito do usuário. A exceção é estreita: uma função, só a própria linha, só quatro colunas, sem grant de tabela. A marca de edição, que é só do Eventos, fica em `eventos`, conforme a regra 4. Como no 0014, a função é aplicada fora do journal do GH: entra no drift e na baseline pendente do GH-System.

## Alternativas

| Opção | Por que não |
|---|---|
| `GRANT UPDATE (nome_completo, nome_social, email, telefone, atualizado_em)` a `app_eventos` + policy `FOR UPDATE USING/WITH CHECK (usuario_id = current_setting('app.usuario_id', true)::uuid)` | Sem definer e sem dívida C6, e a RLS vale (o papel não é dono, então `FORCE` não importa). Mas a superfície é qualquer `UPDATE` do app nessas colunas, a validação, o compare-and-set e a regra "só a própria linha" ficam espalhados no código e numa policy que depende de setting, o cast falha com setting inválido (erro em vez de 0 linhas), e a policy de `UPDATE` precisa conviver com a `eventos_select` larga. A função é um ponto único, testável, e mantém o padrão do 0014. |
| Marca de edição em `core.pessoa` (`*_editado_em` ou `jsonb`) | Pede migration no GH (regra 3) para algo que só o Eventos usa. |
| Tabela de proveniência `eventos.pessoa_campo_editado` | Uma linha por campo e um join a mais no sync; as colunas resolvem com menos. |
| Versão por `atualizado_em` | 409 falso a cada rodada do sync (ver Decisão 3). |
| Trilha com antes e depois em `registro_acao` | Grava dado pessoal numa tabela imutável (docs/09 §9.1). |
| P2 com e-mail de login e P3 com o IAM vencendo sempre | Descartadas pelo usuário em 08/12/2026, 12:04 (UTC-3). |

## Upload de foto (só opções, sem decisão)

A pergunta foi ao usuário. Resposta do Gerente de Projetos (pergunta 5, 08/12/2026): continua só como opções, sem decisão. Em qualquer opção vale a S4 do 0014: `<img src>` só depois da allowlist de `https` e do host, `img-src` no CSP restrito a `'self'` e ao host do Storage, e exibição só ao titular por ora. Upload sempre pelo servidor (o navegador não fala com tabelas, regra 6 do 0001), com tipo verificado pelo conteúdo, tamanho máximo, remoção de EXIF e nome aleatório.

| Opção | A favor | Contra |
|---|---|---|
| Bucket público do Supabase Storage | Simples; URL estável cabe em `core.pessoa.foto`; cache de CDN | Quem tiver a URL vê a foto (dado pessoal), sem expiração nem trilha de acesso; difícil apagar de caches |
| Bucket privado com URL assinada gerada no servidor | A foto só sai para quem o servidor autorizou, com expiração curta; combina com "só o titular" | `core.pessoa.foto` passa a guardar o caminho, não a URL (muda o contrato do 0014); uma chamada ao Storage por exibição (pode ir em paralelo à ficha); cache menor |

## Consequências

- (+) O staff mantém o próprio cadastro; a correção do time continua no grupo A (camiseta, Confronto e CNPJ) e nenhum dos dois apaga o outro em silêncio.
- (+) Abrir e salvar não ganham ida sequencial.
- (−) Mais uma função no GH fora do journal (drift) e a dívida C6 repetida.
- (+) O IAM Control continua atualizando os campos de contato que o staff nunca editou.
- (−) A trilha prova quem e quando, não o valor anterior (minimização). O não repúdio do conteúdo fica fraco; quem precisar do antes e depois usa `auditoria.audit_log` do GH, fora do Eventos.
- Rollback: `.down.sql` (`DROP FUNCTION`, sem perda de dado), depois de desligar a flag. As colunas de marca ficam (contract só em outro ADR).
- PENDENTE: aplicação no iam-pessoas (OK explícito do usuário e revisão do responsável pelo GH, regra 3 do ADR 0001); baseline do GH-System incorporar a função; decisão do upload de foto.
