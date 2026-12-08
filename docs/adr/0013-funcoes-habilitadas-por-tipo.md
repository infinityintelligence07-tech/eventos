# ADR 0013 — Funções habilitadas por tipo de evento

- **Status:** aceito (desenho). Decisões do usuário em 07/12: Q1 e Q4. Decisão (c) em 08/12/2026, 09:32 (UTC-3): o time define as vagas de Treinador. Decisões do gerente: Q2 e Q3.
- **Complementa** o ADR 0012 (coluna `vagas_treinador`) e o ADR 0003 (ordem de exibição). Não altera o texto dos ADRs 0002, 0003 e 0004.

## Contexto

O Treinador existe, por enquanto, só nos eventos ASM. O time de eventos vai configurar, em Configurações, quais funções cada tipo de evento tem. A quantidade de Treinador continua por evento, sem padrão (ADR 0012).

O texto do ADR 0012 não está neste repositório nem no PR #63. Este ADR não o reescreve. A regra que o código aplica é a que o #63 descreve: sem valor, não gera vaga; a quantidade é do evento, não da regra.

## Decisão

1. `eventos.tipo_evento.funcoes_habilitadas` é `text[]` não nulo, com default `{}`.
   - Os códigos existem em `eventos.funcao` e não se repetem.
   - Ela é um conjunto, não uma ordem. A ordem de tela continua a constante do ADR 0003.
2. O seed, na migration `0029_funcoes-habilitadas`, fica com o time de Dados:
   - todos os tipos ativos recebem todas as funções ativas;
   - `TREINADOR` entra só onde `sigla = 'ASM'`; o IPR não recebe Treinador (decisão do usuário em 07/12, Q1).
3. Desligar uma função num tipo para a geração automática das vagas dela (decisão do usuário em 07/12, Q4).
   - `calcularVagas` ignora as entradas de `regra_vagas` cujas funções não estão na lista do tipo. O número continua disponível para a fórmula seguinte.
   - O plano existente remove a linha REGRA sem convocação e sem confirmação.
   - Linhas confirmadas ou ocupadas nunca são apagadas, e a escala que já tem gente mantém a vaga, com aviso.
   - Com o seed, o resultado de hoje não muda para nenhum tipo. O teste de equivalência compara o cálculo com essa lista ao cálculo sem lista, em todos os tipos da migration 0002 já sem as funções que a 0021 apagou.
4. Treinador:
   - gera vaga quando o tipo contém `TREINADOR` e `vagas_treinador` está entre 1 e 500;
   - com Treinador desligado no tipo, o campo fica escondido, sem aviso e sem vaga nova;
   - o valor gravado em `vagas_treinador` permanece;
   - uma entrada `TREINADOR` dentro de `regra_vagas` não substitui essa quantidade;
   - quem grava a quantidade é o time, com `evento.editar`, como a tela já faz. Registro: decisão (c) do usuário (responsável pelo produto), 08/12/2026, 09:32 (UTC-3). Texto dito pelo usuário: "O time pode definir as vagas de Treinador, como está hoje". Fecha o achado MÉDIO de `evento.editar`. A permissão não muda.
5. "Adicionar função" oferece só a interseção das funções ativas com a lista do tipo. O servidor recusa `funcaoId` fora dela.
6. Tela e regras de edição (decisões do gerente, Q2 e Q3):
   - só a líder edita (`config.regras_vagas`), e o time vê só leitura;
   - desligar uma função com escala aberta não é recusado.
7. Auditoria:
   - `registro_acao` com `entidade = TIPO_EVENTO` e `acao = FUNCOES_DO_TIPO_ALTERADAS`, guardando a lista anterior e a nova;
   - não precisa de valor novo de entidade. `TIPO_EVENTO` já está no check da 0004. A ação cabe em `^[A-Z_]{3,40}$`.
8. Sem consulta sequencial nova por tela:
   - o array é lido nos `SELECT` que já trazem o tipo;
   - a página de Configurações faz um `Promise.all` de tipos e funções.

As telas leem a coluna no `SELECT` que já traz o tipo. Lista vazia (`{}`, o caso de função criada depois do seed ou de tipo inativo reativado) desliga todas as funções até a líder habilitar. `funcoesHabilitadas` ausente só existe nos testes que ainda não montam a lista: aí o cálculo fica o de hoje.

## Alternativas

- Tabela de junção `tipo_evento_funcao`: integridade forte, mas exige tabela, RLS, policy e GRANTs novos.
- Lista dentro de `regra_vagas`: o schema `.strict()` rejeita a chave, e o JSON mistura "como calcular" com "existe neste tipo".

## Consequências

- As migrations são do time de Dados, no PR #63. Este ADR não cria arquivo em `src/core/db/migrations`.
- Os números reais, no branch do #63 (`ae89856`), são:
  - `0028_vagas-treinador`: coluna `eventos.evento.vagas_treinador`, nula, com CHECK `IS NULL OR BETWEEN 1 AND 500`, e `GRANT UPDATE` para `app_eventos`;
  - `0029_funcoes-habilitadas`: coluna `eventos.tipo_evento.funcoes_habilitadas text[] NOT NULL DEFAULT '{}'`, o seed (funções ativas em todo tipo ativo; `TREINADOR` só no ASM) e `GRANT UPDATE (funcoes_habilitadas)` para `app_eventos`.
- Os números 0030 e 0031 do desenho original não são estes arquivos.
- Sem tabela nova e sem policy nova.
- Função criada depois do seed fica fora de todos os tipos até a líder habilitá-la. Tipo inativo no seed fica com `{}`; se for reativado, continua sem função até a líder marcar. Não há habilitação automática.
- O array não tem FK. A tela remove os códigos inativos ao salvar.
- Desligar uma função passa a mudar a geração. Isso é intencional (Q4), e a tela avisa antes de salvar.

## Consultas por tela

Nenhuma ida nova. Quando as colunas existirem, elas entram no `SELECT` que a tela já faz.

| Tela | Antes | Depois |
|---|---|---|
| Configurações › Vagas | `Promise.all`: tipos ativos com `regra_vagas`; funções ativas | As mesmas duas. O `SELECT` do tipo passa a trazer `funcoes_habilitadas` |
| Montar escala | Evento com join no tipo (`regra_vagas`, sigla) e funções ativas | O mesmo join traz a lista. A interseção é em memória. A trava do evento, que já lê o tipo, também traz a lista para a recusa |
| Resumo do evento | Evento com join no tipo (sigla, nome) | O mesmo join traz a lista do tipo e `vagas_treinador` do evento |
| Geração de vagas | Evento travado com join no tipo (`regra_vagas`) | O mesmo `SELECT` traz a lista e `vagas_treinador` |
