import { describe, expect, it } from "vitest";

import { urlDoAppEventosDeTeste } from "./credenciais-locais";

const SENHA = "senha-so-do-teste-unitario";
const URL_CI = `postgresql://app_eventos:${SENHA}@127.0.0.1:5432/postgres`;

describe("URL do app_eventos de teste", () => {
  it("aceita a URL do CI em 127.0.0.1 e devolve a senha e a porta", () => {
    expect(urlDoAppEventosDeTeste(URL_CI, "postgres")).toEqual({ senha: SENHA, host: "127.0.0.1", porta: 5432 });
  });

  it("recusa senha reutilizada, senha curta, host que não é 127.0.0.1 e query", () => {
    const igual = "senha-igual-a-do-postgres";
    expect(urlDoAppEventosDeTeste(`postgresql://app_eventos:${igual}@127.0.0.1:5432/postgres`, igual)).toBeNull();
    expect(urlDoAppEventosDeTeste("postgresql://app_eventos:curta@127.0.0.1:5432/postgres", null)).toBeNull();
    expect(urlDoAppEventosDeTeste(`postgresql://app_eventos:${SENHA}@db.exemplo.com:5432/postgres`, "postgres")).toBeNull();
    expect(urlDoAppEventosDeTeste(`postgresql://app_eventos:${SENHA}@localhost:5432/postgres`, "postgres")).toBeNull();
    expect(urlDoAppEventosDeTeste(`postgresql://app_eventos:${SENHA}@127.0.0.1:5432/postgres?options=-c%20role%3Dpostgres`, "postgres")).toBeNull();
    expect(urlDoAppEventosDeTeste(`postgresql://postgres:${SENHA}@127.0.0.1:5432/postgres`, "outra-senha-de-teste")).toBeNull();
    expect(urlDoAppEventosDeTeste(undefined, null)).toBeNull();
  });
});
