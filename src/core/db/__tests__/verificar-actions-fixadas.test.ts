import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const raizDoRepo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..");
const script = path.join(raizDoRepo, "scripts/ci/verificar-actions-fixadas.sh");
const sha = "a".repeat(40);

function rodar(raiz: string): { status: number; stderr: string } {
  try {
    execFileSync("bash", [script, raiz], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    return { status: 0, stderr: "" };
  } catch (erro) {
    const falha = erro as { status?: number; stderr?: string };
    return { status: falha.status ?? 1, stderr: falha.stderr ?? "" };
  }
}

function workflowFalso(corpo: string): string {
  const pasta = mkdtempSync(path.join(tmpdir(), "actions-sha-"));
  const workflows = path.join(pasta, ".github", "workflows");
  mkdirSync(workflows, { recursive: true });
  writeFileSync(path.join(workflows, "ci.yml"), corpo);
  return pasta;
}

describe("actions fixadas por SHA", () => {
  it("aceita o repositório, SHA de 40 hex e action local", () => {
    expect(rodar(raizDoRepo).status).toBe(0);

    const local = workflowFalso(
      [
        "jobs:",
        "  x:",
        "    steps:",
        `      - uses: actions/checkout@${sha} # v4`,
        "      - uses: ./.github/actions/local",
        "      # uses: actions/checkout@v4",
      ].join("\n"),
    );
    expect(rodar(local).status).toBe(0);
  });

  it("falha com tag móvel, SHA curto ou SHA que não é hex", () => {
    expect(rodar(workflowFalso("      - uses: actions/checkout@v4\n")).status).toBe(1);
    expect(rodar(workflowFalso(`      - uses: actions/checkout@${"ab".repeat(10)}\n`)).stderr).toContain("sem SHA");
    expect(rodar(workflowFalso(`      - uses: actions/checkout@${"g".repeat(40)}\n`)).status).toBe(1);
  });

  it("os checkouts não persistem credencial (A-2)", () => {
    for (const arquivo of ["ci.yml", "deploy.yml"]) {
      const texto = readFileSync(path.join(raizDoRepo, ".github/workflows", arquivo), "utf8");
      const trechos = texto.split("actions/checkout@");
      expect(trechos.length).toBeGreaterThan(1);
      for (const trecho of trechos.slice(1)) {
        expect(trecho.slice(0, 500)).toContain("persist-credentials: false");
      }
      expect(texto).toContain("contents: read");
      expect(texto).not.toContain("pull-requests:");
      expect(texto).not.toContain("contents: write");
    }
  });

  it("o deploy instala sem segredo e só o passo de migrate recebe MIGRATION_DATABASE_URL", () => {
    const deploy = readFileSync(path.join(raizDoRepo, ".github/workflows/deploy.yml"), "utf8");
    const instalar = deploy.indexOf("npm ci --ignore-scripts");
    const migrar = deploy.indexOf('DATABASE_URL="$MIGRATION_DATABASE_URL" npm run db:migrate');
    expect(instalar).toBeGreaterThan(-1);
    expect(migrar).toBeGreaterThan(instalar);
    const usosDoSegredo = deploy.split("secrets.MIGRATION_DATABASE_URL").length - 1;
    expect(usosDoSegredo).toBe(1);
    expect(deploy.indexOf("secrets.MIGRATION_DATABASE_URL")).toBeGreaterThan(instalar);
    const linhasNpmCi = deploy.split("\n").filter((linha) => linha.includes("npm ci"));
    expect(linhasNpmCi.length).toBeGreaterThan(0);
    expect(linhasNpmCi.every((linha) => linha.includes("--ignore-scripts"))).toBe(true);
  });
});
