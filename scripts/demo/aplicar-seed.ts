import { randomUUID } from "node:crypto";
import type { Client } from "pg";

import { CHAVE_LINK_CUSTOS, dadosDaCopy, gerarCopy } from "@/modules/comunicacao";
import { calcularSolicitacao, itensFixosDasRegras, precoDoLitroDoStaff, type RegraDeCusto, regrasAplicaveis, regrasDoCalculo } from "@/modules/custos";
import {
  ACAO_EXECUTADO,
  type AceiteDePessoasIam,
  type Alteracao,
  type ContextoDaAuditoria,
  type ContextoDaCopyDaDemo,
  type CopyDaDemo,
  type CustoDaDemo,
  dadosDaExecucao,
  deveRegistrarAuditoria,
  type EntradaDoPlano,
  type Linha,
  montarPlano,
  type PedidoDeCusto,
  type PlanoDoSeed,
} from "@/modules/demo-seed";
import { CHAVES_DE_PRAZO, prazosConfigurados } from "@/modules/escala";

import type { Precheck } from "./precheck";
import { transacaoDoSeed, validarAtor } from "./sessao";

export type ResultadoDoSeed = { execucao: string; inseridos: number; contagens: Record<string, number>; auditoria: boolean };

/** A "data de hoje" da demonstração e o dia em que o histórico começa (AAAA-MM-DD). Sem elas, vale o relógio do banco. */
export type DatasDaDemo = { hoje?: string; desde?: string };

/** Histórico padrão quando `desde` não vem: seis meses antes da data de hoje da demonstração. */
const DIAS_DE_HISTORICO = 180;

type Tipo = "uuid" | "text" | "timestamptz" | "date" | "int" | "boolean" | "numeric";
type Colunas = Record<string, Tipo>;

/** Só o que não é linha nova fica de fora do manifesto por id: a chave natural vai em pk/pk2. */
type Chave = { pk: string; pk2?: string };

const TABELAS: Record<string, { colunas: Colunas; chave: Chave }> = {
  local: {
    colunas: { id: "uuid", nome: "text", tipo: "text", logradouro: "text", numero: "text", bairro: "text", cidade: "text", uf: "text", capacidade: "int", origem: "text" },
    chave: { pk: "id" },
  },
  escala: {
    colunas: {
      id: "uuid",
      evento_id: "uuid",
      funcao_id: "uuid",
      data: "date",
      hora_inicio: "text",
      hora_fim: "text",
      quantidade_vagas: "int",
      status: "text",
      origem: "text",
      confirmada_em: "timestamptz",
    },
    chave: { pk: "id" },
  },
  carona: { colunas: { id: "uuid", evento_id: "uuid", motorista_pessoa_id: "uuid" }, chave: { pk: "id" } },
  convocacao: {
    colunas: {
      id: "uuid",
      escala_id: "uuid",
      pessoa_id: "uuid",
      status: "text",
      deslocamento: "text",
      precisa_hotel: "boolean",
      carona_id: "uuid",
      convidada_em: "timestamptz",
      respondida_em: "timestamptz",
      motivo_recusa: "text",
      criado_em: "timestamptz",
    },
    chave: { pk: "id" },
  },
  trilha_escala: {
    colunas: { id: "uuid", evento_id: "uuid", tipo: "text", status: "text", enviada_em: "timestamptz", aprovada_em: "timestamptz", criado_em: "timestamptz" },
    chave: { pk: "id" },
  },
  mensagem: {
    colunas: {
      id: "uuid",
      convocacao_id: "uuid",
      modelo_id: "uuid",
      texto: "text",
      dados_hash: "text",
      canal: "text",
      status: "text",
      enviada_em: "timestamptz",
      criado_em: "timestamptz",
    },
    chave: { pk: "id" },
  },
  pedido_sdc: {
    colunas: {
      id: "uuid",
      referencia: "text",
      tipo: "text",
      evento_id: "uuid",
      pessoa_id: "uuid",
      convocacao_id: "uuid",
      situacao: "text",
      valor_centavos: "int",
      solicitado_em: "timestamptz",
      data_solicitacao: "date",
      emitido_em: "timestamptz",
      data_compra: "date",
      forma_pagamento: "text",
      aprovado_em: "timestamptz",
      andamento: "text",
      andamento_em: "timestamptz",
      andamento_motivo: "text",
      precisa_hotel: "boolean",
      criado_em: "timestamptz",
    },
    chave: { pk: "id" },
  },
  trecho_voo: {
    colunas: {
      id: "uuid",
      pedido_id: "uuid",
      sentido: "text",
      origem_cidade: "text",
      destino_cidade: "text",
      origem_iata: "text",
      destino_iata: "text",
      data_desejada: "date",
      preferencia_horario: "text",
      companhia: "text",
      numero_voo: "text",
      localizador: "text",
      partida_em: "timestamptz",
      chegada_em: "timestamptz",
    },
    chave: { pk: "id" },
  },
  // Sem criado_em: a política de DELETE do voo previsto exige o carimbo do servidor igual ao do manifesto.
  voo_previsto: {
    colunas: {
      evento_id: "uuid",
      pessoa_id: "uuid",
      origem_cidade: "text",
      destino_cidade: "text",
      data_ida: "date",
      data_volta: "date",
      preferencia_ida: "text",
      preferencia_volta: "text",
    },
    chave: { pk: "evento_id", pk2: "pessoa_id" },
  },
  hospedagem: {
    colunas: { id: "uuid", evento_id: "uuid", local_id: "uuid", pedido_id: "uuid", check_in: "date", check_out: "date", numero_reserva: "text", criado_em: "timestamptz" },
    chave: { pk: "id" },
  },
  quarto: {
    colunas: { id: "uuid", hospedagem_id: "uuid", nome: "text", capacidade: "int", sexo: "text", valor_diaria_centavos: "int" },
    chave: { pk: "id" },
  },
  quarto_ocupante: {
    colunas: { quarto_id: "uuid", convocacao_id: "uuid", evento_id: "uuid", pessoa_id: "uuid" },
    chave: { pk: "quarto_id", pk2: "pessoa_id" },
  },
  enquete: { colunas: { id: "uuid", titulo: "text", fecha_em: "timestamptz", criado_em: "timestamptz" }, chave: { pk: "id" } },
  enquete_evento: { colunas: { enquete_id: "uuid", evento_id: "uuid" }, chave: { pk: "enquete_id", pk2: "evento_id" } },
  disponibilidade: {
    colunas: { enquete_id: "uuid", evento_id: "uuid", pessoa_id: "uuid", disponivel: "boolean", respondido_em: "timestamptz" },
    chave: { pk: "evento_id", pk2: "pessoa_id" },
  },
  solicitacao_custo: {
    colunas: {
      id: "uuid",
      protocolo: "text",
      evento_id: "uuid",
      pessoa_id: "uuid",
      convocacao_id: "uuid",
      status_auditoria: "text",
      status_financeiro: "text",
      total_centavos: "int",
      nivel_excecao: "text",
      parecer: "text",
      auditado_em: "timestamptz",
      pago_em: "date",
      criado_em: "timestamptz",
    },
    chave: { pk: "id" },
  },
  custo_item: {
    colunas: {
      id: "uuid",
      solicitacao_id: "uuid",
      categoria: "text",
      regra_custo_id: "uuid",
      descricao: "text",
      quantidade: "numeric",
      valor_centavos: "int",
      criado_em: "timestamptz",
    },
    chave: { pk: "id" },
  },
  deslocamento: {
    colunas: {
      id: "uuid",
      solicitacao_id: "uuid",
      ordem: "int",
      origem: "text",
      destino: "text",
      ida_volta: "boolean",
      km: "numeric",
      consumo_km_l: "numeric",
      preco_litro_centavos: "int",
      combustivel_centavos: "int",
      pedagio_centavos: "int",
      depreciacao_centavos: "int",
      total_centavos: "int",
      nivel_excecao: "text",
      criado_em: "timestamptz",
    },
    chave: { pk: "id" },
  },
};

/** Ordem de gravação: quem é referenciado vem antes de quem referencia. */
const ORDEM: readonly (readonly [tabela: string, linhas: (plano: PlanoDoSeed) => Linha[]])[] = [
  ["local", (plano) => plano.locais],
  ["escala", (plano) => plano.escalas],
  ["carona", (plano) => plano.caronas],
  ["convocacao", (plano) => plano.convocacoes],
  ["trilha_escala", (plano) => plano.trilhas],
  ["mensagem", (plano) => plano.mensagens],
  ["pedido_sdc", (plano) => plano.pedidos],
  ["trecho_voo", (plano) => plano.trechos],
  ["voo_previsto", (plano) => plano.voosPrevistos],
  ["hospedagem", (plano) => plano.hospedagens],
  ["quarto", (plano) => plano.quartos],
  ["quarto_ocupante", (plano) => plano.ocupantes],
  ["enquete", (plano) => plano.enquetes],
  ["enquete_evento", (plano) => plano.enquetesEvento],
  ["disponibilidade", (plano) => plano.disponibilidades],
  ["solicitacao_custo", (plano) => plano.solicitacoes],
  ["custo_item", (plano) => plano.itensDeCusto],
  ["deslocamento", (plano) => plano.deslocamentos],
];

const LOTE = 2000;

function valor(coluna: string, tipo: Tipo): string {
  return tipo === "text" ? `x->>'${coluna}'` : `(x->>'${coluna}')::${tipo}`;
}

/** Insere as linhas que ainda não existem e registra no manifesto só as que entraram agora. */
async function inserir(cliente: Client, tabela: string, linhas: Linha[], execucao: string): Promise<void> {
  const definicao = TABELAS[tabela];
  if (!definicao) throw new Error(`tabela fora do seed: ${tabela}`);
  const colunas = Object.entries(definicao.colunas);
  const { pk, pk2 } = definicao.chave;
  const texto = `with ins as (
       insert into eventos.${tabela} (${colunas.map(([nome]) => nome).join(", ")})
       select ${colunas.map(([nome, tipo]) => valor(nome, tipo)).join(", ")}
         from jsonb_array_elements($1::jsonb) x
       on conflict do nothing
       returning ${pk} as pk${pk2 ? `, ${pk2} as pk2` : ""}
     )
     insert into eventos.seed_item (execucao, tabela, pk${pk2 ? ", pk2" : ""})
     select $2::uuid, '${tabela}', pk${pk2 ? ", pk2" : ""} from ins`;
  for (let inicio = 0; inicio < linhas.length; inicio += LOTE) {
    await cliente.query(texto, [JSON.stringify(linhas.slice(inicio, inicio + LOTE)), execucao]);
  }
}

/**
 * Alteração em linha que já existia. Primeiro o manifesto guarda o antes e o depois (só de linha que ainda não tem
 * alteração viva); depois o UPDATE, que a política só deixa passar em linha com item no manifesto.
 */
async function alterar(
  cliente: Client,
  tabelaDoManifesto: "evento" | "escala_confirmada",
  alteracoes: Alteracao[],
  execucao: string,
): Promise<void> {
  if (alteracoes.length === 0) return;
  // O "antes" sai da própria linha, no banco: o carimbo guarda os microssegundos que o JavaScript perderia.
  const antes =
    tabelaDoManifesto === "evento"
      ? "jsonb_build_object('status_escala', e.status_escala, 'aprovado_em', e.aprovado_em, 'aprovado_por', e.aprovado_por)"
      : "jsonb_build_object('confirmada_em', e.confirmada_em, 'confirmada_por', e.confirmada_por)";
  const tabela = tabelaDoManifesto === "evento" ? "evento" : "escala";
  for (let inicio = 0; inicio < alteracoes.length; inicio += LOTE) {
    const lote = JSON.stringify(alteracoes.slice(inicio, inicio + LOTE));
    await cliente.query(
      `insert into eventos.seed_item (execucao, tabela, pk, antes, depois)
       select $2::uuid, '${tabelaDoManifesto}', e.id, ${antes}, x->'depois'
         from jsonb_array_elements($1::jsonb) x
         join eventos.${tabela} e on e.id = (x->>'id')::uuid
        where not exists (select 1 from eventos.seed_item s
                           where s.tabela = '${tabelaDoManifesto}' and s.pk = e.id and s.removido_em is null)`,
      [lote, execucao],
    );
  }
  if (tabelaDoManifesto === "evento") {
    await cliente.query(
      `update eventos.evento e
          set status_escala = s.depois->>'status_escala',
              aprovado_em = (s.depois->>'aprovado_em')::timestamptz,
              aprovado_por = (s.depois->>'aprovado_por')::uuid
         from eventos.seed_item s
        where s.execucao = $1 and s.tabela = 'evento' and s.pk = e.id and s.removido_em is null`,
      [execucao],
    );
    return;
  }
  await cliente.query(
    `update eventos.escala e
        set confirmada_em = (s.depois->>'confirmada_em')::timestamptz,
            confirmada_por = (s.depois->>'confirmada_por')::uuid
       from eventos.seed_item s
      where s.execucao = $1 and s.tabela = 'escala_confirmada' and s.pk = e.id and s.removido_em is null`,
    [execucao],
  );
}

async function gravarPlano(cliente: Client, plano: PlanoDoSeed, execucao: string): Promise<void> {
  for (const [tabela, linhas] of ORDEM) await inserir(cliente, tabela, linhas(plano), execucao);
  await alterar(cliente, "escala_confirmada", plano.escalasConfirmadas, execucao);
  await alterar(cliente, "evento", plano.eventosAlterados, execucao);
}

/** Linha que não veio do seed: `tabela` no manifesto, com o id em `coluna`. */
function foraDoSeed(tabela: string, coluna: string): string {
  return `not exists (select 1 from eventos.seed_item m where m.tabela = '${tabela}' and m.pk = ${coluna} and m.removido_em is null)`;
}

/**
 * Eventos que o seed pode preencher: não cancelados e sem nenhum dado operacional que não seja do próprio seed. O status
 * da escala vem do manifesto quando o seed já alterou o evento, para uma nova execução montar o mesmo plano.
 */
const EVENTOS = `
select e.id, e.tipo_evento_id, t.sigla as tipo_sigla, t.nome as tipo_nome, e.codigo, e.inicio, e.fim, e.sem_voo, e.sem_hospedagem,
       coalesce(m.antes->>'status_escala', e.status_escala) as status_escala,
       case when m.pk is not null then (m.antes->>'aprovado_em')::timestamptz else e.aprovado_em end as aprovado_em,
       case when m.pk is not null then (m.antes->>'aprovado_por')::uuid else e.aprovado_por end as aprovado_por,
       l.nome as local_nome, l.cidade as local_cidade, l.uf as local_uf,
       coalesce(t.funcoes_habilitadas, '{}') as funcoes_habilitadas
  from eventos.evento e
  left join eventos.tipo_evento t on t.id = e.tipo_evento_id
  left join eventos.local l on l.id = e.local_id
  left join eventos.seed_item m on m.tabela = 'evento' and m.pk = e.id and m.removido_em is null
 where e.deleted_at is null and e.status <> 'CANCELADO'
   and not exists (select 1 from eventos.convocacao c join eventos.escala s on s.id = c.escala_id
                    where s.evento_id = e.id and ${foraDoSeed("convocacao", "c.id")})
   and not exists (select 1 from eventos.trilha_escala x where x.evento_id = e.id and ${foraDoSeed("trilha_escala", "x.id")})
   and not exists (select 1 from eventos.pedido_sdc x where x.evento_id = e.id and ${foraDoSeed("pedido_sdc", "x.id")})
   and not exists (select 1 from eventos.hospedagem x where x.evento_id = e.id and ${foraDoSeed("hospedagem", "x.id")})
   and not exists (select 1 from eventos.carona x where x.evento_id = e.id and ${foraDoSeed("carona", "x.id")})
   and not exists (select 1 from eventos.solicitacao_custo x where x.evento_id = e.id and ${foraDoSeed("solicitacao_custo", "x.id")})
   and not exists (select 1 from eventos.voo_previsto x where x.evento_id = e.id
                      and not exists (select 1 from eventos.seed_item m2 where m2.tabela = 'voo_previsto' and m2.pk = x.evento_id
                                         and m2.pk2 = x.pessoa_id and m2.removido_em is null))
 order by e.inicio, e.id`;

/** Linhas de escala que já existiam (as que o seed criou ficam de fora: o plano as recria com o mesmo id). */
const ESCALAS = `
select s.id, s.evento_id, s.funcao_id, s.quantidade_vagas, s.hora_inicio,
       case when m.pk is not null then (m.antes->>'confirmada_em')::timestamptz else s.confirmada_em end as confirmada_em,
       case when m.pk is not null then (m.antes->>'confirmada_por')::uuid else s.confirmada_por end as confirmada_por
  from eventos.escala s
  left join eventos.seed_item m on m.tabela = 'escala_confirmada' and m.pk = s.id and m.removido_em is null
 where s.deleted_at is null and ${foraDoSeed("escala", "s.id")}
 order by s.id`;

const PESSOAS = `
select p.pessoa_id, p.uf, p.cidade, p.sexo,
       (select v.lugares from eventos.pessoa_veiculo v where v.pessoa_id = p.pessoa_id) as lugares,
       coalesce((select array_agg(f.funcao_id order by f.funcao_id) from eventos.pessoa_funcao f where f.pessoa_id = p.pessoa_id), '{}') as funcoes
  from eventos.pessoa_evento p
 order by p.pessoa_id`;

/** Dias em que a pessoa já está em evento por convocação que não é do seed. */
const OCUPACOES = `
select c.pessoa_id,
       to_char(e.inicio at time zone 'America/Sao_Paulo', 'YYYY-MM-DD') as de,
       to_char(e.fim at time zone 'America/Sao_Paulo', 'YYYY-MM-DD') as ate
  from eventos.convocacao c
  join eventos.escala s on s.id = c.escala_id
  join eventos.evento e on e.id = s.evento_id
 where c.status not in ('RECUSADA', 'CANCELADA') and ${foraDoSeed("convocacao", "c.id")}`;

function iso(valorLido: Date | string | null): string | null {
  return valorLido === null ? null : new Date(valorLido).toISOString();
}

function sexoDe(valorLido: string | null): "F" | "M" | null {
  return valorLido === "F" || valorLido === "M" ? valorLido : null;
}

/** 18h do dia, em São Paulo: o que aconteceu naquele dia já aconteceu. */
function fimDoDia(dia: string): Date {
  return new Date(`${dia}T18:00:00-03:00`);
}

function diaValido(dia: string | undefined, nome: string): string | undefined {
  if (dia === undefined) return undefined;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dia) || Number.isNaN(Date.parse(`${dia}T00:00:00Z`))) throw new Error(`${nome} inválido: use AAAA-MM-DD`);
  return dia;
}

/** Copy de escalação com o motor do sistema: o hash sai igual ao que a tela calcula, e a copy aparece como enviada. */
function copiadora(corpo: string, linkCustos: string | null): (contexto: ContextoDaCopyDaDemo, instante: Date) => CopyDaDemo {
  return (contexto, instante) => {
    const copy = gerarCopy(
      corpo,
      dadosDaCopy(
        { evento: contexto.evento, pessoa: { ...contexto.pessoa, nome: "" }, hospedagem: null, voos: { ida: null, volta: null }, linkCustos },
        instante,
      ),
    );
    return { texto: copy.texto, dadosHash: copy.dadosHash, pronta: copy.pronta };
  };
}

/** Solicitação de custo com as regras e o cálculo do sistema: os mesmos itens fixos, preço do litro, depreciação e alertas. */
function custeador(regras: RegraDeCusto[]): (pedido: PedidoDeCusto) => CustoDaDemo {
  return (pedido) => {
    const aplicaveis = regrasAplicaveis(regras, { tipoEventoId: pedido.tipoEventoId, uf: pedido.uf, data: pedido.data });
    const itens = itensFixosDasRegras(aplicaveis).map((item) => ({
      categoria: item.categoria,
      regraCustoId: item.regraCustoId,
      descricao: item.descricao,
      quantidade: item.unidade === "DIA" ? pedido.dias : item.unidade === "HORA" ? pedido.horas : item.quantidade,
      valorCentavos: item.valorCentavos,
    }));
    const precoLitroCentavos = precoDoLitroDoStaff(aplicaveis);
    const calculo = calcularSolicitacao({ deslocamentos: pedido.viagem ? [{ ...pedido.viagem, precoLitroCentavos }] : [], itens }, regrasDoCalculo(aplicaveis));
    const viagem = calculo.deslocamentos[0];
    return {
      itens,
      viagem: viagem
        ? {
            precoLitroCentavos,
            combustivelCentavos: viagem.combustivelCentavos,
            pedagioCentavos: viagem.pedagioCentavos,
            depreciacaoCentavos: viagem.depreciacaoCentavos,
            totalCentavos: viagem.totalCentavos,
            nivel: viagem.nivel,
          }
        : null,
      totalCentavos: calculo.totalCentavos,
      nivel: calculo.nivel,
    };
  };
}

async function lerEntrada(cliente: Client, agoraDoBanco: Date, datas: DatasDaDemo): Promise<EntradaDoPlano> {
  const hojeDia = diaValido(datas.hoje, "hoje");
  const desdeDia = diaValido(datas.desde, "desde");
  const hoje = hojeDia ? fimDoDia(hojeDia) : agoraDoBanco;
  const desde = desdeDia ? new Date(`${desdeDia}T00:00:00-03:00`) : new Date(hoje.getTime() - DIAS_DE_HISTORICO * 86_400_000);
  if (desde.getTime() > hoje.getTime()) throw new Error("desde não pode ser depois de hoje");

  const eventos = await cliente.query<{
    id: string;
    tipo_evento_id: string | null;
    tipo_sigla: string | null;
    tipo_nome: string | null;
    codigo: string | null;
    inicio: Date;
    fim: Date;
    sem_voo: boolean;
    sem_hospedagem: boolean;
    status_escala: string;
    aprovado_em: Date | null;
    aprovado_por: string | null;
    local_nome: string | null;
    local_cidade: string | null;
    local_uf: string | null;
    funcoes_habilitadas: string[];
  }>(EVENTOS);
  const escalas = await cliente.query<{
    id: string;
    evento_id: string;
    funcao_id: string | null;
    quantidade_vagas: number;
    hora_inicio: string;
    confirmada_em: Date | null;
    confirmada_por: string | null;
  }>(ESCALAS);
  const funcoes = await cliente.query<{ id: string; codigo: string; nome: string }>("select id, codigo, nome from eventos.funcao where ativo order by codigo");
  const pessoas = await cliente.query<{ pessoa_id: string; uf: string | null; cidade: string | null; sexo: string | null; lugares: number | null; funcoes: string[] }>(PESSOAS);
  const ocupacoes = await cliente.query<{ pessoa_id: string; de: string; ate: string }>(OCUPACOES);
  const configuracao = await cliente.query<{ chave: string; valor: string | null }>("select chave, valor from eventos.configuracao where chave = any($1::text[])", [
    [...CHAVES_DE_PRAZO, CHAVE_LINK_CUSTOS],
  ]);
  const regras = await cliente.query<{
    id: string;
    categoria: RegraDeCusto["categoria"];
    codigo: string;
    nome: string;
    tipo_evento_id: string | null;
    uf: string | null;
    unidade: RegraDeCusto["unidade"];
    valor_centavos: number | null;
    parametros: Record<string, unknown>;
    vigente_desde: string;
    ativo: boolean;
    observacao: string | null;
  }>(
    `select id, categoria, codigo, nome, tipo_evento_id, uf, unidade, valor_centavos, parametros,
            to_char(vigente_desde, 'YYYY-MM-DD') as vigente_desde, ativo, observacao
       from eventos.regra_custo order by id`,
  );
  const modelo = await cliente.query<{ id: string; corpo: string }>("select id, corpo from eventos.modelo_copy where tipo = 'ESCALACAO' and ativo order by id limit 1");

  const valores = new Map(configuracao.rows.map((linha) => [linha.chave, linha.valor]));
  const elegiveis = new Set(eventos.rows.map((linha) => linha.id));
  const modeloDeEscalacao = modelo.rows[0] ?? null;
  return {
    eventos: eventos.rows.map((linha) => ({
      id: linha.id,
      tipoEventoId: linha.tipo_evento_id,
      tipoSigla: linha.tipo_sigla,
      tipoNome: linha.tipo_nome,
      codigo: linha.codigo,
      inicio: new Date(linha.inicio),
      fim: new Date(linha.fim),
      statusEscala: linha.status_escala,
      aprovadoEm: iso(linha.aprovado_em),
      aprovadoPor: linha.aprovado_por,
      semVoo: linha.sem_voo,
      semHospedagem: linha.sem_hospedagem,
      local: linha.local_nome && linha.local_cidade && linha.local_uf ? { nome: linha.local_nome, cidade: linha.local_cidade, uf: linha.local_uf } : null,
      funcoesHabilitadas: linha.funcoes_habilitadas,
    })),
    escalas: escalas.rows
      .filter((linha) => elegiveis.has(linha.evento_id))
      .map((linha) => ({
        id: linha.id,
        eventoId: linha.evento_id,
        funcaoId: linha.funcao_id,
        vagas: Number(linha.quantidade_vagas),
        horaInicio: linha.hora_inicio,
        confirmadaEm: iso(linha.confirmada_em),
        confirmadaPor: linha.confirmada_por,
      })),
    funcoes: funcoes.rows,
    pessoas: pessoas.rows.map((linha) => ({
      id: linha.pessoa_id,
      uf: linha.uf,
      cidade: linha.cidade,
      sexo: sexoDe(linha.sexo),
      funcoes: linha.funcoes,
      lugares: linha.lugares === null ? null : Number(linha.lugares),
    })),
    ocupacoes: ocupacoes.rows.map((linha) => ({ pessoaId: linha.pessoa_id, de: linha.de, ate: linha.ate })),
    hoje,
    desde,
    prazos: prazosConfigurados(valores).marcos,
    modeloDeEscalacaoId: modeloDeEscalacao?.id ?? null,
    copiar: modeloDeEscalacao ? copiadora(modeloDeEscalacao.corpo, valores.get(CHAVE_LINK_CUSTOS) ?? null) : null,
    custear: custeador(
      regras.rows.map((linha) => ({
        id: linha.id,
        categoria: linha.categoria,
        codigo: linha.codigo,
        nome: linha.nome,
        tipoEventoId: linha.tipo_evento_id,
        uf: linha.uf,
        unidade: linha.unidade,
        valorCentavos: linha.valor_centavos === null ? null : Number(linha.valor_centavos),
        parametros: linha.parametros,
        vigenteDesde: linha.vigente_desde,
        ativo: linha.ativo,
        observacao: linha.observacao,
      })),
    ),
  };
}

export async function semearNoBanco(
  cliente: Client,
  atorUsuarioId: string,
  precheck: Precheck,
  contexto: ContextoDaAuditoria,
  aceite: AceiteDePessoasIam | null = null,
  datas: DatasDaDemo = {},
): Promise<ResultadoDoSeed> {
  const execucao = randomUUID();
  return transacaoDoSeed(
    cliente,
    async (leitura) => {
      if (!leitura) throw new Error("releitura da transação ausente");
      await validarAtor(cliente, atorUsuarioId);
      const entrada = await lerEntrada(cliente, leitura.contadoEm, datas);
      const plano = montarPlano(entrada);
      await gravarPlano(cliente, plano, execucao);
      const contagensLidas = await cliente.query<{ tabela: string; n: number }>(
        "select tabela, count(*)::int as n from eventos.seed_item where execucao = $1 group by tabela",
        [execucao],
      );
      const contagens: Record<string, number> = {};
      let inseridos = 0;
      for (const linha of contagensLidas.rows) {
        contagens[linha.tabela] = linha.n;
        inseridos += linha.n;
      }
      if (!deveRegistrarAuditoria(inseridos)) return { execucao, inseridos, contagens, auditoria: false };
      const hash = await cliente.query<{ hash: string }>(
        `select encode(sha256(convert_to(coalesce(string_agg(tabela || ':' || pk::text || ':' || pk2::text, ',' order by tabela, pk, pk2), ''), 'UTF8')), 'hex') as hash
           from eventos.seed_item where execucao = $1`,
        [execucao],
      );
      await cliente.query(
        `insert into eventos.registro_acao (entidade, entidade_id, acao, origem, usuario_id, dados)
         values ('CONFIGURACAO', $1, $2, 'USUARIO', $3, $4::jsonb || jsonb_build_object('contado_em', now()))`,
        [
          execucao,
          ACAO_EXECUTADO,
          atorUsuarioId,
          JSON.stringify(
            dadosDaExecucao({
              execucao,
              contagens,
              manifestoSha256: hash.rows[0]?.hash ?? "",
              aceite,
              pessoasComIam: leitura.pessoasComIam,
              mensagensEnviadasForaDoSeed: leitura.mensagensEnviadasForaDoSeed,
              registroUsuarioRecente: leitura.registroAcaoUsuarioRecente,
              ator: atorUsuarioId,
              hojeDaDemo: entrada.hoje.toISOString(),
              desdeDaDemo: entrada.desde.toISOString(),
              precheck: {
                sensivel: precheck.sensivel,
                mensagensEnviadasForaDoSeed: precheck.mensagensEnviadasForaDoSeed,
                registroAcaoUsuarioRecente: precheck.registroAcaoUsuarioRecente,
                pessoasComIam: precheck.pessoasComIam,
                pessoasTotal: precheck.pessoasTotal,
                distribuicao: precheck.distribuicao,
              },
              contexto,
            }),
          ),
        ],
      );
      return { execucao, inseridos, contagens, auditoria: true };
    },
    { aceite },
  );
}
