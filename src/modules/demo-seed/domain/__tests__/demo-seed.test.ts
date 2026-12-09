import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { APROVACAO_DO_USUARIO, dadosDaExecucao, deveRegistrarAuditoria } from "../auditoria";
import { COMENTARIO_DE_PRODUCAO, comentarioConfere, conferirUrl, marcadorLocalConfere, sessaoDeProducaoConfere } from "../guarda";
import { idDemo, namespaceConferido, uuidV5 } from "../ids";
import { ESTADOS_DE_VOO, montarPlano } from "../plano";
import { aceiteDaExecucao, desvioDaPremissa, interpretarAceite } from "../premissa";

const AGORA = new Date("2026-12-08T15:00:00Z");

describe("ids do seed", () => {
  it("o namespace é o UUIDv5 da URN sobre o namespace URL", () => {
    expect(namespaceConferido()).toBe(true);
    expect(uuidV5("conv:abc", "a9139660-d0fe-52a1-b82d-88889e37a602")).toBe("0a26dfa7-7732-54e1-b7b8-93374fd9eef3");
    expect(idDemo("conv:abc")).toBe("0a26dfa7-7732-54e1-b7b8-93374fd9eef3");
  });
});

describe("guarda", () => {
  const REF = "abcdefghijklmnopqrst";

  it("aceita a direta e o pooler, e recusa pooler sem a ref no usuário", () => {
    expect(conferirUrl({ alvo: "producao", refDigitada: "outra", refEsperada: REF, host: `db.${REF}.supabase.co`, usuario: "app_eventos_seed" }).motivo).toBe("ref-errada");
    expect(conferirUrl({ alvo: "producao", refDigitada: REF, refEsperada: REF, host: `db.${REF}.supabase.co`, usuario: "app_eventos_seed" })).toEqual({ motivo: null, papel: "app_eventos_seed" });
    expect(conferirUrl({ alvo: "producao", refDigitada: REF, refEsperada: REF, host: "aws-0-sa-east-1.pooler.supabase.com", usuario: `app_eventos_seed.${REF}` })).toEqual({ motivo: null, papel: "app_eventos_seed" });
    expect(conferirUrl({ alvo: "producao", refDigitada: REF, refEsperada: REF, host: "aws-0-sa-east-1.pooler.supabase.com", usuario: "app_eventos_seed" }).motivo).toBe("role-errado");
    expect(conferirUrl({ alvo: "producao", refDigitada: REF, refEsperada: REF, host: `${REF}.attacker.com`, usuario: `postgres.${REF}` }).motivo).toBe("host-sem-ref");
    expect(conferirUrl({ alvo: "producao", refDigitada: REF, refEsperada: REF, host: "127.0.0.1", usuario: `app_eventos_seed.${REF}` }).motivo).toBe("host-sem-ref");
    expect(conferirUrl({ alvo: "producao", refDigitada: REF, refEsperada: REF, host: `db.${REF}.supabase.co`, usuario: "postgres" }).motivo).toBe("role-errado");
    expect(conferirUrl({ alvo: "producao", refDigitada: REF, refEsperada: REF, host: "aws-0-sa-east-1.pooler.supabase.com", usuario: `postgres.${REF}` }).motivo).toBe("role-errado");
  });

  it("a sessão de produção tem de ser app_eventos_seed sem privilégio", () => {
    expect(sessaoDeProducaoConfere({ sessionUser: "app_eventos_seed", papelEsperado: "app_eventos_seed", rolsuper: false, rolbypassrls: false, rolcreaterole: false })).toBeNull();
    expect(sessaoDeProducaoConfere({ sessionUser: "postgres", papelEsperado: "postgres", rolsuper: true, rolbypassrls: true, rolcreaterole: true })).toBe("role-errado");
    expect(sessaoDeProducaoConfere({ sessionUser: "app_eventos_seed", papelEsperado: "app_eventos_seed", rolsuper: false, rolbypassrls: true, rolcreaterole: false })).toBe("papel-privilegiado");
  });

  it("sem o alvo de produção, só aceita loopback; o marcador do banco recusa produção", () => {
    expect(conferirUrl({ alvo: "local", host: "127.0.0.1", usuario: "postgres" })).toEqual({ motivo: null, papel: "postgres" });
    expect(conferirUrl({ alvo: "local", host: `db.${REF}.supabase.co`, usuario: "postgres" }).motivo).toBe("fora-do-local");
    expect(marcadorLocalConfere("local")).toBeNull();
    expect(marcadorLocalConfere("teste")).toBeNull();
    expect(marcadorLocalConfere("producao")).toBe("ambiente-producao");
    expect(marcadorLocalConfere(null)).toBe("marcador-ausente");
  });

  it("o comentário do papel tem de ser o marcador de produção", () => {
    expect(comentarioConfere(COMENTARIO_DE_PRODUCAO)).toBe(true);
    expect(comentarioConfere("eventos.ambiente=local")).toBe(false);
    expect(comentarioConfere(null)).toBe(false);
  });
});

describe("premissa e auditoria", () => {
  it("desvio em sensível, mensagem enviada ou ação recente", () => {
    const limpa = { sensivel: 0, mensagensEnviadasForaDoSeed: 0, registroAcaoUsuarioRecente: 0, pessoasComIam: 0, pessoasTotal: 0 };
    expect(desvioDaPremissa(limpa)).toBeNull();
    expect(desvioDaPremissa({ ...limpa, pessoasComIam: 1 })).toMatch(/iam_control_user_id/);
    expect(desvioDaPremissa({ ...limpa, sensivel: 1 })).toMatch(/sensivel/);
    expect(desvioDaPremissa({ ...limpa, mensagensEnviadasForaDoSeed: 2 })).toMatch(/ENVIADAS/);
    expect(desvioDaPremissa({ ...limpa, registroAcaoUsuarioRecente: 1 })).toMatch(/USUARIO/);
    const com136 = { ...limpa, pessoasComIam: 136 };
    expect(desvioDaPremissa(com136)).toMatch(/iam_control_user_id/);
    expect(desvioDaPremissa(com136, { n: 136, aprovacao: "texto da execução" })).toBeNull();
    expect(desvioDaPremissa({ ...limpa, pessoasComIam: 137 }, { n: 136, aprovacao: "texto da execução" })).toMatch(/contado=137/);
    expect(desvioDaPremissa({ ...limpa, pessoasComIam: 137 }, { n: 136, aprovacao: "texto da execução" })).toMatch(/aceitar_pessoas_iam=136/);
    expect(desvioDaPremissa({ ...limpa, pessoasComIam: 100 }, { n: 136, aprovacao: "texto da execução" })).toMatch(/contado=100/);
    expect(desvioDaPremissa(limpa, { n: 7, aprovacao: "texto da execução" })).toMatch(/contado=0/);
    expect(desvioDaPremissa(limpa, { n: 0, aprovacao: "texto da execução" })).toBeNull();
    expect(aceiteDaExecucao("local", 136, "texto")).toBeNull();
    expect(aceiteDaExecucao("producao", 136, "texto")).toEqual({ n: 136, aprovacao: "texto" });
    expect(() => aceiteDaExecucao("producao", 136, undefined)).toThrow(/aprovacao/);
  });

  it("a flag exige N inteiro e --aprovacao; o texto não fica fixo no código", () => {
    expect(interpretarAceite({})).toBeNull();
    expect(interpretarAceite({ aceitar: "136", aprovacao: "decisão literal da execução" })).toEqual({ n: 136, aprovacao: "decisão literal da execução" });
    expect(interpretarAceite({ aceitar: "0", aprovacao: "ok" })).toEqual({ n: 0, aprovacao: "ok" });
    expect(() => interpretarAceite({ aceitar: "136" })).toThrow(/aprovacao/);
    expect(() => interpretarAceite({ aceitar: "136", aprovacao: "   " })).toThrow(/aprovacao/);
    expect(() => interpretarAceite({ aceitar: "-1", aprovacao: "x" })).toThrow(/aceitar-pessoas-iam/);
    expect(() => interpretarAceite({ aceitar: "abc", aprovacao: "x" })).toThrow(/aceitar-pessoas-iam/);
    expect(() => interpretarAceite({ aceitar: "1.5", aprovacao: "x" })).toThrow(/aceitar-pessoas-iam/);
  });

  it("opção B: mensagem enviada e ação recente só passam com a contagem exata", () => {
    const base = { sensivel: 0, mensagensEnviadasForaDoSeed: 19, registroAcaoUsuarioRecente: 255, pessoasComIam: 136, pessoasTotal: 158 };
    const aprovacao = "texto da execução";
    expect(desvioDaPremissa(base, { n: 136, aprovacao })).toMatch(/ENVIADAS fora do manifesto: 19/);
    expect(desvioDaPremissa(base, { n: 136, aprovacao, mensagensEnviadas: 19 })).toMatch(/USUARIO recente: 255/);
    expect(desvioDaPremissa(base, { n: 136, aprovacao, registroUsuario: 255 })).toMatch(/ENVIADAS fora do manifesto: 19/);
    expect(desvioDaPremissa(base, { n: 136, aprovacao, mensagensEnviadas: 19, registroUsuario: 255 })).toBeNull();
    expect(desvioDaPremissa(base, { n: 136, aprovacao, mensagensEnviadas: 18, registroUsuario: 255 })).toBe(
      "mensagens_enviadas_fora_do_seed contado=19 aceitar_mensagens_enviadas=18",
    );
    expect(desvioDaPremissa(base, { n: 136, aprovacao, mensagensEnviadas: 20, registroUsuario: 255 })).toMatch(/contado=19 aceitar_mensagens_enviadas=20/);
    expect(desvioDaPremissa(base, { n: 136, aprovacao, mensagensEnviadas: 19, registroUsuario: 254 })).toBe(
      "registro_usuario_recente contado=255 aceitar_registro_usuario=254",
    );
    expect(desvioDaPremissa(base, { n: 136, aprovacao, mensagensEnviadas: 19, registroUsuario: 256 })).toMatch(/contado=255 aceitar_registro_usuario=256/);
    // Zero aceito e zero contado passam; zero aceito com linha contada aborta.
    expect(desvioDaPremissa({ ...base, mensagensEnviadasForaDoSeed: 0, registroAcaoUsuarioRecente: 0 }, { n: 136, aprovacao, mensagensEnviadas: 0, registroUsuario: 0 })).toBeNull();
    expect(desvioDaPremissa(base, { n: 136, aprovacao, mensagensEnviadas: 0, registroUsuario: 255 })).toMatch(/aceitar_mensagens_enviadas=0/);
    // sensivel não tem flag.
    expect(desvioDaPremissa({ ...base, sensivel: 1 }, { n: 136, aprovacao, mensagensEnviadas: 19, registroUsuario: 255 })).toMatch(/sensivel/);
  });

  it("opção B: as flags exigem inteiro, --aceitar-pessoas-iam e --aprovacao, e não valem no alvo local", () => {
    expect(interpretarAceite({ aceitar: "136", aprovacao: "ok", mensagensEnviadas: "19", registroUsuario: "255" })).toEqual({
      n: 136,
      aprovacao: "ok",
      mensagensEnviadas: 19,
      registroUsuario: 255,
    });
    expect(interpretarAceite({ aceitar: "136", aprovacao: "ok", mensagensEnviadas: "19" })).toEqual({ n: 136, aprovacao: "ok", mensagensEnviadas: 19 });
    expect(Object.keys(interpretarAceite({ aceitar: "136", aprovacao: "ok" })!)).toEqual(["n", "aprovacao"]);
    expect(() => interpretarAceite({ mensagensEnviadas: "19", aprovacao: "ok" })).toThrow(/exigem --aceitar-pessoas-iam/);
    expect(() => interpretarAceite({ registroUsuario: "255", aprovacao: "ok" })).toThrow(/exigem --aceitar-pessoas-iam/);
    expect(() => interpretarAceite({ aceitar: "136", mensagensEnviadas: "19" })).toThrow(/aprovacao/);
    expect(() => interpretarAceite({ aceitar: "136", aprovacao: "ok", mensagensEnviadas: "-1" })).toThrow(/aceitar-mensagens-enviadas/);
    expect(() => interpretarAceite({ aceitar: "136", aprovacao: "ok", mensagensEnviadas: "" })).toThrow(/aceitar-mensagens-enviadas/);
    expect(() => interpretarAceite({ aceitar: "136", aprovacao: "ok", registroUsuario: "2.5" })).toThrow(/aceitar-registro-usuario/);
    expect(() => interpretarAceite({ aceitar: "136", aprovacao: "ok", registroUsuario: "abc" })).toThrow(/aceitar-registro-usuario/);
    expect(aceiteDaExecucao("local", 136, "texto", { mensagensEnviadas: 19, registroUsuario: 255 })).toBeNull();
    expect(aceiteDaExecucao("producao", 136, "texto", { mensagensEnviadas: 19, registroUsuario: 255 })).toEqual({
      n: 136,
      aprovacao: "texto",
      mensagensEnviadas: 19,
      registroUsuario: 255,
    });
    expect(() => aceiteDaExecucao("producao", undefined, "texto", { registroUsuario: 255 })).toThrow(/exigem --aceitar-pessoas-iam/);
    expect(() => aceiteDaExecucao("producao", 136, "texto", { registroUsuario: 1.5 })).toThrow(/aceitar-registro-usuario/);
  });

  it("opção B: a auditoria grava o N aceito e a contagem lida na transação", () => {
    const contexto = { sessionUser: "app_eventos_seed", applicationName: "demo-seed", host: "h", refSha256: null };
    const comum = { execucao: "e", contagens: {}, manifestoSha256: "", precheck: {}, contexto, pessoasComIam: 136, mensagensEnviadasForaDoSeed: 19, registroUsuarioRecente: 255 };
    const semB = dadosDaExecucao({ ...comum, aceite: { n: 136, aprovacao: "ok" } });
    expect(semB).not.toHaveProperty("aceitar_mensagens_enviadas");
    expect(semB).not.toHaveProperty("aceitar_registro_usuario");
    const comB = dadosDaExecucao({ ...comum, aceite: { n: 136, aprovacao: "são testes", mensagensEnviadas: 19, registroUsuario: 255 } });
    expect(comB).toMatchObject({
      aceitar_pessoas_iam: 136,
      aceitar_mensagens_enviadas: 19,
      mensagens_enviadas_fora_do_seed: 19,
      aceitar_registro_usuario: 255,
      registro_usuario_recente: 255,
    });
    expect(String(comB.aprovacao)).toContain("são testes");
  });

  it("não grava auditoria quando nada mudou", () => {
    expect(deveRegistrarAuditoria(0)).toBe(false);
    expect(deveRegistrarAuditoria(3)).toBe(true);
    expect(APROVACAO_DO_USUARIO).toContain("nao existe dado real, o que tem hoje é tudo inventado tambem");
    expect(APROVACAO_DO_USUARIO).toContain("Nem a SDC nem o GH usam essa base de verdade hoje");
    expect(APROVACAO_DO_USUARIO).toContain("Não vieram do sync");
    expect(APROVACAO_DO_USUARIO).toContain("Autorizo o GRANT só de contagem em core e sensivel junto com a 0030, com .down");
  });
});

describe("limpeza", () => {
  it("o delete fica restrito aos ids do manifesto", () => {
    const fonte = readFileSync(path.resolve(import.meta.dirname, "../../../../../scripts/demo/aplicar-limpeza.ts"), "utf8");
    expect(fonte).toContain("where x.id in (select pk from eventos.seed_item where removido_em is null and tabela = %L)");
    expect(fonte).toContain("where (v.evento_id, v.pessoa_id) in (select pk, pk2 from eventos.seed_item where removido_em is null and tabela = 'voo_previsto')");
    expect(fonte).not.toContain("create temp table");
  });
});

describe("plano", () => {
  const pessoas = Array.from({ length: 8 }, (_, i) => `00000000-0000-7000-8000-00000000000${i + 1}`);
  const dia = 24 * 60 * 60 * 1000;
  const alvos = Array.from({ length: 12 }, (_, i) => ({
    eventoId: `10000000-0000-7000-8000-${String(i + 1).padStart(12, "0")}`,
    escalaId: `20000000-0000-7000-8000-${String(i + 1).padStart(12, "0")}`,
    inicio: new Date(i === 11 ? "2026-07-01T15:00:00Z" : AGORA.getTime() + (i < 4 ? 3 : -(30 + i)) * dia),
    fim: new Date(i === 11 ? "2026-07-02T15:00:00Z" : AGORA.getTime() + (i < 4 ? 4 : -(29 + i)) * dia),
    rk: i + 1,
    fase: (i < 4 ? "FUTURO" : "PASSADO") as "FUTURO" | "PASSADO",
    vagas: 6,
  }));
  const eventosLivres = [
    ...alvos.map((alvo) => ({ eventoId: alvo.eventoId, inicio: alvo.inicio, fim: alvo.fim, status: "PLANEJADO", fase: alvo.fase })),
    {
      eventoId: "10000000-0000-7000-8000-000000000099",
      inicio: new Date(AGORA.getTime() + 2 * dia),
      fim: new Date(AGORA.getTime() + 5 * dia),
      status: "CONCLUIDO",
      fase: "FUTURO" as const,
    },
  ];

  it("cobre os 11 estados de voo e não usa o prefixo DEMO_ em coluna", () => {
    const plano = montarPlano({
      alvos,
      eventosLivres,
      paresOcupados: [],
      pessoas,
      hoteis: ["30000000-0000-7000-8000-000000000001"],
      modeloId: "40000000-0000-7000-8000-000000000001",
      agora: AGORA,
    });
    const chaves = new Set(plano.pedidos.map((p) => `${p.estado.situacao}/${p.estado.andamento ?? "-"}/${p.estado.revisar ?? "-"}/${p.estado.aprovado ? "aprovado" : "sem"}`));
    expect(chaves.size).toBe(ESTADOS_DE_VOO.length);
    expect(ESTADOS_DE_VOO).toHaveLength(11);
    const texto = JSON.stringify(plano);
    expect(texto).not.toMatch(/DEMO_/);
    expect(plano.pedidos.every((p) => /^SDC-9[0-9]{5}$/.test(p.referencia))).toBe(true);
    const piso = new Date("2026-09-01T03:00:00.000Z").toISOString();
    expect(plano.pedidos.every((p) => p.solicitadoEm >= piso)).toBe(true);
    expect(plano.convocacoes.filter((c) => c.convidadaEm).every((c) => c.convidadaEm! >= piso)).toBe(true);
    expect(plano.convocacoes.find((c) => c.inicio.toISOString().startsWith("2026-07-01"))?.convidadaEm).toBe(piso);
    const abertos = new Set(ESTADOS_DE_VOO.filter((e) => e.situacao === "PEDIDO").map((e) => `${e.situacao}/${e.andamento ?? "-"}/${e.revisar ?? "-"}`));
    expect(plano.pedidos.filter((p) => p.eventoId.endsWith("99")).every((p) => !abertos.has(`${p.estado.situacao}/${p.estado.andamento ?? "-"}/${p.estado.revisar ?? "-"}`))).toBe(true);
  });

  it("não convoca par que já existe e não põe mais ocupantes que camas", () => {
    const plano = montarPlano({
      alvos,
      eventosLivres,
      paresOcupados: [{ escalaId: alvos[0]!.escalaId, pessoaId: pessoas[0]! }],
      pessoas,
      hoteis: ["30000000-0000-7000-8000-000000000001"],
      modeloId: null,
      agora: AGORA,
    });
    expect(plano.convocacoes.some((c) => c.escalaId === alvos[0]!.escalaId && c.pessoaId === pessoas[0])).toBe(false);
    const muitas = Array.from({ length: 7 }, (_, i) => ({
      eventoId: `11000000-0000-7000-8000-${String(i + 1).padStart(12, "0")}`,
      escalaId: `21000000-0000-7000-8000-${String(i + 1).padStart(12, "0")}`,
      inicio: new Date(AGORA.getTime() + 3 * 24 * 60 * 60 * 1000),
      fim: new Date(AGORA.getTime() + 4 * 24 * 60 * 60 * 1000),
      rk: i + 1,
      fase: "FUTURO" as const,
      vagas: 100,
    }));
    const gente = Array.from({ length: 40 }, (_, i) => `01000000-0000-7000-8000-${String(i + 1).padStart(12, "0")}`);
    const cheio = montarPlano({ alvos: muitas, eventosLivres: [], paresOcupados: [], pessoas: gente, hoteis: [], modeloId: null, agora: AGORA });
    expect(cheio.convocacoes).toHaveLength(240);
    const porQuarto = new Map<string, number>();
    for (const ocupante of plano.ocupantes) porQuarto.set(ocupante.quartoId, (porQuarto.get(ocupante.quartoId) ?? 0) + 1);
    expect(Math.max(...porQuarto.values())).toBeLessThanOrEqual(2);
    expect(plano.ocupantes.length).toBeGreaterThan(0);
  });
});
