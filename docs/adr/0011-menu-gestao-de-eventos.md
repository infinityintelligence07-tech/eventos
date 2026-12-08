# ADR 0011 — Menu “Gestão de eventos” no IAM Control

- **Status:** proposto

## Contexto

O menu lateral do IAM Control está no repositório `IAM-Control-Frontend`, arquivo `src/layout/AppSidebar.tsx`. O item é um link único:

```ts
{ icon: <GestaoEventosIcon />, name: 'Gestão Eventos', path: GESTAO_EVENTOS_URL, external: true }
```

`GESTAO_EVENTOS_URL` está em `src/config/ecosystem.config.ts`. O padrão é `https://eventos.iamcontrol.com.br/`, e `NEXT_PUBLIC_ECOSYSTEM_GESTAO_EVENTOS_URL` troca isso sem mudar código. O comentário no arquivo diz que o link fica de fora do portal de login. O mesmo componente já desenha `subItems` (Relatórios é um exemplo, com itens aninhados). Não há endpoint do `IAM-Control-Backend` devolvendo esse menu: o array é do cliente.

No Eventos, os caminhos estáveis são `/disponibilidade` (lista do time, pede login) e `/solicitar-custo` (pedido do staff). A resposta pública de uma enquete é `/responder/{id}`, um endereço por enquete, sem URL única de menu. Não há rota de PDI (ADR 0010).

Decisão de produto já confirmada: “Gestão de eventos” vira um dropdown com sistema Eventos, PDI, link de disponibilidade e link de solicitação de custo.

## Decisão

A mudança é no `IAM-Control-Frontend`, no `AppSidebar`. O item deixa de ter `path` próprio e ganha `subItems`, todos `external: true`, no componente que já existe:

| Rótulo | Destino |
|---|---|
| Sistema Eventos | `GESTAO_EVENTOS_URL` (o mesmo de hoje) |
| Link de disponibilidade | `{GESTAO_EVENTOS_URL}` + `disponibilidade` |
| Link de solicitação de custo | `{GESTAO_EVENTOS_URL}` + `solicitar-custo` |
| PDI | fora do menu até existir URL |

O backend do IAM Control não entra. Não há dado novo, permissão nova nem redirect no servidor: o clique abre outra origem, como GC e Transbordo já fazem no mesmo arquivo.

PDI sem URL não vira item. Um href inventado cairia em 404. Quando o endereço existir, o item entra no mesmo array. Disponibilidade aponta para a lista do time, não para `/responder/{id}`, porque o menu não tem a enquete.

Este repositório não muda código por causa do menu. O trabalho é um PR no `IAM-Control-Frontend`.

## Alternativas

| Opção | Por que não |
|---|---|
| Montar o dropdown no `IAM-Control-Backend` | O menu não é servido por API. Um endpoint novo só para quatro URLs fixas acrescenta uma ida ao servidor em toda página, sem regra de negócio. |
| Um único link com âncoras dentro do Eventos | O pedido é um dropdown no IAM Control, ao lado dos outros sistemas. A página do Eventos não substitui esse menu. |

## Consequências

- (+) O destino do sistema Eventos continua centralizado em `GESTAO_EVENTOS_URL`.
- (+) Não há migration, papel de banco nem contrato novo.
- (−) PDI só aparece quando houver URL. Até lá o dropdown tem três itens.
- (−) Quem abre “disponibilidade” ou “solicitação de custo” cai no login do Eventos se não tiver sessão de lá. É o mesmo comportamento do link único de hoje.

## Ordem por especialista

1. **Dev** (repositório `IAM-Control-Frontend`) — trocar o item pelos `subItems`. Sem mudança no `IAM-Control-Backend` e sem mudança neste repo.
2. **Dev** — conferir o menu expandido e o recolhido (o arquivo já tem flyout). Os três links abrem o Eventos; PDI não está na lista.
3. Quando existir URL de PDI, o mesmo PR pequeno inclui o quarto item. Isso espera o ADR 0010 ter fonte, não este menu.
