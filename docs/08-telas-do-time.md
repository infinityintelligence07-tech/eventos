# Sistema Eventos — Telas do time de eventos (v0.1)

Especificação das 8 abas que faltam no app do time de eventos, no mesmo visual da tela de **Calendário**
(`src/app/(time)/calendario/`). Serve para as frentes de dev implementarem sem precisar redesenhar.

- **Usuária principal:** Patricia, líder do time de eventos. O time usa computador (notebook de 1280 px no mínimo).
- **Fonte das regras de negócio:** `docs/04-planejamento-front.md` (decisões e respostas do Vitor) e `docs/03-regras-de-custo.md`.
- **Fora desta versão:** login (o cabeçalho continua com "Versão local, sem login"), portal do staff, da SDC e do financeiro,
  e envio pelo WhatsApp (o espaço fica previsto, sem botão ativo).
- Nomes entre colchetes (`[Staff 03]`, `[REF-0001]`) são exemplos.

**Sumário**

1. Princípios e convenções
2. Navegação e rotas
3. Guia de componentes reutilizáveis
4. Painel de controle (a antiga "Início", depois "Dashboard"); 4.1 Dashboard · Geral; 4.2 Dashboard · Staff
5. Evento (detalhe) — porta de entrada para montar a escala
6. Escalas (lista, montar escala, aprovação)
7. Comunicação
8. Disponibilidade
9. Pessoas
10. Voos e Hospedagem (dois itens no menu: Voos e Hospedagem)
11. Custos
12. Configurações
13. Tabela de situações (rótulo, tom e ícone)
14. Dados que faltam no banco para estas telas
15. Ordem sugerida de construção

---

## 1. Princípios e convenções

1. **Primeiro o que pede ação.** Toda tela abre pelo que está pendente; o resto vem depois.
2. **Uma ação principal por tela ou bloco.** Um único botão primário (azul) por área visível.
3. **Situação sempre com texto + ícone.** A cor reforça, nunca é o único sinal.
4. **Ação feita em nome de outra pessoa fica explícita.** Staff, SDC e financeiro ainda não têm portal. Quando o time
   registra algo que seria feito por eles (resposta à escala, disponibilidade, solicitação de custo, voo emitido),
   a ação se chama **"Registrar …"** e o registro ganha o selo **"Registrado pelo time"** (ver 3.11).
5. **Nada se perde em silêncio.** Toda ação tem retorno: toast de confirmação, indicador "Salvo" ou mensagem de erro com o que fazer.
6. **Sugestão é sugestão.** Vagas e pessoas sugeridas pelo sistema aparecem como "sugerido" e quem monta confirma.
7. **Mesma linguagem do time.** Termos fixos (use sempre os mesmos):

| Use | Não use |
|---|---|
| Evento, Masterclass | Turma (só ao falar do IAM Control) |
| Escala, vaga, função | Alocação, slot, cargo |
| Pessoa / staff | Usuário, colaborador |
| Copy | Template, payload |
| Confirmou / Não pode / Aguardando resposta | Aceita / Recusada / Pendente |
| Aprovar / Não aprovar (escala; no código, "devolver") | Rejeitar, Devolver, Reprovar (na escala) |
| Aprovar / Reprovar (nos custos) | Deferir / Indeferir |
| Registrado pelo time | Inserido manualmente, override |

**Formatos (pt-BR, fuso `America/Sao_Paulo`):**

| Dado | Formato | Exemplo |
|---|---|---|
| Data curta (no ano corrente) | `dd/mm` | 12/11 |
| Data completa | `dd/mm/aaaa` | 12/11/2026 |
| Data e hora | `dd/mm às hh:mm` | 12/11 às 14:30 |
| Período | `dd/mm a dd/mm` | 12/11 a 14/11 |
| Horário | `hh:mm–hh:mm` | 08:00–18:00 |
| Dinheiro | `Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" })` (banco em centavos) | R$ 1.234,56 |
| Distância | 1 casa decimal + "km" | 123,4 km |
| Consumo | 1 casa decimal + "km/l" | 10,5 km/l |
| Custo por km | 2 casas | R$ 0,74/km |
| Quantidade de | "N de M" | 18 de 22 vagas |

Números em tabela e cartões usam `tabular-nums` (já aplicado em `th`, `td`, `strong`, `time` dentro de `[data-ds]`)
e ficam alinhados à direita quando são valores para comparar (dinheiro, km, quantidades).

**Negrito = caixa alta.** Em toda tela, o texto em destaque aparece em MAIÚSCULAS. A regra é uma só, em
`src/app/globals.css` (bloco "Negrito = caixa alta"), e é só visual (`text-transform`): a tela não escreve em
maiúsculas nem precisa de classe, e o que vai para a área de transferência não muda.

| Vira caixa alta | Fica como está |
|---|---|
| Peso 600 ou mais: `font-semibold`, `font-bold`, `<strong>`, `<b>` (títulos, números dos cartões, nome no cartão do Calendário) | Botões e links com cara de botão (o primário é `font-semibold`), atalho de filtro ativo |
| Nome da linha nas tabelas (`<th scope="row">`): pessoa, evento, função, local | Dentro dele, o que for `font-normal` (segunda linha) e as etiquetas coloridas |
| `font-medium` de corpo de texto (14 px ou mais, na cor do texto): nomes de pessoa e de evento fora de tabela | `font-medium` com cor própria (links de ação, chips, avisos, erros) ou de 13 px para baixo (rótulos de campo, cabeçalhos de coluna); `label`, `legend`, `summary` |
| Títulos das telas do staff (login, Meu cadastro, enquete) | Campos (`input`, `select`, `textarea`), `code`, `pre`, links `mailto:` e `http` |
| No celular, a primeira célula de cada cartão de tabela (lá ela é negrito) | **Copy pronta** (convite, copy de comunicação, prévia do modelo): sempre com a classe `sem-caixa-alta` |

Para tirar um trecho da regra, com tudo o que há dentro: classe `sem-caixa-alta`. Toda copy pronta leva essa classe,
porque texto selecionado e copiado à mão sai como está na tela. Para um caso isolado valem os utilitários do Tailwind
(`uppercase`, `normal-case`), que vencem a regra.

---

## 2. Navegação e rotas

O menu lateral (`painel.tsx`) vem em blocos (30/11/2026; ordem da Operação ajustada em 04/12/2026): **Painel de controle** e **Dashboard** no topo, sem título de bloco; **Operação** (Calendário,
Disponibilidade, Escalas); **Comunicação e logística** (Central de conversas, Comunicação, Voos, Hospedagem); **Gestão** (Pessoas, Custos,
Configurações e, só para quem está na lista, Visão da agência). A ordem é a de `ROTAS_DO_MENU` em `menu.ts`. A Central de conversas leva a etiqueta "em breve" embaixo do nome (campo `emBreve` de `menu.ts`). Ao lado de Disponibilidade, Escalas, Comunicação, Voos e Custos aparece o número de pendências da área
(as mesmas da fila do Painel de controle). O número é refeito na carga da página e depois de uma ação que grava; navegando entre
telas ele pode ficar para trás. No rodapé do menu ficam o selo do ambiente, o usuário (iniciais, nome e perfil, na largura toda) e, na linha de
baixo, os botões "Tema escuro" e "Sair", com o nome escrito: no computador
não há barra no topo (no celular e no tablet fica só a barra com o botão do menu). O logo leva para `/inicio`.
Com a janela baixa (840 px de altura ou menos, no computador) o menu aperta os espaços e a altura dos itens (34 px no
lugar de 40; 32 px com 720 px de altura ou menos, desde que o menu ganhou a Dashboard) para caber inteiro num notebook de 768 px; a regra é a variante `tela-baixa` de `globals.css`. Se ainda
assim não couber, a lista de itens rola com uma barra fina.

| Menu | Rota | Telas internas |
|---|---|---|
| Painel de controle (a antiga "Início", depois "Dashboard"; a rota não mudou) | `/inicio` | — |
| Dashboard (indicadores; §4.1 a §4.6) | `/dashboard` (visão Geral) | `/dashboard/staff` (Staff), `/dashboard/operacional`, `/dashboard/tatico`, `/dashboard/agencia` |
| Calendário | `/calendario` (pronta) | — |
| Escalas | `/escalas` | `/escalas/aprovacao` (fila da líder) |
| Central de conversas (03/12/2026, **em breve**: só a prévia, §7.3) | `/central-de-conversas` | — |
| Comunicação | `/comunicacao` | — |
| Disponibilidade | `/disponibilidade` | `/disponibilidade/nova`, `/disponibilidade/[enqueteId]` |
| Pessoas | `/pessoas` | `/pessoas/[pessoaId]` |
| Voos | `/logistica/voos` | — |
| Hospedagem | `/logistica/hospedagem` (quartos) | `/logistica/creditos`; `/logistica/caronas` redireciona para a escala do evento, na seção de caronas (sem evento, para a lista de Escalas) |
| Custos | `/custos` | `/custos/nova`; detalhe em painel lateral com `?protocolo=STF-…` |
| Configurações | `/configuracoes/regras-de-custo` | `/configuracoes/vagas`, `/configuracoes/modelos-de-copy`, `/configuracoes/locais`, `/configuracoes/voos` |
| Visão da agência (03/12/2026; só para quem está na lista, §10.5.1) | `/visao-da-agencia/voos` | `/visao-da-agencia/hospedagem` |
| (fora do menu do time) **Área da SDC** | `/sdc` → `/sdc/voos` | `/sdc/hospedagem`. Só para quem está na lista da SDC (§10.5); o time é levado para `/inicio` |
| (sem item no menu) | `/eventos/[eventoId]` | `/eventos/[eventoId]/escala`, `/comunicacao`, `/logistica`, `/custos` |

**Regra de ouro:** o trabalho de um evento acontece sempre em `/eventos/[eventoId]/…`. As abas do menu (Escalas,
Comunicação, Logística, Custos) são **listas entre eventos** que levam para lá. Assim não existe "montar escala" em dois lugares.

O item do menu fica ativo também nas rotas do evento conforme a origem: `/eventos/[id]/escala` acende **Escalas**,
`/eventos/[id]/comunicacao` acende **Comunicação**, e assim por diante; `/eventos/[id]` (resumo) acende **Calendário**.

```mermaid
flowchart LR
  CAL[Calendário] -->|clica no evento| EV[Evento · Resumo]
  INI[Início] -->|item pendente| EV
  ESC[Escalas · lista] -->|Montar escala| ME
  EV -->|aba Escala| ME[Montar escala]
  ME -->|Enviar para aprovação| APR[Escalas · Aprovação]
  APR -->|Aprovar| EV
  APR -->|Devolver| ME
  EV -->|aba Comunicação| COM[Comunicação do evento]
  COML[Comunicação · lista] -->|abre o evento| COM
  EV -->|aba Logística| LOG[Logística do evento]
  EV -->|aba Custos| CUS[Custos do evento]
```

**Mudanças no Calendário (pequenas, para fechar a navegação):**
- `CartaoDoEvento` vira um `Link` para `/eventos/[id]` (hoje é `div` com `title`). O conteúdo do `title` passa a aparecer
  também no foco do teclado (popover simples ou `aria-describedby` com o texto visível em `sr-only`).
- Os itens das listas "Precisa de ação" viram links para o evento (e "e mais N" leva para `/escalas` com o filtro certo).

**Calendário do mês (como no IAM Control):**
- Semana de **segunda a domingo**. Cada evento é **uma faixa contínua** do primeiro ao último dia; na virada da semana a
  faixa quebra e a ponta cortada fica reta. Eventos simultâneos empilham em linhas (a mais alta livre; quem começa antes
  escolhe primeiro e, no empate, o mais longo). A regra é `faixasDaSemana` em `modules/eventos/domain/calendario.ts`.
  A faixa é o mesmo `CartaoDoEvento` (link para o evento, cor da situação, detalhes no `title` e em `sr-only`).
- Atalho **Todos | Eventos | Palestras** (`?mostrar=eventos|palestras`; sem o parâmetro = Todos). Palestra é a
  Masterclass (tipo `MC`); evento é todo o resto. Vale junto com Polo e Tipo; o seletor Tipo só oferece os tipos do
  atalho escolhido (em "Palestras" ele some) e um tipo de fora do atalho é ignorado. Os três números do topo seguem os filtros.
- Em **Todos**, as Masterclasses continuam recolhidas em cada dia ("3 Masterclasses"), abaixo das faixas; em
  **Palestras**, cada Masterclass é uma faixa.
- No celular a grade continua com rolagem horizontal dentro do cartão (largura mínima de 840 px).

**Migalha (breadcrumb)** nas telas internas, acima do título, 13 px `text-[var(--ds-label-2)]`, dentro de
`<nav aria-label="Você está em">`: `Calendário › CONF_AM_60 › Escala`. O último item tem `aria-current="page"`.

---

## 3. Guia de componentes reutilizáveis

Todos ficam em `src/app/(time)/_componentes/` (ou `src/componentes/` se o projeto preferir) e são usados pelas 8 abas.
**Não criar cor, raio ou espaçamento fora dos tokens `--ds-*`.** As classes abaixo são as mesmas da tela de Calendário.

### 3.1 Cabeçalho de página — `CabecalhoDaPagina`

Já existe como `Cabecalho` em `calendario/page.tsx`; extrair para o compartilhado e acrescentar a área de ações.

```
<div class="mb-5 flex flex-wrap items-start justify-between gap-3">
  <div>
    [migalha opcional]
    <h1 class="text-[28px] font-bold leading-[1.2] tracking-[-0.02em]">Título</h1>
    <p class="mt-1 text-[14px] text-[var(--ds-label-2)]">Subtítulo</p>
  </div>
  <div class="flex flex-wrap gap-2">[botões da página]</div>
</div>
```

Só um `h1` por página. Blocos internos usam `h2` 17 px (`text-[17px] font-semibold tracking-[-0.01em]`) e cartões `h3` 15 px.

### 3.2 Cartão — `Cartao`

```
CARTAO = "rounded-[var(--ds-radius-lg)] bg-[var(--ds-surface)] shadow-[var(--ds-shadow-1)]"
```

- Padding: `p-5` (padrão), `px-5 py-4` (cartão de número), `p-4 md:p-5` (cartão com tabela ou calendário).
- Título do cartão: `h3` `text-[15px] font-semibold`; explicação logo abaixo `mt-0.5 text-[12px] text-[var(--ds-label-2)]`.
- Cartão clicável por inteiro (26/11/2026: vale para todo cartão que leva a algum lugar): o `Link` continua sendo um só, no título, com `LINK_QUE_COBRE` (um `::after` que cobre o cartão), e o cartão leva `CARTAO_CLICAVEL` (`relative` +
  `hover:shadow-[var(--ds-shadow-2)]`). Outro link ou botão dentro do cartão leva `SOBRE_O_CARTAO` para continuar clicável (classes em `ui/classes.ts`). No cartão de pendência, clicar fora das linhas leva para a lista ("Ver todos") e cada linha leva para o item dela. Foco usa o anel padrão do `[data-ds] :focus-visible`.

**Cartão de número — `Numero`** (já existe no Calendário): rótulo 12 px `text-[var(--ds-label-2)]` e valor 28 px
`font-semibold tabular-nums`, com "de N" opcional. Quando o número é um atalho para uma lista, o rótulo vira link.

**Cartão de pendência — `Pendencia`** (já existe no Calendário): título + contador em pílula (laranja quando > 0,
verde quando 0) + explicação + até 6 itens + "e mais N". Acrescentar a prop `href` para o "Ver todos".

### 3.3 Botões — `Botao`

Altura `h-10` (40 px, `--ds-control-h`), raio `rounded-[10px]`, texto 14 px. Ícone `lucide-react` 18 px à esquerda, com `aria-hidden`.

| Variante | Classes | Uso |
|---|---|---|
| Primário | `inline-flex h-10 items-center justify-center gap-2 rounded-[10px] bg-[var(--ds-brand)] px-4 text-[14px] font-semibold text-white hover:bg-[var(--ds-tint-deep)]` | A ação principal da área (uma por área). |
| Secundário | `inline-flex h-10 items-center justify-center gap-2 rounded-[10px] border border-[var(--ds-separator)] bg-[var(--ds-surface)] px-3 text-[14px] font-medium text-[var(--ds-label)] hover:bg-[var(--ds-surface-2)]` (é o `BOTAO` do Calendário) | Ações de apoio, filtros, navegação. |
| Perigo | `… rounded-[10px] border border-[var(--ds-red-deep)] bg-[var(--ds-surface)] px-3 text-[14px] font-medium text-[var(--ds-red-deep)] hover:bg-[var(--ds-red-soft)]` | Remover, Reprovar, Devolver (abre confirmação). |
| Perigo confirmado | `… bg-[var(--ds-red-deep)] px-4 font-semibold text-white` | Só dentro do modal de confirmação. |
| Texto (link) | `inline-flex h-10 items-center gap-1 px-1 text-[14px] font-medium text-[var(--ds-tint-text)] hover:underline` | "Ver todos", "Ir para Logística". |
| Só ícone | `inline-flex h-10 w-10 items-center justify-center rounded-[10px] border border-[var(--ds-separator)] …` + **`aria-label` obrigatório** | Mês anterior, fechar painel. |
| Pequeno | Troca `h-10` por `h-8` (`--ds-control-h-sm`) e `px-3` por `px-2.5`, 13 px | Ações dentro de linhas de tabela. |

**Desabilitado:** use `aria-disabled="true"` (não `disabled`) quando a pessoa precisa saber **por quê**: o botão continua
focável, ganha `opacity-50 cursor-not-allowed` e um texto visível ao lado ou abaixo com o motivo, ligado por
`aria-describedby`. Ex.: "Copiar" bloqueado mostra "Falta o voo de ida". O clique não faz nada.

**Carregando:** troca o ícone por um `Loader2` girando (`animate-spin motion-reduce:animate-none`), mantém a largura,
texto no gerúndio ("Salvando…") e `aria-busy="true"`. Não desabilitar a tela inteira.

### 3.4 Chip de situação — `ChipDeSituacao`

Duas famílias:

**a) Situação da escala no calendário** (já existe): `situacao-{SEM_ESCALA|RASCUNHO|APROVADA|COMUNICADA|CANCELADO|CONCLUIDO}`
com `rounded-[7px] border border-l-[3px] px-2 py-0.5 text-[12px] font-medium`. Usar **só** para a situação da escala do evento,
para manter o mesmo código de cor do Calendário. Acrescentar `situacao-AGUARDANDO_APROVACAO` e `situacao-DEVOLVIDA` (ver seção 14).

**b) Chip de status (pílula)** para todo o resto (convocação, copy, auditoria, alerta de custo, enquete):

```
"inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[12px] font-medium"
```

| Tom | Fundo | Texto | Quando |
|---|---|---|---|
| Neutro | `bg-[var(--ds-fill-4)]` | `text-[var(--ds-label-2)]` | Sem resposta, escala em andamento, encerrado |
| Informação | `bg-[var(--ds-tint-soft)]` | `text-[var(--ds-tint-text)]` | Aguardando, enviada, emitido |
| Sucesso | `bg-[var(--ds-green-soft)]` | `text-[var(--ds-green-deep)]` | Confirmou, pronta, aprovado, pode |
| Atenção | `bg-[var(--ds-orange-soft)]` | `text-[var(--ds-orange-deep)]` | Falta dado, desatualizada, alerta |
| Perigo | `bg-[var(--ds-red-soft)]` | `text-[var(--ds-red-deep)]` | Não pode, reprovado, crítico, falhou |

Sempre com **ícone 14 px** (`aria-hidden`) + **texto**. O mapeamento de cada status está na seção 13.
Todos os pares acima passam de 4,5:1 no tema claro e no escuro (os tokens `-deep` já são ajustados no escuro).

### 3.5 Tabela — `Tabela`

Para listas com mais de ~6 itens e dados para comparar. Cartão vale para poucos itens com muita informação ou ações próprias.

```
<section class="CARTAO min-w-0 p-0">
  <div class="overflow-x-auto">
    <table class="w-full min-w-[880px] border-collapse text-[14px]">
      <caption class="sr-only">Descrição da tabela</caption>
      <thead class="bg-[var(--ds-surface-1)]">
        <th scope="col" class="px-4 py-2.5 text-left text-[12px] font-medium text-[var(--ds-label-2)]">
      <tbody>
        <tr class="border-t border-[var(--ds-separator)] hover:bg-[var(--ds-surface-1)]">
          <td class="px-4 py-3 align-middle">
```

- **Linha que abre algo:** o link fica no texto da primeira coluna (ex.: nome do evento). Não use `onClick` no `<tr>`.
- **Números:** `text-right tabular-nums`; o `th` da coluna também `text-right`.
- **Ações por linha:** última coluna, `text-right`, botões pequenos. Se houver mais de duas, um menu "Mais ações" (`MoreHorizontal`, `aria-label="Mais ações para [nome]"`).
- **Ordenação** (quando houver): botão no `th` com `aria-sort` no `th` (`ascending`/`descending`/`none`).
- **Primeira coluna fixa** em tabelas largas (matriz de disponibilidade): `sticky left-0 bg-[var(--ds-surface)] z-10`.
- **Paginação:** acima de 50 linhas, "Mostrar mais 50" no rodapé (texto "Mostrando 50 de 312"). Sem paginação numerada.
- **Largura:** `min-w-[880px]` cabe sem rolagem em 1280 px (área útil ≈ 972 px com o menu aberto). Tabelas mais largas rolam na horizontal dentro do cartão, nunca a página.

### 3.6 Campo de formulário — `Campo`

```
Rótulo:  <label for="id" class="mb-1 block text-[13px] font-medium text-[var(--ds-label)]">Expectativa de público</label>
Entrada: CAMPO = "h-10 w-full rounded-[10px] border border-[var(--ds-separator)] bg-[var(--ds-surface)] px-3 text-[14px] text-[var(--ds-label)]"
Lista de escolha: o `Seletor` do sistema (3.6.1), nunca o select do navegador
Texto longo: CAMPO sem h-10 + "min-h-[96px] py-2"
Ajuda:   <p id="id-ajuda" class="mt-1 text-[12px] text-[var(--ds-label-2)]">Vem do IAM Control. Pode ser corrigida.</p>
Erro:    <p id="id-erro" class="mt-1 flex items-center gap-1 text-[12px] font-medium text-[var(--ds-red-deep)]"><CircleAlert size={14}/> Informe um número maior que zero.</p>
```

- Rótulo sempre visível (nunca só placeholder). Campo obrigatório: "(obrigatório)" no rótulo, em `text-[var(--ds-label-2)]`.
- No erro: `aria-invalid="true"`, borda `border-[var(--ds-red-deep)]` e `aria-describedby` com o id do erro (e da ajuda).
- Validar ao sair do campo e ao enviar; no envio, o foco vai para o primeiro campo com erro e um resumo no topo do formulário lista os erros como links.
- Número: `type="text" inputMode="numeric"` (evita a rolagem do mouse alterar o valor); dinheiro com prefixo "R$" fora do campo.
- Checkbox e rádio: o `<label>` envolve o controle e o texto, com área clicável de pelo menos 24 × 24 px (ideal 44 px de altura na linha).
- Foco: já tratado no `design-system.css` (borda azul + halo). Campo composto usa `data-ds-field` no invólucro.
- Salvar em formulário pequeno de um campo (ex.: público e fila): salva ao sair do campo, com o indicador de salvamento (3.12).

### 3.6.1 Lista de escolha — `Seletor`

**Regra: nenhuma tela usa a lista nativa do sistema operacional.** Nada de `<select>`, `<option>`, `<optgroup>`,
`<datalist>` nem `list=` em `src/app`: toda lista de escolha é o `Seletor` (`ui/seletor.tsx`), direto ou pelos
componentes que o embrulham — `CampoDeSelecao` (rótulo + ajuda + erro, 3.6) e `SeletorDeFiltro` (filtro na URL, 3.7).
O teste `src/app/__tests__/sem-lista-nativa.test.ts` falha se uma lista nativa voltar (a lista de exceções dele
está vazia; uma exceção nova precisa do motivo escrito lá). Campos de data, hora, número e caixas de marcar
continuam nativos: a regra é sobre listas.

Uma peça, duas formas:

| | Lista curta | Lista longa |
|---|---|---|
| Quando | até 8 opções (contando a vazia) | mais de 8 opções, ou `busca` ligada |
| Abre | a lista, com o foco no próprio campo | a lista com um **campo de busca** em cima, já com o foco |
| Digitar | pula para a opção que começa com o texto | filtra enquanto digita, sem diferenciar maiúsculas nem acentos; todas as palavras digitadas precisam aparecer (no rótulo, na descrição ou no grupo); quem começa pelo texto vem primeiro |
| Sem resultado | — | "Nenhum resultado" |
| Centenas de opções | — | desenha 50 por vez; o rodapé diz "Mostrando 50 de 320. Continue digitando ou role a lista para ver mais." e rolar (ou descer pelo teclado) mostra as seguintes |

**Lista de pessoas, eventos, palestras, locais/hotéis, passageiros, motoristas e ocupantes: sempre com `busca`**,
mesmo quando hoje tem poucas opções (a lista cresce). Nas outras, a busca aparece sozinha acima de 8 opções.

Propriedades (`PropsDoSeletor`):

| Propriedade | Para quê |
|---|---|
| `opcoes` | `{ valor, rotulo, descricao?, grupo?, desabilitada? }`. `descricao` é a segunda linha, menor; `grupo` é o título de um bloco de opções seguidas (o `optgroup` de antes) |
| `nome` | `name` do campo oculto: a server action e o `FormData` recebem o mesmo nome e valor que o select mandava |
| `vazio` | opção vazia que **pode** ser escolhida, com valor `""` ("Todos", "—", "Sem preferência") |
| `marcador` | texto de quando nada foi escolhido e o vazio **não** é uma opção ("Escolha pelo nome…"). Vazio assim não é enviado no formulário |
| `valor` + `aoMudar` | uso controlado (`aoMudar` recebe o valor, não o evento) |
| `valorInicial` | uso não controlado. O campo volta a ele quando o formulário é limpo, inclusive pelo React depois de uma action |
| `enviarAoEscolher` | envia o formulário logo depois da escolha (o deslocamento na escala) |
| `obrigatorio` | sem escolha, o navegador segura o envio com a mensagem dele (o `required` nativo). No `CampoDeSelecao`, `obrigatorio` só marca o rótulo e o `aria-required`, como nos outros campos: quem recusa é o servidor |
| `desabilitado` | o campo não abre e não é enviado |
| `busca` | liga (ou desliga) o campo de busca, sem olhar a quantidade |
| `rotulo` | nome do campo dito pelo leitor de tela dentro da lista |
| `tamanho` | `normal` (40 px, 14 px) ou `pequeno` (32 px, 13 px), para linhas de tabela e cartões |
| `moldura` | `sistema` (padrão) ou `entrada`: as telas escuras do staff (Meu cadastro, enquete, custo, login) |
| `className` | só largura e posição do invólucro (`w-auto min-w-[160px] max-w-[280px]`); o padrão é a largura toda |

Sem valor, sem `vazio` e sem `marcador`, vale a primeira opção que pode ser escolhida, como no select nativo.

**Comportamento**

- Teclado, no padrão ARIA de combobox + listbox: `↓` `↑` `Enter` e `Espaço` abrem; `Home`/`End` vão à primeira e à
  última; `PageDown`/`PageUp` pulam dez; `Enter` escolhe; `Esc` fecha sem escolher (dentro de painel ou diálogo,
  fecha só a lista); `Tab` fecha e segue para o próximo campo — na lista curta confirmando a opção ativa, na longa
  sem escolher. Opção desabilitada é pulada. Na lista longa, digitar com o campo fechado já abre com a letra na busca.
- Leitor de tela: o campo é um `combobox` com `aria-expanded`, `aria-controls` e `aria-activedescendant`, nomeado
  pelo `<label for>` (ou `aria-label`); as opções são `option` com `aria-selected`; os grupos, `group` com título; a
  quantidade de resultados da busca é anunciada (`aria-live`). Erro: `aria-invalid` + borda vermelha, e a mensagem
  continua vindo do `Campo`.
- A lista abre na camada de cima do navegador (`popover="manual"` + `position: fixed`): nenhum contêiner com rolagem
  corta, e ela fica acima do painel lateral e dos diálogos. Abre para baixo; para cima quando não cabe embaixo e
  há mais espaço em cima. Acompanha a rolagem e o redimensionamento. Clicar fora fecha.
- Celular (menos de 640 px): a lista vira uma folha na largura da tela, com fundo escurecido — embaixo na lista
  curta; em cima na longa, ocupando só o que sobra acima do teclado. Opções com 44 px de altura.
- O texto das opções nunca fica em caixa alta (a lista leva `sem-caixa-alta`) e nunca é cortado: quebra a linha.
- **Não pôr o `Seletor` dentro de um `<label>`**: use `<label htmlFor>` ao lado (ou `aria-label`).
- As regras (filtro, teclado como máquina de estados, quanto desenhar, onde abrir) ficam em `ui/seletor-logica.ts`,
  sem React, e são testadas em `ui/__tests__/seletor-logica.test.ts`.

### 3.7 Barra de filtros — `BarraDeFiltros`

Mesmo padrão de `filtros.tsx`: filtros na URL (`searchParams`), para o link poder ser compartilhado e o "voltar" funcionar.

- Ordem: busca (quando houver) → seletores → atalhos (chips) → "Limpar filtros" (link, só aparece com filtro ativo).
- Seletores: `SeletorDeFiltro`, que é o `Seletor` (3.6.1) com a opção "Todos" e que **navega ao escolher** (a escolha
  aparece no campo na hora; a URL e a lista chegam em seguida). Filtro de evento, palestra ou pessoa: com `busca`.
- Busca: campo com ícone `Search`, rótulo `sr-only` ("Buscar por nome ou código"), aplica 300 ms depois de parar de digitar.
- **Atalhos de situação** (segmentos tipo "Para auditar (12) | Aprovadas | Reprovadas | Todas"): `nav` com links,
  `aria-current="page"` no ativo. Ativo: `bg-[var(--ds-tint-soft)] text-[var(--ds-tint-text)] font-semibold`;
  inativo: `text-[var(--ds-label-2)] hover:bg-[var(--ds-fill-4)]`; ambos `h-8 rounded-full px-3 text-[13px]`.
- Resultado do filtro anunciado para leitor de tela: texto `sr-only` com `aria-live="polite"` ("12 eventos encontrados").

### 3.8 Abas de página — `AbasDaPagina`

Para o Evento, Logística e Configurações. São **links para rotas** (não `role="tablist"`), dentro de
`<nav aria-label="Seções do evento">`, logo abaixo do cabeçalho:

```
"flex gap-1 border-b border-[var(--ds-separator)] mb-5"
item: "relative -mb-px inline-flex h-10 items-center gap-2 px-3 text-[14px] font-medium text-[var(--ds-label-2)] hover:text-[var(--ds-label)]"
ativo: + "text-[var(--ds-tint-text)] border-b-2 border-[var(--ds-brand)]" + aria-current="page"
```

Uma aba pode ter contador (pílula neutra) ou ponto de atenção — sempre com texto (`Comunicação · 3 bloqueadas` no `aria-label`).

### 3.9 Painel lateral e modal — `PainelLateral` / `Confirmacao`

Use o `<dialog>` nativo com `showModal()`: já prende o foco, fecha com `Esc` e devolve o foco ao botão que abriu
(confirmar no navegador; se não devolver, guardar o elemento e chamar `.focus()` ao fechar).

**Painel lateral** (formulários e detalhes sem sair da lista):
```
dialog: "fixed inset-y-0 right-0 left-auto m-0 h-dvh max-h-none w-[min(520px,100vw)] max-w-none bg-[var(--ds-surface)] p-0 shadow-[var(--ds-shadow-3)]"
backdrop: "backdrop:bg-[var(--ds-scrim)]"
cabeçalho: "flex items-start justify-between gap-3 border-b border-[var(--ds-separator)] px-5 py-4" (h2 17 px + botão fechar com aria-label="Fechar")
corpo: "overflow-y-auto px-5 py-4"
rodapé fixo: "sticky bottom-0 flex justify-end gap-2 border-t border-[var(--ds-separator)] bg-[var(--ds-surface)] px-5 py-3"
```
Largura 520 px (padrão) ou 720 px (detalhe de custo). Animação de entrada 200 ms (`--ds-dur-2`), desligada com `prefers-reduced-motion`.
Se houver alteração não salva e a pessoa fechar: confirmar "Descartar as alterações?" (Descartar / Continuar editando).

**Modal de confirmação** (ações destrutivas ou de alto impacto):
```
dialog: "w-[min(440px,calc(100vw-32px))] rounded-[var(--ds-radius-xl)] bg-[var(--ds-surface)] p-6 shadow-[var(--ds-shadow-3)] backdrop:bg-[var(--ds-scrim)]"
```
- Título é a pergunta ("Remover [Staff 03] da escala?"); o texto diz a **consequência** ("A copy dela deixa de existir. Se já foi enviada, avise a pessoa.").
- Botões: à direita o que confirma (com o verbo da ação, nunca "OK"/"Sim"), à esquerda "Cancelar". O foco inicial vai para "Cancelar" nas ações destrutivas.
- `aria-labelledby` no título e `aria-describedby` no texto.

### 3.10 Toast de confirmação — `Toast`

Retorno rápido depois de uma ação.

```
região fixa: "fixed bottom-6 right-6 z-[60] flex flex-col gap-2" com role="status" aria-live="polite"
toast: "flex min-w-[320px] max-w-[440px] items-start gap-3 rounded-[var(--ds-radius-md)] bg-[var(--ds-surface)] px-4 py-3 text-[14px] shadow-[var(--ds-shadow-3)]"
ícone: CircleCheck em text-[var(--ds-green-deep)] (sucesso) | CircleAlert em text-[var(--ds-red-deep)] (erro)
ação: botão texto "Desfazer" quando a ação for reversível
```

- Sucesso some em 6 s; **pausa com mouse ou foco em cima**. Toast com "Desfazer" fica 10 s.
- **Erro não some sozinho**, usa `role="alert"` e tem "Tentar de novo" quando fizer sentido.
- O toast não rouba o foco. Mensagem no passado e específica: "Escala enviada para aprovação." (não "Sucesso!").

### 3.11 Selo "Registrado pelo time" — `SeloRegistradoPeloTime`

Marca discreta para tudo que o time registra em nome de staff, SDC ou financeiro.

```
"inline-flex items-center gap-1 rounded-full border border-[var(--ds-separator)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--ds-label-2)]"
ícone: UserPen 12 px (aria-hidden) + texto "Registrado pelo time"
```

- Fica ao lado do status que foi registrado (ex.: chip "Confirmou" + selo).
- Tooltip/descrição (no `title` **e** em `sr-only`): "Registrado pelo time em 12/11 às 14:30, em nome da pessoa." Quando houver login, acrescenta "por [nome]".
- Formulários de registro trazem no topo uma faixa neutra: "Você está registrando em nome de [Staff 03]. O registro fica marcado como feito pelo time."

### 3.12 Faixas, estados e indicadores

**Faixa de aviso (inline) — `Aviso`**
```
"flex items-start gap-3 rounded-[var(--ds-radius-md)] px-4 py-3 text-[14px]"
tons: informação bg-[var(--ds-tint-soft)] | atenção bg-[var(--ds-orange-soft)] | perigo bg-[var(--ds-red-soft)] | sucesso bg-[var(--ds-green-soft)]
ícone 18 px na cor -deep do tom (Info | TriangleAlert | CircleAlert | CircleCheck); título em font-semibold; texto em text-[var(--ds-label)]; ação à direita (botão texto)
```
Use `role="alert"` só para erro que acabou de acontecer; aviso permanente é texto comum.

**Estado vazio — `EstadoVazio`** (dentro do cartão onde a lista estaria)
```
"flex flex-col items-center gap-2 px-6 py-10 text-center"
ícone 32 px em text-[var(--ds-label-2)] + título text-[15px] font-semibold + texto text-[14px] text-[var(--ds-label-2)] max-w-[440px] + ação (botão primário ou link)
```
Dois tipos: **vazio de verdade** (ainda não existe nada: explica e oferece a próxima ação) e **vazio por filtro**
("Nenhum resultado com esses filtros." + "Limpar filtros").

**Carregando — `loading.tsx` por rota + `Esqueleto`**
- Esqueleto com a forma do conteúdo final (cartões de número, linhas de tabela): `rounded-[var(--ds-radius-sm)] bg-[var(--ds-fill-4)] animate-pulse motion-reduce:animate-none`.
- A região que carrega tem `aria-busy="true"` e um texto `sr-only` "Carregando…". Nada de spinner na tela inteira.

**Clique recebido — `IndicadorDeAtividade`** (03/12/2026; `ui/atividade.tsx`, no layout do time)
- Todo clique que faz o servidor trabalhar responde na hora, em qualquer tela: barra azul de 4 px no topo, cursor de
  espera e, se passar de 250 ms, o aviso "Salvando…" (ação gravando) ou "Carregando…" (tela a caminho) no alto, ao
  centro. Fica na camada do topo do navegador (`popover`), por cima do painel lateral. O texto também vai para um
  `role="status"` `sr-only`.
- Quem liga: `useAcao` e `BotaoDeEnvio` (toda server action), clique em link para outra tela do app, e `useRoteador()`
  no lugar de `useRouter()` para trocar de tela por código (fechar painel, filtro, "Voltar"). Quem dispara trabalho
  por conta própria (`useTransition`, `useActionState` direto) chama `useAtividade(tipo, pendente)`.
- Não substitui o estado do próprio controle: o botão clicado continua girando (`carregando`). Dentro de uma ação,
  o "qual item foi clicado" é `useOptimistic`, não `useState` (o `useState` só vale quando a ação termina).
- Não é spinner de tela inteira: a tela continua visível e utilizável.

**Erro ao carregar — `error.tsx` por rota** (padrão de `calendario/error.tsx`)
- Título: "Não foi possível carregar [a tela]". Texto: "Tente de novo. Se continuar, o banco de dados pode estar fora do ar." Botão primário "Tentar de novo".

**Sem permissão — `SemPermissao`** (fica pronto para quando houver login; hoje não aparece)
- Ícone `Lock`, título "Esta área é da líder do time", texto "Peça à Patricia para fazer esta ação ou liberar seu acesso." Sem botão de ação.
- Onde vai valer: Aprovação de escala e Configurações (a confirmar).

**Somente leitura** — dados que vêm de fora (IAM Control, cadastro do GH) aparecem como texto, nunca como campo
desabilitado, com ícone `Lock` 14 px e a origem: "Vem do IAM Control".

**Indicador de salvamento — `IndicadorDeSalvamento`** (telas que salvam sozinhas)
- "Salvando…" (`Loader2`) → "Salvo às 14:32" (`Check`, `text-[var(--ds-label-2)]`) → em erro: "Não foi possível salvar." + "Tentar de novo" (`text-[var(--ds-red-deep)]`).
- Em `role="status"` `aria-live="polite"`.

**Atualização ao vivo — `AoVivo`** (Montar escala, Comunicação e pedidos da SDC usam Supabase Realtime)
- No cabeçalho: ponto verde + "Atualiza sozinha" em 12 px. Se a conexão cair: ponto cinza + "Sem atualização ao vivo. Recarregue a página para ver mudanças."
- Quando outra pessoa muda algo: o item alterado pisca de leve uma vez (fundo `--ds-tint-soft` por 1,5 s, sem piscar com `prefers-reduced-motion`) e uma mensagem `aria-live="polite"`: "Outra pessoa do time alterou esta escala."
- Se a pessoa estiver editando o mesmo campo: não sobrescrever; mostrar "Este campo foi alterado por outra pessoa. Usar o valor novo / Manter o meu".

**Barra de ação fixa — `BarraDeAcao`** (rodapé da Montar escala e do detalhe de custo)
```
"sticky bottom-0 z-20 -mx-4 md:-mx-6 mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--ds-separator)] bg-[color-mix(in_srgb,var(--ds-surface)_92%,transparent)] px-4 py-3 backdrop-blur md:px-6"
```
Acrescentar `scroll-padding-bottom` no `main` com a altura da barra, para o foco do teclado não ficar escondido atrás dela (WCAG 2.4.11).

### 3.13 Acessibilidade comum a todas as telas

- **Pular para o conteúdo:** link "Pular para o conteúdo" como primeiro foco do `Painel`, visível no foco, apontando para `<main id="conteudo">`.
- **Título da aba do navegador:** `metadata.title` com o nome da tela (e o código do evento nas telas de evento: "Escala · CONF_AM_60").
- **Ordem de foco** segue a ordem visual: cabeçalho → filtros → conteúdo → barra de ação.
- **Contraste:** texto principal `--ds-label`, secundário `--ds-label-2` (≈ 5:1 no claro). **`--ds-label-3` não serve para texto que importa** (≈ 3:1); só para desabilitado ou decorativo.
- **Alvos:** controles com no mínimo 24 × 24 px (WCAG 2.5.8); botões padrão já têm 40 px.
- **Arrastar** nunca é a única forma (WCAG 2.5.7): quartos e caronas também têm um seletor "Mover para…".
- **Listas de escolha** são sempre o `Seletor` do sistema (3.6.1), nunca a lista nativa do sistema operacional.
- **Zoom 200%:** a tela deve continuar usável em 1280 px com zoom 200% (equivale a 640 px): o menu vira gaveta, tabelas rolam dentro do cartão, painel lateral ocupa a largura toda.
- **Tema escuro:** testar cada tela. Atenção: as classes `.situacao-*` hoje têm só cores do tema claro (ver Handoffs).
- **Movimento:** o `design-system.css` já zera animações com `prefers-reduced-motion`; não usar animação para chamar atenção além do destaque de 1,5 s do "ao vivo".

### 3.14 Seção recolhível — `SecaoRecolhivel`

Históricos abrem fechados e expandem no título (`ui/secao-recolhivel.tsx`, 04/12/2026). O título é um `<button type="button">` dentro do heading (`h2` ou `h3`), com `aria-expanded` e `aria-controls` apontando para o painel. Enter e Espaço são os do botão nativo (o componente não trata a tecla de novo, para não alternar duas vezes). O foco do teclado desenha o anel (`:focus-visible`, sem `outline-none`). Recolhido, o painel leva `hidden`: some da tela e da árvore de acessibilidade, e um link lá dentro não recebe Tab.

O estado inicial é fechado no servidor e no cliente. Não busca dado ao abrir: o conteúdo já veio na página.

O título leva a contagem em pt-BR, no padrão "Disseram que não podem (N)": "Histórico (N)", "Histórico da escala (N)" e "Valores anteriores (N)". Neste último, N é o tamanho da lista já carregada menos a vigência atual e menos a próxima (`proxima`), as duas já escolhidas por `vigenciaNaData` e por `listarRegrasDeCusto`. Criar um valor novo não desativa o anterior, então a conta não usa `ativo`. A lista aberta mostra exatamente essas N. Ficha sem evento: "Histórico (0)".

Usos: "Histórico da escala" (cartão, no fim de `/eventos/[id]/escala`); "Histórico" no detalhe do custo (`/custos` e `/eventos/[id]/custos`, o mesmo `SecaoDeCustos`); "Histórico" da ficha (`/pessoas/[pessoaId]`, `h2`); "Valores anteriores" no painel de editar regra de custo.

---

## 4. Painel de controle (a antiga "Início", depois "Dashboard")

**Objetivo:** mostrar, em uma olhada, o que o time precisa resolver hoje e levar direto ao lugar de resolver.

**Rota:** `/inicio` (passa a ser a página inicial do app; `/` redireciona para cá).

### Layout (30/11/2026: fila única no lugar dos cartões por assunto)

Aprovado pelo Vitor em 30/11/2026 a partir do desenho em `design/eventos-ui-ux-2026-11.figcraft`. A tela antiga tinha
12 cartões de pendência do mesmo tamanho, metade deles vazios; agora o que pede ação vem numa fila só, por prazo.

**Impedimento da agência (fase 3, 30/11/2026).** Pedido em que a agência avisou que travou entra na fila, em Voos, uma
linha por pedido, sempre em "Hoje": "SDC-000012 · voo com impedimento na agência", embaixo o passageiro, o evento e o
motivo entre aspas, etiqueta "Resolver agora" e a ação "Abrir pedido". Sai da fila quando a agência resolve, quando o
time altera ou cancela o pedido, ou quando a compra é registrada.

**Pedidos para revisar (fase 6, 01/12/2026).** Entram na fila, em Voos, **uma linha por evento**, sempre em "Hoje":
"3 pedidos para revisar · IPR_GYN_39" (ou "SDC-000004 para revisar · IPR_BSB_32"), embaixo o motivo ("A data do evento
mudou", "Evento cancelado", "Saiu da escala", "Deixou de ir de avião") e as referências, etiqueta "Revisar" e a ação
"Abrir evento" (o Resumo, onde se decide). Sai quando todos os pedidos do evento foram alterados, cancelados ou mantidos.

**Por prazo das trilhas (fase 4, 30/11/2026).** Aprovado pelo Vitor em 30/11/2026. As escalas deixam de entrar por
evento (uma linha que vencia no começo do evento) e passam a entrar **por trilha e etapa**, cada linha vencendo no prazo
daquela etapa (docs/07 §4.9 e §4.12): criar, enviar, corrigir e reenviar (quem monta) e aprovar (a líder). Os números do
topo mudaram junto e entrou o cartão "Liberam em breve". As tabelas abaixo já descrevem a tela nova.

1. **Cabeçalho:** a data por extenso acima do título ("Segunda-feira, 30 de novembro"), título "Painel de controle" e, no
   subtítulo, a conta das pendências ("12 pendências abertas · 6 para hoje"). À direita, a última sincronização com um
   ponto verde (laranja se atrasada ou se nunca rodou) e o botão secundário "Atualizar" (`RefreshCw`).
2. **Números** (grade `sm:grid-cols-2 xl:grid-cols-4`): ícone, rótulo, valor e uma linha de contexto. O cartão inteiro é
   o atalho. Zero aparece em cinza com "Em dia" em verde.

| Número | Conta | Contexto | Leva para |
|---|---|---|---|
| Trilhas a enviar | trilhas liberadas que falta criar, enviar ou corrigir (sem Masterclass e sem evento sem código) | "2 atrasadas · 2 em atenção" (vermelho com atrasada, laranja só com atenção) ou "Todas no prazo" | `/dashboard/operacional` |
| Aguardando aprovação | trilhas na fila da líder | o mesmo, pelo prazo da líder | `/escalas/aprovacao` |
| Copys para reenviar | desatualizadas + com falta de dado | "1 desatualizada · 0 com falta de dado" | `/comunicacao` |
| Com a agência | pedidos de voo e de hospedagem que a agência ainda não confirmou | "2 com impedimento" (laranja) ou "Nenhum com impedimento"; zero: "Nenhum pedido aberto" | `/dashboard/agencia` |

3. **Precisa de ação** (`h2`, à esquerda, com o total em pílula): **uma fila só**, do mais urgente para o menos, em três
   grupos: **Hoje e atrasadas**, **Esta semana** (até 6 dias) e **Próximas semanas** (o resto e o que não tem prazo,
   no fim). Cada linha tem o ícone (da área; nas trilhas, o da etapa: criar, enviar, corrigir, aprovar), título,
   detalhe, etiqueta do prazo e a ação. A linha inteira é o link. Acima da fila, filtro por área (`?area=escalas`), só com as áreas que têm pendência.

| Linha | Uma por | Vence em | Etiqueta | Ação |
|---|---|---|---|---|
| `ASM_BC_245 · trilha com voo · criar` | trilha liberada sem ninguém | prazo de envio da trilha | "Em 3 dias", "Vence amanhã", "Vence hoje", "Atrasada há 3 dias" | Montar escala |
| `IPR_POA_36 · trilha com voo · enviar` | trilha com gente, ainda não enviada | prazo de envio | idem | Continuar escala |
| `IPR_VIX_38 · trilha sem voo · corrigir e reenviar` | trilha não aprovada (o detalhe é o motivo, entre aspas) | prazo de envio (não recomeça) | idem | Rever escala |
| `IPR_VIX_33 · trilha com voo · aprovar` | trilha com a líder | prazo de aprovação | idem | Abrir aprovação |
| `4 enquetes de disponibilidade fecham hoje` | dia de fechamento (as do mesmo dia juntas) | dia em que fecham | "Fecha às 23:59" | Ver respostas |
| `ASM_POA_242 sem pedido de voo` | evento | dia em que o pedido passa a contar como atrasado (D-60 no aviso padrão) | "Em 14 dias" ou "Atrasado" | Pedir voo |
| `Copy desatualizada · [Staff 03]` / `3 copys desatualizadas · MG_AM_14` | evento e situação | resolver agora | "Reenviar" / "Falta dado" | Abrir copy |
| `5 solicitações de custo para auditar` | uma linha para a auditoria toda | resolver agora (crítico se houver alerta crítico) | "Auditar" / "Crítico" | Auditar |
| `3 compras da agência a aprovar` | uma linha | resolver agora | "Aprovar" | Conferir |
| `2 pedidos alterados sem retorno da agência` | uma linha | sem prazo (quem age é a agência) | "Com a agência" | Ver pedidos |
| `[nome] com cadastro incompleto` | evento sem código | início do evento, ou sem prazo se já começou | "Sincronização" | Ver evento |

   - **Cores:** vermelho para o crítico e o que vence hoje; laranja para o "resolver agora" e o que vence na semana; azul
     para o resto; cinza para o que não tem prazo. A cor reforça: a etiqueta sempre diz o prazo em texto.
   - **Nas trilhas a cor segue a regra dos prazos** (docs/07 §4.9): vermelho só depois do prazo, laranja faltando até os
     dias de atenção (2 no padrão) e no próprio dia ("Vence hoje" ainda não é atraso), cinza no prazo. O detalhe diz o
     que falta: "2 pessoas de avião · falta o voo de 1 · era até 27/11", "4 de 23 vagas · até 30/11".
   - **Evento sem código** aparece uma vez só, como pendência de cadastro: as trilhas dele saem da fila (e da conta) e
     ele sai da agenda da semana. Na linha dele entra "· escala a montar" quando for o caso.
   - **Trilha com voo pendente e "sem pedido de voo" são a mesma pendência:** o evento que tem a trilha com voo na
     fila não ganha a linha "sem pedido de voo". Fica a da trilha, com o prazo dela. Masterclass (não tem trilha) e
     evento só com a trilha sem voo pendente continuam com a linha do voo.
   - **Masterclass não entra na fila** (são dezenas): vai para o cartão de resumo (item 5).
   - **Em dia:** faixa verde no fim da fila com o nome de cada área sem pendência (a explicação antiga do cartão fica na
     dica). Não aparece com o filtro por área ligado.
   - Origem que falha vira uma faixa de erro no topo da fila; o resto continua.
   - Cada fluxo monta as próprias linhas no campo `fila` do `resumoParaInicio` (`LinhaDaFila`, em `fluxos/_base`); o
     agrupamento, a ordem e as cores ficam em `montarInicio` (`fluxos/inicio`).
4. **Liberam em breve** (coluna da direita, no topo): até quatro trilhas que ainda não têm prazo correndo, pela data
   em que liberam ("10/12 · IPR_AM_35 · Sem voo · em 10 dias"). Não são pendência: ficam fora da fila, dos números e do
   "tudo em dia". "Ver todas" abre `/dashboard/operacional?ver=liberacao`. Sem nenhuma, o cartão não aparece.
   Depois dele vêm os **Próximos 7 dias** (`h2`, coluna da direita): os 7 dias a partir de hoje com uma faixa por evento, e cada evento com
   data, código (link), chip da situação da escala, período, cidade e barra de vagas. Masterclasses numa linha só
   ("15 Masterclasses nesta semana").
5. **Masterclasses · 30 dias:** total de escalas a concluir e quantas caem nesta semana, na seguinte e depois.
6. **Atalhos:** nova enquete, nova solicitação de custo, fila de aprovação e copiar o link do cadastro do staff.

### Estados

- **Carregando:** esqueleto de painel (4 números, blocos e linhas).
- **Tudo em dia:** a fila mostra "Nenhuma pendência. Tudo em dia por aqui." e a faixa "Em dia" lista todas as áreas.
- **Sem eventos nos próximos 7 dias:** "Nenhum evento nos próximos 7 dias." + link "Abrir calendário".
- **Sincronização atrasada** (última há mais de 2 horas): faixa de atenção "As turmas do IAM Control não são atualizadas desde 28/10 às 14:00. Os dados de eventos podem estar desatualizados."
- **Erro:** "Não foi possível carregar o início" (padrão 3.12).

### Acessibilidade e responsividade

- A fila, cada grupo e cada cartão da direita são `section` com `aria-labelledby`; o total tem texto para leitor de tela ("12 pendências").
- O link da linha leva o nome da ação em `sr-only` ("ASM_AM_237. Montar escala"); o rótulo visível à direita é `aria-hidden`.
- A partir de `xl` (1280), fila à esquerda e coluna de 384 px à direita; abaixo disso, tudo em uma coluna. A barra de
  vagas e o rótulo da ação somem quando a fila fica estreita (consulta de contêiner), a etiqueta do prazo nunca.

---

## 4.1 Dashboard · Geral

**Objetivo:** os números do sistema num mês ou num ano: quantas escalas foram feitas, quantos voos foram pedidos e
quanto custou, por evento e no consolidado. Não é fila de trabalho (isso é o Painel de controle): é para acompanhar.

**Rota:** `/dashboard`. A visão do staff é a aba ao lado (`/dashboard/staff`, §4.2); no menu é um item só, "Dashboard".

**Filtros (na URL):** `periodo` (mês, o padrão, ou `ano`), `ref` (`AAAA-MM` ou `AAAA`; sem ela vale hoje), `polo` e
`tipo`. As setas ao lado do nome do período andam um mês (ou um ano). Polo e tipo filtram a tela inteira.
`inicio` e `fim` (o seletor da aba Agência, §4.5) **não entram aqui**: `lerPeriodo` ignora os dois, para um link
com datas soltas não mudar o mês.

**Como é contado** (regras em `modules/indicadores/domain/geral.ts`):

- Tudo entra pelo dia em que o evento **começa**, no fuso de São Paulo. Evento cancelado ou apagado não entra.
- **Escalas feitas:** eventos com a escala aprovada ou comunicada. "Em montagem" junta rascunho e não aprovada.
- **Vagas preenchidas:** convocações que ocupam vaga, somadas por função (quem está em duas funções ocupa duas). O total de pessoas conta essa pessoa uma vez.
- **Voos pedidos:** pedidos de voo feitos à agência para os eventos do período. Comprada = a agência registrou a
  compra; aguardando = pedido ou alterado; cancelada conta no total, mas não na antecedência nem no gasto.
- **Antecedência do pedido:** dias entre o pedido e o começo do evento. "Pedidas com menos de N dias" usa o mesmo N
  do "atrasado" do aviso de voos (Configurações › Aviso de voos; 60 no padrão).
- **Custo:** custos do staff (solicitações **aprovadas** na auditoria) + voos + hospedagem (compras da agência com
  valor informado). Solicitação pendente e pedido sem compra não entram.
- **Staffs servindo:** pessoas diferentes na escala dos eventos do período; participações = pessoa × evento.
- **Comparação:** cada número do topo mostra a diferença para o período anterior ("+6 vs. out", "vs. 2025").

**Layout:** quatro números no topo; "Custos por mês" (barras empilhadas dos 12 meses do ano, o mês escolhido em
destaque; clicar num mês abre aquele mês) ao lado de "Escalas do mês" (por situação); "Custo por evento" (tabela, o
maior primeiro, 8 linhas e "Ver os N eventos") ao lado de "Voos"; e um bloco por polo. As cores das três origens de
custo são fixas (`--viz-1` a `--viz-3` em `globals.css`, com passo próprio no tema escuro) e a mesma conta do
gráfico vai numa tabela só para leitor de tela.

**Estados:** período sem evento mostra os números zerados e "Nenhum evento em …"; ano sem custo mostra "Nenhum custo
registrado em AAAA" no lugar do gráfico.

## 4.2 Dashboard · Staff

**Objetivo:** os apontamentos de cada staff: quem mais serve, quem mais desmarca, quem responde às enquetes e quem
nunca responde, com filtros e separado por polo ou não. É a base da próxima etapa (sugerir staff por função na escala).

**Rota:** `/dashboard/staff`.

**Filtros (na URL):** `periodo` (últimos 12 meses, o padrão; `este-ano`; `tudo`), `polo` (o polo da pessoa),
`funcao`, `busca` (nome), `ordem` (serviu, desmarcou, responde, nao-responde, nome) e `agrupar=nao` (tira os blocos por
polo). Polo e função filtram números, destaques e tabela; a busca filtra só a tabela.

**Como é contado** (definições em `modules/indicadores/domain/staff.ts`; só entra o staff ativo):

- **Serviu:** eventos do período, que já começaram, em que a pessoa aceitou (`ACEITA`, o mesmo
  `contaComoServiu` da sequência). Sugerida e convidada não contam, nem recusada nem cancelada. O último
  evento da linha usa a mesma conta. Duas funções no mesmo evento contam uma vez.
- **Desmarcou:** eventos em que a pessoa recusou ou foi tirada da escala depois de avisada e não ficou em nenhuma
  outra função do evento. O sistema não guarda se foi a pessoa que pediu ou o time que tirou.
- **Enquetes:** respondidas sobre recebidas. Toda enquete aberta no período vai para o staff ativo; para quem se
  cadastrou depois, só contam as que ainda estavam abertas. "Nunca responde" = recebeu e não respondeu nenhuma.
- **Sem servir, em sequência** (fora do período da tela): eventos do polo da pessoa que já começaram. O polo é o do
  cadastro (`pessoa_evento.polo_id`); se estiver vazio, o do vínculo ativo mais recente (`core.vinculo.polo_id`).
  "Já começou" é o instante de início, anterior ou igual a agora — não o dia. O dia mostrado é esse início em
  São Paulo. Evento que ainda não começou não soma, não quebra e não conta como último serviço. Cancelado também
  não: nem soma, nem quebra. Evento apagado não entra na leitura. A sequência é a atual, do evento mais recente
  para trás, até um em que a pessoa serviu (aceitou: convocação `ACEITA`). Sugerida e convidada não contam. Um buraco antigo, antes
  de um serviço, não entra. Quem nunca serviu no polo acumula todos os já ocorridos; a tela diz "Nunca serviu".
  Servir em outro polo não conta. Entram na lista só quem está em 2 ou mais. A maior sequência vem primeiro; no
  empate, o último serviço mais antigo (quem nunca serviu vem antes); o nome fecha. No mesmo instante, o id maior é o
  mais recente. Polo e função da tela filtram o bloco no servidor e não aparecem na linha; a busca por nome e o
  período não filtram o bloco. A linha diz "serviu em dd/mm/aaaa" ou "Nunca serviu". O bloco mostra 8 pessoas
  (`TETO_DO_BLOCO_SEM_SERVIR`, também como `limit` da consulta); o chip traz o total ("1 pessoa" ou "N pessoas"). "Ver todas (N)" põe `semServir=todos`
  na URL e abre o restante no mesmo bloco; "Ver menos" tira o parâmetro. Outro valor de `semServir` fica no teto.
  Vazio, sem polo nem função: "Todo o staff deste recorte já serviu recentemente no próprio polo." Com polo ou função:
  "Ninguém com este polo ou função está há 2 ou mais eventos seguidos sem servir." e o link "Limpar polo e função".

**Layout:** quatro números no topo; quatro blocos de destaque com os cinco primeiros de cada lista (o "Ver todos"
leva à tabela já na ordem do bloco); o bloco "Há 2 ou mais eventos seguidos sem servir", só com nome, quantos eventos
na sequência e a data em que serviu, ou "Nunca serviu"; a tabela "Todos os staffs", em blocos por polo
(ou todos juntos), com as colunas de número ordenáveis pelo título e 50 linhas por vez; e o aviso da próxima etapa
(sugestão de staff na escala).

## 4.3 Dashboard · Operacional (fase 4, 30/11/2026)

**Objetivo:** o que o time monta e envia, por prazo. Aprovado pelo Vitor em 30/11/2026 (desenho na terceira fileira de
`design/eventos-ui-ux-2026-11.figcraft`). As três abas por perfil aparecem para todo o time, como Geral e Staff.

**Rota:** `/dashboard/operacional`. **Filtros (na URL):** `polo`, `tipo`, `trilha` (`com` ou `sem`) e `ver` (o número
clicado). Não há filtro por responsável: o evento não tem responsável operacional nem tático no cadastro.

**A unidade é a trilha**, não o evento, e só entram as que se aplicam, dos eventos que ainda não terminaram (sem
Masterclass, cancelados e concluídos). As contas ficam em `modules/escala/domain/quadro.ts` (docs/07 §4.12).

- **Agora** (sem período): "Para criar" (liberada, sem ninguém), "Em preenchimento" (com gente, não enviada), "Não
  aprovadas" (a líder pediu correção) e "Aguardando liberação" (ainda sem prazo correndo, com a data da próxima).
  Cada trilha conta em um cartão só.
- **Pelo prazo de envio:** as mesmas trilhas a enviar em outro recorte (no prazo, em atenção, atrasadas), numa faixa
  com barra proporcional. Não soma com os cartões de cima.
- **No mês de hoje**, pela data em que a etapa foi feita (não pela data do evento): "Enviadas para aprovação" (com
  "N no prazo · N com atraso"), "Envio no prazo" (percentual, "7 de 8" e a comparação com o mês anterior) e "Voltaram
  para correção" ("N já reenviadas · N ainda com o time"). Cada trilha conta uma vez, pelo primeiro envio do mês; o
  reenvio depois da correção não conta de novo. Sem nada para medir, o percentual é "sem dados", nunca 0% nem 100%.
- **Lista:** clicar em qualquer número troca a lista de baixo pelos registros que formam aquele número (clicar de novo
  desfaz; o número escolhido vira um filtro com "x" no título da lista). Sem número, a lista traz todas as trilhas a
  enviar, a mais apertada primeiro. Colunas das trilhas: evento (período e cidade), trilha, situação (com o motivo
  quando não aprovada), "Enviar até", prazo ("Atrasada há 3 dias", "Vence amanhã", "Em 3 dias"), pessoas ("2 de
  avião" ou "5 pessoas · 11 de 23 vagas") e a ação (Montar, Continuar ou Rever escala). Zero pessoas na trilha sem voo
  é "Ninguém", nunca "0 pessoas". A dica só entra na trilha sem voo, e só quando as pessoas distintas do evento
  inteiro (com voo, sem voo e sem classificação) divergem das vagas preenchidas. A trilha com voo não tem essa dica. Nas listas do mês: quando, por quem, o
  prazo que valia e o resultado ("no prazo", "com 4 dias de atraso").

## 4.4 Dashboard · Tático (fase 4, 30/11/2026)

**Objetivo:** o que a líder aprova. **Rota:** `/dashboard/tatico`, com os mesmos filtros da §4.3.

- **Agora:** "Aguardando aprovação" (com há quantos dias a mais antiga foi enviada), "Vencem em até N dias" (N = dias
  de atenção das Configurações), "Aprovação atrasada" e "Em risco: ainda não enviadas".
- **Em risco** é um indicador à parte: trilha que ainda não foi enviada mas cujo prazo **da líder** já está em atenção
  ou vencido. Não dá para aprovar; aparece para a líder cobrar. Trilha com voo vazia não entra (é pendência de quem
  monta).
- **No mês**, pela data da decisão: "Aprovadas", "Aprovação no prazo" e "Não aprovadas" (com o motivo na lista).
- **Listas:** sem número escolhido aparecem as duas, "Aguardando aprovação" (o prazo mais apertado primeiro; colunas
  enviada em/por, "Aprovar até", prazo, pessoas (o mesmo texto da §4.3) e "Abrir aprovação") e "Em risco" (situação, "Aprovar até", prazo da
  líder e "Ver escala").

## 4.5 Dashboard · Agência (fase 4, 30/11/2026)

**Objetivo:** os pedidos de voo e de hospedagem com a agência. É uma tela **do time**: a agência continua só com a
área dela (§10.5) e não vê estes números. **Rota:** `/dashboard/agencia`; filtros `polo`, `tipo`, `ver` e o período.

**Período (início e fim).** Dois campos, `inicio` e `fim` (`AAAA-MM-DD`), inclusivos, no fuso `America/Sao_Paulo`.
O componente é `SeletorDePeriodo` (`app/(time)/_componentes/ui/seletor-de-periodo.tsx`); a validação é
`lerIntervalo` (`modules/indicadores/domain/intervalo.ts`, Zod na borda da página). Sem os dois campos, a tela
continua como era: pedidos dos eventos que ainda não terminaram. Com os dois válidos, a lista e os números passam
a contar só pedidos cujo evento **começa** nesse intervalo (`evento.dataInicio`, o dia em São Paulo). O recorte
"ainda vai acontecer" não se soma ao período, para um intervalo no passado não voltar vazio. A consulta usa
`>= inicio` e `<` o dia seguinte ao fim. Data inexistente, início depois do fim, só um dos lados, ou ano fora de
2020 até 31/12 do ano de hoje + 2: a tela avisa ("Esta data não existe. Use o formato do calendário." quando o dia
não existe), a lista fica em **AGORA** ("A lista mostra os eventos que ainda vão acontecer."). O alerta
continua visível (`role="alert"`). O foco só vai para ele quando a pessoa clica em "Aplicar período" e a data não
passa; um erro que já veio na URL não rouba o foco. "Limpar filtros" tira início e fim e remonta o seletor, então os
campos zeram e o erro some. "Aplicar período" troca a URL pelo roteador, sem recarregar o documento (`scroll: false`). O texto visível do
fuso é "Datas no horário de Brasília."; `America/Sao_Paulo` fica no `title`.

**Mês/ano nesta aba.** `periodo` e `ref` (o filtro da §4.1) não filtram a agência. Um link só com eles se comporta
como sem datas: eventos que ainda não terminaram. O único período daqui é `inicio` e `fim`. `lerIntervalo` recebe
`mesAno: false`. Custos e Voos, quando reutilizarem o seletor, podem passar `mesAno: true` para cair no mês/ano na
falta das duas datas; o filtro deles será pela **data do pedido** (`dataSolicitacao`). O repositório já recebe o
campo; esta tela manda `dataInicio`. "Limpar filtros" tira polo, tipo, início e fim. Não há consulta a mais: o
período entra no `WHERE` de `pedidosDaAgencia`, e os números saem das mesmas linhas. A aba Geral não lê `inicio`/`fim`.

- Faixa fixa no topo: "O prazo da agência ainda não foi definido. Por enquanto a tela mostra há quanto tempo cada
  pedido está aberto, sem marcar atraso." Quando o prazo existir, entram os avisos de atenção e de atraso.
- **Agora** (sem período: eventos que ainda vão acontecer, sem cancelados) ou **No período** (com início e fim):
  "Voos pendentes" (e quantos já emitidos), "Hospedagens pendentes" (e quantas reservadas), "Em andamento" e
  "Com impedimento". Pendente = pedido, ou alterado depois da emissão, esperando a agência. Os quatro números e a
  lista usam o mesmo recorte.
- "Pessoas com pedido pendente" (quem tem voo e hotel conta uma vez; na hospedagem contam os hóspedes dos quartos do
  pedido) e "Tempo em aberto" (média em dias e o mais antigo), contado da data da solicitação.
- **Lista vazia com período** (também com `ver` ativo): "Nenhum resultado com esses filtros.", "Não há pedidos em
  eventos que começam de {rótulo}." e "Limpar filtros". Sem período, o vazio continua o do recorte ("Nenhum voo
  esperando a agência.", etc.).
- **Lista**, o mais antigo primeiro: pedido (voo ida e volta, só ida, hospedagem), pessoa e rota (com o motivo do
  impedimento), evento, "Pedido em", "Aberto há" (com barra proporcional ao mais antigo), o que a agência disse
  (Aguardando, Em andamento, Com impedimento) e "Abrir pedido". Contas em `modules/indicadores/domain/agencia.ts`.

## 4.6 Dashboard · Geral: bloco "Escalas e logística dos eventos" (fase 4, 30/11/2026)

No topo da aba Geral, antes dos números do período. Conta **eventos distintos** entre os que ainda vão acontecer (sem
cancelados e sem Masterclass), com os filtros de polo e tipo da aba; o período da aba **não** entra nesses quatro:

| Cartão | Evento entra quando |
|---|---|
| Com escala pendente | alguma trilha que se aplica já liberou e ainda não foi aprovada |
| Com escala atrasada | alguma trilha tem o envio ou a aprovação fora do prazo |
| Com logística pendente | tem pedido de voo ou de hospedagem esperando a agência |
| Concluídos ("de N") | trilhas aprovadas, voos emitidos e hotel reservado (docs/07 §4.11) |

O mesmo evento pode aparecer em mais de um cartão; os cartões não se somam (o texto diz isso na tela). Clicar num
cartão abre, logo abaixo do bloco, os eventos daquele número, com as trilhas (estado e prazo) e a logística.

Embaixo, **cumprimento dos prazos no período da aba** (mês ou ano), pela data em que a etapa foi feita: "Envio no
prazo", "Aprovação no prazo" (percentual, "N de M" e barra) e "Etapas feitas com atraso" (envios e aprovações, que
continuam no histórico depois de resolvidos). Sem etapa no período: "sem dados". O resto da aba continua como na §4.1.

## 4.7 Avisos: o sino e a página (fase 5, 01/12/2026)

Aprovado pelo Vitor em 01/12/2026 (desenho na quarta fileira de `design/eventos-ui-ux-2026-11.figcraft`). Regras em
docs/07 §4.13.

- **O sino** fica no topo do menu lateral, ao lado do logo (no celular, na barra de cima), com o número de não lidos
  em vermelho. O rótulo para leitor de tela diz a conta ("Avisos: 3 não lidos"). Abre um painel lateral com os últimos
  8 avisos, em grupos **Hoje**, **Ontem** e **Antes**. Cada aviso tem ícone e cor do tipo, título, uma linha de detalhe e
  quando saiu; o não lido tem fundo azul claro e um ponto. No rodapé, "Ver todos os avisos" e "Marcar todos como lidos".
- **Abrir um aviso** marca como lido e leva para a tela onde se resolve (a escala, a fila de aprovação, o pedido em Voos
  ou o evento).
- **Página `/avisos`:** a lista inteira (até 100), com "Todos" e "Não lidos", filtro por assunto (prazos e liberação,
  envio e aprovação, agência e pedidos, evento) e o nome da ação em cada linha. Ao lado, o cartão "Quem recebe o quê".
  Vazio: "Nenhum aviso por enquanto. Eles aparecem aqui quando uma trilha libera, um prazo se aproxima ou algo muda."
- **Textos:** "Vence em 2 dias · IPR_POA_31 · trilha com voo" / "Prazo de envio: 03/12. Falta o voo de 1 pessoa.";
  "Envio atrasado · …" / "O prazo era ontem, 30/11. …"; "Para aprovar · …" / "Enviada por Juliana. Aprove até 08/12.";
  "Não aprovada · …" / "“motivo” O prazo de envio continua 29/11."; "Aprovada · …" / "Aprovada por Patricia. 4 voos
  foram para a agência."; "Impedimento na agência · SDC-000003" / "Diego Santana · CONF_POA_62 · “motivo”".
- **Configurações › Avisos** (`/configuracoes/avisos`, só a líder muda; `config.avisos`): uma linha por tipo, com
  quando sai, quem recebe e um interruptor. Embaixo, os três lembretes de prazo (os dias de atenção vêm dos prazos das
  trilhas) e a nota de que os avisos não vão por e-mail nem por WhatsApp.
- **Fora desta entrega:** o filtro por evento do desenho.
- **Fase 6:** entram "Reaberta · …" / "“motivo” Reaberta por Patricia. O prazo de envio continua 05/01."; "Revisar
  SDC-000004 · …" / "Olívia Nascente · Saiu da escala. Nada foi cancelado: decida entre alterar, cancelar ou manter.";
  "A data mudou · …" / "Era de 04/01 a 06/01, agora é de 11/01 a 13/01. Os prazos das etapas que faltam foram
  recalculados e 3 pedidos ficaram para revisar."; e, para a agência, "Pedido alterado pelo time · SDC-…", "Pedido
  cancelado pelo time · SDC-…" e "Evento cancelado · …" / "Não compre: 2 pedidos estão em revisão pelo time de eventos."

---

## 5. Evento (detalhe) — porta de entrada para montar a escala

**Objetivo:** reunir tudo de um evento em um só lugar; é para onde o Calendário, o Início e as listas levam.

**Rotas:** `/eventos/[eventoId]` (Resumo), `/escala`, `/comunicacao`, `/logistica`, `/custos`.

### Cabeçalho comum a todas as abas do evento

- Migalha: `Calendário › CONF_AM_60`.
- Título: nome curto ("Confronto 60") + código em fonte mono 14 px ao lado (`font-[var(--ds-font-mono)] text-[var(--ds-label-2)]`).
- Linha de informações (14 px, `text-[var(--ds-label-2)]`, separadas por "·"): `12/11 a 14/11 · Manaus (AM) · [Local do evento] · 180 pessoas esperadas`.
- Chip da situação da escala (`situacao-*`) à direita do título.
- Se o evento estiver cancelado: faixa de perigo "Este evento foi cancelado no IAM Control. A escala e as copys ficam só para consulta." e todas as abas em somente leitura.
- Abas (3.8): **Resumo | Escala | Comunicação | Logística | Custos**. Contadores: Escala "18 de 22", Comunicação "3 bloqueadas" (atenção), Custos "4 para auditar".

### Aba Resumo — layout

Grade `lg:grid-cols-3 gap-3`:

1. **Andamento** (cartão largura total, primeiro): linha de 6 etapas — Vagas → Escala → Aprovação → Comunicação → Logística → Custos.
   Cada etapa: ícone de situação (`CircleCheck` feita, `CircleDot` iniciada, `Circle` não começou, `TriangleAlert` com pendência) + nome + detalhe ("2 de 3 vagas · 1 pessoa", "Aprovada em 05/11", "3 copys bloqueadas"). Sem gente na escala o detalhe fica só "2 de 3 vagas", sem "0 pessoas" e sem a palavra "preenchidas". As pessoas são distintas: quem está em duas funções conta uma vez. As vagas continuam somadas por função.
   Implementar como `<ol>` com o estado em texto (`sr-only` "concluída", "iniciada"…; "em andamento" fica só para a situação da escala, no chip do cabeçalho). A etapa com pendência é link para a aba.
   Botão primário à direita do cartão, conforme a etapa atual: "Montar escala" / "Continuar escala" / "Ver aprovação" / "Ir para Comunicação".
2. **Dados da turma** (2/3): somente leitura, ícone `Lock` + "Vem do IAM Control. Atualiza a cada 30 minutos (última: 28/10 às 19:30)."
   Lista de definição (`dl`) em 2 colunas: Tipo, Edição, Código, Polo, Datas, Local, Meta da turma, Inscritos ativos, Situação no IAM Control.
3. **Público e fila** (1/3), editável, salva ao sair do campo (3.6 e 3.12):
   - "Expectativa de público" — com origem `MANUAL`, a ajuda é: "A sincronização preenche com o maior entre a meta e os inscritos ativos. Se você corrigir, o número fica o que você informou e deixa de atualizar sozinho. Muda a sugestão de líderes." Com origem `META` ou `INSCRITOS`, a ajuda continua: "Vem do IAM Control (o maior entre a meta e os inscritos ativos). Corrija se souber de um número melhor. Muda a sugestão de líderes."
   - "Pessoas na fila" (só Confronto) — ajuda: "Usada para calcular as vagas de pai e mãe (1 a cada 15 pessoas)."
   - Depois de salvar, se mudar a sugestão de vagas e a escala já tiver número confirmado: faixa de atenção "A sugestão de vagas mudou: Staff líder agora é 8 (antes 7). Revise em Escala." + link "Revisar vagas". Escalar ou tirar DJ, fotógrafo, social media ou palestrante também muda a sugestão de Staff; o número confirmado fica, e a escala mostra a faixa.
4. **Vagas sugeridas** (largura total): acima da tabela, quando há gente, "17 pessoas na escala. Cada função abaixo continua com as vagas dela." Escala vazia omite essa frase. Quem está em duas funções conta uma vez. Tabela simples Função | Sugerido | Confirmado | Preenchidas (esta coluna continua por função). Rodapé: link "Abrir escala".

> **Escala e logística (fase 3, 30/11/2026, aprovado pelo Vitor no FigCraft).** Logo abaixo de Andamento, um cartão de
> largura total diz se o evento está **concluído**: "O evento fica concluído com as trilhas aprovadas, os voos emitidos
> e o hotel reservado." Três linhas, cada uma com círculo vazio ou check verde, o que falta e o link:
> **Escala** ("Falta aprovar a trilha sem voo." / "As trilhas estão aprovadas." · "Ver escala"), **Voos** ("1 de 4 voos
> emitidos. Falta a agência emitir os demais." / "Os 2 voos estão emitidos." / "Ninguém da escala vai de avião." · "Ver voos") e
> **Hotel** ("6 pessoas precisam de hotel; 0 com reserva registrada pela agência." / "… e todas têm reserva registrada
> pela agência." / "Ninguém precisa de hotel." / "Evento marcado como sem hospedagem." · "Ver hospedagem"). No canto, o chip **"Concluído"** (verde) ou
> **"Faltam N de 3"** (laranja). Na Masterclass (sem trilhas) a linha Escala diz "Escala concluída." ou "Falta concluir
> a escala."; evento cancelado não mostra o cartão.

> **Exceções (fase 6, 01/12/2026, aprovado pelo Vitor no FigCraft).** Antes de Andamento, quando houver:
> - **"A data deste evento mudou em 01/12 às 01:06"** (faixa laranja): "Era 04/01 a 06/01. Agora é 11/01 a 13/01 (veio
>   do IAM Control). As aprovações da líder continuam valendo; os prazos das etapas que faltam foram recalculados."
>   Embaixo, a tabela **Prazos das trilhas** (Trilha | Etapa | O prazo era | Prazo novo | Situação): etapa já feita
>   mostra "Feita em dd/mm" e "no prazo" ou o atraso, sem prazo novo; a que falta mostra o prazo antigo riscado, o
>   novo e o chip do prazo. A faixa fica enquanto houver pedido para revisar por causa da data, ou por 30 dias.
> - **"N pedidos para revisar"** (§10.6), só com os pedidos deste evento.
> - Evento cancelado: a faixa vermelha do cabeçalho passa a dizer "Os pedidos que estavam com a agência ficam marcados
>   para revisar no Resumo: nada é cancelado sozinho."

### 5.1 Trilha em etapas (02/12/2026, aprovado pelo Vitor no FigCraft)

Desenho na sexta fileira de `design/eventos-ui-ux-2026-11.figcraft`. Regras em docs/07 §4.18. Vale para eventos;
Masterclass continua com as abas.

- **O passo a passo fica no lugar das abas**, no alto de todas as telas do evento: uma bolinha por etapa, com o check
  nas concluídas, o número na que está aberta (laranja quando depende da agência ou de corrigir algo) e o cadeado nas
  que ainda não abriram. Embaixo de cada uma, o nome e uma linha: "Concluída em 05/01", "Em andamento", "Com a líder",
  "3 de 4 emitidos", "Libera em 19/01", "Abre depois de Escala". **Sempre numa linha só (03/12/2026, pedido do Vitor
  olhando a produção):** com gente de avião são oito bolinhas, Vagas, Escala, Aprovação, Escala de avião, Aprovação do
  avião, Voos, Comunicação e Logística. O desenho com as duas frentes lado a lado (Avião em cima, Local embaixo) saiu.
- **Quem vai de avião não sai da tela da Escala (03/12/2026).** O bloco da equipe da etapa Escala lista todo mundo,
  por função; quem vai de avião aparece com o selo **"De avião"**, e o título soma as duas partes ("Escala · 21
  pessoas" e o chip "4 de avião"). Uma faixa no bloco explica: "4 pessoas vão de avião e continuam nesta lista, com o
  selo “De avião”. O voo de cada uma é preenchido na etapa Escala de avião, que a líder aprova à parte." com o link
  **"Preencher voos"**. Tirar a pessoa e mudar o deslocamento dela seguem a trava da escala de avião. A etapa **Escala
  de avião** é onde se preenche o voo e se envia para a líder; ela tem prazo próprio e não espera a Escala.
- **Resumo do evento** e **Custos** viram dois botões no canto do cabeçalho. No Resumo, o cartão "Andamento" e o
  "Escala e logística" dão lugar a "Trilha do evento": quantas etapas concluídas, a etapa atual, as outras
  etapas abertas e o botão "Ir para a etapa …".
- **Cada etapa é uma tela**, nas rotas de sempre com `?etapa=`: Vagas, Escala de avião, Aprovação do avião, Escala e
  Aprovação em `/escala`; Voos e Logística em `/logistica`; Comunicação em `/comunicacao`. Abrir a rota sem etapa leva
  para a etapa em que o evento está. A tela mostra só o que é da etapa (as vagas; a equipe daquela frente; os voos; o
  hotel).
- **No alto da etapa:** "Etapa 2 de 5", o nome, o prazo ("Prazo: 03/12 · amanhã") ou "Concluída" / "Ainda não abriu", e
  uma frase do que se faz ali. Depois, o cartão **"Para concluir esta etapa"** com os itens conferidos e a contagem
  ("2 de 3").
- **Etapa que ainda não abriu:** cadeado, "Esta etapa abre depois de Escala" (ou "com as duas aprovações"), a lista do
  que falta antes com "Ir para …". Em Voos e Logística, a nota de que dá para adiantar o pedido de voo e o hotel.
- **No fim da etapa:** "Etapa anterior: …" e "Próxima etapa: …"; se a próxima ainda não abriu, a frase com o cadeado.
- **Lista de Escalas (§6.1):** duas colunas novas antes de Vagas. **Trilha**: as etapas em bolinhas (feita = cheia com
  check, aberta = contorno com ponto, travada = contorno apagado; laranja se em atenção, vermelha se atrasada), com
  "N de M concluídas" embaixo; evento com avião mostra as oito etapas na mesma linha, como na tela do evento.
  **Etapa atual**: o nome da etapa e o prazo ("até 03/12 · amanhã", "era até 01/12 · atrasado há 1 dia", "libera em
  12/12") e, se houver, "também aberta: Voos"; "Concluído" em verde quando tudo tem check. Masterclass e evento cancelado
  mostram "—".
- **Nomes na tela:** "trilha" é só o caminho de etapas do evento. Onde antes se lia "trilha com voo" e "trilha sem voo"
  (ou "Com voo" / "Sem voo") agora se lê **"escala de avião"** e **"escala"**: títulos dos blocos, botões ("Aprovar
  escala de avião", "Reabrir escala"), confirmações, toasts ("Escala de avião enviada para aprovação."), fila da líder,
  avisos ("Para aprovar · IPR_POA_36 · escala de avião"), Painel de controle ("IPR_POA_36 · escala de avião · enviar",
  "Escalas a enviar") e Dashboard (filtro "Escala": "De avião e as demais" / "Escala de avião" / "Escala"). As seções
  mais antigas deste documento ainda usam os nomes de antes; vale o que está aqui.
- **Evento concluído** (Dashboard · Geral e aviso): todas as etapas da trilha com o check, inclusive a Comunicação.

### Estados

- **Carregando:** esqueleto do cabeçalho + cartões.
- **Evento não encontrado** (id inválido ou apagado): página `not-found` — "Evento não encontrado. Ele pode ter sido removido do IAM Control." + "Voltar ao calendário".
- **Sem código** (pendência da sincronização): faixa de atenção "Este evento está sem código: falta a edição ou o polo no IAM Control. Corrija lá; o código aparece na próxima sincronização."
- **Masterclass/Imersão sem regra de vagas:** em Vagas sugeridas, "Este tipo de evento ainda não tem regra de vagas. Monte a escala digitando o número de cada função ou crie a regra em Configurações." + link.
- **Erro ao salvar público/fila:** erro no campo "Não foi possível salvar. Tente de novo." e o valor digitado é mantido.

### Acessibilidade

- `dl` com `dt`/`dd` para os dados da turma; campos editáveis com rótulo e ajuda ligados.
- Ao chegar com `#fila` (vindo do Início), o foco vai para o campo "Pessoas na fila".

---

## 6. Escalas

Três telas: **lista** (entre eventos), **montar escala** (de um evento) e **aprovação** (fila da líder).

```mermaid
stateDiagram-v2
  [*] --> SemEscala
  SemEscala --> EmAndamento: Começar escala
  EmAndamento --> AguardandoAprovacao: Enviar para aprovação
  AguardandoAprovacao --> Aprovada: Aprovar (registra data e hora)
  AguardandoAprovacao --> Devolvida: Devolver (comentário opcional)
  Devolvida --> AguardandoAprovacao: Reenviar
  Aprovada --> Comunicada: todas as copys marcadas como enviadas
```

### 6.1 Lista de escalas

**Objetivo:** ver em que pé está a escala de cada evento e abrir a que precisa de trabalho.

**Rota:** `/escalas` (filtros na URL: `situacao`, `polo`, `tipo`, `periodo`, `busca`, `masterclass`; a visão, blocos ou lista, fica em cookie e não na URL).

**Layout:**
1. Cabeçalho: "Escalas" / subtítulo "Monte e acompanhe a escala de cada evento." Ação secundária à direita: "Fila de aprovação" com contador (pílula) → `/escalas/aprovacao`.
2. Barra de filtros, logo abaixo do cabeçalho (02/12/2026, pedido do Vitor: antes ficava depois dos cartões "Precisa de ação"): busca por código ou nome; seletores Polo, Tipo e Período ("Próximos 30 dias" padrão, "Próximos 60 dias", "Próximos 90 dias"). Na linha de baixo, atalhos de situação **"A montar (N) | Aguardando aprovação (N) | Não aprovadas (N) | Aprovadas (N) | Comunicadas (N) | Todas (N)"**, os atalhos **"Sem Masterclasses | Mostrar Masterclasses"** e, à direita, a troca de visão.
   "A montar" = sem escala + em andamento. Masterclasses ficam escondidas por padrão.
   **Troca de visão: "Blocos | Lista"** (`AlternarVisao`): dois botões com ícone e texto num grupo (`role="group"`, `aria-pressed` no ativo, 40 px de altura). As duas visões mostram **os mesmos eventos**, com os mesmos filtros; só muda a forma. Abre em blocos; a escolha fica no cookie de preferência `escalas_visao` (um ano, só em `/escalas`), lido no servidor, para a tela já abrir na última visão usada sem piscar.
   A seção fixa "Precisa de ação" (cartões "Escalas a montar · Eventos" e "· Masterclass", com regra própria de 30 dias) saiu da tela: o que falta montar é o atalho "A montar (N)", em qualquer das duas visões. Escala não aprovada fica no atalho "Não aprovadas".
3. Visão em **blocos**: um grupo "Eventos" e, com "Mostrar Masterclasses", um grupo "Masterclass", cada um com contador (grupo sem evento não aparece; os dois lado a lado em tela larga, um embaixo do outro em tela estreita). Cada bloco é clicável por inteiro e abre a escala do evento: nome curto (link), código, chip da situação, **Início**, **Término**, local (quando houver) e vagas preenchidas. Grade `sm:grid-cols-2` (`xl:grid-cols-3` quando há um grupo só). Ordem: data mais próxima primeiro.
4. Visão em **lista**: tabela (ordem: data mais próxima primeiro):

| Coluna | Conteúdo |
|---|---|
| Evento | Nome curto (link para `/eventos/[id]/escala`) + código em 12 px abaixo |
| Datas | `12/11 a 14/11` |
| Polo | código |
| Vagas | barra de progresso fina (`h-1.5 rounded-full bg-[var(--ds-fill-3)]` com preenchimento `bg-[var(--ds-brand)]`) + "18 de 22" (o texto é o que vale; a barra é `aria-hidden`) |
| Situação | chip `situacao-*` |
| Ação | botão pequeno: "Começar escala" (sem escala) / "Continuar" (em andamento, devolvida) / "Ver" (demais) |

**Estados:**
- Vazio de verdade (nenhum evento no período): "Nenhum evento nos próximos 30 dias." + "Ver próximos 90 dias".
- Vazio por filtro: "Nenhuma escala com esses filtros." + "Limpar filtros".
- Carregando: 8 linhas de esqueleto. Erro: padrão.

### 6.2 Montar escala

**Objetivo:** confirmar o número de vagas de cada função, preencher com as pessoas sugeridas e enviar para aprovação.

> **Por trilha (30/11/2026, aprovado pelo Vitor no FigCraft).** Nos eventos (não na Masterclass) a tela passa a ter:
> - **Prazos desta escala**, acima das vagas: um cartão por trilha (Com voo, Sem voo) com o estado e os três marcos em
>   linha do tempo (Liberada, Enviar para aprovação até, A líder aprova até). Etapa feita mostra o dia e "no prazo" ou
>   "com N dias de atraso"; a que falta mostra o prazo em cinza (no prazo), laranja (até 2 dias) ou vermelho (atrasado).
> - **Equipe em dois blocos**, um por trilha, cada um com as pessoas por função, o chip do estado, o chip do prazo e o
>   seu botão: "Enviar para aprovação" (quem monta), "Não aprovar" e "Aprovar trilha" (a líder) ou "Reabrir trilha".
>   **A barra fixa "Enviar para aprovação" deixou de existir nos eventos.** Colunas novas: "Sai de" (cidade do
>   cadastro) e, no bloco com voo, "Pedido de voo".
> - **Reabrir a trilha aprovada (fase 6, 01/12/2026, aprovado pelo Vitor no FigCraft).** "Reabrir trilha" abre a
>   confirmação "Reabrir a trilha com voo?" com o **Motivo (obrigatório)** ("Fica no histórico e vai no aviso para o
>   time."; sem ele: "Escreva o motivo.") e, quando a trilha tem pedido na agência, o quadro **"Já está com a
>   agência"**: uma linha por pedido (referência, pessoa e "Comprado", "Em andamento", "Com impedimento" ou "Aguardando
>   a agência") e a frase "Reabrir não cancela nenhum pedido. Se alguém sair da escala, o pedido dela ganha a marca
>   “Revisar”, e o time decide o que fazer com ele." Depois de reaberta, o bloco da trilha mostra o chip **"Alterada
>   depois da aprovação"** e a faixa "Trilha reaberta em 01/12 às 01:08 (Patricia). “motivo” O prazo de envio continua
>   o mesmo: 05/10. A líder aprova de novo depois das mudanças." Somem quando a líder aprova de novo.
> - **Quem sai deixa o pedido para revisar.** Tirar da escala (ou trocar de avião para outro deslocamento) alguém com
>   voo pedido avisa no toast ("Olívia Nascente saiu da escala. O pedido de voo SDC-000004 ficou para revisar em
>   Voos.") e o bloco com voo ganha "1 pedido de voo para revisar", com "Abrir em Voos ›".
> - Bloco **com voo**: só as funções com alguém de avião; embaixo, um atalho por função com vaga aberta
>   ("Adicionar quem vai de avião em: Líder · 5 vagas"), que abre o painel já marcando Avião. Sem ninguém, oferece
>   "Este evento não precisa de voo".
> - Trilha **aprovada** fica recolhida e travada ("Ver pessoas"). Trilha **não aprovada** mostra o motivo e lembra que
>   o prazo de envio é o mesmo.
> - Trilha **ainda não liberada** e vazia fica recolhida, com "Montar antes da liberação" (decisão: é permitido
>   adiantar; só não há prazo correndo).
> - Pessoa **sem deslocamento** aparece em destaque no bloco sem voo, com o botão "Vai de avião"; a faixa no topo
>   avisa quantas faltam classificar. (O botão "Não vai" do desenho não entrou: para dizer que não vai de avião basta
>   escolher o meio de transporte.)
> - Enviar com vaga aberta ou gente sem deslocamento pede confirmação, como antes.
> O resto desta seção (vagas, painel de sugestões, remover) continua valendo; onde diz "a escala", leia "a trilha".
>
> **Voo de quem vai de avião (fase 3, 30/11/2026, aprovado pelo Vitor no FigCraft).** No bloco com voo a coluna
> "Pedido de voo" virou **"Voo"**, com uma destas situações por pessoa:
> - **"Falta o voo"** (laranja) + botão **"Preencher voo"**: abre o painel "Voo de {nome}" com Sai de, Chega em, Ida,
>   Horário da ida, Volta, Horário da volta, "Só a ida (sem voo de volta)" e "Observação para a agência (opcional)". Vem
>   preenchido com a sugestão (cidade do cadastro, cidade do evento, ida na véspera, volta no último dia) e o aviso
>   "Sugestão: … Confira e ajuste.". Rodapé: "A agência só recebe este voo depois que a líder aprovar a trilha com voo."
> - **"Previsto · ida 07/03 · volta 10/03"** + "Editar" (o mesmo painel, com "Remover voo previsto").
> - Com pedido: **"SDC-000012 · aguardando a agência"**, **"· em andamento na agência"**, **"· com impedimento"** (em
>   vermelho, com o motivo que a agência escreveu embaixo) ou **"· emitido"** (verde).
>
> **Enviar a trilha com voo exige o voo de todo mundo**: enquanto faltar, o botão fica desligado com "Preencha o voo de
> {nomes}." Com a trilha na mão da líder ou aprovada, o voo previsto fica travado como o resto da trilha. Rodapé do
> bloco: "Ao aprovar, a líder manda para a agência o voo previsto de quem ainda não tem pedido. Quem já tem pedido
> continua com o mesmo pedido." O pedido de voo avulso (Voos › Novo pedido) continua existindo para pedir antes da escala.

**Rota:** `/eventos/[eventoId]/escala`. Atualiza ao vivo (Realtime) e **salva cada ação na hora** (não há botão "Salvar").

**Layout (de cima para baixo):**

1. **Cabeçalho do evento** (seção 5) com a aba "Escala" ativa. Abaixo do título, à direita: `IndicadorDeSalvamento` + `AoVivo`.
2. **Faixas de pendência** (só quando houver), antes de tudo:
   - Confronto sem fila: atenção — "Falta o número de pessoas na fila. Sem ele, as vagas de pai e mãe não são sugeridas." + ação "Informar fila" (abre campo inline).
   - Sem expectativa de público: atenção — "Falta a expectativa de público. Sem ela, as vagas de líderes não são sugeridas." + "Informar público".
   - Staff com fórmula e sem sugestão (mesmo com a linha já criada): atenção — "Não foi possível calcular a sugestão de Staff. Recarregue a página. Se continuar, avise o time." + ação "Recarregar", no mesmo lugar do "Informar fila".
   - Não aprovada (no código, DEVOLVIDA): informação — "A líder não aprovou esta escala em 06/11 às 10:12." + comentário entre aspas, se houver. Some depois de reenviar.
   - Aprovada: informação — "Escala aprovada em 05/11 às 16:40." Trocar gente depois da aprovação é **reabrir a trilha** (fase 6, abaixo): a trilha reaberta mostra "Alterada depois da aprovação".
3. **Vagas por função** (`h2`, cartão com tabela). A ordem das linhas, da equipe e de "+ Adicionar função" é a ordem de
   exibição (treinador, palestrante, coordenação, líder do evento, líder, DJ, social media, fotógrafo, staff líder, staff;
   as demais por nome), não a ordem em que a vaga foi criada nem a ordem de cálculo da regra:

| Coluna | Conteúdo |
|---|---|
| Função | nome da função |
| Sugerido | "sugerido 8" em 13 px `text-[var(--ds-label-2)]`, com ícone `Info` que explica a regra no foco/hover ("Público 180 ÷ 25, arredondado para cima"). Staff com fórmula mostra o texto "Descontou N pessoa(s) já escalada(s) como DJ e Fotógrafo. A sugestão não fica abaixo de 0." (N em pt-BR; só as funções com alguém aceito; sugerida e convidada não entram; a mesma pessoa aceita em duas funções conta uma vez, escolha provisória). O campo de vagas aponta esse texto com `aria-describedby`. Sem sugestão, a célula e a faixa dizem para recarregar. Número confirmado diferente ganha destaque na linha e a faixa (`aria-live`) com os números em pt-BR. Staff do Confronto: "sem sugestão" |
| Vagas | campo numérico com botões − e + (`aria-label="Diminuir vagas de Staff líder"`), largura 120 px. Começa com o sugerido; Staff do Confronto começa vazio |
| Número confirmado | checkbox "Confirmar" (`aria-label="Confirmar 8 vagas de Staff líder"`). Ao mudar o número depois de confirmar, a confirmação é desfeita e o campo pede de novo |
| Horário | "08:00–18:00" + selo neutro "provisório" (enquanto a regra de horário não estiver definida) |
| Preenchidas | "6 de 8" |

   Rodapé do cartão: "+ Adicionar função" (botão texto) → painel lateral com a lista de funções e o campo de número. A lista é a interseção das funções ativas com `funcoes_habilitadas` do tipo (ADR 0013), na ordem de exibição; o servidor recusa função fora dela. Enquanto a coluna não vier no `SELECT` do tipo, o painel continua com as funções ativas. **Sem campo "Dia"** (26/11/2026): a função acrescentada vale para o evento inteiro, com o mesmo número de vagas.
   Evento de vários dias: por padrão cada função vale para todos os dias. Link por linha "Ajustar por dia" expande sub-linhas `12/11`, `13/11`… com o mesmo campo de vagas.
   Uma ação no cabeçalho do cartão: "Confirmar todas as sugestões" (secundário) — confirma de uma vez as funções que têm sugestão e não foram alteradas; **não** confirma Staff do Confronto.

4. **Equipe** (`h2`, com o atalho **"Montar quartos"** à direita do título: leva para a Hospedagem daquele evento, `/logistica/hospedagem?evento=…`, onde quem foi marcado com Hotel é distribuído em quartos, §10.2; **as caronas ficam nesta mesma tela, logo abaixo da equipe**, §10.3), uma seção por função (ordem da tabela de vagas), cada uma num cartão com título "Staff líder · 6 de 8" e tabela:

| Coluna | Conteúdo |
|---|---|
| Pessoa | nome (link para a ficha em nova aba, com ícone e `aria-label` "abre em nova aba") + selo "Trainee" quando o nível for TRAINEE ou "Não habilitado" quando a pessoa não tem a função (não vale para cargo do evento, como Pai / mãe). Abaixo do nome: chip "Também: DJ" (outras funções no evento) e chip de atenção "Também em MC_POA_POA" (conflito de agenda) |
| Distância | "32,4 km" |
| Deslocamento | seletor compacto: Não definido, Carro próprio, Carona, Carro da IAM, Uber, Ônibus, Avião (Moto, A pé e Não se aplica saíram em nov/2026) |
| Montagem | caixa de seleção: a pessoa participa da montagem |
| Hotel | caixa de seleção: a pessoa vai precisar de hotel. É a lista de quem a Hospedagem aloca em quarto (seção 10.2). Com a pessoa já num quarto, desmarcar é recusado: "Tire a pessoa do quarto em Hospedagem antes de desmarcar o hotel." |
| (remover) | só o ícone de lixeira (`aria-label` "Remover [nome] da escala"), com confirmação |

   **Não existe coluna de situação:** quem está na escala conta como confirmado (decisão de nov/2026). A pessoa entra já como `ACEITA`; a tela não mostra nem pede "confirmou / aguardando / não pode", e não há mais campo de observação.
   Deslocamento, montagem e hotel salvam ao mudar. Deslocamento e hotel são da pessoa no evento: em quem tem duas funções, valem para as duas linhas.
   Remover: quem nunca recebeu copy some da escala; quem já foi avisada fica guardada como removida, e a confirmação lembra de avisar a pessoa. Depois de aprovada, remover exige reabrir a escala.
   Dados antigos de quem saiu (não pode / removida) aparecem numa linha discreta abaixo da tabela: "Saíram desta função: [Staff 12] (não pode: motivo); [Staff 15] (removida)."
   Vagas ainda abertas aparecem como linhas tracejadas no fim de cada função: "Vaga aberta" + botão primário pequeno **"Adicionar pessoa"** (abre o painel de sugestões).

5. **Barra de ação fixa** (3.12):
   - À esquerda, resumo em texto: "18 de 22 vagas preenchidas · 17 pessoas · 1 função sem número confirmado". Cada segmento fica numa linha só (`whitespace-nowrap`); a quebra, se houver, é no " · ". Sem gente, o segmento de pessoas some (nunca "0 pessoas"). Quando o número de pessoas e o de vagas preenchidas divergem, o resumo tem `title` "Quem está em duas funções preenche as duas vagas e conta uma vez no total de pessoas."
   - À direita: primário **"Enviar para aprovação"** (em andamento) ou "Reenviar para aprovação" (não aprovada). **Masterclass não passa por aprovação** (26/11/2026): o botão é **"Concluir escala"**, com as mesmas conferências, e a escala já fica aprovada ("Escala concluída. Masterclass não passa por aprovação: já dá para comunicar."); no histórico aparece "Concluída, sem aprovação (Masterclass)".
   - Fica com `aria-disabled` e o motivo visível enquanto houver função sem número confirmado: "Confirme o número de vagas de: Staff." (a lista é link e leva ao campo).
   - Se houver vaga aberta, o envio é permitido com confirmação: "Enviar com 4 vagas abertas? A líder vai ver quais funções estão incompletas." (Enviar mesmo assim / Continuar montando).
   - Depois de aprovada a barra mostra só o resumo + link "Ir para Comunicação".

6. **Histórico da escala (N)** (só quando há registro): cartão no fim da página, fechado. O título é o botão que expande (`SecaoRecolhivel`, §3.14) e N é o tamanho da lista já carregada. Cada linha: ação, data e hora, quem fez e o comentário, quando houver.

**Painel lateral "Adicionar pessoa"** (520 px):
- Título: "Adicionar pessoa" / subtítulo "Staff líder · 12/11 a 14/11 · 2 vagas abertas".
- Linha de explicação: "Ordem: quem disse que pode, função habilitada, mais perto do evento e quem serviu há mais tempo."
- Busca por nome + filtros em chips: "Só quem disse que pode" (ligado por padrão quando há enquete), "Só habilitados nesta função".
- Lista (cartões compactos em `ul`, não tabela — cada item tem várias informações e uma ação):
  ```
  [Staff 07]                                        [Adicionar]
  Pode (chip sucesso) · Habilitado · 18,2 km · 25 min
  Último evento: 14/09 (CONF_AM_58) · 2 eventos nos últimos 90 dias
  Desempenho: em breve        ← espaço reservado, 12 px label-2 (some se a equipe preferir)
  ```
  - Disponibilidade: "Pode" (sucesso), "Não respondeu" (neutro), "Não pode" (perigo).
  - Função: "Habilitado", "Trainee" (neutro), "Não habilitado" (atenção).
  - Sem endereço no mapa: "Distância desconhecida" (neutro).
- Quem disse que não pode fica no fim, num grupo recolhido "Disseram que não podem (4)". Adicionar alguém desse grupo pede confirmação: "[Staff 12] disse que não pode neste evento. Adicionar mesmo assim?"
- Ao adicionar: a pessoa sai da lista, o contador "2 vagas abertas" diminui e o toast diz "[Staff 07] adicionada em Staff líder." com "Desfazer". O painel continua aberto até preencher as vagas ou fechar.
- Escolher os dias: se o evento tem mais de um dia, cada item tem "Todos os dias" marcado; "Escolher dias" abre checkboxes.

- **Cargo do evento** (Pai / mãe no Confronto): não é função da pessoa, então qualquer staff pode ocupar. O painel troca a linha de explicação ("Pai / mãe é um cargo deste evento: qualquer pessoa do staff pode ocupar…"), não mostra "Habilitado / Não habilitado" e esconde o filtro "Só habilitados nesta função".

**Painel "Registrar resposta":** saiu da tela em nov/2026, junto com a coluna de situação. Para tirar alguém que avisou que não pode, use a lixeira (reabrindo a escala, se já estiver aprovada).

**Remover da escala:** confirmação "Remover [Staff 07] da escala?" — texto: "A vaga volta a ficar aberta." Se a copy já tinha sido enviada: "A copy já foi enviada para essa pessoa. Avise que ela saiu da escala." Botão "Remover".

**Estados da tela:**
- Carregando: esqueleto da tabela de vagas + 3 cartões de equipe.
- **Sem escala ainda** (vagas não geradas e tipo sem regra): estado vazio no lugar das vagas — "Este evento ainda não tem vagas." / "Adicione as funções e o número de vagas para começar." + primário "Adicionar função".
- **Sem sugestões** no painel: "Nenhuma pessoa encontrada para Staff líder." + "Mostrar pessoas não habilitadas" / "Limpar filtros".
- **Erro ao salvar uma ação:** toast de erro "Não foi possível adicionar [Staff 07]. Tente de novo." e a lista volta ao estado anterior.
- **Somente leitura:** evento cancelado ou concluído (campos viram texto, sem ações).
- **Aguardando aprovação:** quem monta ainda pode mexer? Hipótese: sim, mas a faixa avisa "Esta escala está com a líder. Mudanças agora aparecem para ela na aprovação."

**Acessibilidade:**
- Campos de vagas com rótulo completo (`aria-label` com a função); os botões − e + têm `aria-label` e o valor novo é anunciado.
- As tabelas de equipe têm `caption` `sr-only`: "Equipe de Staff líder: 6 de 8 vagas preenchidas".
- Mudanças vindas de outra pessoa (ao vivo) anunciadas em `aria-live="polite"`, sem tirar o foco.
- O motivo do botão desabilitado é texto visível e ligado ao botão.

**Responsividade (1280 px):** tudo em uma coluna; tabelas da equipe com 6 colunas cabem em ~972 px; o painel lateral cobre a tela por cima (não espreme a escala). Abaixo de 1024 px, a coluna Distância vai para baixo do nome.

### 6.3 Aprovação (fila da líder)

**Objetivo:** a líder revisa as escalas enviadas e aprova ou não aprova (26/11/2026: "devolvida" passou a se chamar **"não aprovada"** em todas as telas; no código e no banco continua DEVOLVIDA). **Só escalas de evento chegam aqui: Masterclass não passa por aprovação** (§6.2). Aprovar **só registra** (data e hora; com login, quem aprovou).

**Rota:** `/escalas/aprovacao`.

> **Por trilha (30/11/2026, aprovado pelo Vitor no FigCraft).** A fila passa a ter **um cartão por trilha enviada**, o
> prazo de aprovação mais apertado primeiro, com: selo da trilha, evento e código, período e cidade, quem enviou e se
> foi no prazo, as pessoas por função (na ordem de exibição, não a função com mais gente primeiro) e os pontos de
> atenção (vagas abertas ficam com a trilha sem voo; voo sem pedido, com a com voo). No topo, três números: aguardando
> aprovação, atrasadas e vencendo em até 2 dias. No fim, **"Ainda não
> enviadas"**: trilhas liberadas, com gente, cujo envio está vencendo ou vencido, com o prazo da líder. **Não aprovar
> pede o motivo** (obrigatório, até 500 caracteres) e o diálogo lembra que o prazo de envio não recomeça.
>
> **"Ao aprovar, vai para a agência" (fase 3, 30/11/2026).** O cartão da trilha **com voo** ganhou um bloco azul com o
> que a aprovação manda: uma linha por voo previsto (nome, "Goiânia (GO) → Vitória (ES)", "ida 25/02 · volta 28/02"),
> "Já com pedido de voo: {nomes}" (e quantos emitidos), "Sem voo preenchido, ficam sem pedido: {nomes}" (só em trilha
> enviada antes de o voo ser exigido) e, se houver, "Hotel: N pessoas desta trilha precisam de hotel. O pedido de
> hospedagem continua sendo feito em Hospedagem." Sem voo novo: "Nenhum pedido novo: todo mundo desta trilha já tem
> pedido de voo." Por isso **"voo sem pedido" deixou de ser ponto de atenção na fila**. Ao aprovar, o toast diz quantos
> pedidos foram para a agência ("Trilha com voo de IPR_VIX_33 aprovada. 3 pedidos de voo foram para a agência.").

**Layout:**
1. Cabeçalho: "Aprovação de escalas" / "Escalas enviadas para a líder aprovar. Aprovar só registra; nada é enviado às pessoas."
2. Lista de **cartões** (um por escala, ordem: evento mais próximo primeiro). Cartão:
   ```
   Confronto 60 · CONF_AM_60                         [Ver escala] [Não aprovar] [Aprovar]
   12/11 a 14/11 · Manaus · enviada em 04/11 às 18:20
   Vagas: 22 de 22 preenchidas
   Pontos de atenção:
     ⚠ 2 vagas abertas em Staff (atenção)
     ⚠ 1 pessoa disse que não pode e ainda está na escala
     ⚠ 3 pessoas sem PIX no cadastro (o custo delas trava no financeiro)
     ⚠ 2 pessoas vão de avião e ainda sem voo
     ℹ 1 trainee em Staff líder
   ```
   Pontos de atenção em `ul`, cada um com ícone + texto + link para a linha na Montar escala. Sem pontos: "Nenhum ponto de atenção." com `CircleCheck`.
3. **Ver escala** abre `/eventos/[id]/escala` em modo revisão: a barra de ação fixa troca para "Não aprovar" e "Aprovar". O cartão da fila é clicável por inteiro e abre a escala.

**Ações:**
- **Aprovar** (primário): sem modal (é reversível). Toast "Escala CONF_AM_60 aprovada." + "Desfazer" (10 s). O cartão sai da fila.
- **Não aprovar** (perigo, contorno): modal "Não aprovar a escala CONF_AM_60?" — texto: "Quem montou vai ver seu comentário e poderá reenviar." Campo "Comentário (opcional)" (texto longo, 500 caracteres, com contador). Botões "Cancelar" / "Não aprovar". Toast "Escala CONF_AM_60 devolvida."

**Estados:**
- Vazio: ícone `CircleCheck` — "Nenhuma escala esperando aprovação." / "Quando alguém enviar uma escala, ela aparece aqui." + link "Ver escalas".
- Sem permissão (quando houver login): componente `SemPermissao` (3.12).
- Erro ao aprovar: toast de erro "Não foi possível aprovar. Tente de novo." e o cartão permanece.

**Acessibilidade:** cada cartão é `article` com `aria-labelledby` no título; os botões incluem o código no nome acessível ("Aprovar escala CONF_AM_60"). Depois de aprovar ou não aprovar, o foco vai para o próximo cartão (ou para a mensagem de vazio).

---

## 7. Comunicação

**Objetivo:** gerar a copy de cada pessoa escalada, abrir a conversa dela no WhatsApp com a copy já escrita (ou copiar e colar), e marcar como enviada. O envio de dentro do
sistema, pelos números corporativos, é a Central de conversas (§7.3, em breve).

### 7.1 Lista (entre eventos)

**Rota:** `/comunicacao` (filtro `situacao`: `falta-dado`, `desatualizada`, `pronta`).

**Layout:**
1. Cabeçalho: "Comunicação" / "Copys das escalas aprovadas. Copie, envie pelo WhatsApp e marque como enviada."
2. Faixa de atenção (se houver): "5 copys estão bloqueadas por falta de dado. Elas liberam sozinhas quando o dado for preenchido." + "Ver bloqueadas".
3. Tabela de eventos com escala aprovada ou comunicada (ordem: data mais próxima):

| Evento (link → `/eventos/[id]/comunicacao`) | Datas | Prontas | Falta dado | Desatualizadas | Enviadas |
|---|---|---|---|---|---|
| Confronto 60 · CONF_AM_60 | 12/11 a 14/11 | 4 | 2 (chip atenção) | 1 (chip atenção) | 15 de 22 |

**Estados:** vazio — "Nenhuma escala aprovada para comunicar." / "As copys aparecem aqui quando a líder aprova uma escala." + "Ver fila de aprovação". Carregando e erro: padrão.

### 7.2 Comunicação do evento

**Rota:** `/eventos/[eventoId]/comunicacao` (`?pessoa=[convocacaoId]` seleciona a pessoa). Atualiza ao vivo (Realtime).

**Layout — duas colunas** (`grid lg:grid-cols-[minmax(320px,2fr)_3fr] gap-3`):

**Coluna 1 — Pessoas** (cartão):
- Atalhos de situação: "Todas (22) | Prontas (4) | Falta dado (2) | Desatualizadas (1) | Enviadas (15)".
- Lista (`ul` com itens como botões de seleção, `aria-current="true"` no selecionado): nome, função, chip da copy. Ordem: falta dado → desatualizadas → prontas → enviadas.
- Navegação: ↑/↓ movem entre pessoas quando a lista está em foco (com `Tab` saindo da lista; padrão listbox com `role="listbox"`/`role="option"` e `aria-selected`).

**Coluna 2 — Copy da pessoa selecionada** (cartão):
1. Cabeçalho: nome + função + dias; telefone com botão "Copiar telefone" (`Copy` 16 px). O telefone aparece só aqui, não na lista.
2. Faixas conforme a situação:
   - **Falta dado** (atenção, bloqueia): "Esta copy está bloqueada: falta o voo de ida." (lista quando faltar mais de um) + ação "Preencher em Logística" ou "Preencher na Escala", conforme o dado. Texto auxiliar: "Ela libera sozinha quando o dado for preenchido."
   - **Desatualizada** (atenção): "Os dados mudaram depois do envio (escala, voo ou quarto). Copie de novo e reenvie." Mostra "Enviada antes em 06/11 às 09:15".
   - **Enviada** (sucesso): "Marcada como enviada em 06/11 às 09:15 (copiada)." + "Desfazer" (só no toast) e, depois, link "Marcar como não enviada".
3. **Texto da copy:** caixa somente leitura `whitespace-pre-wrap rounded-[var(--ds-radius-md)] bg-[var(--ds-surface-1)] p-4 text-[14px] leading-[1.5]`, com `aria-label="Copy de [Staff 03]"`.
   Dado faltando aparece no lugar como `<mark>` em atenção: `[falta: voo de ida]` (`bg-[var(--ds-orange-soft)] text-[var(--ds-orange-deep)] rounded px-1 font-medium`) — com texto, não só cor.
4. **Ações** (linha abaixo do texto):
   - Primário **"Copiar"** (`Copy`): copia o texto para a área de transferência. Retorno no próprio botão por 2 s: "Copiada" (`Check`) + anúncio `aria-live` "Copy copiada". Bloqueado (`aria-disabled`) quando falta dado, com o motivo ao lado.
   - Secundário **"Marcar como enviada"** (`CheckCheck`): registra a mensagem como enviada (canal "copiada") e marca a convocação como convidada. Depois de marcar, a seleção passa sozinha para a próxima pessoa pronta (o foco vai para o botão "Copiar" dela) e o toast diz "[Staff 03] marcada como enviada." + "Desfazer".
   - **Abrir WhatsApp** (03/12/2026; era o botão desligado "Enviar pelo WhatsApp · em breve"): link secundário (`MessageCircle`) para `https://wa.me/<telefone>?text=<copy>`, em outra aba, que abre a conversa da pessoa com a copy já escrita; quem aperta enviar é quem está no time. Texto de 12 px embaixo: "Abre a conversa com {nome} com a copy já escrita; quem aperta enviar é você. Depois, marque como enviada." O link vem do servidor (`linkDoWhatsApp` em `fluxos/comunicacao/copys-na-tela.ts`, a mesma função do WhatsApp de Custos). Sem telefone válido no cadastro, ou com dado faltando na copy, o botão fica desligado e diz o motivo. Abrir o WhatsApp não marca a copy como enviada.
5. Rodapé do cartão: "Modelo: Escalação" + link "Editar modelo" (→ Configurações › Modelos de copy, nova aba).

**Estados:**
- Carregando: esqueleto da lista (8 linhas) e da caixa de texto.
- Escala ainda não aprovada: estado vazio — "A escala deste evento ainda não foi aprovada." / "As copys são geradas depois da aprovação." + "Ir para a escala".
- Nenhuma pessoa no filtro: "Nenhuma copy com essa situação." + "Ver todas".
- Todas enviadas: faixa de sucesso no topo "Todas as copys deste evento foram enviadas." e a escala passa a "Escala comunicada".
- Falha ao copiar (navegador bloqueou): toast de erro "Não foi possível copiar automaticamente. Selecione o texto e use Ctrl+C." e o texto da copy fica selecionado.
- Erro ao marcar como enviada: toast de erro com "Tentar de novo"; a pessoa continua como pronta.

**Acessibilidade:** a lista é `listbox` com rótulo "Pessoas da escala"; a mudança de seleção atualiza a coluna 2 e o título dela é anunciado; o atalho opcional `Ctrl+Shift+C` para copiar só se não conflitar com o navegador (documentar no `title` do botão).

**Responsividade:** em 1280 px as duas colunas cabem (≈ 390 + 580 px). Abaixo de 1024 px vira uma coluna: lista em cima (altura máxima 320 px com rolagem) e a copy embaixo.

---

### 7.3 Central de conversas (`/central-de-conversas`; 03/12/2026, em breve)

Pedido do Vitor: um "chat guru menor" para o time conversar com o staff de dentro do sistema, com os números
corporativos ligados pelo WAHA. Por enquanto a tela é **só uma prévia**: cabeçalho com o chip "em breve", um aviso
dizendo que ainda não funciona e um desenho estático (lista de conversas à esquerda, conversa aberta à direita, campo de
mensagem) com nomes e mensagens inventados. O desenho é `inert` e `aria-hidden`: não recebe foco nem clique, nada é lido
do banco e nada é enviado. Embaixo, três cartões com o que vai dar para fazer (número corporativo de cada um, conversa
sem sair do sistema, junto com a escala). A personalização fica para depois.

## 8. Disponibilidade

**Objetivo:** perguntar ao staff em quais eventos de um período cada pessoa pode servir e guardar as respostas, que
alimentam a ordem das sugestões na Montar escala. Sem portal do staff, a enquete é divulgada pelo WhatsApp e o time registra as respostas.

### 8.1 Lista de enquetes

**Rota:** `/disponibilidade`.

**Layout:** cabeçalho "Disponibilidade" / "Pergunte ao staff em quais eventos pode servir." + primário **"Nova enquete"**.
Tabela: Título (link) | Eventos ("6 eventos"; cancelado não entra na conta, concluído entra) | Fecha em ("15/11 às 23:59") | Respostas ("38 de 120 pessoas"; quem só respondeu evento cancelado não entra) | Situação (chip "Aberta" informação / "Encerrada" neutro).
Atalhos: "Abertas | Encerradas | Todas".

**Resposta pelo próprio staff (`/responder/[enqueteId]`):** cada enquete tem um link, copiado pelo botão "Copiar link" e incluído no convite. Fora do `(time)`, como "Meu cadastro": pede login e que o usuário seja staff, sem perfil do Eventos. A pessoa marca os eventos em que pode servir (os sem marcar contam como "não posso") e pode alterar até a enquete fechar; depois do prazo, só o time registra. Quando a resposta grava, abre um pop-up (`<dialog>` modal, um botão "Fechar") com "Tudo certo, sua resposta foi gravada!"; não é pergunta antes do envio, aparece de novo a cada alteração gravada e não aparece em erro nem ao recarregar. Fechado o pop-up, fica abaixo dos eventos o resumo "Sua resposta: você pode em 2 de 5 eventos. Você pode alterar até a enquete fechar.". A resposta grava sem `registrado_por` e o `registro_acao` leva `propria: true`. Evento cancelado some deste link e da enquete do time: o staff não marca disponibilidade para ele, e o servidor recusa mesmo que o identificador ainda vá no formulário, com o texto "Um evento desta enquete foi cancelado e saiu da lista…" e o botão "Recarregar a página" (o foco vai para esse botão). Se não resta nenhum evento, a tela não mostra formulário: o título e o texto usam o mesmo `h1` e `.login-lead` da enquete encerrada ("Não há eventos para responder nesta enquete."). A resposta já gravada não é apagada; continua no histórico (`registro_acao`). Uma lista vazia de eventos, quando não há mais evento ativo, também é recusada e não abre o pop-up de sucesso.

**Estados:** vazio — "Nenhuma enquete ainda." / "Crie uma enquete para saber quem pode servir nos próximos eventos." + "Nova enquete".

### 8.2 Nova enquete

**Rota:** `/disponibilidade/nova` (página, não painel: a escolha de eventos precisa de espaço).

**Formulário (um cartão, campos em uma coluna de até 640 px, eventos em largura total):**
1. "Período dos eventos" — duas datas "De" e "Até" + seletores "Polo" e "Tipo" (opcionais).
2. "Eventos" — lista de checkboxes dos eventos do período (nome curto, código, datas, polo), com "Selecionar todos (8)". Masterclasses agrupadas e recolhidas.
3. "Título" (obrigatório) — preenchido sozinho a partir do período ("Eventos de 01/12 a 31/12"), editável.
4. "Fecha em" (obrigatório) — data e hora; padrão: 7 dias a partir de hoje às 23:59. Ajuda: "Depois disso, as respostas param de entrar como novas, mas o time ainda pode registrar."
5. Ação: primário "Criar enquete", secundário "Cancelar".

**Depois de criar:** vai para o detalhe com a faixa de sucesso "Enquete criada. Copie o convite e envie no grupo do staff." e o cartão **"Convite para o WhatsApp"**: texto pronto com o título, a lista de eventos e "Responda com os eventos em que você pode." + botão "Copiar convite".

**Validação:** sem evento marcado — "Escolha pelo menos um evento."; "Fecha em" no passado — "Escolha uma data a partir de hoje."

### 8.3 Respostas da enquete

**Rota:** `/disponibilidade/[enqueteId]`.

**Layout:**
1. Cabeçalho: título da enquete; subtítulo "Fecha em 15/11 às 23:59 · 38 de 120 pessoas responderam". Ações: secundário "Copiar convite", secundário "Encerrar agora" (ou "Reabrir" se encerrada), primário **"Registrar resposta"**.
2. Cartões de número por evento (linha rolável se passar de 4): "CONF_AM_60 · 12/11 — 24 podem".
3. Filtros: busca por nome, Polo/cidade, Função, atalhos "Quem pode (N) | Só quem não respondeu (N) | Todas (N)". A tela abre em "Quem pode": só aparece quem marcou que pode em pelo menos um evento da enquete. Em qualquer atalho a lista vem com quem pode primeiro, depois quem não pode e por último quem não respondeu (nome só desempata). O polo de cada pessoa é o escolhido no Meu cadastro (`pessoa_evento.polo_id`); se estiver vazio, vale o vínculo ativo mais recente do GH (`core.vinculo.polo_id`).
4. **Matriz** (tabela): linhas = pessoas, colunas = eventos. Célula: `Check` + "Pode" (sucesso), `X` + "Não pode" (perigo), "—" + `sr-only` "Sem resposta" (neutro). Primeira coluna fixa com nome + selo "Registrado pelo time" quando for o caso. Última coluna: "Registrar" (botão pequeno).
   Linha de totais no rodapé (`tfoot`): "24 podem · 6 não podem" por evento.

**Painel "Registrar resposta"** (em nome da pessoa, 520 px):
- Campo "Pessoa" (busca com autocomplete; só nome e função, sem telefone) — vem preenchido quando aberto pela linha.
- Faixa neutra 3.11.
- Por evento: grupo de rádio "Pode / Não pode / Sem resposta" (`fieldset` com `legend` = nome do evento e data).
- Atalho "Pode em todos" e "Não pode em nenhum".
- Primário "Registrar resposta". Toast: "Resposta de [Staff 07] registrada em 6 eventos."

**Estados:**
- Sem nenhuma resposta: matriz com estado vazio — "Ninguém respondeu ainda." / "Copie o convite e envie no grupo do staff. Registre aqui as respostas que chegarem." + "Copiar convite".
- Encerrada: faixa neutra "Enquete encerrada em 15/11. O time ainda pode registrar respostas." (o registro continua liberado).
- Evento cancelado: some da matriz, dos cartões de número e do convite. A resposta antiga não aparece aqui; fica no histórico. O servidor recusa nova marcação, inclusive "Sem resposta" (que apagaria a linha).
- Todos cancelados: estado vazio "Todos os eventos desta enquete foram cancelados." e só "Voltar para a lista". O subtítulo fica só o prazo ("Fecha em…"), sem "0 de N pessoas responderam". Sem convite, sem "Pode em todos" e sem "Não pode em nenhum".
- Erro ao registrar: erro dentro do painel, mantendo as escolhas.

**Acessibilidade:** a matriz tem `th scope="col"` para eventos e `th scope="row"` para pessoas; cada célula é lida como "Pode" / "Não pode" / "Sem resposta" (texto, não só ícone). A matriz é tabela de leitura; a edição é sempre pelo painel (nada de clicar na célula para alternar).

**Responsividade:** com mais de 5 eventos a matriz rola na horizontal dentro do cartão, com a coluna de nomes fixa.

---

## 9. Pessoas

**Objetivo:** consultar e manter o que o time precisa saber do staff para escalar: funções, veículo, camiseta, experiência, endereço e histórico.

> Nome, telefone, e-mail e endereço vêm do cadastro de pessoas do GH (schema `core`/`sensivel`, somente leitura para o Eventos).
> Aqui o time edita só o que é do Eventos: funções, veículo, camiseta, "fez Confronto", "tem CNPJ".

### 9.1 Lista de pessoas

**Rota:** `/pessoas`.

**Layout:**
1. Cabeçalho: "Pessoas" / "Staff que pode ser escalado nos eventos." (sem botão "Nova pessoa" nesta fase — ver Perguntas).
2. Filtros: busca por nome; Função; Cidade; chips "Tem carro", "Cadastro incompleto", "Fez Confronto"; seletor "Ativas / Inativas / Todas" (padrão: Ativas).
3. Tabela:

| Coluna | Conteúdo |
|---|---|
| Nome | nome social se houver, senão nome completo (link → ficha) |
| Funções | até 3 chips neutros ("Staff líder", "Trainee de líder"…; trainee com sufixo "· trainee") + "+2". Pai / mãe não aparece: é cargo do evento, escolhido na escala do Confronto, e não função da pessoa |
| Cidade | cidade/UF do endereço (sem rua) |
| Carro | "Sim" para quem tem veículo cadastrado, "Não" para quem não tem (os lugares ficam só na ficha) |
| Fez Confronto | "Sim" / "Não" / "—" |
| Último evento | `14/09 · CONF_AM_58` |
| Cadastro | chip "Completo" (sucesso) ou "Falta PIX" / "Falta endereço" (atenção) |

A camiseta (modelo e tamanho) não aparece na lista: fica só na ficha da pessoa (9.2).

**Estados:** vazio por filtro — "Nenhuma pessoa com esses filtros." + "Limpar filtros". Vazio de verdade — "Nenhuma pessoa cadastrada ainda." / "As pessoas vêm do cadastro do GH e, depois, do cadastro feito pelo próprio staff."

### 9.2 Ficha da pessoa

**Rota:** `/pessoas/[pessoaId]`.

**Layout** (cabeçalho + grade `lg:grid-cols-3 gap-3`):
- Cabeçalho: nome; linha "Staff · Manaus (AM) · ativa"; chip de cadastro. Migalha `Pessoas › [Staff 07]`.
- **Contato** (somente leitura, `Lock` + "Vem do cadastro de pessoas"): telefone (com "Copiar"), e-mail.
- **Quais funções existem (26/11/2026, migration 0021):** saíram Palco, Pai / mãe, Som, Musicista, Logística, Aplicativo, Filmmaker e Trainee de líder (apagadas, com a habilitação de quem as tinha); "Líder" passou a se chamar **"Líder de Confronto"** (o código `LIDER` não mudou); entraram **"Trainee de líder de evento"** e **"Trainee de líder de confronto"**. Com Pai / mãe fora, a regra de vagas do Confronto deixou de ter a linha "1 a cada 15 pessoas da fila": o campo "Pessoas na fila" e o conceito de "cargo do evento" continuam no código, sem função que os use.
- **Funções** (editável): lista de funções com nível (rádio "Habilitado" / "Trainee") e "Remover"; "+ Adicionar função". Salva a cada mudança com toast "Funções de [Staff 07] atualizadas."
- **Veículo** (editável): "Tem carro" (sim/não); "Lugares para passageiros" 1–8 (sem contar o motorista, decisão de 28/10); "Consumo (km/l)" com ajuda "Usado para conferir os custos de combustível. Deixe vazio se não souber."
- **Camiseta e experiência** (editável): Modelo (Camiseta / Baby look), Tamanho (PP a XG), "Já tem a camiseta do staff", "Fez o Confronto", "Tem CNPJ".
- **Endereço** (somente leitura): cidade/UF e mapa estático com o ponto; rua e número escondidos por padrão com o botão "Mostrar endereço completo" (privacidade). Sem localização: "Endereço sem localização no mapa. A distância até os eventos não é calculada."
- **Pagamento** (somente leitura): "PIX cadastrado" (sucesso) ou "Sem PIX: os custos desta pessoa ficam travados no financeiro." (atenção). Nunca mostrar a chave PIX inteira nem o CPF.
- **Histórico (N)** (largura total, `h2`, tabela): abre fechado (§3.14). N é o tamanho da lista; vazio fica "Histórico (0)". Data | Evento (link) | Função | Situação na escala | Presença. Ordem: mais recente primeiro. Vazio, ao expandir: "Ainda não serviu em nenhum evento pelo sistema."

**Estados:** carregando (esqueleto dos cartões); não encontrada ("Pessoa não encontrada." + "Voltar para Pessoas"); erro ao salvar um campo (mensagem no campo, valor mantido).

**Acessibilidade:** cada cartão editável é um `form` com `aria-labelledby`; mapa com texto alternativo "Mapa com a localização aproximada em Manaus (AM)" e a cidade escrita ao lado (o mapa não é a única informação).

### 9.3 Meu cadastro do próprio staff

**Rota:** `/meu-cadastro`. Fora do `(time)`: pede login e que a pessoa seja staff.

No bloco **Seus dados** (rótulo em `dt`, valor em `dd`, vazio = "não informado"), além de nome social, nome completo, e-mail e telefone, entram a **data de nascimento completa** (dia/mês/ano) e a **foto**, os dois só para leitura. Não há campo, e salvar não os altera. A seção **Dados que o time confirma** continua como está.

Nascimento e foto vêm de `core.meu_nascimento_e_foto()`, com a identidade da sessão. Sem a função, ou sem linha, os dois mostram "indisponível" e o resto da página abre. Foto que não é `https` ou cujo host não está na allowlist não vai para `<img src>` e mostra "não informado". A allowlist e o `img-src` da CSP ainda não têm host de Storage de foto do GH.

---

## 10. Voos e Hospedagem

**Objetivo:** organizar como cada pessoa chega e onde dorme: pedidos de voo à SDC (aviso configurável, padrão D-90), rooming list, caronas e créditos de hotel.

**Quem faz o quê (Vitor, 24/11/2026):** "quem põe quem fica com os quartos somos nós, quem vai colocar passagem e hotel é a empresa parceira SDC. Nós solicitamos e eles compram." Vale para voo e para hotel: o time **solicita** (o pedido `SDC-…`, com texto pronto para copiar), a SDC **compra** e o time **registra o retorno** dela. A SDC ainda não tem portal nem login no sistema.

> Dados: só `carona` e `convocacao.deslocamento` existem hoje. Voos, hotéis, quartos e créditos são da fase 3 do modelo
> (`voo_pedido`, `hotel`, `hospedagem_reserva`, `quarto`, `quarto_ocupante`, `credito_hotel`). Comece por **Caronas**.

**Dois itens no menu (24/11/2026):** o item único "Voos e Hospedagem" virou **Voos** e **Hospedagem**. As rotas continuam em `/logistica`:

| Item do menu | Abre | Abas internas | Acende em |
|---|---|---|---|
| **Voos** ("Passagens do staff pela SDC.") | `/logistica/voos` | nenhuma (é uma tela só, sem migalha) | `/logistica/voos` e a aba Logística do evento |
| **Hospedagem** ("Quartos de cada evento: quem dorme com quem.") | `/logistica/hospedagem` | **Quartos \| Créditos de hotel** | `/logistica/hospedagem`, `/logistica/caronas`, `/logistica/creditos` |

**Caronas ficam na escala do evento** (decisão do Vitor, 26/11/2026: "tirar carona de hospedagem"; "vão para escala no evento"). A seção de caronas (§10.3) aparece em `/eventos/[id]/escala`, logo abaixo da equipe, e saiu da tela de Hospedagem e da aba Logística do evento; `/logistica/caronas?evento=…` redireciona para lá. O texto a seguir, de 24/11, fica como histórico. ~~Caronas ficam com a Hospedagem~~ (decisão anterior do Vitor, 24/11/2026: "caronas podemos montar na escala, talvez junto com a montagem de quarto mesmo"). A tela de Hospedagem mostra, para o evento escolhido, os quartos (§10.2) e logo abaixo as caronas (§10.3): o time resolve quem dorme com quem e quem vai com quem numa passada. Não existe mais uma tela só de caronas: `/logistica/caronas` (com ou sem `?evento=`) redireciona para `/logistica/hospedagem…#titulo-caronas`. O cabeçalho da Hospedagem tem o atalho "Ir para as caronas". Chega-se ali pela escala do evento, no atalho "Montar quartos e caronas" (§6.2); as duas faixas da tela têm o link de volta "Abrir a escala".
`/logistica` continua redirecionando para `/logistica/voos`. No evento, `/eventos/[id]/logistica` mostra as três seções
(Voos, Hospedagem, Caronas) filtradas pelo evento, uma abaixo da outra, e acende **Voos** no menu (é a seção que abre a página).
Títulos da aba do navegador: "Voos", "Hospedagem", "Créditos de hotel · Hospedagem". Seletor de evento em Voos e na Hospedagem (o das caronas é o da Hospedagem).

### 10.1 Voos (pedidos à SDC, como na planilha)

O voo é pedido até 3 meses antes do evento, quase sempre **antes de a escala existir**. Por isso o pedido não depende da
escala: é de um **evento** e de uma **pessoa do staff**, como uma linha da planilha do time.

**Os dois caminhos (fase 3, 30/11/2026).** Além do pedido avulso desta tela, a **aprovação da trilha com voo** cria os
pedidos de quem tinha o voo previsto na escala (§6.2 e §6.3), no dia da aprovação e em nome de quem aprovou. Na coluna
Situação, o pedido que espera a compra mostra também o que a agência informou: **"Em andamento na agência"** (azul) ou
**"Com impedimento"** (vermelho) com "Agência: “motivo”" embaixo.

**Layout:**
1. **Aviso de voos, por evento** (faixa de atenção, só na tela, para a líder e para o time): eventos que já entraram no prazo configurado em Configurações › Aviso de voos (§12.5) e ainda não têm **nenhum** pedido de voo. Título "3 eventos no prazo ainda sem pedido de voo" e uma linha por evento, o mais próximo primeiro: "CONF_AM_60 · 12/02 faltam 75 dias" (com "· atrasado" depois do limite e, se houver, "· 2 pessoas marcadas como Avião na escala"). Em cada linha: **"Pedir voo"** (abre o novo pedido já no evento) e **"Não precisa de voo"** (o evento sai do aviso; a maioria dos eventos, os de casa, não tem voo). Masterclasses não entram. Rodapé com os dias em vigor e o link "Configurações". Na aba Logística do evento a faixa mostra só aquele evento.
2. Filtros: seletor de evento (todos os eventos de hoje em diante, com ou sem escala) e atalhos de situação "A pedir (N) | Pedido à SDC (N) | Emitidos | Alterados | Cancelados | Todos". Ação primária: **"Novo pedido"**.
3. **Pedidos agrupados por mês e por evento**, como as abas da planilha: título do mês ("Dezembro de 2026"), e para cada evento o cabeçalho "16 a 18/12 · IPR_POA_12 · Porto Alegre (RS)" com "Novo pedido neste evento" e a tabela dele, uma linha por compra:

| Coluna | Conteúdo |
|---|---|
| Passageiro | nome e, embaixo, a referência `SDC-000012` em mono (link → painel do pedido) |
| Escala | "Na escala" ou "Fora da escala" (a pessoa está ou não na escala do evento; o pedido vale nos dois casos) |
| Solicitação | data em que o pedido foi registrado |
| Ida/volta | "Ida e volta", "Ida" ou "Volta" |
| Ida | de onde para onde e, embaixo, a data e o horário: os do voo emitido ("14/12 · 08:10") ou, antes disso, a data pedida e a preferência ("14/12 · manhã"). Enquanto a SDC não informa o aeroporto, as cidades do pedido, uma embaixo da outra ("Porto Alegre (RS) →" / "Manaus (AM)"); com os dois aeroportos, os códigos em mono ("POA → MAO"). Pedido anterior a 26/11/2026 só tem os aeroportos |
| Volta | o mesmo, para a volta |
| Situação | chip (A pedir, Pedido à SDC, Emitido, Alterado pelo time, Cancelado) + selo "Registrado pelo time" |
| Compra | data em que o retorno da SDC foi registrado |
| Companhia | companhia e número do voo |
| Reserva | código da reserva (localizador) |
| Preço | valor informado pela SDC |
| Ações | "Registrar voo" (enquanto aguarda a SDC), "Abrir" ou, no lembrete, "Registrar pedido" |

   A mesma pessoa pode ter **mais de uma linha no mesmo evento** (ida e volta + um trecho a mais); as linhas dela ficam juntas.
4. **Lembrete da escala ("A pedir"):** quem está na escala com deslocamento "Avião" e ainda sem pedido aparece como linha "A pedir · Marcada como Avião na escala", no fim do evento, com "Registrar pedido". É só um atalho: não é preciso marcar ninguém como Avião para pedir.
5. **Marcados como sem voo · N** (cartão no fim, quando houver): os eventos que o time tirou do aviso, com "Desfazer". Com um evento escolhido que ainda está longe do prazo e sem pedido, aparece "Este evento não vai ter passagem? Marcar que não precisa de voo".

Vazio: "Nenhum pedido de voo nos próximos eventos." / "Peça as passagens por aqui, como na planilha: escolha o evento e a pessoa do staff, mesmo antes de montar a escala. A SDC compra e o time registra o voo." + "Novo pedido".

**Painel "Novo pedido"**: Evento (qualquer evento futuro, com ou sem escala; fixo na aba Logística do evento); Passageiro (qualquer pessoa ativa do cadastro de staff, esteja ou não na escala); Trecho (Ida e volta / Só ida / Só volta) com **Cidade de origem** e **Cidade do evento**, as duas obrigatórias e editáveis; datas (sugeridas pelo evento) e horário preferido; Observação para a SDC. Primário "Registrar pedido".

**Sem aeroporto (26/11/2026, migration 0020).** O time não informa aeroporto: pede por cidade, e quem escolhe o aeroporto é a SDC, na compra. "Cidade de origem" já vem com a cidade do cadastro da pessoa ("Porto Alegre (RS)"; ajuda: "De onde a pessoa sai. Vem do cadastro dela; corrija se for outra.") e "Cidade do evento", com a do local do evento ("Vem do local do evento; corrija se for outra."). Na ida a pessoa sai da cidade de origem e chega à do evento; a volta inverte. Abaixo dos campos: "Não precisa informar o aeroporto: quem escolhe é a SDC, na compra." Origem e destino iguais são recusados: "A origem e o destino precisam ser cidades diferentes." Na turnê de Masterclass os campos são "Cidade da primeira palestra" e "Cidade da última palestra" (de onde a volta sai). O texto de "Copiar pedido" diz as cidades ("Ida: Porto Alegre (RS) → Manaus (AM) em 14/12/2026 (manhã)") e, depois da compra, também os aeroportos. No painel do pedido cada trecho mostra as cidades e uma linha "Aeroportos: POA → MAO", "Aeroporto a definir pela SDC." ou "A SDC não informou o aeroporto.". Na área da SDC (§10.5) cada pedido aparece por cidade ("Ida: Porto Alegre (RS) → Manaus (AM) em 14/12 (manhã)"). Pedido antigo continua mostrando só os aeroportos; ao alterá-lo, o formulário pede as cidades.
**"Também precisa de hotel"** (caixa do Novo pedido, **marcada por padrão**: quem vai de avião quase sempre dorme no hotel, e os dois são pedidos à SDC na mesma época). Ajuda: "A pessoa entra na lista de quem precisa de hotel neste evento, mesmo sem escala. Os quartos são montados em Hospedagem. Desmarque se ela não vai dormir no hotel." Marcada, depois de registrar aparece no painel a faixa "[Staff 07] entrou na lista de quem precisa de hotel" com o link **"Montar os quartos"**. No painel de um pedido de voo que já existe, a linha **Hotel** diz "Também precisa de hotel" (com "Ver quartos") ou "Não precisa de hotel por este pedido", com "Marcar" / "Desmarcar". Desmarcar com a pessoa já num quarto só é recusado se o voo for a única origem do hotel dela. Cancelar o pedido não tira ninguém do quarto.
**Aviso "N pessoas com voo pedido e sem quarto"** (faixa de informação no topo de Voos, quando houver): "Quem voa e também precisa de hotel já está na lista da Hospedagem. Monte os quartos para pedir o hotel à SDC junto com o voo." + uma linha por evento, com link para a Hospedagem dele.
Se a pessoa **já tem pedido ativo naquele evento**, o painel avisa ("[Staff 07] já tem pedido de voo neste evento: SDC-000012 (ida e volta). Registre outro só se for uma compra a mais, como um trecho extra.") e pede a caixa **"É outra compra para a mesma pessoa"**; sem ela o pedido é recusado com a mesma explicação (evita duplicar por engano).
Depois: faixa de sucesso no painel "Pedido SDC-000013 registrado. A SDC ainda não tem portal: copie o pedido e envie pelo canal de sempre." + "Copiar pedido". Registrar um pedido num evento marcado como "não precisa de voo" desfaz a marca.

**Eventos | Masterclass (25/11/2026).** Acima dos avisos, o atalho segmentado **"Eventos (N) | Masterclass (N)"** separa os voos como as abas da planilha (`?recorte=masterclass`; trocar de lado tira o evento escolhido). O seletor "Evento" vira "Palestra" e lista só as Masterclasses, com a data primeiro ("12/03/2027 · Hotel Central — Belém (PA) · MC_PA_BELEM"). O aviso de voos por evento não aparece no recorte de Masterclass (ele nunca as trouxe).
No recorte de **Masterclass** a viagem é uma **turnê** (ida para a primeira palestra, volta da última): uma tabela por mês, pela data da primeira palestra, com as colunas da aba VOOS MASTERCLASS — Passageiro | Solicitação | Ida/volta | **Local 1ª palestra** | Ida | **Local última palestra** | Volta | Situação | Compra | Companhia | Reserva | Preço | **Pagamento** | Ações. Vazio: "Nenhum pedido de voo de Masterclass nas próximas palestras."
No **Novo pedido**, o primeiro campo é **"Viagem para"**: Evento ou Masterclass (palestras) — começa no recorte da tela. Em Masterclass o evento vira **"Primeira palestra (a ida chega aqui)"** e aparece **"Última palestra (a volta sai daqui)"**, com as palestras do mesmo dia em diante e a opção "A mesma palestra (ida e volta)"; as datas sugeridas são a véspera da primeira e o dia da última. O painel do pedido mostra "1ª palestra" e "Última palestra" no lugar de "Evento", e o texto de "Copiar pedido" diz as duas.
**Data real.** O Novo pedido tem **"Data da solicitação"** (hoje por padrão; não aceita data futura): "O dia em que o pedido foi feito à SDC. Mude só para lançar um pedido antigo (da planilha, por exemplo)." As colunas **Solicitação** e **Compra** mostram essas datas, não a hora do lançamento; o painel do pedido mostra as duas ("Solicitado em 03/08/2026 · lançado no sistema em 28/10 às 12:00").

**Painel "Registrar voo"** (em nome da SDC): faixa neutra "Você está registrando o voo informado pela SDC." Formulário por trecho: Companhia, Número do voo, Localizador, **Aeroporto de origem** e **Aeroporto de destino** (opcionais; "O código de 3 letras que a SDC informou."; os dois não podem ser o mesmo), Partida (data e hora), Chegada (data e hora), link do cartão de embarque (opcional); o Valor (R$), a **Forma de pagamento** (opcional; sugere "Faturado SDC"; uma linha, sem link) e a **Data da compra** (hoje por padrão; não futura nem antes da solicitação: "A compra não pode ser antes da solicitação do pedido (03/08/2026)."). Primário "Registrar voo".
Toast: "Voo do pedido SDC-000013 registrado. A copy de hospedagem da pessoa foi atualizada."

**Alterar e cancelar** continuam como eram (ao alterar, o aeroporto já informado continua na ponta em que a cidade não mudou e sai da ponta em que mudou) (alterar depois de emitido deixa "Alterado pelo time" até o novo retorno). Cancelar: confirmação "Cancelar o pedido SDC-000013?" — "A agência é avisada no sino dela. O voo some da copy da pessoa." Pedido cancelado não conta como "já tem pedido". Alterar também avisa a agência no sino (fase 6).

**Pagamento: time solicita, SDC registra o valor, time aprova (25/11/2026).** Desde que a SDC tem acesso (§10.5), a compra pode ser registrada **por ela** ou, como antes, pelo time em nome dela. A linha mostra quem registrou ("Compra registrada pela SDC ([nome da lista])" ou o selo "Registrado pelo time").
- **Chip de pagamento** ao lado do preço: "A aprovar" (compra registrada com valor), "Aprovado para pagamento" (com a data) ou nada (sem compra). Cancelado não tem pagamento.
- **"Aprovar pagamento"** (na linha e no painel do pedido, só quando está "a aprovar"): confirmação com o resumo do pedido e do valor, a caixa obrigatória **"Confirmo que usamos e que este valor pode ser pago"** e uma observação opcional. Toast: "Pagamento do pedido SDC-000013 aprovado: R$ 980,00. A SDC já vê como aprovado." Se a SDC corrigiu a compra depois que a tela abriu, a aprovação é recusada: "A compra mudou depois que você abriu a tela. Confira de novo."
- **"Desfazer aprovação"** (quando aprovado): volta para "a aprovar" e a SDC pode corrigir a compra.
- **"Corrigir compra"**: com a compra registrada, o time pode corrigir os dados; se o pagamento estava aprovado, a aprovação cai e precisa ser dada de novo. O mesmo vale para alterar ou cancelar o pedido.
- **Totais** no topo da tela: "Pagamento a aprovar: R$ … · N compras" e "Aprovado para pagamento: R$ … · N compras", como a soma da planilha. Compras "a aprovar" de eventos que já passaram continuam na lista até serem aprovadas.
- Os dois perfis aprovam (`logistica.aprovar_pagamento`).

### 10.2 Hospedagem (rooming list)

**Nós montamos os quartos; a SDC escolhe e reserva o hotel.** A tela parte de **quem precisa de hotel no evento** e serve
para dizer **quem fica com quem**. O hotel só aparece depois que a SDC responde ao pedido.

**Selo da trilha (fase 3, 30/11/2026).** Cada pessoa da lista que está na escala mostra, embaixo do nome (em "Sem
quarto" e dentro dos quartos), em que pé está a trilha dela: **"Trilha com voo aprovada"** (verde), **"… com a líder"**
(azul), **"… não aprovada"** (laranja) ou **"… em montagem"** (cinza); o mesmo com "sem voo". **É só um aviso** (decisão
do Vitor: "só sinaliza"): pedir o hotel continua livre, com a trilha aprovada ou não. Quem está fora da escala e a
Masterclass não têm selo.

**Hotel sem depender da escala (25/11/2026).** O hotel é pedido à SDC junto com o voo, até 3 meses antes, quando a escala
ainda não existe. A lista de quem precisa de hotel é a união de três origens, sem repetir a pessoa, e a tela mostra de
onde veio cada uma: **"da escala"** (a caixa Hotel na escala, como antes), **"do pedido de voo"** ("Também precisa de
hotel" no pedido, §10.1) e **"acrescentada aqui"**. Quem não está na escala aparece com "· fora da escala". O seletor
de evento traz todos os eventos de hoje em diante, com ou sem escala.
- **"Falta alguém?"** (no rodapé do bloco "Sem quarto"): seletor por nome + "Acrescentar". **Em evento com escala, só
  aparecem nomes da escala** (Vitor, 26/11/2026): quem está escalado e ainda não está na lista de hotel ("3 pessoas da
  escala ainda não estão na lista de hotel. Só aparecem nomes da escala."). Com a escala inteira na lista: "Toda a
  escala já está na lista de hotel. Para incluir outra pessoa, coloque-a antes na escala." Só quando o evento ainda não
  tem ninguém na escala (ou é Masterclass, que não tem escala) a lista traz o cadastro de staff ativo, e o texto diz
  isso. Toast: "[Staff 07] entrou na lista de quem precisa de hotel. Coloque num quarto." O seletor some em evento
  cancelado ou que já terminou. Sempre com o link **"Abrir a escala"**.
- **"Tirar da lista"** (em "Sem quarto", para quem foi acrescentada aqui). Se ela também veio da escala ou do voo,
  continua na lista por essas origens. Num quarto só por ter sido acrescentada: "…está num quarto. Tire a pessoa do
  quarto antes de tirá-la da lista."
- **Ninguém sai de um quarto sem alguém tirar:** se a pessoa sai da escala ou o pedido de voo dela é cancelado e ela já
  está num quarto sem outra origem, ela continua no quarto e passa a aparecer como "acrescentada aqui"; o toast da ação
  avisa ("Ela continua no quarto: tire em Hospedagem se não for mais dormir no hotel.").

**Layout por evento: um quadro de blocos** (26/11/2026; seletor de evento obrigatório nesta aba; os marcados aparecem como "· sem hospedagem"). A organização dos quartos fica à vista desde o primeiro acesso, sem rolar a página; depois dos quartos vem a seção de caronas do mesmo evento (§10.3):
1. **Resumo em quatro números** (sempre): "Precisam de hotel", "Com quarto" (verde quando todo mundo tem), "Sem quarto" (laranja enquanto houver alguém) e "Quartos" (com "N camas livres").
2. **O quadro**, em duas colunas no computador (`lg:grid-cols-[minmax(260px,320px)_1fr]`) e uma embaixo da outra no celular:
   - **Esquerda — "Sem quarto · N"**: um bloco por pessoa, com o nome, a etiqueta do sexo (bolinha colorida + "Feminino" / "Masculino"; "Sem sexo no cadastro" em laranja), a função e a origem ("da escala · do pedido de voo", "acrescentada aqui · fora da escala"), o seletor **"Colocar no quarto…"** e, para quem foi acrescentada aqui, "Tirar da lista". Cada quarto da lista diz quem já está nele ("1 de 2 · Feminino · com Bia", ou "· vazio"); quarto cheio ou de outro sexo aparece desabilitado, com o motivo. Ação "Distribuir por sexo (N)". Todo mundo com quarto: bloco verde "Todo mundo tem quarto." No rodapé, "Falta alguém?" (acima).
   - **Direita — os quartos**. Sem quarto montado, um bloco tracejado "Nenhum quarto montado para este evento." com **"Montar quartos"** (abre o painel com as datas de **entrada e saída** já sugeridas pelo evento — véspera do início até o dia seguinte ao fim —, a observação e o campo "Onde", que fica em **"Hotel pela SDC (ela escolhe e reserva)"**; só se escolhe ali um apartamento da IAM, que não passa pela SDC, ou um hotel já definido) e **"Este evento não tem hospedagem"**.
3. **Cartão da hospedagem** (um por hospedagem, na coluna da direita): título "Hotel a definir pela SDC" (ou o nome do hotel, depois do retorno; ou "Apartamento da IAM"). Ações: "Copiar rooming list", "Copiar pedido" (depois de pedir), "Editar" e, sem quartos nem pedido, "Remover". Dentro dele, de cima para baixo:
   - uma linha com "Entrada 14/12 · saída 18/12" e "3 quartos · 5 de 6 camas ocupadas";
   - **os quartos em blocos** (grade que põe tantos por linha quanto a largura deixar, mínimo de 240 px): faixa de cor no topo pelo sexo do quarto, "Quarto 1", "Duplo · Feminino · diária R$ 320,00" e o contador "1 de 2" (verde quando cheio). **Uma casa por cama**: a ocupada mostra o nome, a função e a origem, o período próprio (se houver) e **"Mover para…"**, "Período" e "Tirar"; a livre é tracejada, "Cama livre", com o seletor **"Colocar alguém…"** (quem está sem quarto; quem não cabe aparece desabilitado, com o motivo). Aviso de atenção no bloco quando misturar sexos. Quarto vazio tem "Remover quarto". No fim da grade, o bloco tracejado **"+ Novo quarto"**, que abre ali mesmo o formulário (Nome, Camas, Quarto, Diária);
   - embaixo dos quartos, as linhas do **Pedido à SDC**; Pagamento; Reserva; Valor total e forma de pagamento ("R$ 2.400,00 · Faturado SDC"); Resposta da SDC; Observação. O pedido vem depois dos quartos porque é com eles montados que se pede.

**Escolher já grava.** "Colocar no quarto…", "Colocar alguém…" e "Mover para…" gravam na hora da escolha, sem botão ao lado (como a troca de função na escala); o toast confirma e a pessoa muda de bloco. Recusa do servidor vira toast de erro e nada muda.

**Pedido à SDC (nas linhas embaixo dos quartos):**
- Sem quartos: "Monte os quartos para pedir a hospedagem à SDC." (o pedido diz quantos quartos e quem divide com quem).
- Com quartos: botão primário **"Pedir hospedagem à SDC"**. Gera o pedido `SDC-…` e o texto de "Copiar pedido": evento, **local e cidade do evento** (para a SDC procurar hotel perto), check-in e check-out, "3 quartos · 7 pessoas" e a lista de quartos com os nomes. Sem hotel no texto (a não ser que já esteja definido).
- **Data real:** ao lado de "Pedir hospedagem à SDC" há o campo **"Pedido em"** (hoje por padrão, não futuro), para lançar um pedido antigo. A linha do pedido mostra "pedido em 15/09/2026 · reservado em 20/09/2026". O painel "Registrar reserva" tem **"Data da reserva"** (hoje por padrão; não futura nem antes do pedido).
- **Masterclass:** a tela tem o mesmo atalho **"Eventos | Masterclass"** de Voos; no recorte de Masterclass o seletor lista as palestras ("12/03/2027 · Hotel Central — Belém (PA)") e abre a próxima que já tem o que montar. Para uma palestra, o time acrescenta quem dorme (palestrante e time, sem escala), monta os quartos com as datas, pede à SDC e registra o retorno, como num evento. A "pré-reserva" da planilha é o chip **"Pedido à SDC"** (pedido feito, ainda sem a reserva registrada).
- Pedido aguardando: referência, chip "Pedido à SDC", **"Registrar reserva"** e "Cancelar pedido".
- **"Registrar reserva"** (painel, em nome da SDC): **Hotel reservado pela SDC** (um hotel de Locais e hotéis ou "Cadastrar outro hotel…", que abre ali mesmo Nome, Cidade e UF — já com a cidade do evento — e, opcionais, rua, número e bairro; o hotel entra em Configurações › Locais e hotéis; se o nome informado for o de um local que já veio do IAM Control, usa-se esse cadastro, que passa a hotel, sem criar outro), Número da reserva, Valor total (R$), **Forma de pagamento** (vem "Faturado SDC") e Observação da SDC. Aí o hotel aparece no cartão e na rooming list. Toast: "Reserva do pedido SDC-000020 registrada: o hotel já aparece na hospedagem e na rooming list."
- Cancelar o pedido deixa os quartos montados e libera pedir de novo.

**Apartamento da IAM** (sem SDC): escolhido no campo "Onde"; tem quartos e rooming list, não tem pedido.

**"Sem hospedagem"** (como na planilha): com "Este evento não tem hospedagem" a tela do evento vira uma faixa neutra "CONF_AM_60 está marcado como sem hospedagem" com **"Desfazer"**; o evento continua no seletor (com "· sem hospedagem"), mas deixa de ser o evento que a Hospedagem abre sozinha ("Próximo evento"). Só dá para marcar quando não há quartos montados; "Montar quartos" num evento marcado desfaz a marca. As caronas do evento continuam logo abaixo.

**"Mover para…" em um passo** (seletor de quem já está num quarto), com dois grupos:
- **Outro quarto:** os quartos com vaga (os cheios aparecem desabilitados, com "· cheio").
- **Trocar de lugar com:** cada pessoa dos outros quartos, "Dani Lima (Quarto 2)". As duas trocam de quarto de uma vez, mesmo com os dois quartos cheios, sem passar por "Sem quarto". Vale a regra de sempre (sexo do quarto e as duas na lista de quem precisa de hotel); recusada, nada muda.

Só quem está na lista entra em quarto e na distribuição por sexo. Quem já está num quarto continua aparecendo no quarto.
Arrastar entre quartos é opcional; o seletor "Mover para…" é obrigatório (WCAG 2.5.7). Mudança de quarto deixa a copy de hospedagem desatualizada; enquanto o hotel não vem da SDC, a copy de hospedagem da pessoa fica bloqueada por falta do hotel e libera sozinha depois do retorno.

### 10.3 Caronas

Seção "Caronas" do evento, **na escala do evento** (`/eventos/[id]/escala`), logo abaixo da equipe (26/11/2026; antes ficava
na Hospedagem e na aba Logística do evento). Parte de quem está com o
deslocamento **"Carona"** na escala (seção 6.2); o motorista é alguém da escala com veículo no cadastro (em geral quem está
como "Carro próprio"), escolhido em "Novo motorista". Quem vai de avião não entra em carona.

**Layout, de cima para baixo:**
1. Título "Caronas" + ação **"Novo motorista"** (escolhe entre as pessoas escaladas com carro).
2. **Faixa da escala** (sempre): "5 pessoas marcadas como Carona na escala de CONF_AM_60" + "3 com motorista e 2 sem carona. Escolha o motorista de cada pessoa para definir quem vai com quem." Atenção enquanto houver alguém sem carona; sucesso quando todas têm ("Todo mundo que vai de carona tem motorista…"); informação quando ninguém foi marcado ("Quem vai de carona aparece aqui quando o deslocamento for marcado como Carona na escala do evento…"). Link "Abrir a escala" ("Marcar na escala" quando ninguém foi marcado).
3. **Sem carona · N** (cartão, antes dos carros; só aparece quando há alguém marcado como Carona sem motorista): nome, função e distância até o evento, da mais perto para a mais longe, com o seletor "Escolher carona…". A opção diz quem já vai no carro: "[Staff 02] — 2 lugares livres · com Bia, Caio". Sem carro com lugar: "Escolha um motorista em "Novo motorista" para começar a distribuir." / "Os carros estão cheios: escolha mais um motorista…".
4. **Motoristas** (cartões): "[Staff 02] · 4 lugares · 2 ocupados · 32,4 km até o evento". Lista de passageiros com "Tirar da carona". "Adicionar passageiro…" (seletor com quem está sem carona, ordenado pela distância) e "Remover" (os passageiros voltam a ficar sem carona).

Validação: carro cheio — "O carro de [Staff 02] já está com os 4 lugares ocupados."

### 10.4 Créditos de hotel

Tabela: Hotel | Valor | Origem ("CONF_POA_12 cancelado") | Validade | Situação (Válido — sucesso; "Vence em 20 dias" — atenção; Vencido — perigo; Usado — neutro). Ação primária "Registrar crédito"; por linha "Marcar como usado" (pede o evento).
Faixa de atenção: "2 créditos vencem nos próximos 30 dias."
Vazio: "Nenhum crédito de hotel registrado."

**Estados gerais da Logística:** carregando (esqueleto da tabela ou dos cartões); erro (padrão); vazio por evento sem ninguém escalado: "A escala deste evento ainda não tem pessoas." + "Ir para a escala".

**Acessibilidade:** cartões de quarto e de motorista são `section` com título; contadores "2 de 4 lugares" em texto; seletores com rótulo completo ("Mover [Staff 05] para o quarto").

---

### 10.6 Pedidos para revisar (fase 6, 01/12/2026)

Aprovado pelo Vitor em 01/12/2026 (desenho na quinta fileira de `design/eventos-ui-ux-2026-11.figcraft`). Regras em
docs/07 §4.14. Decisão: o sistema **só sinaliza**; nada é cancelado sozinho.

- **Onde aparece:** no alto de Voos (todos os pedidos de voo marcados), de Hospedagem (os de hospedagem), no Resumo do
  evento (os do evento) e no bloco da trilha com voo. Some quando não há nenhum.
- **O bloco:** faixa laranja "N pedidos para revisar" — "Algo mudou depois do pedido. Nada foi cancelado sozinho. Decida
  em cada um: alterar, cancelar ou manter." Uma linha por pedido: referência e pessoa (ou "Hospedagem"), o chip da
  situação ("A comprar", "Comprado", "Reservada") e o valor pago, o código do evento (fora do Resumo) e a frase
  "**Revisar · motivo.** detalhe explicação":
  - Saiu da escala: "A pessoa não está mais na escala deste evento."
  - Deixou de ir de avião: "O deslocamento da pessoa mudou e ela não vai mais de avião."
  - A data do evento mudou: "Era de 04/01 a 06/01, agora é de 11/01 a 13/01." + "A agência ainda não comprou." ou "O
    que foi comprado é para o período antigo."
  - Evento cancelado: "A compra fica suspensa até o time decidir." ou "Cancelar aqui não cancela com a companhia aérea
    nem com o hotel."
- **Ações de cada linha:** o link "Abrir pedido para alterar ou cancelar ›" (abre o painel do pedido em Voos; na
  hospedagem, "Abrir na Hospedagem ›") e o botão **"Manter como está"** (só quem gere a logística): confirmação "Manter
  o pedido SDC-000009 como está?" — "A marca “Revisar” sai e o pedido segue como foi feito. Fica no histórico quem
  decidiu manter e por quê.", com **"Por que fica como está" (obrigatório)**. No desenho os três botões ficavam na
  linha; alterar e cancelar ficaram no painel do pedido, que já tinha os dois formulários.
- **Para a agência** (§10.5): o cartão do pedido ganha o aviso do motivo, e no evento cancelado ela não registra compra.

### 10.5 Área da SDC (`/sdc`)

**Sino da agência (fase 5, 01/12/2026).** Na barra de cima, o mesmo sino do time (§4.7), só com os avisos dos pedidos
dela: voos e hospedagens liberados, pedido alterado ou cancelado pelo time e evento cancelado. "Ver todos os avisos" abre
`/sdc/avisos`. Ela não vê nenhum aviso do time, e nada sai por e-mail.

**Pedido em revisão pelo time (fase 6, 01/12/2026).** O cartão do pedido marcado "Revisar" (§10.6) ganha uma faixa
laranja: "O time de eventos está revisando este pedido: a pessoa pode não viajar mais. Confirme com ele antes de
comprar." (saiu da escala ou deixou de ir de avião); "A data do evento mudou. Era de 04/01 a 06/01, agora é de 11/01 a
13/01. O time de eventos está revisando este pedido."; ou "Evento cancelado. Compra suspensa até o time de eventos
decidir." Só neste último os botões de compra e de andamento somem e o servidor recusa o registro. Ela recebe só o
motivo e o que mudou na data: nada da escala.


**Objetivo:** a agência faz no sistema o que fazia na planilha: vê o que o time pediu e registra a compra e o valor. Ela só enxerga pedidos de voo e de hospedagem (docs/09 §15).

**Quem entra:** os e-mails que a líder incluiu em Configurações › Acesso da SDC (§12.6), pelo mesmo `/login`, com o Google. Quem é da SDC cai direto em `/sdc/voos`; qualquer rota do time a devolve para `/sdc`.

**Moldura própria** (não é o painel do time): cabeçalho com "Eventos IAM · SDC", o nome e o e-mail de quem entrou, as duas abas **Voos | Hospedagem** e "Sair". Pensada para celular: uma coluna, cartões em vez de tabela larga, botões de toque inteiro.

**Eventos | Masterclass:** as duas telas da SDC têm o mesmo atalho segmentado, com a quantidade de pedidos de cada lado; a situação filtra dentro do recorte.

**Voos (`/sdc/voos`)** — "Passagens pedidas pelo time de eventos. Registre a compra e o valor de cada pedido; o time confere e aprova o pagamento."
- Totais ("Pagamento a aprovar" e "Aprovado para pagamento") e filtro por situação: **A comprar | Aguardando aprovação | Aprovado | Cancelado | Todos**.
- Pedidos por mês e por evento ("16 a 18/12 · IPR_POA_12 · Imersão · Centro de Eventos — Porto Alegre (RS)"). Cada pedido: referência `SDC-…`, nome do passageiro, o que o time pediu por trecho ("Ida: VCP → POA em 14/12 (manhã)"), a observação do time e, depois da compra, companhia, voo, horários, reserva e valor.
- **"Registrar compra"** (a comprar) ou **"Corrigir compra"** (aguardando aprovação): por trecho, **"Aeroporto de origem"** e **"Aeroporto de destino"** ("Opcional. Código de 3 letras."; é a SDC quem escolhe o aeroporto), Companhia (lista: Azul, LATAM, GOL ou "Outra", que abre "Nome da companhia"), Número do voo, Código da reserva (localizador), Partida e Chegada (sem link de cartão de embarque: só o time põe); "Valor total da compra (R$)", **"Forma de pagamento"** (sugere "Faturado SDC"), **"Data da compra"** (hoje por padrão; não futura nem antes do pedido do time) e "Observação para o time (opcional)". Na turnê de Masterclass o cartão mostra a linha "Turnê: Volta da última palestra: 14/03 · Hotel … — Macapá (AP)" (o título é a primeira palestra). As datas mostradas são "pedido em" (a do time) e "comprado em" (a informada).
- Situação: "A comprar", "Aguardando aprovação do time", "Aprovado para pagamento em dd/mm" (só leitura), "Cancelado" (só leitura). Pedido alterado pelo time depois da compra: "O time alterou este pedido depois da compra. Confira o trecho e registre a compra de novo."
- **Andamento e impedimento (fase 3, 30/11/2026, aprovado pelo Vitor no FigCraft).** Em todo pedido a comprar (voo e hospedagem), ao lado de "Registrar compra": **"Estou cuidando"** (um toque; o pedido ganha o chip "Você está cuidando" e o time vê "Em andamento na agência") e **"Tenho um impedimento"** (abre "Qual é o impedimento?", com o motivo obrigatório, de 3 a 500 caracteres, e o botão "Avisar o time"; o pedido ganha o chip vermelho "Com impedimento" e o motivo). Com impedimento, o botão vira **"Resolvi o impedimento"**. Registrar a compra, ou o time alterar ou cancelar o pedido, limpa o que foi informado.

**Hospedagem (`/sdc/hospedagem`)** — cada pedido mostra o evento, check-in e check-out, quantos quartos e pessoas e a lista de quartos com os nomes de quem divide. **"Registrar reserva"** (ou "Corrigir reserva"): o hotel (Nome, Cidade, UF e, se quiser, rua, número e bairro), Número da reserva, Valor total, Forma de pagamento (padrão "Faturado SDC") e **Data da reserva** (hoje por padrão; não futura nem antes do pedido). Os textos são de uma linha e não aceitam links ("Não use links nem endereços de site neste campo."). Corrigir o nome do hotel corrige o mesmo cadastro, sem criar outro.

**O que não aparece para a SDC:** telefone, e-mail, documento, endereço (a **cidade de origem do trecho** aparece: é o que ela precisa para comprar), função, escala, custos, histórico, quem do time pediu ou aprovou. Ela não cria, não altera e não cancela pedido, nem mexe nos quartos.

**Vazio:** "Nenhum pedido de voo por enquanto." / "Nenhum pedido de hospedagem por enquanto." (com filtro: "… com esse filtro.").

---

### 10.5.1 Visão da agência para o time (`/visao-da-agencia`; 03/12/2026)

Para conferir se os pedidos de voo e de hospedagem estão chegando na agência, algumas pessoas do time ganham no menu,
abaixo de Configurações, o item **Visão da agência**: as telas `/sdc/voos` e `/sdc/hospedagem` como a agência vê, **só
leitura**. Quem vê é uma lista de pessoas no código (`core/autorizacao/visao-da-agencia.ts`, pelo `core.usuario.id`),
não um perfil: hoje o Vitor Guedes e o Tiago Fiel; no "Entrar como" (máquina local e ambiente de teste) todo ator vê.
Para os outros o item não aparece e a rota responde "não encontrada".

A tela é o mesmo componente da agência (`sdc/_componentes/tela-de-voos.tsx` e `tela-de-hospedagem.tsx`, com
`somenteLeitura`): mesmos totais, filtros e cartões, sem os botões de registrar compra/reserva e de andamento. Em volta,
a migalha, o aviso "Você está vendo a tela da agência, do jeito que ela vê" e as abas Voos | Hospedagem. A área `/sdc`
continua só da agência: as páginas dela seguem exigindo `exigirAtorSdc()` e as actions dela continuam recusando o time.

## 11. Custos

**Objetivo:** o time confere cada solicitação de custo do staff e **aprova ou reprova com motivo**. Só o que for aprovado vai para o financeiro.
O staff envia a solicitação pelo **formulário dele** (`/solicitar-custo`, §11.4), aberto até 5 dias depois do evento; o time também
**registra a solicitação** em nome da pessoa (§11.3), sem prazo.

### 11.1 Fila de auditoria

**Rota:** `/custos` (filtros na URL; `?protocolo=STF-…` abre o painel de detalhe).

**Layout:**
1. Cabeçalho: "Custos" / "Confira as solicitações do staff. Só as aprovadas seguem para o financeiro." + primário **"Registrar solicitação"**.
   Logo abaixo, o cartão **"Formulário de custo do staff"** com o endereço e o botão **"Copiar link"** (como o link do Meu cadastro em
   Pessoas). Em `/custos` o link é o geral (`/solicitar-custo`); em `/eventos/[id]/custos`, o direto do evento (`/solicitar-custo/[id]`).
2. Cartões de número: "Para auditar", "Com alerta crítico", "Aprovadas no mês (R$)", "Reprovadas no mês".
3. Filtros: atalhos "Para auditar (12) | Aprovadas | Reprovadas | Todas"; Evento; Alerta ("Crítico", "Alerta", "Sem alerta"); busca por protocolo ou nome.
4. Tabela (ordem em "Para auditar": críticos → alertas → sem alerta; dentro de cada grupo, a mais antiga primeiro):

| Coluna | Conteúdo |
|---|---|
| Protocolo | `STF-202611-0012` em mono (botão que abre o painel) |
| Pessoa | nome + selo "Registrado pelo time" se for o caso (sem selo = enviada pela própria pessoa) |
| Evento | código |
| Km | "412,0 km" (direita) |
| Total | "R$ 486,30" (direita) |
| Alerta | chip "Crítico" (perigo, `OctagonAlert`) ou "Alerta" (atenção, `TriangleAlert`) + motivo curto em 12 px: "consumo 6,8 km/l" |
| Recebida em | `14/11` |
| Auditoria | chip (Para auditar / Aprovada / Reprovada) |
| Financeiro | texto 12 px `label-2`: "Aguardando pagamento", "Cadastro pendente (sem PIX)", "Pago em 20/11"… |

### 11.2 Detalhe da solicitação (painel lateral 720 px)

1. Cabeçalho: protocolo + pessoa + evento + função; chips de auditoria e financeiro. Navegação "Anterior" / "Próxima" (setas, com `aria-label`) para auditar em sequência.
2. **Alertas** (faixas, uma por regra violada, com os números do doc 03):
   - Crítico: "Consumo de 6,8 km/l está abaixo de 7,5 km/l." / "Consumo de 23,0 km/l está acima de 22 km/l." / "Custo de R$ 1,02 por km está acima de R$ 0,95."
   - Alerta: "Consumo de 9,4 km/l está abaixo de 10 km/l." / "Custo de R$ 0,74 por km está acima de R$ 0,70."
   - Cadastro: "Sem PIX no cadastro. Mesmo aprovada, só será paga depois que o cadastro estiver completo." (atenção)
   Cada alerta indica o deslocamento a que se refere ("Deslocamento 2").
3. **Deslocamentos** (tabela): # | Trecho ("Canoas → Porto Alegre", "ida e volta") | Km | Consumo | Preço do litro | Combustível | Pedágio | Depreciação | Total | Alerta | Comprovante (link "Ver comprovante", nova aba).
   Rodapé: "Km total: 412,0 km" (decisão do doc 03: cada deslocamento conta separado na depreciação, com a soma mostrada).
4. **Outros itens** (tabela): Categoria (Remuneração, Alimentação, Adicional, Montagem, Outro) | Descrição | Quantidade | Valor | Comprovante. Item que veio da regra: ícone `Calculator` + `sr-only` "valor da regra".
   **Comprovantes** (seção própria, antes do total): os arquivos que a pessoa anexou à solicitação (§11.4), cada um com nome,
   tamanho e data. O link abre em nova aba por `/custos/comprovantes/[id]`, que confere o perfil do Eventos e redireciona para um
   endereço do armazenamento que vale 5 minutos. Sem anexo: "Nenhum comprovante anexado." O visitante da demo não abre anexo.
5. **Total** em destaque (20 px semibold, direita). Abaixo, o **Histórico (N)** da solicitação (data, ação, quem e comentário) abre fechado (§3.14), quando há registro. N é o tamanho dessa lista.
6. **Parecer anterior** (se reprovada antes e reenviada): "Reprovada em 15/11: falta o comprovante do pedágio."
7. **Barra de ação fixa do painel:** perigo contorno **"Reprovar"** e primário **"Aprovar"**.
   - **Aprovar sem alerta:** aprova direto. Toast "STF-202611-0012 aprovada. Seguiu para o financeiro." O painel **fica na solicitação**
     aprovada, com a faixa "Avise [nome]: abra a conversa no WhatsApp pela mensagem de aprovado abaixo, ou copie o texto." (sem
     telefone válido no cadastro: "Avise [nome]: copie a mensagem de aprovado abaixo e mande pelo WhatsApp.") e a ação "Próxima da fila".
   - **Aprovar com alerta crítico:** modal "Aprovar com alerta crítico?" — texto com o alerta — campo "Motivo da aprovação (obrigatório)" (ex.: "Carro da pessoa é antigo; consumo conferido"). Botão "Aprovar".
   - **Reprovar:** modal "Reprovar STF-202611-0012?" — "A pessoa vai ver o motivo e poderá corrigir e reenviar." Campo "Motivo (obrigatório)". Botão "Reprovar".
   - **Reprovar:** depois de reprovar, o painel fica na solicitação e mostra a faixa "STF-… reprovada. Avise [nome]: …" com a ação "Próxima da fila" e o cartão **"Copy de reprovação"** (26/11/2026): a mensagem pronta para a pessoa, já com o motivo, com "Copiar mensagem" e, havendo telefone, "Abrir no WhatsApp". O texto vem do modelo ativo do tipo **"Reprovação de custo"** em Configurações › Modelos de copy (campos próprios: protocolo do custo, motivo da reprovação, valor do custo); sem modelo ativo, vale o texto padrão. O cartão aparece sempre que a solicitação reprovada for aberta. A pessoa também vê o motivo no formulário dela e pode corrigir (§11.4).
   - Já aprovada/reprovada: a barra mostra "Aprovada em 15/11 às 10:20" e, enquanto o financeiro não tiver pago, o link "Reabrir auditoria" (confirmação simples).
8. **Mensagem de aprovado** (toda solicitação aprovada, logo depois de aprovar e sempre que o painel for aberto de novo): cartão com o
   texto pronto e os botões **"Abrir no WhatsApp"** (`BotaoLink` secundário pequeno, `MessageCircle`) e **"Copiar mensagem"**
   (`BotaoCopiar`). O texto leva o primeiro nome, o evento, o protocolo e o valor aprovado (`mensagemDeCustoAprovado`, no domínio de custos):

   ```
   Olá, Ana!

   Sua solicitação de custo do evento ASM_POA_234 foi aprovada.

   Protocolo: STF-202611-0012
   Valor aprovado: R$ 486,30

   O valor seguiu para o financeiro fazer o pagamento. Qualquer dúvida, fale com o time de eventos.
   ```

   - **"Abrir no WhatsApp"** é um link `https://wa.me/<número>?text=<mensagem>` que abre, em nova aba
     (`target="_blank"`, `rel="noopener noreferrer"`), a conversa com **aquela pessoa** já com a mensagem escrita: no celular abre o
     app, no computador o WhatsApp Web. O time só aperta enviar. O número vem do telefone do cadastro (`core.pessoa.telefone`, o
     mesmo da ficha em Pessoas), passado para o formato internacional por `telefoneParaWhatsApp` (domínio de pessoas): aceita com ou
     sem +55, com máscara, com zero na frente do DDD, e põe o nono dígito em celular anotado com 8. Número sem DDD, de outro país
     ou com dois telefones no mesmo campo não vira link.
   - **Sem telefone válido no cadastro:** o botão não aparece e fica a nota "Sem telefone no cadastro: copie a mensagem e envie pelo
     contato de sempre." O "Copiar mensagem" continua igual.
   - **Telefone é dado pessoal:** ele não é mostrado no cartão. O servidor monta o link e o número existe só dentro do `href`; só é
     lido para quem tem `custos.auditar` (nunca para o visitante da demo) e só em solicitação aprovada. Não vai para log
     (`linkDoWhatsApp` está na lista de mascaramento), `registro_acao` nem mensagem de erro. A área `/sdc` e as páginas do staff
     (`/solicitar-custo`) não recebem o link nem o telefone.
   - **Nada é registrado como "enviado":** abrir a conversa não grava nada, porque o sistema não sabe se a pessoa apertou enviar.
     O texto de ajuda do cartão diz isso: "O botão abre a conversa com a mensagem já escrita; quem aperta enviar é você. O sistema
     não envia sozinho e não sabe se a mensagem foi enviada."

   O sistema **não envia nada sozinho**: o time abre a conversa (ou copia) e manda pelo WhatsApp. **Construção futura:** envio
   automático da mensagem de aprovado pelo WhatsApp (e o registro de que foi enviada), junto com o envio das copys.

### 11.3 Registrar solicitação (em nome da pessoa)

**Rota:** `/custos/nova` (página: o formulário é grande).

1. Faixa neutra 3.11: "Você está registrando a solicitação em nome da pessoa. Ela fica marcada como registrada pelo time."
2. **Evento e pessoa:** seletor de evento (concluídos nos últimos 60 dias primeiro) → seletor de pessoa (só quem esteve na escala). Se já existir solicitação desta pessoa neste evento: "[Staff 07] já tem a solicitação STF-202611-0012 para este evento." + "Abrir solicitação" (o banco só aceita uma por pessoa e evento).
3. **Deslocamentos:** linhas repetíveis — Origem, Destino, "Ida e volta" (marcado), Km (calculado pelo mapa quando possível, com "Calculado pelo mapa" e opção "Corrigir km"), Consumo (vem do veículo da pessoa), Preço do litro (vem da regra da UF), Pedágio, Comprovante. Combustível, depreciação e total são calculados e mostrados como texto. "+ Adicionar deslocamento".
4. **Itens:** pré-preenchidos pela regra do tipo de evento (remuneração, alimentação), editáveis; "+ Adicionar item" (Adicional, Montagem, Outro) com comprovante.
5. **Resumo ao vivo** (cartão à direita em `xl`, abaixo em telas menores): total, km total, alerta que a solicitação vai ter ("Esta solicitação vai entrar com alerta: custo de R$ 0,74 por km.").
6. Ações: primário "Registrar solicitação", secundário "Cancelar".
   Sucesso: vai para `/custos?protocolo=STF-202611-0013` com toast "Solicitação STF-202611-0013 registrada em nome de [Staff 07]."

### 11.4 Formulário de custo do staff (`/solicitar-custo`)

Substitui o Google Forms "Nova solicitação de custo time IAM". Fora do `(time)`, como "Meu cadastro" e a resposta da enquete: pede
login e que o usuário seja staff, sem perfil do Eventos. Visual do login (`MolduraDeEntrada`), pensado para o celular.

**Rotas:** `/solicitar-custo` (os eventos da pessoa com o prazo aberto e as solicitações anteriores) e `/solicitar-custo/[eventoId]`
(o formulário do evento; é também o link direto que o time copia na aba Custos do evento).

**Quem e quando:**
- A pessoa é a da sessão; nenhum id de pessoa vem do formulário.
- Só aparecem (e só são aceitos) os eventos em que ela está na escala (convocação sugerida, convidada ou aceita).
- Evento cancelado não abre o formulário ("Este evento foi cancelado…"); o time ainda pode registrar em nome da pessoa.
- **Prazo:** abre no primeiro dia do evento e fecha no fim do **5º dia depois do último dia** (inclusive), no fuso de São Paulo
  (`DIAS_DE_PRAZO_DO_FORMULARIO`, `src/modules/custos/domain/prazo.ts`). Antes: "O formulário abre em 15/12…". Depois: "O prazo
  acabou em 22/12 (5 dias depois do último dia do evento). Fale com o time de eventos…". O registro em nome da pessoa (§11.3) não tem prazo.
- Uma solicitação por pessoa e evento (a mesma restrição do banco). Quem já tem solicitação (enviada por ela ou registrada pelo
  time) vê o protocolo, a situação ("Em conferência pelo time", "Aprovada · aguardando pagamento", "Reprovada: motivo") e o que foi enviado.
- **Correção:** como no registro do time, só a solicitação **reprovada** é corrigida (pendente não se altera). A pessoa vê o motivo,
  usa "Corrigir e reenviar" e a solicitação volta para a fila. Prazo da correção: 5 dias depois da reprovação (`DIAS_PARA_CORRIGIR`)
  ou o prazo do evento, o que acabar depois. Os valores fixos do evento e os itens lançados pelo time ficam como estão; os
  comprovantes são da solicitação e sobrevivem à correção (a pessoa pode acrescentar ou trocar).

**Campos (o que o sistema não sabe):**
1. "Você foi com o seu carro?" Sim / Não.
2. **Deslocamento de carro** (repetível, até 10): de onde saiu, para onde foi, km de um sentido, consumo (vem do Meu cadastro), pedágio de um sentido, "Ida e volta". Combustível, depreciação e total são
   calculados pelo servidor e mostrados ao vivo.
3. **Outras despesas do deslocamento** (repetível, até 10): o que foi + valor (estacionamento, ônibus, aplicativo). Entram como itens "Outro".
4. **Comprovantes** (só com o anexo ligado): botão "Anexar comprovante" (foto ou PDF; no celular abre câmera, galeria ou arquivos).
   Até 3 arquivos de 8 MB; JPEG, PNG, WebP ou PDF, conferidos no servidor pelos primeiros bytes do arquivo. Cada arquivo sobe
   sozinho, assim que é escolhido, e aparece na lista com "Remover"; foto grande é reduzida no navegador (lado maior de 2.000 px)
   antes de enviar. **Obrigatório** quando há deslocamento ou despesa: sem comprovante o envio é recusado ("Anexe pelo menos um
   comprovante…"). O que já foi anexado continua lá se a pessoa sair e voltar.
5. **Valores fixos do evento** (só leitura): remuneração e alimentação da regra de custo do tipo do evento. O staff não pede:
   entram sozinhos na solicitação, como itens da regra, com o mesmo valor que o registro do time sugere (quantidade 1; regra por
   hora ou por dia aparece com o aviso "entra 1 hora; o time confere as horas"). Sem regra para o evento, a seção não aparece.
6. Total da solicitação (calculado, já com os fixos) e botão "Enviar solicitação".

**Sem carro e sem despesa:** a solicitação leva só os valores fixos do evento e não pede comprovante (não há gasto a comprovar).
Se o evento também não tiver valor fixo, não há o que enviar ("Informe pelo menos um deslocamento de carro ou uma despesa.").

É o mesmo registro do time (validação, cálculo pelas regras, protocolo `STF-…`, fila de auditoria). Grava sem `registrado_por` e o
`registro_acao` leva `propria: true`; na fila aparece sem o selo "Registrado pelo time".

**Do Google Forms para o sistema:**

| Campo do Forms | No sistema |
|---|---|
| Qual seu nome | Não existe: é a pessoa da sessão. |
| Qual evento | Lista dos eventos da pessoa com o prazo aberto (ou o link direto). |
| Consumo médio do veículo | Campo do deslocamento, já preenchido com o consumo do Meu cadastro. |
| Valor do litro e tipo do combustível | Preço do litro: **a pessoa não informa** (desde 25/11/2026). O servidor usa a regra de combustível da UF, se a líder cadastrou uma; senão, o padrão de R$ 6,50. O formulário mostra o valor só como informação. **Tipo do combustível: fora** (não entra no cálculo e o modelo não tem onde guardar). |
| Data do último dia ou da Masterclass | Fora: o sistema já sabe as datas do evento. |
| Valor do custo do seu deslocamento | Não se digita: o sistema calcula (combustível, pedágio e depreciação pelas regras) e soma as despesas. |
| Descrição do lançamento | A descrição de cada despesa; combustível e pedágio saem do deslocamento. |
| Se utilizou seu veículo, qual a distância (faixas) | Os km de um sentido; a faixa de depreciação sai deles. "Não se aplica" = "Não fui com o meu carro". |
| Comprovante do deslocamento (arquivo) | Anexo da solicitação (até 3 arquivos), obrigatório quando há deslocamento ou despesa. Tabela `eventos.comprovante_custo`; as colunas antigas `comprovante_url` ficam como estão. |

**Onde ficam os arquivos:** no Storage do Supabase do projeto, bucket **privado** `eventos-comprovantes`, acessado só pelo servidor
pelo protocolo S3, com uma chave de acesso S3 (que só alcança o Storage; nunca a `service_role`). O nome do objeto é gerado no
servidor (`custos/<evento>/<id>.<extensão>`), sem nada do nome original. A pessoa abre os próprios anexos e o time abre na
auditoria, sempre por rota autenticada que redireciona para um endereço pré-assinado de 5 minutos; trocar o id na URL não abre
anexo de outra pessoa (404). Sem as variáveis `COMPROVANTES_S3_*` o anexo fica **desligado**: o formulário funciona sem o campo e
sem exigir comprovante. No modo local (`npm run dev:local`) os arquivos vão para `.banco-local/comprovantes`. Para conferir a
credencial em produção: `npm run comprovantes:testar` (imprime só "ok" ou a etapa que falhou).

**Para o time usar o link:** botão "Copiar link" em Custos (§11.1). Em Configurações › Modelos de copy, o cartão do link de custos
mostra o endereço do formulário do sistema para copiar e salvar em `link_custos` (a copy de escalação continua usando o valor configurado).

**Estados (Custos):**
- Fila vazia em "Para auditar": `CircleCheck` — "Nenhuma solicitação para auditar." / "Quando uma solicitação for registrada, ela aparece aqui."
- Vazio por filtro: padrão.
- Sem regra de custo para a UF/tipo: faixa de atenção no formulário "Não há preço do litro cadastrado para AM. Informe o valor ou cadastre em Configurações › Regras de custo."
- Erro ao aprovar/reprovar: toast de erro, o painel não avança.
- Carregando: esqueleto da tabela; no painel, esqueleto das tabelas.

**Acessibilidade:** valores em dinheiro com o texto completo (o leitor de tela lê "R$ 486,30"); chips de alerta com texto; o painel tem título com o protocolo; ao avançar para a próxima, o foco vai para o título do painel e o novo protocolo é anunciado.

**Responsividade:** a tabela da fila tem 9 colunas — em 1280 px, "Recebida em" e "Financeiro" vão para baixo de "Auditoria" (mesma célula, 12 px) para caber sem rolagem. O painel de 720 px cobre a lista por cima.

---

## 12. Configurações

**Objetivo:** editar o que muda as contas do sistema sem mexer no código: regras de custo, regras de vagas, modelos de copy, locais e hotéis.

**Rotas e abas:** **Regras de custo | Vagas por tipo de evento | Modelos de copy | Locais e hotéis | Aviso de voos | Acesso do time | Acesso da SDC**.
Cabeçalho: "Configurações" / "Valores e modelos usados pelo sistema. Mudanças valem dali em diante." Sem permissão (quando houver login): `SemPermissao`.

### 12.1 Regras de custo

- Uma tabela por categoria (Remuneração, Alimentação, Depreciação, Adicionais, Montagem, Combustível, Limites de alerta), cada uma num cartão com `h3`.
- Colunas: Nome | Tipo de evento ("Todos" se vazio) | UF ("Todas") | Unidade ("por evento", "por dia", "por hora", "por deslocamento", "por litro", "fixo") | Valor (direita) | Vale desde | Situação (Ativa/Inativa) | "Editar".
- Depreciação e limites mostram os parâmetros em texto: "de 100 a 249 km → R$ 80,00"; "Crítico: consumo abaixo de 7,5 km/l".
- **Editar** (painel): Valor (R$), "Vale a partir de" (data; padrão hoje), Observação. Ajuda: "O valor antigo fica guardado. Solicitações já registradas não mudam."
  Toast: "Novo valor de Alimentação (Confronto) vale a partir de 01/12."
- Histórico por regra: no painel de editar, acima do recolhível, a linha fixa "Valor atual: R$ X desde dd/mm/aaaa". Se já existe vigência futura, outra linha: "Próximo valor: R$ Y a partir de dd/mm/aaaa". "Valores anteriores (N)" abre fechado (§3.14) só quando sobra vigência além da atual e da próxima. A lista aberta é exatamente essas N. Limite de alerta mostra o texto dos parâmetros no lugar do R$.

### 12.2 Vagas por tipo de evento

- Lista de tipos (cartões): "Confronto (CONF)", "Imersão Prosperar (ASM)"… Cada cartão mostra as funções em linguagem simples:
  "Staff líder: 1 a cada 25 pessoas do público, arredondando para cima" · "Pai/mãe: 1 a cada 15 pessoas na fila" · "DJ: 1 fixo" · "Staff: definido em cada evento".
  Quando Staff tem fórmula (o ASM), o cartão traz um aviso "No evento": a sugestão desconta DJ, fotógrafo, social media e palestrante aceitos na escala, uma vez por pessoa, e não fica abaixo de 0. Sugestão e convite não descontam. A prévia lista as vagas com `listarEmPortugues` e números em pt-BR, com ninguém escalado. Staff "Definido em cada evento" avisa que não há desconto. Fórmula personalizada que não cita `escalados_` também avisa. A fórmula gravada não leva esse desconto.
- Tipo sem regra: faixa de atenção no cartão "Sem regra: estes eventos não recebem vagas sugeridas." (hoje Masterclass e Imersão de Negócios).
- **Editar** (painel): uma linha por função com "Como calcular" (rádio): "Número fixo" (campo N) / "1 a cada N pessoas do público" / "1 a cada N pessoas na fila" / "Definido em cada evento". Nada de fórmula digitada.
  Prévia: "Com 180 pessoas de público e 90 na fila, e ninguém escalado, 8 vagas." Na linha de Staff, o aviso "No evento" descreve os controles (`aria-describedby`, `aria-live`). Staff definido em cada evento diz que não desconta. Ajuda: "Vale para eventos novos e para escalas ainda sem número confirmado."
- **Funções do tipo** (ADR 0013, migration 0029): a líder (`config.regras_vagas`) marca quais funções o tipo tem; o time vê a mesma lista só para leitura. Lista vazia (tipo reativado ou função ainda não habilitada) mostra "Nenhuma função habilitada neste tipo." Antes de salvar um desligamento, a tela avisa: "As vagas desta função deixam de ser geradas. Vaga já confirmada ou com gente permanece na escala." Escala aberta não impede o desligamento. Código inativo sai ao salvar. A leitura usa o `Promise.all` que já busca tipos e funções; a coluna vem no `SELECT` do tipo.
- **Treinador no resumo do evento** (ADR 0012, migration 0028): o campo de quantidade aparece quando o tipo contém `TREINADOR`. Inteiro de 1 a 500 gera a vaga. Vazio não gera. 0 e acima de 500 não são gravados (CHECK da 0028). Quem tem `evento.editar` grava a quantidade (decisão (c) do usuário em 08/12/2026, 09:32 UTC-3: o time define as vagas de Treinador, como já está). Com a função desligada o campo fica escondido, sem aviso, e o número já gravado permanece. O campo entra no `SELECT` do evento que a página já faz.

### 12.3 Modelos de copy

- Tabela: Nome | Tipo (Escalação, Hospedagem, Lembrete, Alteração) | Situação (Ativo/Inativo) | Atualizado em | "Editar".
- **Editor** (página `/configuracoes/modelos-de-copy/[id]`, duas colunas em `lg`):
  - Esquerda: "Texto do modelo" (texto longo, fonte normal) + barra "Inserir campo" com botões de nome amigável ("Nome", "Função", "Datas", "Horário", "Local", "Voo de ida", "Voo de volta", "Hotel", "Colega de quarto", "Carona"), que inserem a variável no cursor.
  - Direita: "Prévia" com uma pessoa de exemplo (seletor "Ver com: [Staff 03] · CONF_AM_60"); campos sem dado aparecem como `[falta: voo de ida]`, igual à Comunicação.
  - Validação: variável desconhecida — "O campo {{pessoa.apelido}} não existe. Use os botões de Inserir campo."
  - Ações: primário "Salvar modelo"; secundário "Desativar". Aviso ao salvar: "Copys já enviadas não mudam. As ainda não enviadas usam o texto novo."

### 12.4 Locais e hotéis

A base vem do **IAM Control**: os locais das turmas entram sozinhos pela sincronização (a cada 30 minutos) e cada linha
diz de onde veio. O time cadastra à mão só o que não existe lá: hotéis que a SDC reserva fora do local do evento e
apartamentos da IAM.

- Filtros: busca por nome ou cidade; atalhos de tipo (Todos | Locais de evento | Hotéis | Apartamentos) e de origem
  (Qualquer origem | Do IAM Control | Cadastrados no Eventos).
- Tabela: Nome | Tipo (Local de evento, Hotel, Apartamento) | **Origem** (chip "IAM Control" com cadeado, ou
  "Cadastrado no Eventos") | Cidade/UF | Capacidade | Localização no mapa (chip "Informada" sucesso / "Sem localização"
  atenção) | Em uso ("3 ev. · 1 hosp.") | "Editar" e, sem uso, "Arquivar".
- Primário "Novo local" → painel (subtítulo "Os locais dos eventos chegam sozinhos do IAM Control. Cadastre aqui o que
  não existe lá."): Nome, Tipo, CEP, Logradouro, Número, Complemento, Bairro, Cidade, UF, Capacidade e Localização no
  mapa (latitude e longitude copiadas do Google Maps; a busca automática entra numa próxima versão).
  Toast: "Hotel X salvo." ou "Hotel X salvo. Sem latitude e longitude, a distância até ele não é calculada."
- **Editar um local vindo do IAM Control:** Nome, Endereço, Cidade/UF e CEP aparecem como texto, com o cadeado e
  "Vem do IAM Control. Nome e endereço se atualizam sozinhos; para corrigir, altere o local lá." Editáveis, por serem
  do Eventos: **Tipo** (Local de evento ou Hotel; ajuda "Marque como hotel o local que também hospeda o staff: ele
  passa a aparecer na hospedagem."), **Complemento**, **Capacidade** e **Localização no mapa**.
- Cadastrar à mão um lugar que já veio do IAM Control é recusado: "\"Hotel Sibara\" em Balneário Camboriú/SC já veio do
  IAM Control como local de evento. Edite esse cadastro em vez de criar outro (para hospedar o staff nele, mude o tipo
  para Hotel)." A comparação ignora maiúsculas, acentos e espaços repetidos.
- Hotel cadastrado à mão (pelo time ou pela SDC) com o mesmo nome, cidade e UF de um local do IAM Control é **ligado**
  a ele na sincronização seguinte: a linha passa a "IAM Control", com o nome e o endereço de lá, e mantém tipo,
  complemento, capacidade e localização.
- Nome repetido no mesmo tipo e cidade: "Já existe \"Hotel X\" em Manaus/AM. Edite o cadastro existente."
- Tipo de local com hospedagem não muda: "Este local tem hospedagem: o tipo não muda enquanto ela existir."
- Arquivar local em uso: sem botão; pelo servidor, "Este local está em 3 eventos." A sincronização nunca apaga nem
  arquiva local: o que deixou de vir do IAM Control continua na lista até o time arquivar.

### 12.5 Aviso de voos (`/configuracoes/voos`)

- Um cartão, "Aviso de passagens a pedir": campo **"Avisar quantos dias antes do evento"** (inteiro de 7 a 365; padrão **90**, os 3 meses) + "Salvar aviso". Só a líder edita (`config.aviso_de_voos`); o time vê o valor em vigor e o motivo "Só a líder pode mudar o aviso de voos." (a aba aparece com "só leitura").
- Abaixo do campo, o que o valor significa: "Em vigor: 90 dias antes do evento (o padrão: 3 meses)", "Na janela: entre 90 e 61 dias antes do evento", "Atrasado: com 60 dias ou menos".
- **Atrasado acompanha o aviso:** dois terços dos dias do aviso, no máximo 60 (aviso de 90 ou mais → 60; de 45 → 30; de 30 → 20). Assim sempre existe um trecho "na janela" antes do "atrasado", qualquer que seja o valor.
- **O aviso é por evento** (desde 24/11/2026): entra o evento que chegou ao prazo e ainda não tem nenhum pedido de voo; sai quando o primeiro pedido é registrado ou quando o time marca "não precisa de voo" (§10.1). Não depende de ninguém estar marcado como Avião na escala, porque o voo é pedido antes dela. Os eventos do polo de casa (Americana, código `AM`) nunca entram no aviso, porque a equipe é de lá; o pedido de voo continua liberado para eles.
- O aviso é só na tela (Início e topo de Voos, §4 e §10.1), para a líder e para o time; não manda e-mail nem WhatsApp. Mudar o prazo vale dali em diante e fica no histórico (`registro_acao`, `CONFIGURACAO_ALTERADA`).
- Toast: "Aviso de voos salvo: começa 120 dias antes do evento e o pedido conta como atrasado a partir de 60 dias." Erros no campo: "Use um número inteiro de dias, sem vírgula." / "Use de 7 a 365 dias."

### 12.5.1 Avisos (`/configuracoes/avisos`)

Liga e desliga cada tipo de aviso do sino (§4.7). O time vê a aba como "só leitura".

### 12.6 Acesso da SDC (`/configuracoes/acesso-da-sdc`)

- Cartão "Pessoas da SDC com acesso à área de voos e hospedagem": tabela com Nome, E-mail, situação (chip "Ativo" ou "Desativado: não entra") e, para a líder, "Desativar" / "Reativar". O time vê a lista sem controles ("A líder inclui os e-mails da agência.").
- Cartão "Incluir alguém da SDC" (só a líder, `config.acesso_da_sdc`): **Nome** e **E-mail (conta Google)** ("O mesmo e-mail com que a pessoa entra no Google."). Ajuda: "A pessoa não precisa de cadastro na IAM: basta o e-mail da conta Google dela. O e-mail não muda depois; para trocar, desative este e inclua o novo."
- E-mail de alguém da IAM (qualquer conta do cadastro, ativa ou não) é recusado: "Este e-mail é de alguém da IAM. O acesso dela é em Acesso do time."
- Desativar corta o acesso no próximo clique da pessoa. E-mail repetido é recusado ("Este e-mail já está na lista da SDC."; se estiver desativado, a mensagem manda reativar).
- Vazio: "Ninguém da SDC tem acesso ainda." / "Inclua abaixo o e-mail de quem cuida dos pedidos na agência."

**Estados (Configurações):** carregando e erro padrão; vazio por aba ("Nenhum modelo de copy." + "Novo modelo"; "Nenhum local cadastrado." / "Os locais dos eventos chegam do IAM Control. Cadastre aqui os hotéis e apartamentos que não existem lá." + "Novo local").

---

## 13. Tabela de situações (rótulo, tom e ícone)

Use sempre estes rótulos. Os `switch` sobre esses valores devem ter o caso `default` com `never` (regra do projeto).

**Escala do evento** (`evento.status_escala`, classe `situacao-*`):

| Valor | Rótulo | Ícone |
|---|---|---|
| SEM_ESCALA | Sem escala | `CircleDashed` |
| RASCUNHO | Escala em andamento (o valor no banco continua `RASCUNHO`) | `PencilLine` |
| AGUARDANDO_APROVACAO (novo) | Aguardando aprovação | `Hourglass` |
| DEVOLVIDA (novo, ver 14) | Não aprovada | `Undo2` |
| APROVADA | Escala aprovada | `BadgeCheck` |
| COMUNICADA | Escala comunicada | `Send` |

**Pessoa na escala** (`convocacao.status`): desde nov/2026 a Montar escala não mostra estes chips (quem está na escala conta como confirmado e entra como `ACEITA`). Os rótulos continuam valendo no histórico da ficha da pessoa, onde há dados antigos.

| Valor | Rótulo | Tom | Ícone |
|---|---|---|---|
| SUGERIDA | Na escala (não avisada) | Neutro | `UserPlus` |
| CONVIDADA | Aguardando resposta | Informação | `Clock` |
| ACEITA | Confirmou | Sucesso | `CircleCheck` |
| RECUSADA | Não pode | Perigo | `CircleX` |
| CANCELADA | Removida | Neutro (riscado) | `UserMinus` |

**Copy** (`mensagem.status` + regra de bloqueio):

| Situação | Rótulo | Tom | Ícone |
|---|---|---|---|
| bloqueada (calculada: falta dado) | Falta dado | Atenção | `TriangleAlert` |
| GERADA | Pronta | Sucesso | `CircleCheck` |
| DESATUALIZADA | Desatualizada | Atenção | `RefreshCw` |
| ENVIADA | Enviada | Informação | `CheckCheck` |
| FALHOU (só com WhatsApp) | Falhou | Perigo | `CircleX` |

**Disponibilidade:** Pode (sucesso, `Check`) · Não pode (perigo, `X`) · Sem resposta (neutro, `Minus`). **Enquete:** Aberta (informação) · Encerrada (neutro).

**Custos — auditoria:** PENDENTE "Para auditar" (informação, `Clock`) · APROVADO "Aprovada" (sucesso) · REPROVADO "Reprovada" (perigo).
**Custos — financeiro** (texto, sem chip): AGUARDANDO_AUDITORIA "Aguardando auditoria" · AGUARDANDO_PAGAMENTO "Aguardando pagamento" · PENDENTE_CADASTRO "Cadastro pendente (sem PIX)" · PAGO "Pago em dd/mm" · REJEITADO "Rejeitado pelo financeiro".
**Alerta de custo:** CRITICO "Crítico" (perigo, `OctagonAlert`) · ALERTA "Alerta" (atenção, `TriangleAlert`) · NENHUM (sem chip).

**Pedido de voo:** A pedir (neutro) · Pedido à SDC (informação) · Emitido (sucesso) · Alterado pelo time (atenção) · Cancelado (neutro, riscado).
**Crédito de hotel:** Válido (sucesso) · Vence em N dias (atenção) · Vencido (perigo) · Usado (neutro).

---

## 14. Dados que faltam no banco para estas telas

Levantado comparando as telas com `src/core/db/schema/`. Sem isso, a tela correspondente não fecha.

| Tela | Falta | Sugestão (decisão do especialista em dados) |
|---|---|---|
| Escalas · Aprovação | Situação "aguardando aprovação" e "devolvida" (o `check` de `status_escala` só aceita SEM_ESCALA, RASCUNHO, APROVADA, COMUNICADA) | Novos valores ou colunas `enviada_aprovacao_em`; manter o `evento_aprovacao_check` |
| Escalas · Aprovação | Comentário e data da devolução; histórico de envios/aprovações | Tabela de histórico da aprovação (evento, ação, comentário, quando, quem) |
| Montar escala | Distinguir "número sugerido" de "número confirmado" por função | Coluna de confirmação na `escala` (ex.: `vagas_confirmadas_em`) e guardar o sugerido da regra |
| Montar escala | "Alterada depois da aprovação" | Derivável de `convocacao.criado_em` > `evento.aprovado_em`, ou flag |
| Selo "Registrado pelo time" | Quem registrou em nome de quem: resposta à escala, disponibilidade, solicitação de custo, voo | Coluna de origem (ex.: `registrado_pelo_time boolean` + `registrado_por`) em `convocacao`, `disponibilidade`, `solicitacao_custo` e no futuro `voo_pedido` |
| Pessoas | Polo/cidade da pessoa e "cadastro completo / falta PIX" sem expor o dado sensível | View no `sensivel`/GH que devolva só cidade/UF e flags ("tem PIX", "tem endereço") |
| Logística | Voos, hotel, quartos, créditos (fase 3) | Tabelas previstas na doc 02; Caronas já tem dados |
| Comunicação | Quais dados faltam para cada copy (para o alerta "falta voo de ida") | Regra de copy devolver a lista de variáveis sem valor |
| Início | "Convidada há mais de 2 dias" | Já existe `convocacao.convidada_em`; só confirmar o prazo |

---

## 15. Ordem sugerida de construção

Segue a ordem do Vitor (calendário → escala → aprovação → comunicação) e começa pelos componentes:

1. Componentes da seção 3 (cabeçalho, cartão, botões, chip, tabela, campo, filtros, abas, painel/modal, toast, selo, estados) + link "Pular para o conteúdo" + `.situacao-*` no tema escuro.
2. Evento · Resumo + cartão do Calendário virando link.
3. Montar escala + painel de sugestões + Registrar resposta (com Realtime).
4. Escalas (lista) + Aprovação.
5. Comunicação (lista e do evento, com Realtime).
6. Início (depende dos dados das telas anteriores).
7. Disponibilidade → Pessoas → Custos → Configurações.
8. Logística: Caronas primeiro; Voos, Hospedagem e Créditos quando a fase 3 de dados existir.
