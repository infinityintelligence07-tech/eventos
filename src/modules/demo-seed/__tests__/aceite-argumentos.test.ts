import { afterEach, describe, expect, it } from "vitest";

import { aceiteDosArgumentos } from "../domain/premissa";

describe("a flag só vem da linha de comando", () => {
  const anterior = process.env.ACEITAR_PESSOAS_IAM;
  const aprovacao = process.env.APROVACAO;

  afterEach(() => {
    if (anterior === undefined) delete process.env.ACEITAR_PESSOAS_IAM;
    else process.env.ACEITAR_PESSOAS_IAM = anterior;
    if (aprovacao === undefined) delete process.env.APROVACAO;
    else process.env.APROVACAO = aprovacao;
  });

  it("ignora o ambiente e o alvo local", () => {
    process.env.ACEITAR_PESSOAS_IAM = "136";
    process.env.APROVACAO = "pelo-ambiente";
    expect(aceiteDosArgumentos([], "producao")).toBeNull();
    expect(aceiteDosArgumentos(["--aceitar-pessoas-iam=136", "--aprovacao=texto"], "local")).toBeNull();
    expect(aceiteDosArgumentos(["--aceitar-pessoas-iam=136", "--aprovacao=texto"], "producao")).toEqual({ n: 136, aprovacao: "texto" });
    expect(() => aceiteDosArgumentos(["--aceitar-pessoas-iam=136", "--aprovacao=   "], "producao")).toThrow(/aprovacao/);
    expect(() => aceiteDosArgumentos(["--aceitar-pessoas-iam=136"], "producao")).toThrow(/aprovacao/);
  });

  it("opção B: as duas flags de teste também só vêm da linha de comando", () => {
    process.env.ACEITAR_PESSOAS_IAM = "136";
    process.env.APROVACAO = "pelo-ambiente";
    process.env.ACEITAR_MENSAGENS_ENVIADAS = "19";
    process.env.ACEITAR_REGISTRO_USUARIO = "255";
    try {
      const completo = ["--aceitar-pessoas-iam=136", "--aprovacao=texto", "--aceitar-mensagens-enviadas=19", "--aceitar-registro-usuario", "255"];
      expect(aceiteDosArgumentos([], "producao")).toBeNull();
      expect(aceiteDosArgumentos(completo, "local")).toBeNull();
      expect(aceiteDosArgumentos(completo, "producao")).toEqual({ n: 136, aprovacao: "texto", mensagensEnviadas: 19, registroUsuario: 255 });
      expect(aceiteDosArgumentos(["--aceitar-pessoas-iam=136", "--aprovacao=texto"], "producao")).toEqual({ n: 136, aprovacao: "texto" });
      expect(() => aceiteDosArgumentos(["--aceitar-mensagens-enviadas=19", "--aprovacao=texto"], "producao")).toThrow(/exigem --aceitar-pessoas-iam/);
      expect(() => aceiteDosArgumentos(["--aceitar-pessoas-iam=136", "--aprovacao=texto", "--aceitar-registro-usuario=x"], "producao")).toThrow(/aceitar-registro-usuario/);
    } finally {
      delete process.env.ACEITAR_MENSAGENS_ENVIADAS;
      delete process.env.ACEITAR_REGISTRO_USUARIO;
    }
  });
});
