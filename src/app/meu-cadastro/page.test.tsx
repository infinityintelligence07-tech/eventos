import { readFileSync } from "node:fs";

import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { fotoPermitida } from "@/modules/pessoas";

import PaginaMeuCadastro from "./page";

const cena = vi.hoisted(() => ({
  identidade: vi.fn(),
  staff: vi.fn(),
  cadastro: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  redirect: (caminho: string) => {
    throw new Error(`REDIRECT ${caminho}`);
  },
}));

vi.mock("next/image", () => ({
  default: ({ alt }: { alt: string }) => createElement("img", { alt }),
}));

vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: ReactNode }) => createElement("a", { href }, children),
}));

vi.mock("@/app/(time)/_servidor/usuario-atual", () => ({
  identidadeDaSessao: cena.identidade,
}));

vi.mock("@/app/(time)/_servidor/sessao", () => ({
  sair: vi.fn(),
}));

vi.mock("@/fluxos/pessoas", () => ({
  staffDaIdentidade: cena.staff,
  carregarMeuCadastro: cena.cadastro,
}));

const FUNCAO = "0193a3f0-0000-7000-8000-00000000000a";

function ficha(mudanca: Record<string, unknown> = {}) {
  return {
    pessoaId: "0193a3f0-0000-7000-8000-000000000001",
    nome: "Ana",
    nomeCompleto: "Ana Maria Souza",
    nomeSocial: "Ana",
    email: "ana@exemplo.test",
    telefone: "(19) 99999-0000",
    ativo: true,
    poloCodigo: "CPS",
    poloNome: "Campinas",
    perfil: {
      sexo: "F",
      camisetaModelo: "BABY_LOOK",
      camisetaTamanho: "G1",
      possuiCamiseta: true,
      fezConfronto: false,
      temCnpj: null,
      lat: -22.9,
      lng: -47.06,
    },
    funcoes: [{ funcaoId: FUNCAO, codigo: "STAFF", nome: "Staff", nivel: "HABILITADO" as const }],
    veiculo: null,
    ultimoEvento: null,
    atualizadoEm: new Date("2026-11-01T12:00:00Z"),
    ...mudanca,
  };
}

function cadastro(mudanca: Record<string, unknown> = {}) {
  const { nascimentoEFoto, ...resto } = mudanca;
  const dados = ficha(resto);
  return {
    ficha: dados,
    pendencias: ["FUNCAO"] as const,
    local: { cep: "13015001", cidade: "Campinas", uf: "SP", revisadoEm: null, temLocalizacao: true },
    opcoes: { polos: [{ codigo: "CPS", nome: "Campinas" }], funcoes: [{ id: FUNCAO, codigo: "STAFF", nome: "Staff" }] },
    nascimentoEFoto: nascimentoEFoto ?? { situacao: "LIDO", dataNascimento: "15/03/1990", dataNascimentoIso: "1990-03-15", foto: null },
  };
}

function valorDo(html: string, id: string): string {
  const trecho = html.match(new RegExp(`<dt id="${id}"[^>]*>([\\s\\S]*?)</dt>\\s*<dd aria-labelledby="${id}">([\\s\\S]*?)</dd>`));
  expect(trecho, id).not.toBeNull();
  return trecho![2]!.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

async function htmlDaPagina(): Promise<string> {
  return renderToStaticMarkup(await PaginaMeuCadastro());
}

describe("Meu cadastro", () => {
  beforeEach(() => {
    cena.identidade.mockReset();
    cena.staff.mockReset();
    cena.cadastro.mockReset();
    cena.identidade.mockResolvedValue({ identidade: { email: "ana@exemplo.test" }, origem: "SESSAO" });
    cena.staff.mockResolvedValue({ usuarioId: "u1", pessoaId: "p1", nome: "Ana Souza", email: "ana@exemplo.test" });
    cena.cadastro.mockResolvedValue(cadastro());
  });

  it("o staff vê nome, e-mail e telefone sem campo editável, e o grupo Sua função", async () => {
    const html = await htmlDaPagina();
    expect(valorDo(html, "cadastro-nome-social")).toBe("Ana");
    expect(valorDo(html, "cadastro-nome-completo")).toBe("Ana Maria Souza");
    expect(valorDo(html, "cadastro-email")).toBe("ana@exemplo.test");
    expect(valorDo(html, "cadastro-telefone")).toBe("(19) 99999-0000");
    expect(html).toContain("<legend>Sua função</legend>");
    expect(html).toContain("Falta: sua função.");
    expect(html).not.toContain("O que você sabe fazer");
    expect(html).not.toContain("o que você sabe fazer");
    expect(html).not.toMatch(/name="(email|telefone|nomeSocial|nomeCompleto|pessoaId|possuiCamiseta|fezConfronto|temCnpj|nascimento|dataNascimento|foto)"/);
    expect(valorDo(html, "cadastro-nascimento")).toBe("15/03/1990");
    expect(valorDo(html, "cadastro-foto")).toBe("não informado");
    expect(html).not.toContain('alt="Sua foto"');
  });

  it("sem telefone ou nome social mostra não informado, sem erro", async () => {
    cena.cadastro.mockResolvedValue(
      cadastro({
        nomeSocial: null,
        telefone: "  ",
        email: null,
        perfil: { ...ficha().perfil, possuiCamiseta: null, fezConfronto: null, temCnpj: null },
      }),
    );
    const html = await htmlDaPagina();
    expect(valorDo(html, "cadastro-nome-social")).toBe("não informado");
    expect(valorDo(html, "cadastro-telefone")).toBe("não informado");
    expect(valorDo(html, "cadastro-email")).toBe("não informado");
    expect(valorDo(html, "cadastro-nome-completo")).toBe("Ana Maria Souza");
    expect(html).not.toContain('class="cadastro-erro"');
    expect(html).not.toContain('role="alert"');
  });

  it("os campos confirmados pelo time têm rótulo e o texto de quem confirma", async () => {
    const html = await htmlDaPagina();
    expect(html).toContain("<h2>Dados que o time confirma</h2>");
    expect(html).not.toContain("<h2>Confirmado pelo time</h2>");
    expect(valorDo(html, "cadastro-possui-camiseta")).toBe("Sim confirmado pelo time");
    expect(valorDo(html, "cadastro-fez-confronto")).toBe("Não confirmado pelo time");
    expect(valorDo(html, "cadastro-tem-cnpj")).toBe("Aguardando confirmação do time");
    expect(valorDo(html, "cadastro-tem-cnpj")).not.toContain("confirmado pelo time");
    expect(html).toContain('aria-labelledby="cadastro-possui-camiseta"');
  });

  it("campo do time vazio aguarda confirmação, sem o sufixo", async () => {
    cena.cadastro.mockResolvedValue(
      cadastro({
        perfil: { ...ficha().perfil, possuiCamiseta: null, fezConfronto: undefined, temCnpj: null },
      }),
    );
    const html = await htmlDaPagina();
    for (const id of ["cadastro-possui-camiseta", "cadastro-fez-confronto", "cadastro-tem-cnpj"]) {
      expect(valorDo(html, id)).toBe("Aguardando confirmação do time");
      expect(valorDo(html, id)).not.toContain("confirmado pelo time");
    }
    expect(valorDo(html, "cadastro-nome-social")).toBe("Ana");
    expect(valorDo(html, "cadastro-telefone")).toBe("(19) 99999-0000");
  });

  it("campo do time preenchido mostra sim ou não confirmado pelo time", async () => {
    cena.cadastro.mockResolvedValue(
      cadastro({
        perfil: { ...ficha().perfil, possuiCamiseta: true, fezConfronto: false, temCnpj: true },
      }),
    );
    const html = await htmlDaPagina();
    expect(valorDo(html, "cadastro-possui-camiseta")).toBe("Sim confirmado pelo time");
    expect(valorDo(html, "cadastro-fez-confronto")).toBe("Não confirmado pelo time");
    expect(valorDo(html, "cadastro-tem-cnpj")).toBe("Sim confirmado pelo time");
  });

  it("G1 gravado reaparece selecionado", async () => {
    const html = await htmlDaPagina();
    expect(html).toContain('name="camisetaTamanho" value="G1"');
    expect(html).toMatch(/id="cadastro-camiseta-tamanho"[\s\S]*?>[\s\S]*?G1[\s\S]*?<\/button>/);
  });

  it("usuário sem staff continua sem acesso", async () => {
    cena.staff.mockResolvedValue(null);
    const html = await htmlDaPagina();
    expect(html).toContain("não está no cadastro de staff");
    expect(html).not.toContain("<legend>Sua função</legend>");
    expect(html).not.toContain("Salvar meu cadastro");
    expect(cena.cadastro).not.toHaveBeenCalled();
  });

  it("com nascimento e foto https permitida, os dois aparecem só para leitura em Seus dados", async () => {
    const foto = fotoPermitida("https://fotos.exemplo.test/ana.jpg", new Set(["fotos.exemplo.test"]));
    cena.cadastro.mockResolvedValue(cadastro({ nascimentoEFoto: { situacao: "LIDO", dataNascimento: "15/03/1990", dataNascimentoIso: "1990-03-15", foto } }));
    const html = await htmlDaPagina();
    expect(html).toContain("<h2>Seus dados</h2>");
    expect(valorDo(html, "cadastro-nascimento")).toBe("15/03/1990");
    expect(html).toContain('<time dateTime="1990-03-15">15/03/1990</time>');
    expect(html).toContain('<img src="https://fotos.exemplo.test/ana.jpg" alt=""');
    expect(html).not.toContain('alt="Sua foto"');
    expect(html).not.toMatch(/<(input|textarea|select)[^>]*(nascimento|foto)/);
    expect(html).not.toMatch(/name="(nascimento|dataNascimento|data_nascimento|foto)"/);
  });

  it("foto que não é https ou está fora da allowlist não vai para img e mostra não informado", async () => {
    cena.cadastro.mockResolvedValue(cadastro({ nascimentoEFoto: { situacao: "LIDO", dataNascimento: null, dataNascimentoIso: null, foto: null } }));
    const html = await htmlDaPagina();
    expect(valorDo(html, "cadastro-nascimento")).toBe("não informado");
    expect(valorDo(html, "cadastro-foto")).toBe("não informado");
    expect(html).not.toContain('alt="Sua foto"');
    expect(html).toContain("Salvar meu cadastro");
  });

  it("função ausente ou sem linha mostra indisponível e a página continua", async () => {
    cena.cadastro.mockResolvedValue(cadastro({ nascimentoEFoto: { situacao: "INDISPONIVEL" } }));
    const html = await htmlDaPagina();
    expect(valorDo(html, "cadastro-nascimento")).toBe("indisponível");
    expect(valorDo(html, "cadastro-foto")).toBe("indisponível");
    expect(html).not.toContain('alt="Sua foto"');
    expect(html).toContain("<h2>Seus dados</h2>");
    expect(html).toContain("Salvar meu cadastro");
    expect(html).not.toContain('class="cadastro-erro"');
  });

  it("a identidade vem da sessão: query, body, header e cookie não escolhem o staff", async () => {
    expect(PaginaMeuCadastro.length).toBe(0);
    const fonte = readFileSync(new URL("./page.tsx", import.meta.url), "utf8");
    expect(fonte).not.toMatch(/\b(searchParams|headers|cookies)\b/);
    await htmlDaPagina();
    expect(cena.cadastro).toHaveBeenCalledWith("p1", expect.any(Date), "u1");
    cena.staff.mockResolvedValue({ usuarioId: "u-b", pessoaId: "p-b", nome: "Bruno Lima", email: "bruno@exemplo.test" });
    await htmlDaPagina();
    expect(cena.cadastro).toHaveBeenLastCalledWith("p-b", expect.any(Date), "u-b");
  });

  it("sem sessão manda para o login", async () => {
    cena.identidade.mockResolvedValue(null);
    await expect(htmlDaPagina()).rejects.toThrow("REDIRECT /login?proximo=%2Fmeu-cadastro");
    expect(cena.staff).not.toHaveBeenCalled();
  });
});
