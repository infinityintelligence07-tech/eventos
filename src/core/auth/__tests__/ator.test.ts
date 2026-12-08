import { describe, expect, it } from "vitest";

import { type CadastroDoUsuario, decidirAcesso, type PerfilDoEventos, resolverAtorPorEmail, rotuloDoPerfil } from "../ator";

const USUARIO = "7e570000-0000-7000-8000-000000000001";
const PESSOA = "7e570000-0000-7000-8000-0000000000a1";

function textoSql(valor: unknown): string {
  if (typeof valor === "string" || typeof valor === "number") return String(valor);
  if (!valor || typeof valor !== "object") return "";
  if ("queryChunks" in valor && Array.isArray(valor.queryChunks)) return valor.queryChunks.map((pedaco) => textoSql(pedaco)).join("");
  if ("value" in valor && Array.isArray(valor.value)) return valor.value.map((parte) => textoSql(parte)).join("");
  if ("value" in valor) return textoSql((valor as { value: unknown }).value);
  return "";
}

function cadastro(mudancas: Partial<CadastroDoUsuario["usuario"]> = {}, atribuicoes: CadastroDoUsuario["atribuicoes"] = []): CadastroDoUsuario {
  return {
    usuario: { id: USUARIO, email: "time.a@exemplo.test", nomeUsuario: "time.a", ativo: true, apagado: false, ...mudancas },
    pessoa: { id: PESSOA, nome: "Time A (teste)" },
    atribuicoes,
  };
}

describe("decidirAcesso: quem entra no Eventos", () => {
  it("usuário ativo com perfil GLOBAL do Eventos entra", () => {
    expect(decidirAcesso(cadastro({}, [{ codigo: "EVENTOS_TIME", escopo: "GLOBAL" }]), "SESSAO").resolucao).toEqual({
      situacao: "OK",
      ator: {
        usuarioId: USUARIO,
        pessoaId: PESSOA,
        nome: "Time A (teste)",
        email: "time.a@exemplo.test",
        perfis: ["EVENTOS_TIME"],
        origem: "SESSAO",
      },
    });
  });

  it("sem perfil do Eventos → sem acesso (perfis do GH não contam)", () => {
    const { resolucao } = decidirAcesso(cadastro({}, [{ codigo: "CEO", escopo: "GLOBAL" }, { codigo: "COORD_EVENTOS", escopo: "GLOBAL" }]), "SESSAO");
    expect(resolucao).toEqual({ situacao: "SEM_PERFIL", email: "time.a@exemplo.test" });
    expect(decidirAcesso(cadastro(), "LOCAL").resolucao).toEqual({ situacao: "SEM_PERFIL", email: "time.a@exemplo.test" });
  });

  it.each<[string, Partial<CadastroDoUsuario["usuario"]>]>([
    ["inativo", { ativo: false }],
    ["apagado", { apagado: true }],
    ["sem e-mail", { email: null }],
  ])("usuário %s → sem cadastro (sai da sessão), mesmo com perfil", (_caso, mudanca) => {
    expect(decidirAcesso(cadastro(mudanca, [{ codigo: "EVENTOS_LIDER", escopo: "GLOBAL" }]), "SESSAO").resolucao).toEqual({ situacao: "SEM_CADASTRO" });
  });

  it("sem core.usuario → sem cadastro", () => {
    expect(decidirAcesso(null, "SESSAO").resolucao).toEqual({ situacao: "SEM_CADASTRO" });
  });

  it("perfil do Eventos com escopo de polo não dá acesso e é devolvido para o log (fail-closed)", () => {
    const { resolucao, ignorados } = decidirAcesso(cadastro({}, [{ codigo: "EVENTOS_LIDER", escopo: "POLO" }]), "SESSAO");
    expect(resolucao).toEqual({ situacao: "SEM_PERFIL", email: "time.a@exemplo.test" });
    expect(ignorados).toEqual([{ codigo: "EVENTOS_LIDER", escopo: "POLO" }]);
  });

  it("os dois perfis, em ordem fixa e sem repetição; nome cai para o nome de usuário e depois o e-mail", () => {
    const atribuicoes = [
      { codigo: "EVENTOS_LIDER", escopo: "GLOBAL" },
      { codigo: "EVENTOS_TIME", escopo: "GLOBAL" },
      { codigo: "EVENTOS_TIME", escopo: "POLO" },
    ];
    const semPessoa = { ...cadastro({}, atribuicoes), pessoa: null };
    const { resolucao } = decidirAcesso(semPessoa, "LOCAL");
    expect(resolucao).toMatchObject({ situacao: "OK", ator: { perfis: ["EVENTOS_TIME", "EVENTOS_LIDER"], nome: "time.a", pessoaId: null, origem: "LOCAL" } });
    const semNome = { ...cadastro({ nomeUsuario: null }, atribuicoes), pessoa: null };
    expect(decidirAcesso(semNome, "LOCAL").resolucao).toMatchObject({ ator: { nome: "time.a@exemplo.test" } });
  });

  it("a busca do login usa lower(btrim(email)) e ignora usuário apagado", async () => {
    let consulta = "";
    const executor = {
      async execute(pedido: { queryChunks?: unknown[] }) {
        consulta = textoSql(pedido);
        return { rows: [] };
      },
    };
    expect(await resolverAtorPorEmail("  Lider@Exemplo.TEST ", executor as never)).toEqual({ situacao: "SEM_CADASTRO" });
    expect(consulta).toContain("lower(btrim(u.email))");
    expect(consulta).toContain("and u.deleted_at is null");
    expect(consulta).toContain("lider@exemplo.test");
  });

  it("rótulos dos perfis", () => {
    expect(rotuloDoPerfil("EVENTOS_TIME")).toBe("Time de eventos");
    expect(rotuloDoPerfil("EVENTOS_LIDER")).toBe("Líder do time");
    expect(() => rotuloDoPerfil("CEO" as PerfilDoEventos)).toThrow(/desconhecido/);
  });
});
