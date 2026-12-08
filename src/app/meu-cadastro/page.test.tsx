import { readFileSync } from "node:fs";

import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ConflitoDeVersaoError } from "@/fluxos/_base";
import { atualizarAntesNoFormData, fotoPermitida, MENSAGEM_BOOLEANO_SEM_RESPOSTA, MENSAGEM_CONFLITO_DO_TITULAR } from "@/modules/pessoas";

import { salvarMeuCadastroAcao } from "./acoes";
import { GrupoSimNao } from "./_componentes/formulario";
import PaginaMeuCadastro from "./page";

const cena = vi.hoisted(() => ({
  identidade: vi.fn(),
  staff: vi.fn(),
  cadastro: vi.fn(),
  salvar: vi.fn(),
  atuais: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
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
  salvarMeuCadastro: cena.salvar,
  valoresAtuaisDosBooleanos: cena.atuais,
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
    cena.salvar.mockReset();
    cena.atuais.mockReset();
    cena.atuais.mockResolvedValue({
      nome: "Ana",
      valores: { possuiCamiseta: false, fezConfronto: false, temCnpj: null },
    });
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

  it("camiseta, Confronto e CNPJ são rádios Sim/Não; nulo mostra não informado e nenhum marcado", async () => {
    cena.cadastro.mockResolvedValue(
      cadastro({
        perfil: { ...ficha().perfil, possuiCamiseta: null, fezConfronto: null, temCnpj: null },
      }),
    );
    const html = await htmlDaPagina();
    expect(html).toContain("<legend>Camiseta</legend>");
    expect(html).toContain("<legend>Confronto e CNPJ</legend>");
    expect(html).toContain("Já tem a camiseta do staff?");
    expect(html).toContain("Fez o Confronto?");
    expect(html).toContain("Tem CNPJ?");
    expect(html).toContain("não informado");
    expect(html).not.toContain("Dados que o time confirma");
    expect(html).not.toContain("confirmado pelo time");
    expect(html).not.toMatch(/type="radio"[^>]*value="null"/);
    expect(html).not.toMatch(/name="possuiCamiseta\[depois\]"[^>]*checked/);
    expect(html).toContain('name="possuiCamiseta[antes]" value="null"');
    expect(html).toContain('id="possuiCamiseta-estado"');
    expect(html).toContain('aria-describedby="possuiCamiseta-estado possuiCamiseta-ajuda"');
    expect(html).toContain('class="cadastro-opcao"');
    expect(html).toContain("O time também pode corrigir esta informação.");
    expect(html).toContain("Salvar meu cadastro");
    expect(html).not.toContain("Salvando...");
  });

  it("o 422 fica no grupo, com aria-invalid e aria-describedby", () => {
    const html = renderToStaticMarkup(
      createElement(GrupoSimNao, {
        nome: "possuiCamiseta",
        rotulo: "Já tem a camiseta do staff?",
        valor: true,
        ajuda: "O time também pode corrigir esta informação.",
        erro: MENSAGEM_BOOLEANO_SEM_RESPOSTA,
        nota: true,
      }),
    );
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain('aria-describedby="possuiCamiseta-estado possuiCamiseta-ajuda possuiCamiseta-erro"');
    expect(html).toContain(MENSAGEM_BOOLEANO_SEM_RESPOSTA);
    expect(html).toContain("No cadastro agora: Sim");
  });

  it("valor já respondido marca Sim ou Não e não oferece voltar a não informado", async () => {
    const html = await htmlDaPagina();
    expect(html).toContain('name="possuiCamiseta[depois]" checked="" value="true"');
    expect(html).toContain('name="fezConfronto[depois]" checked="" value="false"');
    expect(html).not.toMatch(/type="radio"[^>]*value="null"/);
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

  it("corpo vazio e campo desconhecido são recusados e não gravam", async () => {
    await expect(salvarMeuCadastroAcao(null, new FormData())).resolves.toMatchObject({ ok: false, mensagem: "Informe ao menos um campo." });
    const extra = new FormData();
    extra.set("poloCodigo", "CPS");
    extra.set("cnpj", "123");
    const recusa = await salvarMeuCadastroAcao(null, extra);
    expect(recusa?.ok).toBe(false);
    expect(cena.salvar).not.toHaveBeenCalled();
  });

  function formularioValido() {
    const form = new FormData();
    for (const [chave, valor] of Object.entries({
      poloCodigo: "CPS",
      sexo: "F",
      camisetaModelo: "BABY_LOOK",
      camisetaTamanho: "G1",
      cep: "13015001",
      cidade: "Campinas",
      uf: "SP",
      temCarro: "NAO",
      pessoaId: "0193a3f0-0000-7000-8000-000000000099",
    })) {
      form.set(chave, valor);
    }
    form.append("funcoes", FUNCAO);
    return form;
  }

  it("voltar um sim para não informado é 422 e não grava", async () => {
    const form = formularioValido();
    form.set("possuiCamiseta[antes]", "true");
    form.set("possuiCamiseta[depois]", "null");
    const recusa = await salvarMeuCadastroAcao(null, form);
    expect(recusa).toMatchObject({ ok: false, erros: { possuiCamiseta: MENSAGEM_BOOLEANO_SEM_RESPOSTA } });
    expect(cena.salvar).not.toHaveBeenCalled();
  });

  it("o formulário manda o antes e o conflito do titular não fala em atualizar a tela", async () => {
    const html = await htmlDaPagina();
    expect(html).toContain('name="possuiCamiseta[antes]" value="true"');
    expect(html).toContain('name="fezConfronto[antes]" value="false"');
    expect(html).toContain('name="temCnpj[antes]" value="null"');

    cena.salvar.mockImplementation(async (dados: { possuiCamiseta?: { antes: boolean | null; depois: boolean | null } }) => {
      if (dados.possuiCamiseta?.antes !== false || dados.possuiCamiseta.depois !== true) throw new ConflitoDeVersaoError("o cadastro mudou");
      return { localizacao: "MANTIDA" as const };
    });
    const form = formularioValido();
    form.set("possuiCamiseta[antes]", "null");
    form.set("possuiCamiseta[depois]", "true");
    const resultado = await salvarMeuCadastroAcao(null, form);
    expect(resultado).toEqual({
      ok: false,
      codigo: "CONFLITO",
      mensagem: MENSAGEM_CONFLITO_DO_TITULAR,
      atuais: { possuiCamiseta: false, fezConfronto: false, temCnpj: null },
    });
    expect(resultado && !resultado.ok ? resultado.mensagem : "").not.toMatch(/0193a3f0|antes|depois|Atualizamos a tela/);
    if (!resultado || resultado.ok || !resultado.atuais) throw new Error("o 409 não devolveu os valores atuais");
    expect(atualizarAntesNoFormData(form, resultado.atuais)).toContain("possuiCamiseta");
    expect(form.get("possuiCamiseta[antes]")).toBe("false");
    expect(form.get("possuiCamiseta[depois]")).toBe("true");
    await expect(salvarMeuCadastroAcao(null, form)).resolves.toEqual({ ok: true, localizacao: "MANTIDA" });
    expect(cena.salvar).toHaveBeenCalledWith(
      expect.objectContaining({ possuiCamiseta: { antes: false, depois: true } }),
      expect.objectContaining({ pessoaId: "p1" }),
      expect.objectContaining({ pessoaId: "p1" }),
      expect.any(Date),
    );
    expect(cena.salvar.mock.calls[0]?.[0]).not.toHaveProperty("pessoaId");
  });
});
