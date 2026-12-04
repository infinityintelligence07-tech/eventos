# ADR 0006 — Hospedagem pelo tempo de deslocamento (OSRM)

- **Status:** proposto
- **Substitui em parte:** o trecho do ADR 0001 que escolhe a Routes API do Google para distância e tempo. Pedágio estimado não entra nesta decisão. A coluna `pedagio_centavos` de `rota_cache` continua nula.

## Contexto

`distanciaKm` (`src/modules/escala/domain/distancia.ts`) é haversine, “até existir rota pelo mapa (`rota_cache`)”. A tabela `eventos.rota_cache` existe desde a 0001: `provedor`, `origem_hash`, `destino_hash`, textos `origem` e `destino`, `km`, `tempo_min`, `pedagio_centavos`, `consultado_em`, único em (`provedor`, hashes). Nenhum módulo lê essa tabela. Não há cliente HTTP de rotas. Não há biblioteca de disjuntor no `package.json`.

A coordenada de residência está em `eventos.pessoa_evento.lat/lng`. É dado pessoal. A do local está em `eventos.local`.

`eventos.tipo_evento` não tem limite de hospedagem. Prazos editáveis hoje são chaves de `eventos.configuracao` ou colunas do tipo. `eventos.configuracao` é uma chave global, não um valor por treinamento.

Decisão de produto já confirmada: hospedagem por tempo de deslocamento, OSRM em servidor próprio. Limites: ASM pelo menos 1 h 30, Confronto pelo menos 30 min, Masterclass pelo menos 2 h 30, os demais pelo menos 1 h 30. Limites e margem de alerta de 10 min são configuráveis por treinamento, em Configurações. Passou do limite: o sistema marca hotel. Até 10 min abaixo: alerta para decisão manual. A coordenada de residência não sai para terceiros e não vai para o log.

## Decisão

Porta no módulo de logística, no mesmo desenho de `createIamControlClient`: função que recebe URL, prazo e `fetch`, devolve o tempo em minutos, valida a resposta com Zod. O domínio não importa HTTP. O adaptador fica em `src/core/integrations/osrm`.

Função pura, com o tempo já em mãos:

- sem tempo (sem cache, OSRM fora, coordenada faltando) → não marca hotel; a tela pede decisão manual;
- tempo maior ou igual ao limite → marca hotel;
- tempo maior ou igual a limite menos margem, e menor que o limite → alerta, sem marcar;
- abaixo disso → não marca por esta regra.

Limite e margem moram em `tipo_evento`: `hospedagem_limite_min` e `hospedagem_margem_min`, os dois nulos. Nulo usa o padrão do código: ASM 90, CONF 30, MC 150, qualquer outra sigla 90; margem 10. IPR cai nos 90, o mesmo número do ASM. Configurações grava por tipo, na tela que já edita o tipo. A migration dessas colunas é aditiva, número **a definir pelo gerente** (não é 0027–0030). Sem as colunas preenchidas o padrão do código já vale.

Cache em `rota_cache`, `provedor = 'osrm'`. A chave é o hash das coordenadas arredondadas a 3 casas decimais (cerca de 110 m). Os textos `origem` e `destino` não recebem coordenada nem endereço de residência: guardam só o rótulo `residencia` / `local` e o id do local. Coordenada bruta não entra na tabela nem no log do pino. O adaptador corta coordenada de qualquer mensagem de erro. TTL de 90 dias em `consultado_em`. Cache vencido não serve para marcar hotel; o job busca de novo. Hash novo (alguém mudou a coordenada) não reusa a linha velha.

Variáveis, no mesmo Zod de `src/core/config/leitura.ts`: `OSRM_BASE_URL` e `OSRM_TIMEOUT_MS` (padrão 2000). Sem URL, a regra inteira fica em decisão manual e ninguém marca hotel. O adaptador recusa host público conhecido (`router.project-osrm.org` e o Nominatim). O servidor é o nosso.

Prazo curto, disjuntor no próprio adaptador (cinco falhas em um minuto abrem por trinta segundos, estado no processo). Sem biblioteca nova: há um único uso. Aberto ou estourado o prazo: o mesmo caminho de “sem tempo”. Haversine pode aparecer no alerta como distância em linha reta. Haversine não marca hotel.

Quem calcula é o worker, com a API `table` do OSRM: uma chamada HTTP com as coordenadas do lote e um `INSERT` do cache. A tela não fala com o OSRM.

## Alternativas

| Opção | Por que não |
|---|---|
| Google Routes (ADR 0001) | Manda a coordenada de residência para fora e não está implementado. O OSRM próprio cumpre o limite de tempo sem esse envio. Pedágio fica para outra decisão. |
| Chaves soltas em `eventos.configuracao` | O limite é por treinamento. O tipo de evento já é a unidade que Configurações edita. Uma chave por sigla espalha o padrão “demais” em várias linhas. |
| Marcar hotel pelo haversine quando o OSRM cai | Marca hotel errado. A decisão é falha fechada. |

## Consequências

- (+) Hotel automático só existe com tempo fresco do nosso OSRM.
- (+) A coordenada de residência não vai para o log nem para o texto do cache.
- (−) Duas residências a menos de cerca de 110 m compartilham chave. Para um limite de 30 minutos, o erro de tempo é aceitável; a privacidade pede esse arredondamento.
- (−) Sem `OSRM_BASE_URL`, ninguém ganha hotel automático. É o estado até o DevOps publicar o servidor.
- (−) O pedágio da regra de custo continua sem provedor. Este ADR não o resolve.

## Performance / latência

A tela lê o cache em lote, na mesma consulta das pessoas da escala (junção por hash, não uma consulta por pessoa). Falta de cache não dispara OSRM no pedido HTTP: a linha fica “rota pendente” e o hotel não é marcado. O worker chama `/table` uma vez para o lote e grava as linhas em um `INSERT`. Isso tira da tela N idas e voltas de 115 ms e tira N chamadas HTTP do caminho do usuário.

## Ordem por especialista

1. **Dev** — função pura da decisão, com os quatro resultados e os limites padrão. Sem rede.
2. **Dados** — colunas nulas em `tipo_evento`. Número a definir pelo gerente. O `GRANT UPDATE` por coluna de `app_eventos` em `tipo_evento` inclui as duas colunas.
3. **Dev** — adaptador, cache e job. Sem URL, só o alerta manual.
4. **DevOps** — OSRM na rede nossa, `OSRM_BASE_URL` e `OSRM_TIMEOUT_MS` no worker. Não apontar para o demo público.
5. **Segurança** — revisar que log, `rota_cache.origem/destino` e mensagem de erro não carregam coordenada de residência.
6. **Dev**, no `eventos_local` — tempo acima do limite marca; 10 min abaixo alerta; OSRM desligado não marca.
