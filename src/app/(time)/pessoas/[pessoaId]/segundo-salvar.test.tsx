import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { act } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ProvedorDeToast } from "@/app/(time)/_componentes/ui/toast";
import { dispararSubmit, formularioNaTela, instalarDomMinimo, textoDo } from "@/test/dom-minimo";

const cena = vi.hoisted(() => ({ acao: vi.fn() }));

vi.mock("./acoes", () => ({
  salvarPerfilAcao: (estado: unknown, form: { get: (nome: string) => string | null }) => cena.acao(estado, form),
  definirFuncoesAcao: vi.fn(),
  salvarCoordenadasAcao: vi.fn(),
  salvarVeiculoAcao: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  usePathname: () => "/pessoas/x",
  useRouter: () => ({ push: () => undefined, replace: () => undefined, refresh: () => undefined }),
  useSearchParams: () => new URLSearchParams(),
  unstable_rethrow: () => undefined,
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

instalarDomMinimo();

const PESSOA = "0193a3f0-0000-7000-8000-000000000001";
const atuais = { possuiCamiseta: false as const, fezConfronto: false as const, temCnpj: true as const };

describe("segundo Salvar da ficha depois do 409", () => {
  beforeEach(() => {
    cena.acao.mockReset();
    cena.acao
      .mockResolvedValueOnce({ ok: false, codigo: "CONFLITO", erro: "conflito", atuais })
      .mockResolvedValueOnce({ ok: true, mensagem: "Camiseta e experiência de Ana atualizadas." });
  });

  it("manda o antes novo e não repete o 409", async () => {
    const { FormularioDePerfil } = await import("./_componentes/formularios");
    const raiz = createRoot(document.body);
    await act(async () => {
      raiz.render(
        createElement(ProvedorDeToast, {
          children: createElement(FormularioDePerfil, {
            pessoaId: PESSOA,
            somenteLeitura: false,
            opcoes: { sexos: [{ valor: "F", rotulo: "Feminino" }], modelos: [], tamanhos: [] },
            perfil: { sexo: "F", camisetaModelo: "CAMISETA", camisetaTamanho: "M", possuiCamiseta: null, fezConfronto: false, temCnpj: true },
          }),
        }),
      );
    });
    const form = formularioNaTela();
    await dispararSubmit(form);
    expect(textoDo("possuiCamiseta-estado")).toBe("No cadastro agora: Não");
    expect(textoDo("possuiCamiseta-estado")).not.toContain("não informado");
    await dispararSubmit(form);
    const segundo = cena.acao.mock.calls[1]?.[1] as { get: (nome: string) => string | null };
    expect(segundo.get("possuiCamiseta[antes]")).toBe("false");
    expect(segundo.get("fezConfronto[antes]")).toBe("false");
    expect(segundo.get("temCnpj[antes]")).toBe("true");
    expect(cena.acao).toHaveBeenCalledTimes(2);
    expect(textoDo("possuiCamiseta-estado")).not.toContain("No cadastro agora");
    raiz.unmount();
  });
});
