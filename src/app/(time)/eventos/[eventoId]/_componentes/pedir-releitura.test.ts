import { describe, expect, it, vi } from "vitest";

import { pedirReleitura } from "./pedir-releitura";

describe("Recarregar das faixas de Staff", () => {
  it("busca a página de novo dentro da transição", () => {
    const refresh = vi.fn();
    const iniciar = vi.fn((trabalho: () => void) => trabalho());
    pedirReleitura({ refresh }, iniciar);
    expect(iniciar).toHaveBeenCalledOnce();
    expect(refresh).toHaveBeenCalledOnce();
  });
});
