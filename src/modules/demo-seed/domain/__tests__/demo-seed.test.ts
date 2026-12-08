import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { deveRegistrarAuditoria } from "../auditoria";
import { COMENTARIO_DE_PRODUCAO, comentarioConfere, conferirUrl, REF_DA_PRODUCAO } from "../guarda";
import { idDemo, namespaceConferido, uuidV5 } from "../ids";
import { ESTADOS_DE_VOO, montarPlano } from "../plano";
import { desvioDaPremissa } from "../premissa";

const AGORA = new Date("2026-12-08T15:00:00Z");

describe("ids do seed", () => {
  it("o namespace é o UUIDv5 da URN sobre o namespace URL", () => {
    expect(namespaceConferido()).toBe(true);
    expect(uuidV5("conv:abc", "a9139660-d0fe-52a1-b82d-88889e37a602")).toBe("0a26dfa7-7732-54e1-b7b8-93374fd9eef3");
    expect(idDemo("conv:abc")).toBe("0a26dfa7-7732-54e1-b7b8-93374fd9eef3");
  });
});

describe("guarda", () => {
  const host = `db.${REF_DA_PRODUCAO}.exemplo.test`;
  const usuario = `app_eventos_seed.${REF_DA_PRODUCAO}`;

  it("recusa ref errada, host sem a ref e role sem a ref", () => {
    expect(conferirUrl({ alvo: "producao", refDigitada: "outra", host, usuario })).toBe("ref-errada");
    expect(conferirUrl({ alvo: "producao", refDigitada: REF_DA_PRODUCAO, host: "db.exemplo.test", usuario })).toBe("host-sem-ref");
    expect(conferirUrl({ alvo: "producao", refDigitada: REF_DA_PRODUCAO, host, usuario: "postgres" })).toBe("role-errado");
    expect(conferirUrl({ alvo: "producao", refDigitada: REF_DA_PRODUCAO, host, usuario })).toBeNull();
  });

  it("sem o alvo de produção, só aceita loopback", () => {
    expect(conferirUrl({ alvo: "local", host: "127.0.0.1", usuario: "postgres" })).toBeNull();
    expect(conferirUrl({ alvo: "local", host, usuario })).toBe("fora-do-local");
  });

  it("o comentário do papel tem de ser o marcador de produção", () => {
    expect(comentarioConfere(COMENTARIO_DE_PRODUCAO)).toBe(true);
    expect(comentarioConfere("eventos.ambiente=local")).toBe(false);
    expect(comentarioConfere(null)).toBe(false);
  });
});

describe("premissa e auditoria", () => {
  it("desvio em sensível, mensagem enviada ou ação recente", () => {
    const limpa = { sensivel: 0, mensagensEnviadasForaDoSeed: 0, registroAcaoUsuarioRecente: 0 };
    expect(desvioDaPremissa(limpa)).toBeNull();
    expect(desvioDaPremissa({ ...limpa, sensivel: 1 })).toMatch(/sensivel/);
    expect(desvioDaPremissa({ ...limpa, mensagensEnviadasForaDoSeed: 2 })).toMatch(/ENVIADAS/);
    expect(desvioDaPremissa({ ...limpa, registroAcaoUsuarioRecente: 1 })).toMatch(/USUARIO/);
  });

  it("não grava auditoria quando nada mudou", () => {
    expect(deveRegistrarAuditoria(0)).toBe(false);
    expect(deveRegistrarAuditoria(3)).toBe(true);
  });
});

describe("limpeza", () => {
  it("o delete fica restrito aos ids do manifesto", () => {
    const fonte = readFileSync(path.resolve(import.meta.dirname, "../../../../../scripts/demo/aplicar-limpeza.ts"), "utf8");
    expect(fonte).toContain("where x.id in (select pk from _m where tabela = %L)");
    expect(fonte).toContain("where (v.evento_id, v.pessoa_id) in (select pk, pk2 from _m where tabela = 'voo_previsto')");
  });
});

describe("plano", () => {
  it("cobre os 11 estados de voo e não usa o prefixo DEMO_ em coluna", () => {
    const pessoas = Array.from({ length: 8 }, (_, i) => `00000000-0000-7000-8000-00000000000${i + 1}`);
    const alvos = Array.from({ length: 12 }, (_, i) => ({
      eventoId: `10000000-0000-7000-8000-${String(i + 1).padStart(12, "0")}`,
      escalaId: `20000000-0000-7000-8000-${String(i + 1).padStart(12, "0")}`,
      inicio: new Date(AGORA.getTime() - (30 + i) * 24 * 60 * 60 * 1000),
      fim: new Date(AGORA.getTime() - (29 + i) * 24 * 60 * 60 * 1000),
      rk: i + 1,
      fase: "PASSADO" as const,
    }));
    const plano = montarPlano({ alvos, pessoas, hoteis: ["30000000-0000-7000-8000-000000000001"], modeloId: "40000000-0000-7000-8000-000000000001", agora: AGORA });
    const chaves = new Set(plano.pedidos.map((p) => `${p.estado.situacao}/${p.estado.andamento ?? "-"}/${p.estado.revisar ?? "-"}/${p.estado.aprovado ? "aprovado" : "sem"}`));
    expect(chaves.size).toBe(ESTADOS_DE_VOO.length);
    expect(ESTADOS_DE_VOO).toHaveLength(11);
    const texto = JSON.stringify(plano);
    expect(texto).not.toMatch(/DEMO_/);
    expect(plano.pedidos.every((p) => /^SDC-9[0-9]{5}$/.test(p.referencia))).toBe(true);
  });
});
