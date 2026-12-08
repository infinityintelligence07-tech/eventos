import { describe, expect, it } from "vitest";

import { HOSTS_DE_FOTO } from "@/core/config/leitura";

import { apresentarNascimentoEFoto, dataCompleta, fotoPermitida } from "../nascimento-e-foto";

const HOSTS = new Set(["fotos.exemplo.test"]);

describe("data completa", () => {
  it("formata o dia inteiro e recusa data impossível ou incompleta", () => {
    expect(dataCompleta("1990-03-15")).toBe("15/03/1990");
    expect(dataCompleta("1990-03-15T00:00:00Z")).toBeNull();
    expect(dataCompleta("1990")).toBeNull();
    expect(dataCompleta("1990-02-31")).toBeNull();
    expect(dataCompleta(null)).toBeNull();
    expect(dataCompleta("  ")).toBeNull();
  });
});

describe("foto na allowlist", () => {
  it("https no host permitido vira o href normalizado, não a string crua", () => {
    expect(fotoPermitida("https://fotos.exemplo.test/ana.jpg", HOSTS)).toBe("https://fotos.exemplo.test/ana.jpg");
    expect(fotoPermitida("  https://FOTOS.exemplo.test/ana.jpg  ", HOSTS)).toBe("https://fotos.exemplo.test/ana.jpg");
  });

  it("recusa porta, URL longa, barra invertida, tab e aspas", () => {
    expect(fotoPermitida("https://fotos.exemplo.test:8443/ana.jpg", HOSTS)).toBeNull();
    const longa = `https://fotos.exemplo.test/${"a".repeat(600)}`;
    expect(fotoPermitida(longa, HOSTS)).toBeNull();
    const barra = String.raw`https:\\fotos.exemplo.test/ana.jpg`;
    const daBarra = fotoPermitida(barra, HOSTS);
    expect(daBarra === null || !daBarra.includes("\\")).toBe(true);
    expect(daBarra).not.toBe(barra);
    for (const bruta of [`https://fotos.exemplo.test/a\t.jpg`, `https://fotos.exemplo.test/a".jpg`, `https://fotos.exemplo.test/a'.jpg`]) {
      const lida = fotoPermitida(bruta, HOSTS);
      expect(lida === null || (!lida.includes("\t") && !lida.includes('"') && !lida.includes("'"))).toBe(true);
      expect(lida).not.toBe(bruta);
    }
  });

  it("http, host de fora, usuário na URL ou allowlist vazia não viram src", () => {
    expect(fotoPermitida("http://fotos.exemplo.test/ana.jpg", HOSTS)).toBeNull();
    expect(fotoPermitida("https://outro.exemplo.test/ana.jpg", HOSTS)).toBeNull();
    expect(fotoPermitida("https://fotos.exemplo.test.evil.test/ana.jpg", HOSTS)).toBeNull();
    expect(fotoPermitida("https://usuario:senha@fotos.exemplo.test/ana.jpg", HOSTS)).toBeNull();
    expect(fotoPermitida("javascript:alert(1)", HOSTS)).toBeNull();
    expect(fotoPermitida("https://fotos.exemplo.test/ana.jpg", new Set())).toBeNull();
    expect(fotoPermitida("https://fotos.exemplo.test/ana.jpg", new Set(HOSTS_DE_FOTO))).toBeNull();
    expect(fotoPermitida(null, HOSTS)).toBeNull();
  });

  it("linha nula é indisponível; data vazia ou foto recusada ficam sem valor", () => {
    expect(apresentarNascimentoEFoto(null, HOSTS)).toEqual({ situacao: "INDISPONIVEL" });
    expect(apresentarNascimentoEFoto({ dataNascimento: null, foto: "http://fotos.exemplo.test/a.jpg" }, HOSTS)).toEqual({
      situacao: "LIDO",
      dataNascimento: null,
      dataNascimentoIso: null,
      foto: null,
    });
    expect(apresentarNascimentoEFoto({ dataNascimento: "1990-03-15", foto: "https://fotos.exemplo.test/ana.jpg" }, HOSTS)).toMatchObject({
      situacao: "LIDO",
      dataNascimento: "15/03/1990",
      dataNascimentoIso: "1990-03-15",
      foto: "https://fotos.exemplo.test/ana.jpg",
    });
  });
});
