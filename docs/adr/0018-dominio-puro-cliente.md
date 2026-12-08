# ADR 0018 — Componente de cliente usa domínio puro por um ponto de entrada `cliente` do módulo

- **Status:** Aceito em 2026-12-08 pelo Gerente de Projetos, opção (b).
- **Data:** 2026-12-08
- **Numeração:** 0018. Na `main`, `docs/adr/` vai até `0017-remover-database-url-producao.md` (o #76 foi mesclado em 08/12/2026 às 14:09, horário de Brasília). Os PRs abertos #70, #72, #73 e #74 não trazem ADR nova.

## Contexto

- **Regra de fronteira.** `eslint.config.js:11-13` define `PROIBIDO_ATRAVESSAR_FRONTEIRA` com `group: ["@/modules/*/*"]` e a mensagem "Importe módulos apenas pela interface pública: '@/modules/<nome>'.". Ela vale para `src/**` (`eslint.config.js:49-53`), então um componente em `src/app` não pode importar `@/modules/pessoas/domain/patch-booleano`. O comentário do topo diz o mesmo: "fora do módulo -> alias pela interface pública" (`eslint.config.js:6`).
- **A interface pública puxa infraestrutura.** O barrel `src/modules/pessoas/index.ts` reexporta repositórios (`index.ts:65,71,72,87` na `main`; `index.ts:88,94,95,110` no #73). `repository/perfil-repository.ts:1-6` importa `drizzle-orm` e `@/core/db/*`. Por isso o componente de cliente não pode usar o barrel. Que isso quebra o build no cliente é o que diz o briefing; eu não rodei o build.
- **O domínio é puro por lint.** `eslint.config.js:82-95` restringe os imports de `src/modules/*/domain/**` (sem `@/core`, drizzle, `pg` ou `next`). A ADR 0004 registra: "Não existe `test/architecture-boundaries.spec.ts`; o limite do domínio é esse lint." (`docs/adr/0004-vagas-por-escalados.md:13`).
- **Limites do lint do domínio (lidos):**
  - A lista dele não cita `react`, ao contrário da lista de fluxos (`eslint.config.js:32`).
  - A lista só cobre o alias `@/...`. Um import relativo como `../repository/x` não casa com nenhum padrão.
  - "Sem imports" é mais estrito que "puro": `domain/schemas.ts:1-4` do #73 importa `zod` e arquivos irmãos do domínio.
- **Testes.** `eslint.config.js:148-150` desliga `no-restricted-imports` em `**/*.test.ts` e `src/test/**/*.ts`.
- **Situação no #73** (head `7d6ca57`, aberto):
  - `src/modules/pessoas/domain/patch-booleano.ts` foi criado e não tem nenhum `import`. Ele é reexportado pelo barrel (`src/modules/pessoas/index.ts:68-86`).
  - A cópia no cliente é `src/app/(time)/_componentes/ui/grupo-sim-nao.ts` (`:1-2`: "Funções puras da tela…"). Ela repete `textoNoCadastroAgora` (`:9-14`), `descritoDoGrupo` (`:14-18`) e a troca do `antes` (`atualizarAntesNoFormulario`, `:26-37`, que mexe em `HTMLFormElement`).
  - Os dois formulários `"use client"` importam a cópia: `src/app/(time)/pessoas/[pessoaId]/_componentes/formularios.tsx` e `src/app/meu-cadastro/_componentes/formulario.tsx`.
  - O teste de paridade é `src/test/paridade-grupo-sim-nao.test.ts` (commit `38ce878`, "O teste de paridade exige que a cópia da tela e o domínio troquem o antes igual."). Ele compara a cópia com o domínio (`:3-10`, `:83-94`). O comentário dele (`:12-13`) diz que o lint de teste permite importar os dois.
  - Na `main`, `patch-booleano.ts` não existe.

## Decisão

**Aceita: opção (b).**

**Regra numa linha:** componente de cliente importa domínio puro só por `@/modules/<modulo>/cliente`; `cliente.ts` só reexporta, com nomes explícitos, de `./domain/<arquivo>` sem imports.

**Como fica garantida:**

1. **Quem pode importar o quê (fora do módulo).**
   - `PROIBIDO_ATRAVESSAR_FRONTEIRA` passa a isentar `@/modules/*/cliente`. A forma depende do suporte do ESLint 10: a negação gitignore `!@/modules/*/cliente` dentro de `group`, ou um `regex` com lookahead negativo.
   - Qual das duas funciona é **PENDENTE** de um spike do Dev. As duas precisam manter proibidos `@/modules/*/domain/*`, `.../service/*` e `.../repository/*`.
   - Critério de aceite: um arquivo de prova é reprovado pelo lint quando importa `domain/`, `service/` ou `repository/`, e aprovado quando importa `cliente`.
2. **O que o `cliente.ts` pode importar.**
   - Um bloco novo para `src/modules/*/cliente.ts`.
   - Como o ESLint substitui a regra inteira quando um bloco posterior define a mesma regra, e não soma padrões, o bloco repete as restrições atuais do módulo (`MODULO_NAO_IMPORTA_MODULO`, `ACESSO_AO_BANCO`).
   - Ele acrescenta a proibição de `./service/**`, `./repository/**`, `./index`, `@/core/**`, `drizzle-orm`, `pg`, `next`, `next/**`, `react` e `react/**`.
   - Critério de aceite: `cliente.ts` importando `./repository/...`, `./service/...` ou `./index` é reprovado pelo lint.
3. **Pureza do arquivo de domínio reexportado.**
   - Vem do lint de domínio que já existe (`eslint.config.js:82-95`), com os limites listados no Contexto.
   - O "sem imports" de `patch-booleano.ts` foi conferido por leitura. Hoje nenhum lint o garante.
   - Se o Gerente quiser essa checagem automática, ela pode entrar no mesmo bloco como uma restrição de sintaxe (`ImportDeclaration`) só para `src/modules/*/domain/<arquivo>` listados em `cliente.ts`. É uma regra a mais, então só entra se for pedida (YAGNI).

O `cliente.ts` é só um reexport: não tem lógica e não cria camada nova no front. As dependências continuam apontando para o domínio.

```mermaid
flowchart LR
  C["Componente de cliente<br/>(formularios.tsx, formulario.tsx)"] -->|"@/modules/pessoas/cliente<br/>(liberado no lint)"| K["src/modules/pessoas/cliente.ts<br/>(só reexporta domínio sem imports)"]
  K -->|"./domain/patch-booleano"| D["domain/patch-booleano.ts"]
  S["Servidor (fluxos, jobs, actions)"] -->|"@/modules/pessoas"| B["index.ts (barrel)"]
  B --> D
  B --> R["repository/ (drizzle, core/db)"]
  C -.->|proibido| B
  C -.->|proibido| D
```

## Alternativas

| Opção | Prós | Contras |
|---|---|---|
| (a) Exceção de lint só para arquivos puros `modules/*/domain/*` sem imports | Não cria arquivo novo. | O cliente passa a depender do caminho interno de cada arquivo de domínio. "Sem imports" não é verificado por nenhum lint hoje, e o lint do domínio tem os limites acima. Cada novo arquivo liberado exige revisar se ele continua sem imports. |
| (b) Ponto de entrada de cliente por módulo, `@/modules/<modulo>/cliente` | Uma porta só para o cliente, com lista explícita do que sai. O lint controla o que o próprio `cliente.ts` importa. O caminho interno do domínio pode mudar sem mexer no cliente. | Cria um arquivo por módulo que precisar. Exige acertar a isenção no padrão do lint (spike). |
| (c) Manter a cópia e o teste de paridade do #73 | Não mexe no eslint. Já está no #73. | Duas implementações da mesma regra. O teste de paridade só acusa a divergência depois que ela existe. Contraria a fonte única no domínio. |

Não achei uma terceira opção melhor. Separar o barrel em parte pura e parte de infraestrutura foi descartado sem entrar na comparação, porque obrigaria a trocar os imports de servidor que já usam `@/modules/pessoas` e mexeria na interface pública atual.

## Consequências

- (+) Uma implementação só da regra do grupo sim/não, no domínio. A cópia e o teste de paridade deixam de ser necessários.
- (+) A fronteira continua fechada para `domain/`, `service/` e `repository/`. Só o nome `cliente` é liberado.
- (−) Um arquivo novo por módulo com necessidade real. Só `pessoas` precisa hoje.
- (−) A garantia vale pelo lint no CI (`npm run lint`, `.github/workflows/ci.yml:42`). Não há teste de fronteiras (`docs/adr/0004-vagas-por-escalados.md:13`).
- (−) Os testes continuam sem a restrição de imports (`eslint.config.js:148-150`). Isso não muda com esta ADR.
- Risco: se `cliente.ts` reexportar um arquivo de domínio que depois ganhe um import, a pureza depende do lint do domínio e da revisão. Ver garantia 3.
- **Condição do aceite (segundo o gerente, 2026-12-08 14:27):** o Dev faz o spike do ESLint 10 (negação `!@/modules/*/cliente` ou regex) **antes** do PR de implementação.
- **Limitação conhecida:** a isenção e a proibição do lint só pegam o alias `@/`; um import relativo escapa (ver Contexto, limites do lint do domínio).
- A checagem automática de "sem imports" (garantia 3) fica **fora** (YAGNI), segundo o gerente.

## Plano por especialista

1. **Gerente:** aceitou a (b) em 2026-12-08. A checagem automática de "sem imports" (garantia 3) fica fora (YAGNI).
2. **Dev (depois do aceite, em PR próprio, não no #73):**
   1. Spike (condição do aceite, antes do PR de implementação) da isenção de `@/modules/*/cliente` em `PROIBIDO_ATRAVESSAR_FRONTEIRA` (`eslint.config.js:11-13`), com os arquivos de prova do critério de aceite da garantia 1.
   2. Bloco novo `src/modules/*/cliente.ts` (garantia 2), com o critério de aceite dela.
   3. Criar `src/modules/pessoas/cliente.ts` reexportando, com nomes explícitos, só o que o cliente usa de `./domain/patch-booleano` (`textoNoCadastroAgora`, `descritoDoGrupo`, `atualizarAntesDoConflito`; a lista final sai do uso real nos formulários).
   4. Trocar nos dois formulários `"use client"` o import da cópia por `@/modules/pessoas/cliente`. O adaptador `atualizarAntesNoFormulario` (`HTMLFormElement`) passa a chamar `atualizarAntesDoConflito`, que recebe `ler`/`gravar` como parâmetros (`patch-booleano.ts:70-73`). Se o adaptador continuar existindo, fica só como casca de DOM.
   5. Remover a cópia da regra de `grupo-sim-nao.ts` e apagar `src/test/paridade-grupo-sim-nao.test.ts`.
   6. CI verde: lint, typecheck, testes e build.
3. **#73:** não muda. A cópia e o teste de paridade seguem nele como estão. A remoção fica para o PR posterior do passo 2 (depois do merge do #73).

## Histórico

- 2026-12-08: proposto pela arquitetura (Planta Baixa). Leitura pela ferramenta MCP do GitHub:
  - `main`: `eslint.config.js`, `docs/adr/` (até 0017), `docs/adr/0004`, `docs/adr/README.md`, `src/modules/pessoas/index.ts`, `repository/perfil-repository.ts`;
  - #73, head `7d6ca57`: `patch-booleano.ts`, `grupo-sim-nao.ts`, `src/test/paridade-grupo-sim-nao.test.ts`, barrel.
  - PENDENTE: aceite do Gerente; forma da isenção no ESLint 10 (spike); checagem automática de "sem imports".
- 2026-12-08 14:27, segundo o gerente: aceito com a opção (b), com a condição do spike do ESLint 10 antes do PR de implementação; a checagem automática de "sem imports" fica fora (YAGNI). Registradas em Consequências a condição e a limitação do import relativo.
