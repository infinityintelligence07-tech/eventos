import { describe, expect, it } from "vitest";

import {
  decidirPapel,
  permitirPostgresAte2b,
  primeiroProblema,
  registroDoAviso,
  urlsDoBanco,
  type EntradaDasUrls,
  type VariavelDeBanco,
} from "../urls";

const VARIAVEIS: VariavelDeBanco[] = ["DATABASE_URL", "DATABASE_URL_LEITURA", "DATABASE_URL_ESCRITA", "WORKER_DATABASE_URL"];

const LOCAL: EntradaDasUrls = {
  NODE_ENV: "development",
  EVENTOS_MODO: "local",
  EVENTOS_PROCESSO: "web",
  DATABASE_URL: "postgresql://postgres:senha@127.0.0.1:55432/eventos_local",
  DATABASE_URL_LEITURA: "postgresql://app_eventos_leitura:senha@127.0.0.1:55432/eventos_local",
  DATABASE_URL_ESCRITA: "postgresql://app_eventos:senha@127.0.0.1:55432/eventos_local",
  WORKER_DATABASE_URL: "postgresql://app_eventos_worker:senha@127.0.0.1:55432/eventos_local",
};

const TESTE: EntradaDasUrls = {
  NODE_ENV: "production",
  EVENTOS_MODO: "teste",
  EVENTOS_PROCESSO: "web",
  DATABASE_URL: "postgresql://app_eventos:senha@eventos-teste-db:5432/eventos_teste",
  DATABASE_URL_LEITURA: "postgresql://app_eventos_leitura:senha@eventos-teste-db:5432/eventos_teste",
  WORKER_DATABASE_URL: "postgresql://app_eventos_worker:senha@eventos-teste-db:5432/eventos_teste",
};

const PRODUCAO: EntradaDasUrls = {
  NODE_ENV: "production",
  EVENTOS_PROCESSO: "web",
  EVENTOS_ESCRITA: "producao",
  DATABASE_URL: "postgresql://postgres.ref:x@pooler.supabase.com:6543/postgres",
  DATABASE_URL_LEITURA: "postgresql://app_eventos_leitura.ref:y@pooler.supabase.com:6543/postgres",
  DATABASE_URL_ESCRITA: "postgresql://app_eventos.ref:z@pooler.supabase.com:6543/postgres",
  WORKER_DATABASE_URL: "postgresql://app_eventos_worker.ref:w@pooler.supabase.com:5432/postgres",
};

function defeito(url: string, tipo: "host" | "hostaddr" | "options" | "multi"): string {
  switch (tipo) {
    case "host":
      return `${url}?host=db.ref.supabase.co`;
    case "hostaddr":
      return `${url}?hostaddr=10.0.0.5`;
    case "options":
      return `${url}?options=-c%20default_transaction_read_only%3Doff`;
    case "multi":
      return "postgresql://u:p@db1.exemplo:5432,db2.exemplo:5432/postgres";
    default: {
      const desconhecido: never = tipo;
      throw new Error(String(desconhecido));
    }
  }
}

function semSegredo(mensagem: string): void {
  expect(mensagem).not.toMatch(/postgresql:\/\/|postgres:\/\/|senha|10\.0\.0\.5|pooler|db1\.exemplo|eventos-teste-db/);
}

describe("urls do banco", () => {
  it("caminho feliz de cada modo", () => {
    expect(urlsDoBanco(LOCAL).geral.variavel).toBe("DATABASE_URL");
    expect(urlsDoBanco(TESTE).leitura?.host).toBe("eventos-teste-db");
    expect(urlsDoBanco(PRODUCAO).escrita?.usuario).toBe("app_eventos.ref");
    expect(primeiroProblema(LOCAL)).toBeNull();
    expect(primeiroProblema(TESTE)).toBeNull();
    expect(primeiroProblema(PRODUCAO)).toBeNull();
  });

  it.each(VARIAVEIS.flatMap((variavel) => (["host", "hostaddr", "options", "multi"] as const).map((tipo) => [variavel, tipo] as const)))(
    "%s com %s recusa nos três modos",
    (variavel, tipo) => {
      for (const base of [LOCAL, TESTE, PRODUCAO]) {
        if (variavel === "DATABASE_URL_ESCRITA" && base.EVENTOS_MODO === "teste") continue;
        const entrada = { ...base, [variavel]: defeito(base[variavel] ?? base.DATABASE_URL, tipo) };
        expect(() => urlsDoBanco(entrada)).toThrow(variavel);
        try {
          urlsDoBanco(entrada);
        } catch (erro) {
          semSegredo(erro instanceof Error ? erro.message : String(erro));
        }
      }
    },
  );

  it.each(VARIAVEIS)("modo local recusa host que não é loopback em %s", (variavel) => {
    const entrada = { ...LOCAL, [variavel]: "postgresql://papel:senha@10.0.0.5:5432/eventos_local" };
    expect(() => urlsDoBanco(entrada)).toThrow(/loopback/);
    const supabase = { ...LOCAL, [variavel]: "postgresql://papel:senha@db.ref.supabase.co:5432/postgres" };
    expect(() => urlsDoBanco(supabase)).toThrow(variavel);
  });

  it.each(["DATABASE_URL", "DATABASE_URL_LEITURA", "WORKER_DATABASE_URL"] as const)("modo teste recusa o Supabase em %s", (variavel) => {
    const entrada = { ...TESTE, [variavel]: "postgresql://papel:senha@aws-1-sa-east-1.pooler.supabase.com:6543/postgres" };
    expect(() => urlsDoBanco(entrada)).toThrow(/Supabase/);
    try {
      urlsDoBanco(entrada);
    } catch (erro) {
      semSegredo(erro instanceof Error ? erro.message : String(erro));
    }
  });

  it.each(
    (["DATABASE_URL", "DATABASE_URL_LEITURA", "WORKER_DATABASE_URL"] as const).flatMap((variavel) =>
      (
        [
          ["x.supabase.com.", "supabase"],
          ["3.130.1.1", "recusa"],
          ["meu-pg.empresa.com.br", "recusa"],
          ["58851585", "recusa"],
          ["0x3820101", "recusa"],
          ["0340400401", "recusa"],
          ["2852039166", "recusa"],
          ["[2001:db8::1]", "ipv6"],
          ["[::ffff:127.0.0.1]", "ipv6"],
          ["[::ffff:169.254.169.254]", "ipv6"],
          ["[::1%25eth0]", "invalida"],
          ["", "invalida"],
          ["é", "recusa"],
          ["l\u043ecalhost", "recusa"],
          ["0xA9FEA9FE", "recusa"],
          ["eventos-teste-db", "aceita"],
          ["127.0.0.1", "aceita"],
          ["[::1]", "aceita"],
          ["localhost.", "aceita"],
        ] as const
      ).map((linha) => [variavel, ...linha] as const),
    ),
  )("modo teste: %s com host %s (%s)", (variavel, host, esperado) => {
    const entrada = { ...TESTE, [variavel]: `postgresql://papel:senha@${host}:5432/eventos_teste` };
    if (esperado === "aceita") {
      expect(primeiroProblema(entrada)).toBeNull();
      return;
    }
    const padrao =
      esperado === "supabase" ? /Supabase/ : esperado === "ipv6" ? /sem ":"./ : esperado === "invalida" ? /inválida/ : /começa por letra/;
    expect(() => urlsDoBanco(entrada)).toThrow(padrao);
    try {
      urlsDoBanco(entrada);
    } catch (erro) {
      const mensagem = erro instanceof Error ? erro.message : String(erro);
      semSegredo(mensagem);
      if (host.length > 0) {
        expect(mensagem).not.toContain(host);
        expect(mensagem).not.toContain(host.replace(/\.$/, ""));
      }
      expect(mensagem).not.toContain("senha");
      expect(mensagem).not.toMatch(/postgresql:\/\//);
    }
  });

  it("modo teste recusa DATABASE_URL_ESCRITA", () => {
    expect(() => urlsDoBanco({ ...TESTE, DATABASE_URL_ESCRITA: "postgresql://app_eventos:senha@eventos-teste-db:5432/eventos_teste" })).toThrow(/DATABASE_URL_ESCRITA/);
    expect(() =>
      urlsDoBanco({
        ...TESTE,
        DATABASE_URL_ESCRITA: "postgresql://app_eventos:senha@eventos-teste-db:5432/eventos_teste?options=-c%20role%3Dapp_eventos",
      }),
    ).toThrow(/DATABASE_URL_ESCRITA/);
  });

  it.each(VARIAVEIS)("modo produção recusa loopback em %s", (variavel) => {
    expect(() => urlsDoBanco({ ...PRODUCAO, [variavel]: "postgresql://papel:x@127.0.0.1:5432/postgres" })).toThrow(/loopback/);
  });

  it("modo produção recusa URL igual a outra, já normalizada", () => {
    expect(() => urlsDoBanco({ ...PRODUCAO, DATABASE_URL_LEITURA: PRODUCAO.DATABASE_URL_ESCRITA })).toThrow(/mesma conexão/);
    expect(() => urlsDoBanco({ ...PRODUCAO, DATABASE_URL_LEITURA: PRODUCAO.DATABASE_URL })).toThrow(/mesma conexão/);
    expect(() => urlsDoBanco({ ...PRODUCAO, WORKER_DATABASE_URL: PRODUCAO.DATABASE_URL })).toThrow(/mesma conexão/);
    expect(() =>
      urlsDoBanco({
        ...PRODUCAO,
        DATABASE_URL_ESCRITA: "postgresql://app_eventos.ref:z@pooler.supabase.com:5432/postgres",
        DATABASE_URL_LEITURA: "postgres://app_eventos.ref:z@Pooler.supabase.com/postgres",
      }),
    ).toThrow(/mesma conexão/);
  });

  it("N1: teste com a leitura no Supabase recusa, e o local com leitura remota também", () => {
    expect(() =>
      urlsDoBanco({
        NODE_ENV: "production",
        EVENTOS_MODO: "teste",
        EVENTOS_PROCESSO: "web",
        DATABASE_URL: "postgresql://app_eventos:senha@127.0.0.1:55432/eventos_teste",
        DATABASE_URL_LEITURA: "postgresql://app_eventos_leitura.ref:senha@aws-1-sa-east-1.pooler.supabase.com:6543/postgres",
      }),
    ).toThrow(/Supabase/);
    expect(() =>
      urlsDoBanco({
        ...LOCAL,
        DATABASE_URL_LEITURA: "postgresql://app_eventos_leitura:senha@10.0.0.5:5432/postgres",
      }),
    ).toThrow(/loopback/);
  });

  it("N3: options que desliga a somente leitura recusa antes de conectar", () => {
    const url = `${PRODUCAO.DATABASE_URL_LEITURA}?options=-c%20default_transaction_read_only%3Doff`;
    expect(primeiroProblema({ ...PRODUCAO, DATABASE_URL_LEITURA: url })?.variavel).toBe("DATABASE_URL_LEITURA");
    expect(() => urlsDoBanco({ ...PRODUCAO, DATABASE_URL_LEITURA: url })).toThrow(/options/);
  });

  it("N4: leitura igual à escrita recusa, e o worker com options também", () => {
    expect(() => urlsDoBanco({ ...PRODUCAO, DATABASE_URL_LEITURA: PRODUCAO.DATABASE_URL_ESCRITA })).toThrow(/DATABASE_URL_LEITURA/);
    expect(() => urlsDoBanco({ ...PRODUCAO, DATABASE_URL_LEITURA: PRODUCAO.DATABASE_URL })).toThrow(/DATABASE_URL_LEITURA/);
    expect(() =>
      urlsDoBanco({ ...PRODUCAO, WORKER_DATABASE_URL: `${PRODUCAO.WORKER_DATABASE_URL}?options=-c%20role%3Dpostgres` }),
    ).toThrow(/WORKER_DATABASE_URL/);
  });

  it("leitura ausente: o web em produção recusa; o worker não exige", () => {
    const semLeitura = { ...PRODUCAO, DATABASE_URL_LEITURA: undefined };
    expect(() => urlsDoBanco(semLeitura)).toThrow(/obrigatória no processo web/);
    expect(urlsDoBanco({ ...semLeitura, EVENTOS_PROCESSO: "worker" }).leitura).toBeUndefined();
  });
});

describe("session_user", () => {
  it("leitura e escrita são estritas, mesmo com a env e em produção", () => {
    expect(decidirPapel({ variavel: "DATABASE_URL_LEITURA", sessionUser: "app_eventos_leitura", emProducao: true, permitirPostgres: true })).toEqual({ tipo: "aceitar" });
    expect(decidirPapel({ variavel: "DATABASE_URL_LEITURA", sessionUser: "app_eventos_leitura.ref", emProducao: true, permitirPostgres: true })).toEqual({ tipo: "aceitar" });
    expect(decidirPapel({ variavel: "DATABASE_URL_LEITURA", sessionUser: "postgres", emProducao: true, permitirPostgres: true }).tipo).toBe("recusar");
    expect(decidirPapel({ variavel: "DATABASE_URL_ESCRITA", sessionUser: "app_eventos", emProducao: true, permitirPostgres: true })).toEqual({ tipo: "aceitar" });
    expect(decidirPapel({ variavel: "DATABASE_URL_ESCRITA", sessionUser: "postgres", emProducao: true, permitirPostgres: true }).tipo).toBe("recusar");
  });

  it("postgres na DATABASE_URL e na WORKER só avisa em produção com a env; no resto recusa", () => {
    for (const variavel of ["DATABASE_URL", "WORKER_DATABASE_URL"] as const) {
      expect(decidirPapel({ variavel, sessionUser: "postgres", emProducao: true, permitirPostgres: true })).toEqual({
        tipo: "avisar",
        variavel,
        sessionUser: "postgres",
      });
      expect(decidirPapel({ variavel, sessionUser: "postgres", emProducao: true, permitirPostgres: false }).tipo).toBe("recusar");
      expect(decidirPapel({ variavel, sessionUser: "postgres", emProducao: false, permitirPostgres: true }).tipo).toBe("recusar");
    }
    expect(decidirPapel({ variavel: "WORKER_DATABASE_URL", sessionUser: "app_eventos_worker", emProducao: true, permitirPostgres: false })).toEqual({ tipo: "aceitar" });
    expect(decidirPapel({ variavel: "WORKER_DATABASE_URL", sessionUser: "app_eventos", emProducao: true, permitirPostgres: true }).tipo).toBe("recusar");
    expect(decidirPapel({ variavel: "DATABASE_URL", sessionUser: "supabase_admin", emProducao: true, permitirPostgres: true }).tipo).toBe("recusar");
    expect(decidirPapel({ variavel: "DATABASE_URL", sessionUser: "service_role", emProducao: true, permitirPostgres: true }).tipo).toBe("recusar");
  });

  it("a env só vale em produção de verdade e só com o valor 1", () => {
    expect(permitirPostgresAte2b({ NODE_ENV: "production", PERMITIR_POSTGRES_ATE_2B: "1" })).toBe(true);
    expect(permitirPostgresAte2b({ NODE_ENV: "production", EVENTOS_MODO: "teste", PERMITIR_POSTGRES_ATE_2B: "1" })).toBe(false);
    expect(permitirPostgresAte2b({ NODE_ENV: "production", EVENTOS_MODO: "local", PERMITIR_POSTGRES_ATE_2B: "1" })).toBe(false);
    expect(permitirPostgresAte2b({ NODE_ENV: "development", PERMITIR_POSTGRES_ATE_2B: "1" })).toBe(false);
    expect(permitirPostgresAte2b({ NODE_ENV: "production" })).toBe(false);
    expect(permitirPostgresAte2b({ NODE_ENV: "production", PERMITIR_POSTGRES_ATE_2B: "sim" })).toBe(false);
  });

  it("o aviso leva só a variável e o session_user", () => {
    expect(registroDoAviso("DATABASE_URL", "postgres")).toEqual({ componente: "banco", variavel: "DATABASE_URL", session_user: "postgres" });
    expect(Object.keys(registroDoAviso("WORKER_DATABASE_URL", "postgres")).sort()).toEqual(["componente", "session_user", "variavel"]);
  });
});
