import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

const PROPOSTA = readFileSync(path.resolve(import.meta.dirname, "../../docs/gh-proposta-worker-core.sql"), "utf8");

describe("gh-proposta-worker-core.sql aplicada nos testes", () => {
  it("é a proposta do GDT-14, com o limite P9 e a policy J7", () => {
    expect(PROPOSTA).toContain("eventos_sync_limite_dono");
    expect(PROPOSTA).toContain("eventos.sync_usuario_id");
    expect(PROPOSTA).toContain("EMAIL_EM_USO_APAGADO");
  });
});
