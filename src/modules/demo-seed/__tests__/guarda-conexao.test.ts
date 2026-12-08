import { beforeEach, describe, expect, it, vi } from "vitest";

const connect = vi.hoisted(() => vi.fn());
const instancias = vi.hoisted(() => vi.fn());

vi.mock("pg", () => {
  class Client {
    connect: typeof connect;
    end: () => Promise<void>;
    query: () => Promise<{ rows: unknown[] }>;
    constructor() {
      instancias();
      this.connect = connect;
      this.end = async () => undefined;
      this.query = async () => ({ rows: [] });
    }
  }
  return { Client };
});

import { semearDemo } from "../../../../scripts/demo/semear";
import { conectar } from "../../../../scripts/demo/sessao";

const REF = "abcdefghijklmnopqrst";

beforeEach(() => {
  connect.mockReset();
  instancias.mockReset();
  connect.mockResolvedValue(undefined);
});

describe("C1-4: papel do seed antes de conectar", () => {
  it("pooler com postgres.<ref> recusa e não abre conexão", async () => {
    await expect(
      conectar({
        url: `postgresql://postgres.${REF}@aws-0-sa-east-1.pooler.supabase.com:6543/postgres`,
        alvo: "producao",
        refDigitada: REF,
        refEsperada: REF,
      }),
    ).rejects.toMatchObject({ motivo: "role-errado" });
    expect(instancias).not.toHaveBeenCalled();
    expect(connect).not.toHaveBeenCalled();
  });

  it("direta com postgres recusa e não abre conexão", async () => {
    await expect(
      conectar({
        url: `postgresql://postgres@db.${REF}.supabase.co:5432/postgres`,
        alvo: "producao",
        refDigitada: REF,
        refEsperada: REF,
      }),
    ).rejects.toMatchObject({ motivo: "role-errado" });
    expect(instancias).not.toHaveBeenCalled();
  });

  it("aprovacao ausente ou vazia aborta antes de conectar", async () => {
    const url = `postgresql://app_eventos_seed.${REF}:senha-de-teste@aws-0-sa-east-1.pooler.supabase.com:6543/postgres`;
    const base = { url, alvo: "producao" as const, refDigitada: REF, refEsperada: REF, atorUsuarioId: "00000000-0000-4000-8000-00000000a7e0", aceitarPessoasIam: 136 };
    await expect(semearDemo(base)).rejects.toThrow(/aprovacao/);
    await expect(semearDemo({ ...base, aprovacao: "   " })).rejects.toThrow(/aprovacao/);
    expect(instancias).not.toHaveBeenCalled();
    expect(connect).not.toHaveBeenCalled();
  });

  it("app_eventos_seed.<ref> passa da guarda", async () => {
    connect.mockRejectedValue(new Error("socket-nao-aberto-neste-teste"));
    await expect(
      conectar({
        url: `postgresql://app_eventos_seed.${REF}:senha-de-teste@aws-0-sa-east-1.pooler.supabase.com:6543/postgres`,
        alvo: "producao",
        refDigitada: REF,
        refEsperada: REF,
      }),
    ).rejects.toThrow(/socket-nao-aberto-neste-teste/);
    expect(instancias).toHaveBeenCalledTimes(1);
    expect(connect).toHaveBeenCalledTimes(1);
  });
});
