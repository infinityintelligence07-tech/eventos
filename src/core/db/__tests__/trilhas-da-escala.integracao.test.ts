import { readFileSync } from "node:fs";
import path from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { type BancoDeTeste, criarBancoDeTeste, TEST_DATABASE_URL } from "@/test/banco";

const MIGRATIONS = path.resolve(import.meta.dirname, "../migrations");
const ARQUIVO = "0023_trilhas-da-escala";

// A 0023 roda sobre escalas que já foram enviadas e aprovadas. O banco de teste nasce com ela aplicada, então o teste
// volta com o .down.sql, grava eventos em cada status e aplica de novo. Cada arquivo vai numa chamada só: o Postgres
// roda o lote numa transação implícita e desfaz tudo se um comando falha.
describe.skipIf(!TEST_DATABASE_URL)("migration 0023 (trilhas da escala) sobre dados existentes", () => {
  let banco: BancoDeTeste;
  let usuarioId: string;
  const eventos: Record<string, string> = {};

  const um = async (texto: string, params: unknown[] = []) => ((await banco.sql(texto, params)) as Record<string, unknown>[])[0]!;
  const subir = () => banco.sql(readFileSync(path.join(MIGRATIONS, `${ARQUIVO}.sql`), "utf8").replaceAll("--> statement-breakpoint", ""));
  const descer = () => banco.sql(readFileSync(path.join(MIGRATIONS, `${ARQUIVO}.down.sql`), "utf8"));
  const trilhasDe = (nome: string) =>
    banco.sql(
      `select tipo, status, enviada_em, enviada_por, aprovada_em, aprovada_por from eventos.trilha_escala where evento_id = $1 order by tipo`,
      [eventos[nome]],
    ) as Promise<{ tipo: string; status: string; enviada_em: Date | null; enviada_por: string | null; aprovada_em: Date | null; aprovada_por: string | null }[]>;

  async function evento(nome: string, statusEscala: string, { tipo = "CONF", apagado = false }: { tipo?: string; apagado?: boolean } = {}) {
    const aprovada = statusEscala === "APROVADA" || statusEscala === "COMUNICADA";
    eventos[nome] = (await um(
      `insert into eventos.evento (nome, inicio, fim, status, tipo_evento_id, status_escala, aprovado_em, aprovado_por, deleted_at)
       values ($1, now() + interval '120 days', now() + interval '122 days', 'PLANEJADO', (select id from eventos.tipo_evento where sigla = $2), $3, $4, $5, $6)
       returning id`,
      [nome, tipo, statusEscala, aprovada ? "2026-11-20T15:00:00Z" : null, aprovada ? usuarioId : null, apagado ? "2026-11-21T15:00:00Z" : null],
    )).id as string;
  }

  const envio = (nome: string, quando: string) =>
    banco.sql(
      `insert into eventos.registro_acao (entidade, entidade_id, evento_id, acao, status_de, status_para, usuario_id, criado_em)
       values ('ESCALA_DO_EVENTO', $1, $1, 'ENVIADA_APROVACAO', 'RASCUNHO', 'AGUARDANDO_APROVACAO', $2, $3)`,
      [eventos[nome], usuarioId, quando],
    );

  beforeAll(async () => {
    banco = await criarBancoDeTeste();
    await descer();
    usuarioId = (await um(`insert into core.usuario (email, nome_usuario) values ('lider@exemplo.test', 'Líder de teste') returning id`)).id as string;
    await evento("sem escala", "SEM_ESCALA");
    await evento("rascunho", "RASCUNHO");
    await evento("aguardando", "AGUARDANDO_APROVACAO");
    await evento("devolvida", "DEVOLVIDA");
    await evento("aprovada", "APROVADA");
    await evento("comunicada", "COMUNICADA");
    await evento("masterclass", "APROVADA", { tipo: "MC" });
    await evento("apagado", "APROVADA", { apagado: true });
    // Enviada duas vezes: vale o último envio. A comunicada é anterior ao histórico (sem registro de envio).
    await envio("aguardando", "2026-11-10T15:00:00Z");
    await envio("aprovada", "2026-11-12T15:00:00Z");
    await envio("aprovada", "2026-11-18T15:00:00Z");
  }, 60_000);

  afterAll(async () => {
    await banco?.encerrar();
  });

  it("antes da 0023 não há trilha, e o histórico recusa TRILHA_ESCALA", async () => {
    expect(await um(`select to_regclass('eventos.trilha_escala') is null as falta`)).toEqual({ falta: true });
    await expect(
      banco.sql(`insert into eventos.registro_acao (entidade, entidade_id, acao, usuario_id) values ('TRILHA_ESCALA', $1, 'APROVADA', $2)`, [eventos["aprovada"], usuarioId]),
    ).rejects.toThrow(/registro_acao_entidade_check/);
  });

  it("as escalas que já saíram da montagem ganham as duas trilhas, no status do evento", async () => {
    await subir();
    for (const nome of ["aguardando", "devolvida", "aprovada", "comunicada"]) {
      expect((await trilhasDe(nome)).map((trilha) => trilha.tipo)).toEqual(["COM_VOO", "SEM_VOO"]);
    }
    expect((await trilhasDe("aguardando")).map((trilha) => trilha.status)).toEqual(["AGUARDANDO_APROVACAO", "AGUARDANDO_APROVACAO"]);
    expect((await trilhasDe("devolvida")).map((trilha) => trilha.status)).toEqual(["DEVOLVIDA", "DEVOLVIDA"]);
    // COMUNICADA é do evento: para a trilha, é aprovada.
    expect((await trilhasDe("comunicada")).map((trilha) => trilha.status)).toEqual(["APROVADA", "APROVADA"]);
  });

  it("a aprovação vem do evento e o envio, do último registro do histórico", async () => {
    for (const trilha of await trilhasDe("aprovada")) {
      expect(trilha).toMatchObject({ status: "APROVADA", aprovada_por: usuarioId, enviada_por: usuarioId });
      expect(trilha.aprovada_em?.toISOString()).toBe("2026-11-20T15:00:00.000Z");
      expect(trilha.enviada_em?.toISOString()).toBe("2026-11-18T15:00:00.000Z");
    }
    for (const trilha of await trilhasDe("aguardando")) {
      expect(trilha).toMatchObject({ aprovada_em: null, aprovada_por: null, enviada_por: usuarioId });
      expect(trilha.enviada_em?.toISOString()).toBe("2026-11-10T15:00:00.000Z");
    }
    // Sem registro de envio no histórico: fica sem data de envio, mas aprovada.
    expect((await trilhasDe("comunicada"))[0]).toMatchObject({ enviada_em: null, enviada_por: null, aprovada_por: usuarioId });
  });

  it("em montagem, Masterclass e evento apagado ficam sem linha", async () => {
    for (const nome of ["sem escala", "rascunho", "masterclass", "apagado"]) expect(await trilhasDe(nome)).toEqual([]);
  });

  it("depois da 0023 o histórico aceita TRILHA_ESCALA; desfazer mantém essas linhas e deixa o resto como estava", async () => {
    const trilhaId = (await um(`select id from eventos.trilha_escala where evento_id = $1 and tipo = 'COM_VOO'`, [eventos["aprovada"]])).id;
    await banco.sql(`insert into eventos.registro_acao (entidade, entidade_id, evento_id, acao, usuario_id) values ('TRILHA_ESCALA', $1, $2, 'REABERTA', $3)`, [trilhaId, eventos["aprovada"], usuarioId]);

    await descer();
    expect(await um(`select to_regclass('eventos.trilha_escala') is null as falta`)).toEqual({ falta: true });
    expect(await um(`select count(*)::int as linhas from eventos.registro_acao where entidade = 'TRILHA_ESCALA'`)).toEqual({ linhas: 1 });
    expect(await um(`select status_escala, aprovado_em is not null as aprovada from eventos.evento where id = $1`, [eventos["aprovada"]])).toEqual({ status_escala: "APROVADA", aprovada: true });

    // Aplicar de novo funciona com o histórico que ficou.
    await subir();
    expect(await trilhasDe("aprovada")).toHaveLength(2);
  });
});
