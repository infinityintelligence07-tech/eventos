# ADR 0005 — Geocodificação dos locais no worker

- **Status:** proposto
- **Substitui em parte:** o trecho do ADR 0001 que escolhe o Google Maps Platform para geocodificar. Esse caminho não foi implementado. O cadastro da pessoa já usa Nominatim.

## Contexto

`eventos.local` tem `lat` e `lng`. A tela de locais grava o que foi digitado e deixa vazio (`fluxos/eventos/locais.ts`). Não há marca de origem da coordenada. `eventos.pessoa_evento` já tem `geocodificado_em`: nulo significa coordenada digitada ou ainda não geocodificada.

O Nominatim está em `src/core/integrations/localizacao/localizacao.ts`, usado no “Meu cadastro”:

- `User-Agent: EventosIAM/1.0 (+https://eventos.iamcontrol.com.br)`;
- no máximo um pedido a cada 1,1 s, numa fila deste processo;
- prazo de 10 s;
- o endereço não vai para o log.

A política de uso do Nominatim pede identificação, cache e no máximo um pedido por segundo, sem lote em paralelo. Dois processos (site e worker) têm filas separadas e, juntos, passam de um pedido por segundo.

O worker é pg-boss 12 no schema `pgboss_eventos` (`src/core/jobs/boss.ts`, `src/worker.ts`). Não há BullMQ. As filas de hoje (`sincronizar-turmas`, colaboradores, avisos) usam `retryLimit` e `retryDelay`. `deadLetter` só pode ser definido na criação da fila (`src/jobs/fila.ts`). Não há fila de geocodificação.

Decisão de produto já confirmada: geocodificar locais. Coordenada digitada à mão não é sobrescrita.

## Decisão

Job `geocodificar-locais` no worker que já existe. A tela não chama o Nominatim.

Coluna nova `eventos.local.coordenada_origem`, texto, nulo ou `MANUAL` ou `GEOCODIFICADA`. Na migration, linha que já tem `lat` ou `lng` nasce `MANUAL`. Número da migration **a definir pelo gerente**: o próximo número livre na fila serial na hora do PR. Não é a 0027 (PR #59). A 0028 (`vagas_treinador`) e a 0029 (`funcoes_habilitadas`) já saíram no PR #63. A coluna é aditiva.

O job só preenche local com as duas coordenadas nulas e com cidade e UF. Antes de gravar, lê de novo: se a origem é `MANUAL`, ou se já há coordenada, não grava. Quem edita `lat`/`lng` na tela marca `MANUAL`. Endereço geocodificado que muda depois pode ser buscado de novo; endereço com origem `MANUAL` não.

Um `pg_advisory_lock` único cobre todo pedido ao Nominatim, no site (Meu cadastro) e no worker. A fila do job nasce com concorrência 1 e `deadLetter = geocodificar-locais-dlq`. Retentativas: `retryLimit`, `retryDelay` e `retryBackoff` do pg-boss. As filas deste repo não configuram atraso aleatório; o job espera até 250 ms a mais, sorteados, antes do HTTP. Esgotou a tentativa: a coordenada continua nula e o job fica na DLQ. Não se inventa ponto.

Cache: a própria linha do local. Não se pede de novo o mesmo endereço normalizado já gravado como `GEOCODIFICADA`. O `User-Agent` atual permanece. Sem lote paralelo: o lock serializa, inclusive entre réplicas do worker.

Idempotência: a chave do job é o id do local. Rodar duas vezes no mesmo endereço não chama o Nominatim de novo e não troca `MANUAL`.

## Alternativas

| Opção | Por que não |
|---|---|
| Geocodificar no pedido da tela | Um endereço lento segura a tela, e vários usuários furam o limite de um pedido por segundo. |
| Google Geocoding (ADR 0001) | Não há cliente disso no código. O Nominatim já está aceito para a pessoa e não tem custo. |

## Consequências

- (+) Local sem coordenada passa a ter ponto para a distância e para o OSRM (ADR 0006).
- (+) Coordenada digitada sobrevive à sincronização e ao job.
- (−) Com uma réplica a mais do worker, o lock segura o segundo processo. É o custo de cumprir a política do Nominatim.
- (−) Local só com cidade, sem logradouro, pode cair no centro da cidade. A origem fica `GEOCODIFICADA` mesmo assim; o time corrige digitando, e aí vira `MANUAL`.

## Performance / latência

A lista e a ficha do evento leem `lat`/`lng` na consulta do local que já fazem. Nenhum pedido HTTP e nenhuma consulta extra na tela. O job, no worker, lê uma página de locais pendentes num comando, espera o Nominatim (um por segundo, fora do banco) e grava a página num `UPDATE` só. Não há um `UPDATE` por local em sequência.

O lock do Meu cadastro é na gravação do endereço, que já escreve no banco. Não entra em tela de lista.

## Ordem por especialista

1. **Dados** — coluna `coordenada_origem` e o preenchimento `MANUAL` das coordenadas que já existem. Número a definir pelo gerente.
2. **Dev** — fila, lock compartilhado com `localizacao.ts`, job idempotente, DLQ. Reusa `localizarEndereco`.
3. **DevOps** — uma réplica do worker basta; se houver mais de uma, o lock continua valendo. Não criar a fila à mão com outras opções: `deadLetter` não muda depois.
4. **Dev**, no `eventos_local` — local vazio é preenchido; local `MANUAL` permanece; a segunda passagem não chama o Nominatim.
