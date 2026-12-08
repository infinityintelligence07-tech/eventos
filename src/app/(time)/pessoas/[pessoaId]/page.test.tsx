import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { MENSAGEM_ACESSO_NEGADO } from "@/core/autorizacao";
import { ConflitoDeVersaoError, RegraDeNegocioError } from "@/fluxos/_base";
import { atualizarAntesNoFormData, MENSAGEM_BOOLEANO_SEM_RESPOSTA, mensagemConflitoDoTime } from "@/modules/pessoas";
import { ProvedorDeToast } from "@/app/(time)/_componentes/ui/toast";

import { FieldsetDoBooleano, FormularioDePerfil } from "./_componentes/formularios";
import { salvarPerfilAcao } from "./acoes";

const PESSOA = "0193a3f0-0000-7000-8000-000000000001";

const cena = vi.hoisted(() => ({
  ator: vi.fn(),
  salvar: vi.fn(),
  atuais: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/pessoas/x",
  useRouter: () => ({ push: () => undefined, replace: () => undefined, refresh: () => undefined }),
  useSearchParams: () => new URLSearchParams(),
  unstable_rethrow: () => undefined,
}));
vi.mock("@/app/(time)/_servidor/usuario-atual", () => ({ obterAtor: cena.ator }));
vi.mock("@/fluxos/pessoas", () => ({
  salvarPerfilDoStaff: cena.salvar,
  valoresAtuaisDosBooleanos: cena.atuais,
  definirFuncoes: vi.fn(),
  salvarCoordenadas: vi.fn(),
  salvarVeiculo: vi.fn(),
}));

const ator = (perfis: ("EVENTOS_TIME" | "EVENTOS_LIDER")[]) => ({
  usuarioId: "0193a3f0-0000-7000-8000-0000000000aa",
  pessoaId: null,
  nome: "Líder",
  email: "lider@exemplo.test",
  perfis,
  origem: "LOCAL" as const,
});

function htmlDoFormulario(): string {
  return renderToStaticMarkup(
    createElement(ProvedorDeToast, {
      children: createElement(FormularioDePerfil, {
        pessoaId: PESSOA,
        somenteLeitura: false,
        opcoes: { sexos: [{ valor: "F", rotulo: "Feminino" }], modelos: [], tamanhos: [] },
        perfil: {
          sexo: "F",
          camisetaModelo: "CAMISETA",
          camisetaTamanho: "M",
          possuiCamiseta: true,
          fezConfronto: false,
          temCnpj: null,
        },
      }),
    }),
  );
}

describe("ficha da pessoa", () => {
  const atuais = { possuiCamiseta: false, fezConfronto: null, temCnpj: null };

  beforeEach(() => {
    cena.ator.mockReset();
    cena.salvar.mockReset();
    cena.atuais.mockReset();
    cena.atuais.mockResolvedValue({ nome: "Marina", valores: atuais });
  });

  it("o formulário manda o antes de camiseta, Confronto e CNPJ", () => {
    const html = htmlDoFormulario();
    expect(html).toContain('name="possuiCamiseta[antes]" value="true"');
    expect(html).toContain('name="fezConfronto[antes]" value="false"');
    expect(html).toContain('name="temCnpj[antes]" value="null"');
    expect(html).toContain('id="temCnpj-estado"');
    expect(html).toContain('aria-describedby="temCnpj-estado temCnpj-ajuda"');
    expect(html).toContain("não informado");
    expect(html).toContain("A própria pessoa também pode corrigir.");
    expect(html).not.toContain("O time também pode corrigir esta informação.");
    expect(html).toContain("Já tem a camiseta do staff?");
    expect(html).not.toMatch(/type="radio"[^>]*value="null"/);
    expect(html).toContain('name="possuiCamiseta[depois]" checked="" value="true"');
  });

  it("o 422 fica no grupo, com aria-invalid e aria-describedby", () => {
    const html = renderToStaticMarkup(
      createElement(FieldsetDoBooleano, {
        nome: "possuiCamiseta",
        rotulo: "Já tem a camiseta do staff?",
        valor: true,
        ajuda: "A própria pessoa também pode corrigir.",
        somenteLeitura: false,
        erro: MENSAGEM_BOOLEANO_SEM_RESPOSTA,
      }),
    );
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain('aria-describedby="possuiCamiseta-estado possuiCamiseta-ajuda possuiCamiseta-erro"');
    expect(html).toContain('id="possuiCamiseta-erro"');
    expect(html).toContain(MENSAGEM_BOOLEANO_SEM_RESPOSTA);
  });

  it("sem pessoas.editar a ação é recusada e não grava", async () => {
    cena.ator.mockResolvedValue(ator([]));
    const form = new FormData();
    form.set("pessoaId", PESSOA);
    form.set("possuiCamiseta[antes]", "false");
    form.set("possuiCamiseta[depois]", "true");
    await expect(salvarPerfilAcao({ ok: true }, form)).resolves.toEqual({ ok: false, erro: MENSAGEM_ACESSO_NEGADO });
    await expect(salvarPerfilAcao({ ok: true }, new FormData())).resolves.toEqual({ ok: false, erro: MENSAGEM_ACESSO_NEGADO });
    expect(cena.salvar).not.toHaveBeenCalled();
  });

  it("corpo vazio e campo desconhecido são recusados e não gravam", async () => {
    cena.ator.mockResolvedValue(ator(["EVENTOS_LIDER"]));
    await expect(salvarPerfilAcao({ ok: true }, new FormData())).resolves.toMatchObject({ ok: false, erro: "Informe ao menos um campo." });
    const extra = new FormData();
    extra.set("pessoaId", PESSOA);
    extra.set("cnpj", "123");
    await expect(salvarPerfilAcao({ ok: true }, extra)).resolves.toMatchObject({ ok: false });
    expect(cena.salvar).not.toHaveBeenCalled();
  });

  it("o 409 do time usa o nome e marca CONFLITO pelo tipo do erro", async () => {
    cena.ator.mockResolvedValue(ator(["EVENTOS_LIDER"]));
    cena.salvar.mockRejectedValue(new ConflitoDeVersaoError("o cadastro mudou"));
    const form = new FormData();
    form.set("pessoaId", PESSOA);
    form.set("sexo", "F");
    form.set("possuiCamiseta[antes]", "null");
    form.set("possuiCamiseta[depois]", "true");
    const resultado = await salvarPerfilAcao({ ok: true }, form);
    expect(resultado).toEqual({ ok: false, codigo: "CONFLITO", erro: mensagemConflitoDoTime("Marina"), atuais });
    expect(!resultado.ok ? resultado.erro : "").not.toMatch(/0193a3f0|antes|depois|seu cadastro/);

    cena.atuais.mockResolvedValue({ nome: "  ", valores: atuais });
    const semNome = await salvarPerfilAcao({ ok: true }, form);
    expect(semNome).toMatchObject({ ok: false, codigo: "CONFLITO", erro: mensagemConflitoDoTime(null) });
    expect(!semNome.ok ? semNome.erro : "").toContain("o cadastro desta pessoa");
  });

  it("texto igual ao do 409, vindo de outro erro, não vira CONFLITO", async () => {
    cena.ator.mockResolvedValue(ator(["EVENTOS_LIDER"]));
    cena.salvar.mockRejectedValue(new RegraDeNegocioError(mensagemConflitoDoTime("Marina")));
    const form = new FormData();
    form.set("pessoaId", PESSOA);
    form.set("sexo", "F");
    form.set("possuiCamiseta[antes]", "null");
    form.set("possuiCamiseta[depois]", "true");
    const resultado = await salvarPerfilAcao({ ok: true }, form);
    expect(resultado).toEqual({ ok: false, erro: mensagemConflitoDoTime("Marina") });
    expect(resultado).not.toHaveProperty("codigo");
  });

  it("o segundo Salvar depois do 409 grava, com o antes novo e o rascunho", async () => {
    cena.ator.mockResolvedValue(ator(["EVENTOS_LIDER"]));
    cena.salvar.mockImplementation(async (dados: { possuiCamiseta?: { antes: boolean | null; depois: boolean | null } }) => {
      if (dados.possuiCamiseta?.antes !== false || dados.possuiCamiseta.depois !== true) throw new ConflitoDeVersaoError("o cadastro mudou");
      return { nome: "Marina" };
    });
    const form = new FormData();
    form.set("pessoaId", PESSOA);
    form.set("sexo", "F");
    form.set("possuiCamiseta[antes]", "null");
    form.set("possuiCamiseta[depois]", "true");
    const primeiro = await salvarPerfilAcao({ ok: true }, form);
    expect(primeiro).toMatchObject({ ok: false, codigo: "CONFLITO" });
    if (primeiro.ok || !primeiro.atuais) throw new Error("o 409 não devolveu os valores atuais");
    expect(atualizarAntesNoFormData(form, primeiro.atuais)).toEqual(["possuiCamiseta"]);
    expect(form.get("possuiCamiseta[antes]")).toBe("false");
    expect(form.get("possuiCamiseta[depois]")).toBe("true");
    await expect(salvarPerfilAcao({ ok: true }, form)).resolves.toMatchObject({ ok: true });
  });
});
