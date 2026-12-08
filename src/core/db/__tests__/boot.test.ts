import { afterEach, describe, expect, it, vi } from "vitest";

import type { VariavelDeBanco } from "../urls";

const SENHA = "segredo-do-boot";
const HOST = "db.exemplo.test";
const DRIVER = `connect ECONNREFUSED ${HOST}:5432 password=${SENHA}`;

const CHAVES = [
  "NODE_ENV",
  "EVENTOS_MODO",
  "EVENTOS_PROCESSO",
  "EVENTOS_ESCRITA",
  "DATABASE_URL",
  "DATABASE_URL_LEITURA",
  "DATABASE_URL_ESCRITA",
  "WORKER_DATABASE_URL",
  "PERMITIR_POSTGRES_ATE_2B",
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "EVENTOS_URL_PUBLICA",
  "LOG_LEVEL",
  "NEXT_PHASE",
  "NEXT_RUNTIME",
] as const;

const anterior = Object.fromEntries(CHAVES.map((chave) => [chave, process.env[chave]]));

function definir(chave: string, valor: string | undefined): void {
  const ambiente: Record<string, string | undefined> = process.env;
  if (valor === undefined) delete ambiente[chave];
  else ambiente[chave] = valor;
}

afterEach(() => {
  for (const chave of CHAVES) definir(chave, anterior[chave]);
  vi.resetModules();
});

function producao(extra: Record<string, string | undefined> = {}): void {
  const base: Record<string, string | undefined> = {
    NODE_ENV: "production",
    EVENTOS_MODO: undefined,
    EVENTOS_PROCESSO: undefined,
    EVENTOS_ESCRITA: undefined,
    DATABASE_URL: `postgresql://postgres:${SENHA}@${HOST}:5432/postgres`,
    DATABASE_URL_LEITURA: `postgresql://app_eventos_leitura:${SENHA}@${HOST}:6543/postgres`,
    DATABASE_URL_ESCRITA: undefined,
    WORKER_DATABASE_URL: undefined,
    PERMITIR_POSTGRES_ATE_2B: undefined,
    NEXT_PUBLIC_SUPABASE_URL: "https://projeto.supabase.co",
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "chave-publica-de-teste",
    EVENTOS_URL_PUBLICA: "https://eventos.exemplo.test",
    LOG_LEVEL: "silent",
    ...extra,
  };
  for (const [chave, valor] of Object.entries(base)) definir(chave, valor);
}

function logFalso() {
  const error = vi.fn();
  const warn = vi.fn();
  return {
    error,
    warn,
    paraBoot: {
      error: (data: unknown, message?: string) => {
        error(data, message);
      },
      warn: (data: unknown, message?: string) => {
        warn(data, message);
      },
    },
  };
}

function papel(url: string, geral: string, leitura: string): string {
  return url.includes(":6543/") ? leitura : geral;
}

async function subir(ler: (url: string) => Promise<string>, log: ReturnType<typeof logFalso>) {
  vi.resetModules();
  const { subirBanco } = await import("../boot");
  return subirBanco(ler, log.paraBoot);
}

describe("boot do banco", () => {
  it("leitura em postgres lança", async () => {
    producao();
    const log = logFalso();
    await expect(subir(async (url) => papel(url, "app_eventos", "postgres"), log)).rejects.toThrow(/app_eventos_leitura/);
    expect(log.warn).not.toHaveBeenCalled();
  });

  it("leitura em app_eventos_leitura passa", async () => {
    producao();
    const log = logFalso();
    await expect(subir(async (url) => papel(url, "app_eventos", "app_eventos_leitura"), log)).resolves.toBeUndefined();
    expect(log.warn).not.toHaveBeenCalled();
  });

  it("DATABASE_URL em postgres sem PERMITIR_POSTGRES_ATE_2B lança", async () => {
    producao();
    const log = logFalso();
    await expect(subir(async (url) => papel(url, "postgres", "app_eventos_leitura"), log)).rejects.toThrow(/DATABASE_URL está no papel postgres/);
    expect(log.warn).not.toHaveBeenCalled();
  });

  it("com a env em produção, o warn sai só com componente, variável e session_user", async () => {
    producao({ PERMITIR_POSTGRES_ATE_2B: "1" });
    const log = logFalso();
    await expect(subir(async (url) => papel(url, "postgres", "app_eventos_leitura"), log)).resolves.toBeUndefined();
    expect(log.warn).toHaveBeenCalledTimes(1);
    const [objeto, mensagem] = log.warn.mock.calls[0] as [unknown, unknown];
    expect(objeto).toEqual({ componente: "banco", variavel: "DATABASE_URL" satisfies VariavelDeBanco, session_user: "postgres" });
    const serializado = JSON.stringify(objeto);
    expect(serializado).not.toContain(SENHA);
    expect(serializado).not.toContain(HOST);
    expect(serializado).not.toContain("postgresql://");
    expect(String(mensagem)).not.toContain(SENHA);
    expect(String(mensagem)).not.toContain(HOST);
    expect(String(mensagem)).not.toContain("postgresql://");
  });

  it("falha de conexão gera mensagem sem o host e sem a mensagem do driver", async () => {
    producao();
    const log = logFalso();
    const falha = async () => {
      throw new Error(DRIVER);
    };
    await expect(subir(falha, log)).rejects.toThrow(/Não foi possível confirmar o session_user de DATABASE_URL/);
    try {
      await subir(falha, log);
    } catch (erro) {
      const mensagem = erro instanceof Error ? erro.message : String(erro);
      expect(mensagem).not.toContain(HOST);
      expect(mensagem).not.toContain(SENHA);
      expect(mensagem).not.toContain("ECONNREFUSED");
      expect(mensagem).not.toContain(DRIVER);
    }
    const serializado = JSON.stringify(log.error.mock.calls);
    expect(serializado).not.toContain(HOST);
    expect(serializado).not.toContain(SENHA);
    expect(serializado).not.toContain("ECONNREFUSED");
    expect(serializado).not.toContain(DRIVER);
  });

  it("demo em produção exige app_eventos_leitura e recusa postgres mesmo com a env", async () => {
    producao({ EVENTOS_MODO: "demo", PERMITIR_POSTGRES_ATE_2B: "1" });
    const log = logFalso();
    await expect(subir(async (url) => papel(url, "app_eventos", "postgres"), log)).rejects.toThrow(/app_eventos_leitura/);
    expect(log.warn).not.toHaveBeenCalled();
    await expect(subir(async (url) => papel(url, "postgres", "app_eventos_leitura"), log)).rejects.toThrow(/DATABASE_URL está no papel postgres/);
    expect(log.warn).not.toHaveBeenCalled();
    await expect(subir(async (url) => papel(url, "app_eventos", "app_eventos_leitura"), log)).resolves.toBeUndefined();
  });
});

describe("sinal do next build", () => {
  it("NEXT_PHASE de build com runtime de servidor não dispensa a leitura", async () => {
    producao();
    process.env.NEXT_RUNTIME = "nodejs";
    process.env.NEXT_PHASE = "phase-production-build";
    vi.resetModules();
    const { entradaDoProcesso, leituraEhObrigatoria } = await import("../urls");
    const entrada = entradaDoProcesso();
    expect(entrada.faseDeBuild).toBe(false);
    expect(leituraEhObrigatoria(entrada)).toBe(true);
  });

  it("sem runtime, a fase que só o next build define dispensa a leitura", async () => {
    producao();
    delete process.env.NEXT_RUNTIME;
    process.env.NEXT_PHASE = "phase-production-build";
    vi.resetModules();
    const { entradaDoProcesso, leituraEhObrigatoria } = await import("../urls");
    const entrada = entradaDoProcesso();
    expect(entrada.faseDeBuild).toBe(true);
    expect(leituraEhObrigatoria(entrada)).toBe(false);
  });

  it("runtime edge também recusa a fase de build", async () => {
    producao({ EVENTOS_MODO: "demo" });
    process.env.NEXT_RUNTIME = "edge";
    process.env.NEXT_PHASE = "phase-production-build";
    vi.resetModules();
    const { faseDeBuildDoNext } = await import("@/core/config/leitura");
    expect(faseDeBuildDoNext()).toBe(false);
  });
});
