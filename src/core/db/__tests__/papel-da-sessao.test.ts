import { describe, expect, it, vi } from "vitest";

import { logger } from "@/core/logging";

import {
  aplicarDecisaoDoPapel,
  decidirPapelDaSessao,
  lerPapelDaSessao,
  PAPEL_ALIVIADO,
  PapelDaSessaoError,
  permitirPostgresAte2b,
  type DecisaoDoPapel,
  type ModoDaChecagem,
  type VariavelDePapel,
} from "../papel-da-sessao";

const URL = "postgresql://app_eventos.ref:segredo-super-secreto@db.interno.example:6543/postgres";

type Caso = {
  nome: string;
  modo: ModoDaChecagem;
  variavel: VariavelDePapel;
  esperado: string;
  encontrado: string | null;
  permitirPostgres: boolean;
  acao: DecisaoDoPapel["acao"];
};

const CASOS: Caso[] = [
  {
    nome: "produção sem a flag e postgres na DATABASE_URL recusa",
    modo: "PRODUCAO",
    variavel: "DATABASE_URL",
    esperado: "app_eventos_leitura",
    encontrado: "postgres",
    permitirPostgres: false,
    acao: "recusar",
  },
  {
    nome: "produção sem a flag e postgres na WORKER_DATABASE_URL recusa",
    modo: "PRODUCAO",
    variavel: "WORKER_DATABASE_URL",
    esperado: "app_eventos_worker",
    encontrado: "postgres",
    permitirPostgres: false,
    acao: "recusar",
  },
  {
    nome: "produção com a flag e postgres na DATABASE_URL avisa",
    modo: "PRODUCAO",
    variavel: "DATABASE_URL",
    esperado: "app_eventos_leitura",
    encontrado: "postgres",
    permitirPostgres: true,
    acao: "avisar",
  },
  {
    nome: "produção com a flag e postgres na WORKER_DATABASE_URL avisa",
    modo: "PRODUCAO",
    variavel: "WORKER_DATABASE_URL",
    esperado: "app_eventos_worker",
    encontrado: "postgres.ref",
    permitirPostgres: true,
    acao: "avisar",
  },
  {
    nome: "produção com a flag e postgres na DATABASE_URL_LEITURA recusa",
    modo: "PRODUCAO",
    variavel: "DATABASE_URL_LEITURA",
    esperado: "app_eventos_leitura",
    encontrado: "postgres",
    permitirPostgres: true,
    acao: "recusar",
  },
  {
    nome: "produção com a flag e postgres na DATABASE_URL_ESCRITA recusa",
    modo: "PRODUCAO",
    variavel: "DATABASE_URL_ESCRITA",
    esperado: "app_eventos",
    encontrado: "postgres",
    permitirPostgres: true,
    acao: "recusar",
  },
  {
    nome: "produção com a flag e papel aleatório na DATABASE_URL recusa",
    modo: "PRODUCAO",
    variavel: "DATABASE_URL",
    esperado: "app_eventos_leitura",
    encontrado: "intruso",
    permitirPostgres: true,
    acao: "recusar",
  },
  {
    nome: "produção com a flag e papel aleatório na WORKER_DATABASE_URL recusa",
    modo: "PRODUCAO",
    variavel: "WORKER_DATABASE_URL",
    esperado: "app_eventos_worker",
    encontrado: "intruso",
    permitirPostgres: true,
    acao: "recusar",
  },
  {
    nome: "local com a flag e postgres na DATABASE_URL só avisa",
    modo: "LOCAL",
    variavel: "DATABASE_URL",
    esperado: "app_eventos_leitura",
    encontrado: "postgres",
    permitirPostgres: true,
    acao: "avisar",
  },
  {
    nome: "teste com a flag e postgres na WORKER_DATABASE_URL só avisa",
    modo: "TESTE",
    variavel: "WORKER_DATABASE_URL",
    esperado: "app_eventos_worker",
    encontrado: "postgres",
    permitirPostgres: true,
    acao: "avisar",
  },
  {
    nome: "local sem a flag e papel errado só avisa",
    modo: "LOCAL",
    variavel: "DATABASE_URL",
    esperado: "app_eventos_leitura",
    encontrado: "app_eventos",
    permitirPostgres: false,
    acao: "avisar",
  },
  {
    nome: "teste sem a flag e papel errado só avisa",
    modo: "TESTE",
    variavel: "DATABASE_URL_ESCRITA",
    esperado: "app_eventos",
    encontrado: "app_eventos_leitura",
    permitirPostgres: false,
    acao: "avisar",
  },
  {
    nome: "produção com o papel certo segue",
    modo: "PRODUCAO",
    variavel: "DATABASE_URL_LEITURA",
    esperado: "app_eventos_leitura",
    encontrado: "app_eventos_leitura.ref",
    permitirPostgres: false,
    acao: "seguir",
  },
];

function decidir(caso: Caso): DecisaoDoPapel {
  return decidirPapelDaSessao({
    modo: caso.modo,
    variavel: caso.variavel,
    esperado: caso.esperado,
    encontrado: caso.encontrado,
    permitirPostgres: caso.permitirPostgres,
  });
}

describe("decidirPapelDaSessao", () => {
  it.each(CASOS)("$nome", (caso) => {
    expect(decidir(caso).acao).toBe(caso.acao);
  });

  it("o aviso de postgres em produção leva só a variável e o session_user", () => {
    const aviso = vi.spyOn(logger, "warn").mockImplementation(() => undefined);
    for (const variavel of ["DATABASE_URL", "WORKER_DATABASE_URL"] as const) {
      const decisao = decidirPapelDaSessao({
        modo: "PRODUCAO",
        variavel,
        esperado: "app_eventos_worker",
        encontrado: "postgres",
        permitirPostgres: true,
      });
      expect(decisao).toMatchObject({
        acao: "avisar",
        mensagem: `session_user ${PAPEL_ALIVIADO} em ${variavel}`,
        registro: { variavel, session_user: "postgres" },
      });
      aplicarDecisaoDoPapel(decisao);
    }
    expect(aviso).toHaveBeenCalledTimes(2);
    expect(aviso).toHaveBeenNthCalledWith(
      1,
      { componente: "papel-da-sessao", variavel: "DATABASE_URL", session_user: "postgres" },
      "session_user postgres em DATABASE_URL",
    );
    expect(aviso).toHaveBeenNthCalledWith(
      2,
      { componente: "papel-da-sessao", variavel: "WORKER_DATABASE_URL", session_user: "postgres" },
      "session_user postgres em WORKER_DATABASE_URL",
    );
    const texto = JSON.stringify(aviso.mock.calls);
    expect(texto).not.toContain(URL);
    expect(texto).not.toContain("db.interno.example");
    expect(texto).not.toContain("segredo-super-secreto");
    expect(texto).not.toContain("app_eventos.ref");
    expect(texto).not.toContain("6543");
    expect(texto).not.toContain("://");
    expect(texto).not.toContain("@");
    aviso.mockRestore();
  });

  it("recusar lança só a mensagem da decisão", () => {
    const decisao = decidirPapelDaSessao({
      modo: "PRODUCAO",
      variavel: "DATABASE_URL_ESCRITA",
      esperado: "app_eventos",
      encontrado: "postgres",
      permitirPostgres: true,
    });
    expect(() => aplicarDecisaoDoPapel(decisao)).toThrow(PapelDaSessaoError);
    expect(() => aplicarDecisaoDoPapel(decisao)).toThrow(/esperado app_eventos, encontrado postgres/);
  });
});

describe("permitirPostgresAte2b", () => {
  it("só vale em produção de verdade e só com o valor 1", () => {
    expect(permitirPostgresAte2b({ NODE_ENV: "production", PERMITIR_POSTGRES_ATE_2B: "1" })).toBe(true);
    expect(permitirPostgresAte2b({ NODE_ENV: "production", EVENTOS_MODO: "teste", PERMITIR_POSTGRES_ATE_2B: "1" })).toBe(false);
    expect(permitirPostgresAte2b({ NODE_ENV: "production", EVENTOS_MODO: "local", PERMITIR_POSTGRES_ATE_2B: "1" })).toBe(false);
    expect(permitirPostgresAte2b({ NODE_ENV: "production", EVENTOS_MODO: "demo", PERMITIR_POSTGRES_ATE_2B: "1" })).toBe(false);
    expect(permitirPostgresAte2b({ NODE_ENV: "development", PERMITIR_POSTGRES_ATE_2B: "1" })).toBe(false);
    expect(permitirPostgresAte2b({ NODE_ENV: "production" })).toBe(false);
    expect(permitirPostgresAte2b({ NODE_ENV: "production", PERMITIR_POSTGRES_ATE_2B: "sim" })).toBe(false);
  });
});

describe("lerPapelDaSessao", () => {
  it("lê session_user uma vez e descarta o erro do driver", async () => {
    const query = vi.fn(async () => ({ rows: [{ papel: "app_eventos_leitura" }] }));
    await expect(lerPapelDaSessao({ query })).resolves.toBe("app_eventos_leitura");
    expect(query).toHaveBeenCalledTimes(1);
    expect(query).toHaveBeenCalledWith("select session_user::text as papel");

    const falha = vi.fn(async () => {
      throw new Error(`connect ECONNREFUSED ${URL}`);
    });
    await expect(lerPapelDaSessao({ query: falha })).resolves.toBeNull();
  });
});
