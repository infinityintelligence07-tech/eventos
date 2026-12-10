import { createHash, randomUUID } from "node:crypto";
import type { Client } from "pg";

import {
  ACAO_EXECUTADO,
  type AceiteDePessoasIam,
  type AlvoDoSeed,
  type ContextoDaAuditoria,
  dadosDaExecucao,
  deveRegistrarAuditoria,
  type FaseDoAlvo,
  montarPlano,
  type PlanoDoSeed,
} from "@/modules/demo-seed";

import type { Precheck } from "./precheck";
import { transacaoDoSeed, validarAtor } from "./sessao";

export type ResultadoDoSeed = { execucao: string; inseridos: number; contagens: Record<string, number>; auditoria: boolean };

function isoMenos(inicio: Date, dias: number): string {
  return new Date(inicio.getTime() - dias * 24 * 60 * 60 * 1000).toISOString();
}

function dataSp(iso: string): string {
  return new Date(iso).toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
}

function md5(texto: string): string {
  return createHash("md5").update(texto).digest("hex");
}

async function gravar(cliente: Client, texto: string, linhas: unknown[], execucao: string): Promise<number> {
  if (linhas.length === 0) return 0;
  const resultado = await cliente.query(texto, [JSON.stringify(linhas), execucao]);
  return resultado.rowCount ?? 0;
}

async function gravarPlano(cliente: Client, plano: PlanoDoSeed, execucao: string): Promise<void> {
  await gravar(
    cliente,
    `with ins as (
       insert into eventos.convocacao (id, escala_id, pessoa_id, status, respondida_em, convidada_em, deslocamento)
       select (x->>'id')::uuid, (x->>'escalaId')::uuid, (x->>'pessoaId')::uuid, x->>'status',
              (x->>'respondidaEm')::timestamptz, (x->>'convidadaEm')::timestamptz, x->>'deslocamento'
         from jsonb_array_elements($1::jsonb) x
       on conflict do nothing
       returning id
     )
     insert into eventos.seed_item (execucao, tabela, pk)
     select $2::uuid, 'convocacao', id from ins`,
    plano.convocacoes.map((c) => ({
      id: c.id,
      escalaId: c.escalaId,
      pessoaId: c.pessoaId,
      status: c.status,
      respondidaEm: c.respondidaEm,
      convidadaEm: c.convidadaEm,
      deslocamento: c.deslocamento,
    })),
    execucao,
  );

  await gravar(
    cliente,
    `with ins as (
       insert into eventos.pedido_sdc (
         id, referencia, tipo, evento_id, pessoa_id, convocacao_id, situacao, valor_centavos,
         solicitado_em, data_solicitacao, emitido_em, cancelado_em, aprovado_em,
         andamento, andamento_em, andamento_motivo, revisar_motivo, revisar_detalhe, revisar_em)
       select (x->>'id')::uuid, x->>'referencia', 'VOO', (x->>'eventoId')::uuid, (x->>'pessoaId')::uuid, (x->>'convocacaoId')::uuid,
              x->>'situacao', (x->>'valorCentavos')::int, (x->>'solicitadoEm')::timestamptz, (x->>'dataSolicitacao')::date,
              (x->>'emitidoEm')::timestamptz, (x->>'canceladoEm')::timestamptz, (x->>'aprovadoEm')::timestamptz,
              x->>'andamento', (x->>'andamentoEm')::timestamptz, x->>'andamentoMotivo', x->>'revisarMotivo', x->>'revisarDetalhe',
              (x->>'revisarEm')::timestamptz
         from jsonb_array_elements($1::jsonb) x
       on conflict do nothing
       returning id
     )
     insert into eventos.seed_item (execucao, tabela, pk)
     select $2::uuid, 'pedido_sdc', id from ins`,
    plano.pedidos.map((p) => {
      const solicitadoEm = p.solicitadoEm;
      const comValor = p.estado.situacao === "EMITIDO" || p.estado.situacao === "ALTERADO";
      return {
        id: p.id,
        referencia: p.referencia,
        eventoId: p.eventoId,
        pessoaId: p.pessoaId,
        convocacaoId: p.convocacaoId,
        situacao: p.estado.situacao,
        valorCentavos: comValor ? 45000 + p.n * 100 : null,
        solicitadoEm: p.solicitadoEm,
        dataSolicitacao: dataSp(solicitadoEm),
        emitidoEm: p.estado.situacao === "EMITIDO" ? isoMenos(p.inicio, 20) : null,
        canceladoEm: p.estado.situacao === "CANCELADO" ? isoMenos(p.inicio, 25) : null,
        aprovadoEm: p.estado.aprovado ? isoMenos(p.inicio, 19) : null,
        andamento: p.estado.andamento,
        andamentoEm: p.estado.andamento ? isoMenos(p.inicio, 28) : null,
        andamentoMotivo: p.estado.andamento === "IMPEDIDO" ? "Sem assento no horário pedido" : null,
        revisarMotivo: p.estado.revisar,
        revisarDetalhe: p.estado.revisar ? "Detalhe sintético" : null,
        revisarEm: p.estado.revisar ? isoMenos(p.inicio, 5) : null,
      };
    }),
    execucao,
  );

  await gravar(
    cliente,
    `with ins as (
       insert into eventos.trecho_voo (id, pedido_id, sentido, origem_iata, destino_iata, data_desejada, companhia, numero_voo, localizador, partida_em, chegada_em)
       select (x->>'id')::uuid, (x->>'pedidoId')::uuid, x->>'sentido', x->>'origem', x->>'destino', (x->>'data')::date,
              'ZZ', x->>'numeroVoo', x->>'localizador', (x->>'partida')::timestamptz, (x->>'chegada')::timestamptz
         from jsonb_array_elements($1::jsonb) x
       on conflict do nothing
       returning id
     )
     insert into eventos.seed_item (execucao, tabela, pk)
     select $2::uuid, 'trecho_voo', id from ins`,
    plano.trechos.map((t) => ({
      id: t.id,
      pedidoId: t.pedidoId,
      sentido: t.sentido,
      origem: t.sentido === "IDA" ? "BSB" : "GRU",
      destino: t.sentido === "IDA" ? "GRU" : "BSB",
      data: dataSp(t.inicio.toISOString()),
      numeroVoo: t.numeroVoo,
      localizador: t.localizador,
      partida: new Date(t.inicio.getTime() - 3 * 60 * 60 * 1000).toISOString(),
      chegada: new Date(t.inicio.getTime() - 60 * 60 * 1000).toISOString(),
    })),
    execucao,
  );

  await gravar(
    cliente,
    `with ins as (
       insert into eventos.voo_previsto (evento_id, pessoa_id, origem_cidade, destino_cidade, data_ida, data_volta, preferencia_ida)
       select (x->>'eventoId')::uuid, (x->>'pessoaId')::uuid, 'Brasilia', 'Sao Paulo', (x->>'dataIda')::date, (x->>'dataVolta')::date, 'MANHA'
         from jsonb_array_elements($1::jsonb) x
       on conflict do nothing
       returning evento_id, pessoa_id
     )
     insert into eventos.seed_item (execucao, tabela, pk, pk2)
     select $2::uuid, 'voo_previsto', evento_id, pessoa_id from ins`,
    plano.voosPrevistos,
    execucao,
  );

  await gravar(
    cliente,
    `with ins as (
       insert into eventos.hospedagem (id, evento_id, local_id, check_in, check_out)
       select (x->>'id')::uuid, (x->>'eventoId')::uuid, (x->>'hotelId')::uuid, (x->>'checkIn')::date, (x->>'checkOut')::date
         from jsonb_array_elements($1::jsonb) x
       on conflict do nothing
       returning id
     )
     insert into eventos.seed_item (execucao, tabela, pk)
     select $2::uuid, 'hospedagem', id from ins`,
    plano.hospedagens,
    execucao,
  );

  await gravar(
    cliente,
    `with ins as (
       insert into eventos.quarto (id, hospedagem_id, nome, capacidade, valor_diaria_centavos)
       select (x->>'id')::uuid, (x->>'hospedagemId')::uuid, x->>'nome', 2, 32000
         from jsonb_array_elements($1::jsonb) x
       on conflict do nothing
       returning id
     )
     insert into eventos.seed_item (execucao, tabela, pk)
     select $2::uuid, 'quarto', id from ins`,
    plano.quartos,
    execucao,
  );

  await gravar(
    cliente,
    `with ins as (
       insert into eventos.quarto_ocupante (quarto_id, evento_id, pessoa_id, check_in, check_out)
       select (x->>'quartoId')::uuid, (x->>'eventoId')::uuid, (x->>'pessoaId')::uuid, (x->>'checkIn')::date, (x->>'checkOut')::date
         from jsonb_array_elements($1::jsonb) x
       on conflict do nothing
       returning quarto_id, pessoa_id
     )
     insert into eventos.seed_item (execucao, tabela, pk, pk2)
     select $2::uuid, 'quarto_ocupante', quarto_id, pessoa_id from ins`,
    plano.ocupantes,
    execucao,
  );

  await gravar(
    cliente,
    `with ins as (
       insert into eventos.trilha_escala (id, evento_id, tipo, status, aprovada_em)
       select (x->>'id')::uuid, (x->>'eventoId')::uuid, x->>'tipo', x->>'status', (x->>'aprovadaEm')::timestamptz
         from jsonb_array_elements($1::jsonb) x
       on conflict do nothing
       returning id
     )
     insert into eventos.seed_item (execucao, tabela, pk)
     select $2::uuid, 'trilha_escala', id from ins`,
    plano.trilhas,
    execucao,
  );

  await gravar(
    cliente,
    `with ins as (
       insert into eventos.mensagem (id, convocacao_id, modelo_id, texto, dados_hash, canal, status, enviada_em)
       select (x->>'id')::uuid, (x->>'convocacaoId')::uuid, (x->>'modeloId')::uuid, x->>'texto', x->>'dadosHash',
              x->>'canal', x->>'status', (x->>'enviadaEm')::timestamptz
         from jsonb_array_elements($1::jsonb) x
       on conflict do nothing
       returning id
     )
     insert into eventos.seed_item (execucao, tabela, pk)
     select $2::uuid, 'mensagem', id from ins`,
    plano.mensagens.map((m) => ({
      id: m.id,
      convocacaoId: m.convocacaoId,
      modeloId: m.modeloId,
      texto: "Mensagem sintética da demonstração",
      dadosHash: md5(m.convocacaoId),
      canal: m.canal,
      status: m.status,
      enviadaEm: m.enviadaEm,
    })),
    execucao,
  );
}

function faseDe(valor: string): FaseDoAlvo {
  switch (valor) {
    case "PASSADO":
    case "CORRENTE":
    case "FUTURO":
      return valor;
    default:
      throw new Error(`fase de alvo desconhecida: ${valor}`);
  }
}

export async function semearNoBanco(
  cliente: Client,
  atorUsuarioId: string,
  precheck: Precheck,
  contexto: ContextoDaAuditoria,
  aceite: AceiteDePessoasIam | null = null,
): Promise<ResultadoDoSeed> {
  const execucao = randomUUID();
  return transacaoDoSeed(
    cliente,
    async (leitura) => {
    if (!leitura) throw new Error("releitura da transação ausente");
    await validarAtor(cliente, atorUsuarioId);
    const alvos = await cliente.query<{
      evento_id: string;
      escala_id: string;
      inicio: Date;
      fim: Date;
      rk: string;
      fase: string;
      vagas: number;
    }>(
      `select e.id as evento_id, s.id as escala_id, e.inicio, e.fim, s.quantidade_vagas as vagas,
              row_number() over (order by md5(e.id::text), s.id) as rk,
              case when e.fim < now() then 'PASSADO' when e.inicio <= now() then 'CORRENTE' else 'FUTURO' end as fase
         from eventos.evento e
         join eventos.escala s on s.evento_id = e.id and s.deleted_at is null
        where e.deleted_at is null and e.status <> 'CANCELADO'
          and e.inicio between now() - interval '180 days' and now() + interval '28 days'
          and ((e.fim < now() and e.status_escala in ('APROVADA', 'COMUNICADA'))
            or (e.fim >= now() and e.status_escala <> 'SEM_ESCALA'))`,
    );
    const livres = await cliente.query<{ evento_id: string; inicio: Date; fim: Date; status: string; fase: string }>(
      `select e.id as evento_id, e.inicio, e.fim, e.status,
              case when e.fim < now() then 'PASSADO' when e.inicio <= now() then 'CORRENTE' else 'FUTURO' end as fase
         from eventos.evento e
        where e.deleted_at is null and e.status <> 'CANCELADO'
          and e.inicio between now() - interval '180 days' and now() + interval '28 days'
        order by e.id`,
    );
    const ocupados = await cliente.query<{ escala_id: string; pessoa_id: string }>(
      `select c.escala_id, c.pessoa_id from eventos.convocacao c
          where not exists (select 1 from eventos.seed_item s where s.tabela = 'convocacao' and s.pk = c.id and s.removido_em is null)`,
    );
    const pessoas = await cliente.query<{ pessoa_id: string }>("select pessoa_id from eventos.pessoa_evento order by pessoa_id");
    const hoteis = await cliente.query<{ id: string }>("select id from eventos.local where tipo = 'HOTEL' and deleted_at is null order by id");
    const modelo = await cliente.query<{ id: string }>("select id from eventos.modelo_copy where tipo = 'ESCALACAO' and ativo order by id limit 1");
    const lista: AlvoDoSeed[] = alvos.rows.map((linha) => ({
      eventoId: linha.evento_id,
      escalaId: linha.escala_id,
      inicio: new Date(linha.inicio),
      fim: new Date(linha.fim),
      rk: Number(linha.rk),
      fase: faseDe(linha.fase),
      vagas: Number(linha.vagas),
    }));
    const plano = montarPlano({
      alvos: lista,
      eventosLivres: livres.rows.map((linha) => ({
        eventoId: linha.evento_id,
        inicio: new Date(linha.inicio),
        fim: new Date(linha.fim),
        status: linha.status,
        fase: faseDe(linha.fase),
      })),
      paresOcupados: ocupados.rows.map((linha) => ({ escalaId: linha.escala_id, pessoaId: linha.pessoa_id })),
      pessoas: pessoas.rows.map((p) => p.pessoa_id),
      hoteis: hoteis.rows.map((h) => h.id),
      modeloId: modelo.rows[0]?.id ?? null,
      agora: new Date(),
    });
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
