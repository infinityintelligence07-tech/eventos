import { describe, expect, it } from "vitest";

import { cabecalhosDeSeguranca, HOSTS_DE_FOTO, hostsDeFotoAceitos, origensDasServerActions, parseEnvironment } from "../leitura";

const BASE = { DATABASE_URL: "postgresql://postgres@localhost:55432/eventos_local" };
const LOGIN = {
  NEXT_PUBLIC_SUPABASE_URL: "https://projeto.supabase.co",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "chave-publica",
  EVENTOS_URL_PUBLICA: "https://eventos.iam.test",
};

describe("variáveis do login", () => {
  it("são opcionais no modo local e em desenvolvimento", () => {
    const local = parseEnvironment({ ...BASE, NODE_ENV: "development", EVENTOS_MODO: "local" });
    expect([local.NEXT_PUBLIC_SUPABASE_URL, local.NEXT_PUBLIC_SUPABASE_ANON_KEY, local.EVENTOS_URL_PUBLICA]).toEqual([undefined, undefined, undefined]);
    expect(parseEnvironment({ ...BASE, NODE_ENV: "development", NEXT_PUBLIC_SUPABASE_URL: "" }).NEXT_PUBLIC_SUPABASE_URL).toBeUndefined();
  });

  it("são obrigatórias em produção", () => {
    expect(() => parseEnvironment({ ...BASE, NODE_ENV: "production" })).toThrow(
      /NEXT_PUBLIC_SUPABASE_URL.*NEXT_PUBLIC_SUPABASE_ANON_KEY.*EVENTOS_URL_PUBLICA/,
    );
    expect(parseEnvironment({ ...BASE, ...LOGIN, NODE_ENV: "production" })).toMatchObject(LOGIN);
  });

  it("são opcionais na demo sem login, também em produção", () => {
    const demo = parseEnvironment({ ...BASE, NODE_ENV: "production", EVENTOS_MODO: "demo" });
    expect(demo.EVENTOS_MODO).toBe("demo");
    expect(() => parseEnvironment({ ...BASE, NODE_ENV: "production", EVENTOS_MODO: "outro" })).toThrow(/EVENTOS_MODO/);
  });

  it("são opcionais no ambiente de teste (entra pelo Entrar como), também em produção", () => {
    const teste = parseEnvironment({ ...BASE, NODE_ENV: "production", EVENTOS_MODO: "teste" });
    expect(teste.EVENTOS_MODO).toBe("teste");
    expect(teste.NEXT_PUBLIC_SUPABASE_URL).toBeUndefined();
  });

  it("recusa um modo desconhecido", () => {
    expect(() => parseEnvironment({ ...BASE, NODE_ENV: "development", EVENTOS_MODO: "homologacao" })).toThrow(/EVENTOS_MODO/);
  });

  it("o worker não tem login: em produção não precisa delas", () => {
    expect(parseEnvironment({ ...BASE, NODE_ENV: "production", EVENTOS_PROCESSO: "worker" }).EVENTOS_PROCESSO).toBe("worker");
    expect(() => parseEnvironment({ ...BASE, NODE_ENV: "production", EVENTOS_PROCESSO: "web" })).toThrow(/NEXT_PUBLIC_SUPABASE_URL/);
    expect(() => parseEnvironment({ ...BASE, NODE_ENV: "production", EVENTOS_PROCESSO: "outro" })).toThrow(/EVENTOS_PROCESSO/);
  });

  it("URLs precisam ser válidas", () => {
    expect(() => parseEnvironment({ ...BASE, NODE_ENV: "development", EVENTOS_URL_PUBLICA: "eventos" })).toThrow(/EVENTOS_URL_PUBLICA/);
  });
});

describe("cabeçalhos e origens das server actions (next.config.ts)", () => {
  it("anti-iframe e referrer em todo ambiente; HSTS só em produção", () => {
    const local = Object.fromEntries(cabecalhosDeSeguranca(false).map(({ key, value }) => [key, value]));
    expect(local).toEqual({
      "Content-Security-Policy": "frame-ancestors 'none'; img-src 'self'",
      "X-Frame-Options": "DENY",
      "Referrer-Policy": "same-origin",
    });
    const producao = Object.fromEntries(cabecalhosDeSeguranca(true).map(({ key, value }) => [key, value]));
    expect(producao["Strict-Transport-Security"]).toBe("max-age=63072000; includeSubDomains");
  });

  it("img-src fica em 'self' sem host de foto; frame-ancestors continua 'none'", () => {
    expect(HOSTS_DE_FOTO).toEqual([]);
    const csp = (hosts?: readonly string[]) => cabecalhosDeSeguranca(false, hosts).find((item) => item.key === "Content-Security-Policy")?.value;
    expect(csp()).toBe("frame-ancestors 'none'; img-src 'self'");
    expect(csp(["fotos.exemplo.test"])).toBe("frame-ancestors 'none'; img-src 'self' https://fotos.exemplo.test");
    expect(cabecalhosDeSeguranca(true).some((item) => item.key === "Strict-Transport-Security")).toBe(true);
  });

  it("host de foto recusa esquema, porta, curinga e ponto e vírgula", () => {
    expect(hostsDeFotoAceitos([";", "*", "fotos.exemplo.test:8443", "https://fotos.exemplo.test"])).toEqual([]);
    expect(hostsDeFotoAceitos(["fotos.exemplo.test", "*", "https://evil.test"])).toEqual(["fotos.exemplo.test"]);
    const csp = cabecalhosDeSeguranca(false, [";", "*", "x:8443", "https://evil.test"]).find((item) => item.key === "Content-Security-Policy")?.value;
    expect(csp).toBe("frame-ancestors 'none'; img-src 'self'");
  });

  it("DATABASE_URL_LEITURA é opcional e vazia some", () => {
    expect(parseEnvironment({ ...BASE, NODE_ENV: "development" }).DATABASE_URL_LEITURA).toBeUndefined();
    expect(parseEnvironment({ ...BASE, NODE_ENV: "development", DATABASE_URL_LEITURA: "" }).DATABASE_URL_LEITURA).toBeUndefined();
    expect(parseEnvironment({ ...BASE, NODE_ENV: "development", DATABASE_URL_LEITURA: "postgresql://app_eventos_leitura:senha@127.0.0.1:55432/eventos_local" }).DATABASE_URL_LEITURA).toBe(
      "postgresql://app_eventos_leitura:senha@127.0.0.1:55432/eventos_local",
    );
  });

  it("origens vêm só do host da URL pública", () => {
    expect(origensDasServerActions("https://eventos.iam.test")).toEqual(["eventos.iam.test"]);
    expect(origensDasServerActions("https://eventos.iam.test:8443/caminho?x=1")).toEqual(["eventos.iam.test:8443"]);
    for (const valor of [undefined, "", "eventos", "javascript:alert(1)", "ftp://eventos.iam.test"]) expect(origensDasServerActions(valor)).toEqual([]);
  });
});
