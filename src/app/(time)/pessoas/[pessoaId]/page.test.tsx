import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { MENSAGEM_ACESSO_NEGADO } from "@/core/autorizacao";
import { ConflitoDeVersaoError } from "@/fluxos/_base";
import { MENSAGEM_CONFLITO_DO_CADASTRO } from "@/modules/pessoas";
import { ProvedorDeToast } from "@/app/(time)/_componentes/ui/toast";

import { FormularioDePerfil } from "./_componentes/formularios";
import { salvarPerfilAcao } from "./acoes";

const PESSOA = "0193a3f0-0000-7000-8000-000000000001";

const cena = vi.hoisted(() => ({
  ator: vi.fn(),
  salvar: vi.fn(),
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
  beforeEach(() => {
    cena.ator.mockReset();
    cena.salvar.mockReset();
  });

  it("o formulário manda o antes de camiseta, Confronto e CNPJ", () => {
    const html = htmlDoFormulario();
    expect(html).toContain('name="possuiCamiseta[antes]" value="true"');
    expect(html).toContain('name="fezConfronto[antes]" value="false"');
    expect(html).toContain('name="temCnpj[antes]" value="null"');
    expect(html).toContain("não informado");
    expect(html).toContain("Já tem a camiseta do staff?");
    expect(html).not.toMatch(/type="radio"[^>]*value="null"/);
    expect(html).toContain('name="possuiCamiseta[depois]" checked="" value="true"');
  });

  it("sem pessoas.editar a ação é recusada e não grava", async () => {
    cena.ator.mockResolvedValue(ator([]));
    const form = new FormData();
    form.set("pessoaId", PESSOA);
    form.set("possuiCamiseta[antes]", "false");
    form.set("possuiCamiseta[depois]", "true");
    await expect(salvarPerfilAcao({ ok: true }, form)).resolves.toEqual({ ok: false, erro: MENSAGEM_ACESSO_NEGADO });
    expect(cena.salvar).not.toHaveBeenCalled();
  });

  it("conflito pede para recarregar, sem valores", async () => {
    cena.ator.mockResolvedValue(ator(["EVENTOS_LIDER"]));
    cena.salvar.mockRejectedValue(new ConflitoDeVersaoError("o cadastro mudou"));
    const form = new FormData();
    form.set("pessoaId", PESSOA);
    form.set("sexo", "F");
    form.set("possuiCamiseta[antes]", "false");
    form.set("possuiCamiseta[depois]", "true");
    const resultado = await salvarPerfilAcao({ ok: true }, form);
    expect(resultado).toEqual({ ok: false, codigo: "CONFLITO", erro: MENSAGEM_CONFLITO_DO_CADASTRO });
    expect(!resultado.ok ? resultado.erro : "").not.toMatch(/0193a3f0|antes|depois/);
  });
});
