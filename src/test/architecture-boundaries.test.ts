import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { redactSensitive } from "@/core/logging";

// Fronteira do setting app.usuario_id (C1, C2, S1, S3) e do redator (S5).
// A agulha é montada em partes para este arquivo não conter o texto que ele procura.

const SRC = path.resolve(import.meta.dirname, "..");
const MODULO = path.join("modules", "pessoas", "repository", "nascimento-e-foto-repository.ts");
const MARCA_DA_SESSAO = path.join("fluxos", "pessoas", "meu-cadastro.ts");
const PROIBIDO = /set_config|app\s*\.\s*usuario_id|meu_nascimento_e_foto/i;
const PERMITIDOS = new Set([
  MODULO,
  path.join("test", "banco.ts"),
  path.join("test", "architecture-boundaries.test.ts"),
  path.join("test", "fixtures", "gh-schema.sql"),
  path.join("test", "fixtures", "meu-nascimento-e-foto.sql"),
]);

function permitido(relativoAoSrc: string): boolean {
  if (PERMITIDOS.has(relativoAoSrc)) return true;
  return relativoAoSrc.startsWith(path.join("test", "fixtures") + path.sep) && relativoAoSrc.endsWith(".sql");
}

function arquivos(diretorio: string): string[] {
  const saida: string[] = [];
  for (const nome of readdirSync(diretorio)) {
    if (nome === "node_modules" || nome === ".next") continue;
    const caminho = path.join(diretorio, nome);
    if (statSync(caminho).isDirectory()) saida.push(...arquivos(caminho));
    else if (/\.(ts|tsx|mts|cts|jsx|cjs|sql|js|mjs)$/.test(nome)) saida.push(caminho);
  }
  return saida;
}

function relativo(caminho: string): string {
  return path.relative(SRC, caminho);
}

const MARCA = "as " + "UsuarioIdDaSessao";
const CHAMADA = new RegExp("set_config\\(\\s*['\"`]app\\.usuario_id['\"`][^)]*\\)", "g");

describe("fronteira do setting de nascimento e foto", () => {
  const fontes = arquivos(SRC).map((caminho) => ({ caminho, texto: readFileSync(caminho, "utf8") }));

  it("fora da allowlist, o src não grava o setting nem chama a função", () => {
    const fora = fontes.filter((fonte) => PROIBIDO.test(fonte.texto) && !permitido(relativo(fonte.caminho))).map((fonte) => relativo(fonte.caminho));
    expect(fora).toEqual([]);
    const modulo = fontes.find((fonte) => relativo(fonte.caminho) === MODULO);
    expect(modulo && PROIBIDO.test(modulo.texto)).toBe(true);
  });

  it("o terceiro argumento é o literal true: false e a ausência falham", () => {
    const fonte = fontes.find((item) => relativo(item.caminho) === MODULO)!;
    const chamadas = [...fonte.texto.matchAll(CHAMADA)].map((achado) => achado[0]);
    expect(chamadas.length).toBeGreaterThan(0);
    for (const chamada of chamadas) {
      expect(chamada.split(",").length).toBeGreaterThanOrEqual(3);
      expect(chamada).toMatch(/,\s*true\s*\)/);
      expect(chamada).not.toMatch(/\bfalse\b/);
      expect(chamada).not.toContain("meu_nascimento_e_foto");
    }
    expect(fonte.texto).not.toMatch(/\bLATERAL\b/i);
    expect(fonte.texto).toContain("$1");
    expect(fonte.texto).not.toMatch(/set_config\([\s\S]*\$\{/);
  });

  it("set_config e o SELECT são dois comandos, na mesma transação, sem um statement só", () => {
    const fonte = fontes.find((item) => relativo(item.caminho) === MODULO)!.texto;
    expect(fonte).toContain("db.transaction");
    expect(fonte).toContain("COMANDO_DO_USUARIO");
    expect(fonte).toContain("COMANDO_DA_FUNCAO");
    const comandos = [...fonte.matchAll(/await cliente\.query\(/g)];
    expect(comandos).toHaveLength(2);
    expect(fonte).not.toMatch(/COMANDO_DO_USUARIO[\s\S]{0,80}meu_nascimento_e_foto/);
  });

  it("o parâmetro é UsuarioIdDaSessao e a marca só nasce em staffDaIdentidade", () => {
    const modulo = fontes.find((item) => relativo(item.caminho) === MODULO)!.texto;
    expect(modulo).toMatch(/usuarioId:\s*UsuarioIdDaSessao/);
    const marcas = fontes.filter((fonte) => fonte.texto.includes(MARCA)).map((fonte) => relativo(fonte.caminho));
    expect(marcas).toEqual([MARCA_DA_SESSAO]);
    const fluxo = fontes.find((item) => relativo(item.caminho) === MARCA_DA_SESSAO)!.texto;
    expect(fluxo).toMatch(/function usuarioIdDaSessao/);
    expect(fluxo).toContain("usuarioId: usuarioIdDaSessao(linha.usuario_id)");
  });

  it("o redator cobre nascimento, dataNascimento, data_nascimento e foto", () => {
    const limpo = redactSensitive({
      nascimento: "15/03/1990",
      dataNascimento: "1990-03-15",
      data_nascimento: "1990-03-15",
      foto: "https://fotos.exemplo.test/ana.jpg",
      codigo: "ok",
    });
    expect(limpo).toEqual({ codigo: "ok" });
    expect(JSON.stringify(limpo)).not.toContain("1990");
    expect(JSON.stringify(limpo)).not.toContain("fotos.exemplo.test");
  });
});
