import { describe, expect, it } from "vitest";

import { bancoLocalDaUrl } from "@/core/config/banco-local";

import {
  type AmbienteDeEscrita,
  type LeituraDoServidor,
  MARCADOR_DO_BANCO_LOCAL,
  verificarAmbiente,
  verificarAtor,
  verificarMarcador,
  verificarServidor,
} from "..";

const LOCAL: AmbienteDeEscrita = {
  NODE_ENV: "development",
  EVENTOS_MODO: "local",
  DATABASE_URL: "postgresql://postgres@localhost:55432/eventos_local",
  DATABASE_URL_LEITURA: "postgresql://app_eventos_leitura:senha@127.0.0.1:55432/eventos_local",
};

describe("travas 1 e 2 do ambiente", () => {
  it("libera com modo local, fora de produção e banco em localhost", () => {
    expect(verificarAmbiente(LOCAL)).toEqual({ liberada: true, modo: "LOCAL" });
    expect(verificarAmbiente({ ...LOCAL, NODE_ENV: "test" })).toEqual({ liberada: true, modo: "LOCAL" });
    expect(verificarAmbiente({ ...LOCAL, DATABASE_URL: "postgresql://postgres@127.0.0.1:55432/x" }).liberada).toBe(true);
    expect(verificarAmbiente({ ...LOCAL, DATABASE_URL: "postgresql://postgres@[::1]:55432/x" }).liberada).toBe(true);
  });

  it("trava 1: recusa sem EVENTOS_MODO=local", () => {
    expect(verificarAmbiente({ ...LOCAL, EVENTOS_MODO: undefined })).toMatchObject({ liberada: false, trava: "MODO_LOCAL" });
  });

  it("trava 1: a demo nunca grava, nem com banco em localhost", () => {
    for (const NODE_ENV of ["development", "production"] as const) {
      expect(verificarAmbiente({ ...LOCAL, NODE_ENV, EVENTOS_MODO: "demo" })).toMatchObject({ liberada: false, trava: "MODO_LOCAL" });
    }
  });

  it("trava 1: recusa com NODE_ENV=production, mesmo em modo local", () => {
    expect(verificarAmbiente({ ...LOCAL, NODE_ENV: "production" })).toMatchObject({ liberada: false, trava: "MODO_LOCAL" });
  });

  it("DATABASE_URL_LEITURA no modo local só aceita loopback", () => {
    for (const url of [
      "postgresql://app_eventos_leitura:senha@127.0.0.1:55432/eventos_local",
      "postgresql://app_eventos_leitura:senha@localhost:55432/eventos_local",
      "postgresql://app_eventos_leitura:senha@[::1]:55432/eventos_local",
    ]) {
      expect(verificarAmbiente({ ...LOCAL, DATABASE_URL_LEITURA: url })).toEqual({ liberada: true, modo: "LOCAL" });
    }
    for (const url of [
      "postgresql://app_eventos_leitura:senha@10.0.0.5:5432/eventos_local",
      "postgresql://app_eventos_leitura:senha@db.supabase.co:5432/postgres",
      "postgresql://app_eventos_leitura:senha@127.0.0.1:55432/eventos_local?options=-c%20default_transaction_read_only%3Doff",
      "postgresql://app_eventos_leitura:senha@127.0.0.1:55432/eventos_local?host=db.supabase.co",
      "postgresql://app_eventos_leitura:senha@127.0.0.1:55432/eventos_local?hostaddr=10.0.0.5",
    ]) {
      const resultado = verificarAmbiente({ ...LOCAL, DATABASE_URL_LEITURA: url });
      expect(resultado).toMatchObject({ liberada: false, trava: "HOST_LOCAL" });
      if (!resultado.liberada) {
        expect(resultado.motivo).not.toMatch(/senha|supabase\.|10\.0\.0\.5|postgresql:\/\//);
      }
    }
  });

  it("trava 2: recusa banco fora de localhost", () => {
    for (const url of [
      "postgresql://postgres@db.supabase.co:5432/postgres",
      "postgresql://postgres@localhost.exemplo.com:5432/postgres",
      "postgresql://postgres@10.0.0.5:5432/postgres",
      "isto não é url",
    ]) {
      expect(verificarAmbiente({ ...LOCAL, DATABASE_URL: url })).toMatchObject({ liberada: false, trava: "HOST_LOCAL" });
    }
  });
});

describe("trava 2: URL que diz localhost mas desvia a conexão", () => {
  it.each([
    "postgresql://u:p@localhost/x?host=db.supabase.co",
    "postgresql://u:p@localhost/x?host=remoto.com&options=-c%20eventos.ambiente%3Dlocal",
    "postgresql://u:p@localhost/x?options=-c%20eventos.ambiente%3Dlocal",
    "postgresql://u:p@localhost/x?HOST=remoto.com",
    "postgresql://u:p@localhost/x?hostaddr=10.0.0.5",
    "postgresql://u:p@localhost/x?host=/var/run/postgresql",
    "postgresql://u:p@localhost,remoto.com/x",
    "postgresql://u:p@localhost.remoto.com/x",
  ])("recusa %s", (url) => {
    expect(verificarAmbiente({ ...LOCAL, DATABASE_URL: url })).toMatchObject({ liberada: false, trava: "HOST_LOCAL" });
  });

  it("aceita os parâmetros que não mudam o servidor nem a sessão", () => {
    expect(verificarAmbiente({ ...LOCAL, DATABASE_URL: "postgresql://postgres@localhost:55432/eventos_local?sslmode=disable" })).toEqual({ liberada: true, modo: "LOCAL" });
    expect(bancoLocalDaUrl("postgresql://postgres@localhost:55432/eventos_local")).toEqual({ host: "localhost", porta: 55432 });
    expect(bancoLocalDaUrl("postgresql://postgres@[::1]/eventos_local")).toEqual({ host: "::1", porta: 5432 });
  });
});

describe("trava 3: servidor da conexão", () => {
  const servidor: LeituraDoServidor = { marcador: "local", endereco: "127.0.0.1", porta: 55432 };

  it.each<[LeituraDoServidor, number | null, string | null]>([
    [servidor, 55432, null],
    [{ ...servidor, endereco: "::1" }, 55432, null],
    [{ marcador: "local", endereco: null, porta: null }, 55432, null],
    [servidor, null, null],
    [{ ...servidor, marcador: null }, 55432, "MARCADOR_NO_BANCO"],
    [{ ...servidor, endereco: "172.16.0.9" }, 55432, "SERVIDOR_LOCAL"],
    [{ ...servidor, porta: 5432 }, 55432, "SERVIDOR_LOCAL"],
  ])("%o com porta esperada %s → %s", (leitura, porta, trava) => {
    const resultado = verificarServidor(leitura, porta);
    if (trava === null) expect(resultado).toEqual({ liberada: true, modo: "LOCAL" });
    else expect(resultado).toMatchObject({ liberada: false, trava });
  });
});

describe("trava 3: marcador no banco", () => {
  it("libera só com o valor exato do banco local", () => {
    expect(verificarMarcador(MARCADOR_DO_BANCO_LOCAL)).toEqual({ liberada: true, modo: "LOCAL" });
  });

  it("recusa marcador ausente ou diferente", () => {
    for (const valor of [null, undefined, "", "producao", "LOCAL", " local"]) {
      expect(verificarMarcador(valor)).toMatchObject({ liberada: false, trava: "MARCADOR_NO_BANCO" });
    }
  });
});

describe("modo PRODUCAO: travas 1 e 2 no ambiente", () => {
  const PRODUCAO: AmbienteDeEscrita = {
    NODE_ENV: "production",
    EVENTOS_MODO: undefined,
    EVENTOS_ESCRITA: "producao",
    EVENTOS_PROCESSO: "web",
    DATABASE_URL: "postgresql://postgres.ref:x@pooler.supabase.com:6543/postgres",
    DATABASE_URL_LEITURA: "postgresql://app_eventos_leitura.ref:y@pooler.supabase.com:6543/postgres",
    DATABASE_URL_ESCRITA: "postgresql://app_eventos.ref:z@pooler.supabase.com:6543/postgres",
  };

  it("libera com NODE_ENV=production, EVENTOS_ESCRITA=producao e as URLs distintas", () => {
    expect(verificarAmbiente(PRODUCAO)).toEqual({ liberada: true, modo: "PRODUCAO" });
  });

  it("a igualdade de leitura e escrita não revela a URL", () => {
    const resultado = verificarAmbiente({ ...PRODUCAO, DATABASE_URL_LEITURA: PRODUCAO.DATABASE_URL_ESCRITA });
    expect(resultado).toMatchObject({ liberada: false, trava: "PAPEL_DE_ESCRITA" });
    if (!resultado.liberada) expect(resultado.motivo).not.toMatch(/app_eventos|pooler|6543|postgresql:\/\//);
  });

  it.each<[string, Partial<AmbienteDeEscrita>, string]>([
    ["next dev (NODE_ENV=development)", { NODE_ENV: "development" }, "MODO_PRODUCAO"],
    ["NODE_ENV=test", { NODE_ENV: "test" }, "MODO_PRODUCAO"],
    ["sem DATABASE_URL_ESCRITA", { DATABASE_URL_ESCRITA: undefined }, "PAPEL_DE_ESCRITA"],
    ["escrita na mesma conexão da leitura", { DATABASE_URL_ESCRITA: PRODUCAO.DATABASE_URL }, "PAPEL_DE_ESCRITA"],
    ["escrita com options=-c role=app_eventos", { DATABASE_URL_ESCRITA: "postgresql://postgres.ref:y@pooler.supabase.com:6543/postgres?options=-c%20role%3Dapp_eventos" }, "PAPEL_DE_ESCRITA"],
    ["escrita com host na query", { DATABASE_URL_ESCRITA: "postgresql://app_eventos.ref:y@pooler.supabase.com:6543/postgres?host=outro.com" }, "PAPEL_DE_ESCRITA"],
    ["escrita com hostaddr", { DATABASE_URL_ESCRITA: "postgresql://app_eventos.ref:y@pooler.supabase.com:6543/postgres?hostaddr=10.0.0.5" }, "PAPEL_DE_ESCRITA"],
    ["escrita com dois hosts", { DATABASE_URL_ESCRITA: "postgresql://app_eventos.ref:y@pooler.supabase.com,outro.com:6543/postgres" }, "PAPEL_DE_ESCRITA"],
    ["escrita com URL inválida", { DATABASE_URL_ESCRITA: "não é url" }, "PAPEL_DE_ESCRITA"],
    ["leitura igual à escrita", { DATABASE_URL_LEITURA: PRODUCAO.DATABASE_URL_ESCRITA }, "PAPEL_DE_ESCRITA"],
    ["leitura igual à escrita com outra grafia", { DATABASE_URL_ESCRITA: "postgresql://app_eventos.ref:y@pooler.supabase.com:5432/postgres", DATABASE_URL_LEITURA: "postgres://app_eventos.ref:y@Pooler.supabase.com/postgres" }, "PAPEL_DE_ESCRITA"],
    ["leitura com options que desliga somente leitura", { DATABASE_URL_LEITURA: "postgresql://app_eventos_leitura.ref:x@pooler.supabase.com:6543/postgres?options=-c%20default_transaction_read_only%3Doff" }, "PAPEL_DE_ESCRITA"],
    ["leitura com host na query", { DATABASE_URL_LEITURA: "postgresql://app_eventos_leitura.ref:x@pooler.supabase.com:6543/postgres?host=outro.com" }, "PAPEL_DE_ESCRITA"],
    ["leitura com hostaddr", { DATABASE_URL_LEITURA: "postgresql://app_eventos_leitura.ref:x@pooler.supabase.com:6543/postgres?hostaddr=10.0.0.5" }, "PAPEL_DE_ESCRITA"],
    ["leitura ausente no processo web", { DATABASE_URL_LEITURA: undefined }, "PAPEL_DE_ESCRITA"],
    ["leitura em loopback", { DATABASE_URL_LEITURA: "postgresql://app_eventos_leitura:y@127.0.0.1:5432/postgres" }, "PAPEL_DE_ESCRITA"],
    ["EVENTOS_MODO=local junto", { EVENTOS_MODO: "local" }, "MODO_PRODUCAO"],
    ["EVENTOS_MODO=demo junto", { EVENTOS_MODO: "demo" }, "MODO_PRODUCAO"],
    ["sem EVENTOS_ESCRITA (npm run dev com o .env de hoje)", { EVENTOS_ESCRITA: undefined }, "MODO_LOCAL"],
  ])("%s recusa", (_caso, mudanca, trava) => {
    expect(verificarAmbiente({ ...PRODUCAO, ...mudanca })).toMatchObject({ liberada: false, trava });
  });
});

describe("modo PRODUCAO: trava 3 no servidor", () => {
  const servidor: LeituraDoServidor = { marcador: null, marcadorDoPapel: "producao", papel: "app_eventos", endereco: "10.0.0.9", porta: 6543 };

  it.each<[LeituraDoServidor, string | null]>([
    [servidor, null],
    [{ ...servidor, papel: "postgres" }, "PAPEL_DE_ESCRITA"],
    [{ ...servidor, papel: null }, "PAPEL_DE_ESCRITA"],
    [{ ...servidor, marcadorDoPapel: null }, "MARCADOR_NO_PAPEL"],
    [{ ...servidor, marcadorDoPapel: "local" }, "MARCADOR_NO_PAPEL"],
    [{ ...servidor, marcador: "local" }, "MARCADOR_NO_PAPEL"],
  ])("%o → %s", (leitura, trava) => {
    const resultado = verificarServidor(leitura, null, "PRODUCAO");
    if (trava === null) expect(resultado).toEqual({ liberada: true, modo: "PRODUCAO" });
    else expect(resultado).toMatchObject({ liberada: false, trava });
  });

  it("no modo LOCAL, papel com marcador de produção recusa", () => {
    expect(verificarServidor({ marcador: "local", marcadorDoPapel: "producao", endereco: "127.0.0.1", porta: 55432 }, 55432, "LOCAL")).toMatchObject({
      liberada: false,
      trava: "MARCADOR_NO_PAPEL",
    });
  });
});

describe("trava 4: ator", () => {
  const sessao = { usuarioId: "u", pessoaId: null, origem: "SESSAO" as const };
  const local = { ...sessao, origem: "LOCAL" as const };

  it("PRODUCAO só com ator de sessão; LOCAL aceita ator local ou de sessão; sem ator recusa nos dois", () => {
    expect(verificarAtor("PRODUCAO", sessao)).toEqual({ liberada: true, modo: "PRODUCAO" });
    expect(verificarAtor("PRODUCAO", local)).toMatchObject({ liberada: false, trava: "ATOR" });
    expect(verificarAtor("PRODUCAO", null)).toMatchObject({ liberada: false, trava: "ATOR" });
    for (const ator of [sessao, local]) expect(verificarAtor("LOCAL", ator)).toEqual({ liberada: true, modo: "LOCAL" });
    expect(verificarAtor("LOCAL", null)).toMatchObject({ liberada: false, trava: "ATOR" });
  });

  it("a SDC grava como ela mesma: de sessão em PRODUCAO, local ou de sessão em LOCAL; nunca com origem de demo", () => {
    const sdc = { acessoSdcId: "s", origem: "SESSAO" as const };
    expect(verificarAtor("PRODUCAO", sdc)).toEqual({ liberada: true, modo: "PRODUCAO" });
    expect(verificarAtor("PRODUCAO", { ...sdc, origem: "LOCAL" })).toMatchObject({ liberada: false, trava: "ATOR" });
    for (const origem of ["SESSAO", "LOCAL"] as const) expect(verificarAtor("LOCAL", { ...sdc, origem })).toEqual({ liberada: true, modo: "LOCAL" });
    for (const modo of ["LOCAL", "PRODUCAO"] as const) expect(verificarAtor(modo, { ...sdc, origem: "DEMO" as never })).toMatchObject({ liberada: false, trava: "ATOR" });
  });

  it("o visitante da demo não grava em nenhum modo", () => {
    const demo = { ...sessao, origem: "DEMO" as const };
    for (const modo of ["LOCAL", "PRODUCAO"] as const) expect(verificarAtor(modo, demo)).toMatchObject({ liberada: false, trava: "ATOR" });
  });
});

describe("modo TESTE (ambiente de teste publicado, docs/11)", () => {
  const TESTE: AmbienteDeEscrita = {
    NODE_ENV: "production",
    EVENTOS_MODO: "teste",
    EVENTOS_PROCESSO: "web",
    DATABASE_URL: "postgresql://app_eventos:senha@eventos-teste-db:5432/eventos_teste",
    DATABASE_URL_LEITURA: "postgresql://app_eventos_leitura:senha@eventos-teste-db:5432/eventos_teste",
  };
  const servidorDeTeste: LeituraDoServidor = { marcador: "teste", marcadorDoPapel: null, papel: "app_eventos", endereco: "10.0.1.7", porta: 5432 };

  it("libera com EVENTOS_MODO=teste e banco próprio, em qualquer NODE_ENV", () => {
    expect(verificarAmbiente(TESTE)).toEqual({ liberada: true, modo: "TESTE" });
    expect(verificarAmbiente({ ...TESTE, NODE_ENV: "development", DATABASE_URL: "postgresql://postgres@127.0.0.1:55432/eventos_teste" })).toEqual({
      liberada: true,
      modo: "TESTE",
    });
  });

  it.each<[string, Partial<AmbienteDeEscrita>, string]>([
    ["banco no Supabase (onde está a produção), pelo pooler", { DATABASE_URL: "postgresql://app_eventos.ref:senha@aws-1-sa-east-1.pooler.supabase.com:6543/postgres" }, "MODO_TESTE"],
    ["banco no Supabase, conexão direta", { DATABASE_URL: "postgresql://postgres:senha@db.ref.supabase.co:5432/postgres" }, "MODO_TESTE"],
    ["conexão de escrita da produção presente", { DATABASE_URL_ESCRITA: "postgresql://app_eventos.ref:senha@aws-1-sa-east-1.pooler.supabase.com:6543/postgres" }, "MODO_TESTE"],
    ["leitura no Supabase, pelo pooler", { DATABASE_URL_LEITURA: "postgresql://app_eventos_leitura.ref:senha@aws-1-sa-east-1.pooler.supabase.com:6543/postgres" }, "MODO_TESTE"],
    ["leitura no Supabase, conexão direta", { DATABASE_URL_LEITURA: "postgresql://postgres:senha@db.ref.supabase.co:5432/postgres" }, "MODO_TESTE"],
    ["leitura com options", { DATABASE_URL_LEITURA: "postgresql://app_eventos_leitura:senha@eventos-teste-db:5432/eventos_teste?options=-c%20default_transaction_read_only%3Doff" }, "MODO_TESTE"],
    ["leitura com host na query", { DATABASE_URL_LEITURA: "postgresql://app_eventos_leitura:senha@eventos-teste-db:5432/eventos_teste?host=db.ref.supabase.co" }, "MODO_TESTE"],
    ["URL que desvia o servidor", { DATABASE_URL: "postgresql://app_eventos:senha@eventos-teste-db:5432/eventos_teste?host=db.ref.supabase.co" }, "MODO_TESTE"],
    ["URL que troca o papel ou injeta o marcador", { DATABASE_URL: "postgresql://app_eventos:senha@eventos-teste-db:5432/eventos_teste?options=-c%20eventos.ambiente%3Dteste" }, "MODO_TESTE"],
    ["escrita de produção pedida junto", { EVENTOS_ESCRITA: "producao" }, "MODO_PRODUCAO"],
  ])("trava 1 e 2: recusa %s", (_caso, mudanca, trava) => {
    expect(verificarAmbiente({ ...TESTE, ...mudanca })).toMatchObject({ liberada: false, trava });
  });

  it("trava 3: só com o marcador `teste` gravado no banco, e sem marcador de produção no papel", () => {
    expect(verificarServidor(servidorDeTeste, null, "TESTE")).toEqual({ liberada: true, modo: "TESTE" });
    // O banco da produção não tem marcador; o local tem `local`.
    expect(verificarServidor({ ...servidorDeTeste, marcador: null }, null, "TESTE")).toMatchObject({ liberada: false, trava: "MARCADOR_NO_BANCO" });
    expect(verificarServidor({ ...servidorDeTeste, marcador: "local" }, null, "TESTE")).toMatchObject({ liberada: false, trava: "MARCADOR_NO_BANCO" });
    expect(verificarServidor({ ...servidorDeTeste, marcadorDoPapel: "producao" }, null, "TESTE")).toMatchObject({ liberada: false, trava: "MARCADOR_NO_PAPEL" });
  });

  it("o marcador `teste` no banco fecha os outros modos", () => {
    const producao: LeituraDoServidor = { marcador: "teste", marcadorDoPapel: "producao", papel: "app_eventos", endereco: "10.0.0.1", porta: 6543 };
    expect(verificarServidor(producao, null, "PRODUCAO")).toMatchObject({ liberada: false, trava: "MARCADOR_NO_PAPEL" });
    expect(verificarServidor({ ...servidorDeTeste, endereco: "127.0.0.1", porta: 55432 }, 55432, "LOCAL")).toMatchObject({ liberada: false, trava: "MARCADOR_NO_BANCO" });
  });

  it("trava 4: grava quem entrou pelo Entrar como; sem ator e o visitante da demo, não", () => {
    expect(verificarAtor("TESTE", { usuarioId: "u", pessoaId: null, origem: "LOCAL" })).toEqual({ liberada: true, modo: "TESTE" });
    expect(verificarAtor("TESTE", null)).toMatchObject({ liberada: false, trava: "ATOR" });
    expect(verificarAtor("TESTE", { usuarioId: "u", pessoaId: null, origem: "DEMO" })).toMatchObject({ liberada: false, trava: "ATOR" });
  });
});
