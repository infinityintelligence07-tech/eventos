# ADR 0006 — Hospedagem pelo tempo de deslocamento (OSRM)

- **Status:** proposto. Segurança aprovou com as exigências desta revisão, incorporadas abaixo.
- **Substitui em parte:** o trecho do ADR 0001 que escolhe a Routes API do Google para distância e tempo. Pedágio estimado não entra nesta decisão. A coluna `pedagio_centavos` de `rota_cache` continua nula.
- **RIPD:** [docs/ripd-onda-0.md](../ripd-onda-0.md)

## Contexto

`distanciaKm` (`src/modules/escala/domain/distancia.ts`) é haversine, “até existir rota pelo mapa (`rota_cache`)”. A tabela `eventos.rota_cache` existe desde a 0001: `provedor`, `origem_hash`, `destino_hash`, textos `origem` e `destino`, `km`, `tempo_min`, `pedagio_centavos`, `consultado_em`, único em (`provedor`, hashes). Nenhum módulo lê essa tabela. Não há cliente HTTP de rotas. Não há biblioteca de disjuntor no `package.json`.

A coordenada de residência está em `eventos.pessoa_evento.lat/lng`. É dado pessoal, no mesmo grau que o endereço. A do local está em `eventos.local`. O redator `src/core/logging/redact.ts` já tira `lat` e `lng`. Não tira `latitude`, `longitude` nem `coordenadas`.

`eventos.tipo_evento` não tem limite de hospedagem. Prazos editáveis hoje são chaves de `eventos.configuracao` ou colunas do tipo. `eventos.configuracao` é uma chave global, não um valor por treinamento.

O worker de sincronização (`app_eventos_worker`, migration 0009) tem `UPDATE` na tabela `local` inteira e não escreve em `rota_cache`.

Decisão de produto já confirmada: hospedagem por tempo de deslocamento, OSRM em servidor próprio. Limites: ASM pelo menos 1 h 30, Confronto pelo menos 30 min, Masterclass pelo menos 2 h 30, os demais pelo menos 1 h 30. Limites e margem de alerta de 10 min são configuráveis por treinamento, em Configurações. Passou do limite: o sistema marca hotel. Até 10 min abaixo: alerta para decisão manual. A coordenada de residência não sai para terceiros e não vai para o log.

## Decisão

Porta no módulo de logística, no mesmo desenho de `createIamControlClient`: função que recebe URL, prazo e `fetch`, devolve o tempo em minutos, valida a resposta com Zod. O domínio não importa HTTP. O adaptador fica em `src/core/integrations/osrm`.

Função pura, com o tempo já em mãos:

- sem tempo (sem cache, OSRM fora, coordenada faltando) → não marca hotel; a tela pede decisão manual;
- tempo maior ou igual ao limite → marca hotel;
- tempo maior ou igual a limite menos margem, e menor que o limite → alerta, sem marcar;
- abaixo disso → não marca por esta regra.

Limite e margem moram em `tipo_evento`: `hospedagem_limite_min` e `hospedagem_margem_min`, os dois nulos. Nulo usa o padrão do código: ASM 90, CONF 30, MC 150, qualquer outra sigla 90; margem 10. IPR cai nos 90, o mesmo número do ASM. Configurações grava por tipo, na tela que já edita o tipo. A migration dessas colunas é aditiva, número **a definir pelo gerente**: o próximo número livre na fila serial na hora do PR. Não reusa a 0027 (PR #59). A 0028 (`vagas_treinador`) e a 0029 (`funcoes_habilitadas`) já saíram no PR #63. Sem as colunas preenchidas o padrão do código já vale.

### Coordenada na rede e no cache

A coordenada já vai arredondada a 3 casas decimais na URL do OSRM (cerca de 110 m). O processo não envia a precisão guardada no banco. O arredondamento limita o que sai na URL. Não é anonimato de grupo: quem tem o segredo do cache e a URL ainda associa o ponto a uma pessoa. A coordenada continua dado pessoal.

A chave do cache é HMAC-SHA256 com segredo só do worker (`OSRM_CACHE_SEGREDO`, mínimo 32 bytes), sobre o par arredondado e o lado (`residencia` ou `local` mais o id). Não é hash simples do número: o espaço de coordenadas com 3 casas cabe numa busca por força bruta se o hash não tiver segredo. Sem o segredo, a linha do cache não devolve a coordenada. O segredo não entra no banco nem no log.

Os textos `origem` e `destino` não recebem coordenada nem endereço. `CHECK`: cada um casa `^(residencia|local):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`. `provedor = 'osrm'`. TTL de 90 dias em `consultado_em`. Cache vencido não serve para marcar hotel. Um job diário no pg-boss apaga as linhas vencidas num único `DELETE`. Hash novo (coordenada mudou, ou o segredo rodou) não reusa a linha velha.

### Rede, URL e erros

`OSRM_BASE_URL` só passa se o host estiver numa allowlist explícita de rede privada (hostname nosso ou IP privado). Host público, entre eles `router.project-osrm.org` e o Nominatim, é recusado. O `fetch` usa `redirect: 'error'`. Sem URL na allowlist, ninguém marca hotel.

O OSRM e o proxy na frente dele nascem com access log desligado. A URL carrega a coordenada arredondada. APM, trace e o log do pino não gravam a URL nem a query. O lote da API `table` não passa de `OSRM_MAX_TABLE_SIZE` (padrão 100, o `max-table-size` do servidor). Lote maior é partido em várias chamadas no worker, nunca na tela.

O adaptador só propaga códigos fixos: `OSRM_INDISPONIVEL`, `OSRM_RECUSADO`, `OSRM_RESPOSTA_INVALIDA`, `OSRM_PRAZO`. Corpo, URL e mensagem de montante não viram erro da aplicação. O redator ganha as chaves `latitude`, `longitude` e `coordenadas` (a comparação já ignora `_` e maiúsculas). Prazo curto e disjuntor no próprio adaptador (cinco falhas em um minuto abrem por trinta segundos, estado no processo). Sem biblioteca nova. Haversine pode aparecer no alerta como distância em linha reta, sem coordenada. Haversine não marca hotel.

Quem calcula é o worker, com a API `table`: uma chamada HTTP do lote e um `INSERT` do cache. A tela não fala com o OSRM.

Papel do job, separado do `app_eventos_worker` da sincronização (esse já escreve `evento`, `local` e `escala`): `NOLOGIN NOINHERIT NOBYPASSRLS`, `SELECT (id, lat, lng)` em `eventos.pessoa_evento` e em `eventos.local`, e escrita só em `eventos.rota_cache` (`SELECT`, `INSERT`, `DELETE` do expurgo). Sem `UPDATE` em pessoa nem em local.

Variáveis, no Zod de `src/core/config/leitura.ts`: `OSRM_BASE_URL`, `OSRM_TIMEOUT_MS` (padrão 2000), `OSRM_CACHE_SEGREDO`, `OSRM_MAX_TABLE_SIZE`.

## Alternativas

| Opção | Por que não |
|---|---|
| Google Routes (ADR 0001) | Manda a coordenada de residência para fora e não está implementado. O OSRM próprio cumpre o limite de tempo sem esse envio. Pedágio fica para outra decisão. |
| Chaves soltas em `eventos.configuracao` | O limite é por treinamento. O tipo de evento já é a unidade que Configurações edita. Uma chave por sigla espalha o padrão “demais” em várias linhas. |
| Marcar hotel pelo haversine quando o OSRM cai | Marca hotel errado. A decisão é falha fechada. |

## Consequências

- (+) Hotel automático só existe com tempo fresco do nosso OSRM, em rede privada, com a URL allowlisted.
- (+) A coordenada não vai para o log, para o texto do cache nem para a mensagem de erro.
- (−) Sem `OSRM_BASE_URL` na allowlist, ninguém ganha hotel automático. É o estado até o DevOps publicar o servidor.
- (−) O pedágio da regra de custo continua sem provedor. Este ADR não o resolve.
- (−) Rodar o segredo do HMAC invalida o cache de uma vez. O job reconstitui sob demanda.

## Performance / latência

A tela lê o cache em lote, na mesma consulta das pessoas da escala (junção pelo HMAC, não uma consulta por pessoa). Falta de cache não dispara OSRM no pedido HTTP: a linha fica “rota pendente” e o hotel não é marcado. O worker chama `/table` uma vez por lote, respeitando `OSRM_MAX_TABLE_SIZE`, e grava as linhas em um `INSERT`. O expurgo diário é um `DELETE`. Isso tira da tela N idas e voltas de 115 ms.

## Ordem por especialista

1. **Dev** — função pura da decisão, com os quatro resultados e os limites padrão. Sem rede.
2. **Dados** — colunas nulas em `tipo_evento`, `CHECK` de `origem`/`destino`, papel do job com `SELECT` só em `(id, lat, lng)` e escrita só em `rota_cache`. Número da migration das colunas de limite a definir pelo gerente: o próximo número livre na fila serial na hora do PR, fora da 0027 (PR #59) e das 0028 e 0029 do PR #63. O `GRANT UPDATE` por coluna de `app_eventos` em `tipo_evento` inclui as duas colunas de limite.
3. **Dev** — adaptador (`redirect: 'error'`, códigos fixos, HMAC), cache e job diário de expurgo. Sem URL allowlisted, só o alerta manual. Acrescentar `latitude`, `longitude` e `coordenadas` ao redator.
4. **DevOps** — OSRM na rede privada, access log desligado no OSRM e no proxy, sem APM na URL, `OSRM_BASE_URL` na allowlist, `OSRM_CACHE_SEGREDO` e `OSRM_MAX_TABLE_SIZE` no worker.
5. **Segurança** — revisar allowlist, redator e que `rota_cache.origem/destino` não carregam coordenada.
6. **Dev**, no `eventos_local` — tempo acima do limite marca; 10 min abaixo alerta; OSRM desligado não marca. Teste com coordenada sentinela `-10.123456,-40.654321` injetada num erro: o log e a mensagem propagada não contêm o número, só um código fixo.
