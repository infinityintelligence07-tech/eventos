import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  COMO_CORRIGIR,
  FOLGA_WHEN_MS,
  PREV_ID_RAIZ,
  executar,
  main,
  verificarJournal,
  type EntradaJournal,
  type Journal,
  type SnapshotElo,
} from "../../../../scripts/ci/verificar-journal";

const entrada = (idx: number, tag: string, when: number): EntradaJournal => ({
  idx,
  version: "7",
  when,
  tag,
  breakpoints: true,
});

const journal = (...entries: EntradaJournal[]): Journal => ({ version: "7", dialect: "postgresql", entries });

const snap = (arquivo: string, id: string, prevId: string): SnapshotElo => ({ arquivo, id, prevId });

const ID = {
  a: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
  b: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb",
  c: "cccccccc-cccc-cccc-cccc-cccccccccccc",
  d: "dddddddd-dddd-dddd-dddd-dddddddddddd",
} as const;

const base = journal(entrada(0, "0000_inicial", 1000), entrada(1, "0001_seguinte", 2000));
const snapshotsBase = [
  snap("0000_snapshot.json", ID.a, PREV_ID_RAIZ),
  snap("0001_snapshot.json", ID.b, ID.a),
];
const headOk = journal(...base.entries, entrada(2, "0002_nova", 3000));
const snapshotsOk = [...snapshotsBase, snap("0002_snapshot.json", ID.c, ID.b)];

describe("verificar journal das migrations", () => {
  it("passa quando a entrada nova tem when maior, idx contínuo e a cadeia de snapshots é linear", () => {
    const relatorio = verificarJournal({
      base,
      head: headOk,
      snapshotsHead: snapshotsOk,
      snapshotsBase,
    });
    expect(relatorio).toEqual({ ok: true, erros: [] });
  });

  it("falha (a) quando a entrada nova tem when menor ou igual ao maior when da base", () => {
    const igual = verificarJournal({
      base,
      head: journal(...base.entries, entrada(2, "0002_igual", 2000)),
      snapshotsHead: snapshotsOk,
    });
    expect(igual.ok).toBe(false);
    expect(igual.erros.some((e) => e.includes("0002_igual") && e.includes("menor ou igual") && e.includes("2000"))).toBe(
      true,
    );
    expect(igual.erros.some((e) => e.includes("pg-core/dialect.js:62"))).toBe(true);
    expect(igual.erros.at(-1)).toBe(COMO_CORRIGIR);

    const menor = verificarJournal({
      base,
      head: journal(...base.entries, entrada(2, "0002_antiga", 1999)),
      snapshotsHead: snapshotsOk,
    });
    expect(menor.ok).toBe(false);
    expect(menor.erros.some((e) => e.includes("0002_antiga") && e.includes("1999"))).toBe(true);
  });

  it("falha (b) quando os idx não são sequenciais e contínuos", () => {
    const buraco = verificarJournal({
      base,
      head: journal(...base.entries, entrada(3, "0002_pula", 3000)),
      snapshotsHead: snapshotsOk,
    });
    expect(buraco.ok).toBe(false);
    expect(buraco.erros.some((e) => e.includes("sequenciais e contínuos") && e.includes("posição 2") && e.includes("idx 3"))).toBe(
      true,
    );
    expect(buraco.erros.at(-1)).toBe(COMO_CORRIGIR);
  });

  it("falha (c) quando a cadeia prevId → id está quebrada ou tem bifurcação", () => {
    const quebrada = verificarJournal({
      base,
      head: headOk,
      snapshotsHead: [...snapshotsBase, snap("0002_snapshot.json", ID.c, ID.d)],
    });
    expect(quebrada.ok).toBe(false);
    expect(quebrada.erros.some((e) => e.includes("quebrada") && e.includes("0002_snapshot.json") && e.includes(ID.d))).toBe(
      true,
    );

    const bifurcacao = verificarJournal({
      base,
      head: headOk,
      snapshotsHead: [
        ...snapshotsBase,
        snap("0002_snapshot.json", ID.c, ID.b),
        snap("0003_snapshot.json", ID.d, ID.b),
      ],
    });
    expect(bifurcacao.ok).toBe(false);
    expect(bifurcacao.erros.some((e) => e.includes("bifurcação") && e.includes(ID.b))).toBe(true);
    expect(bifurcacao.erros.at(-1)).toBe(COMO_CORRIGIR);
  });

  it("falha (d) quando uma entrada da base foi alterada ou removida", () => {
    const removida = verificarJournal({
      base,
      head: journal(entrada(0, "0000_inicial", 1000), entrada(1, "0002_outra", 3000)),
      snapshotsHead: snapshotsBase,
    });
    expect(removida.ok).toBe(false);
    expect(removida.erros.some((e) => e.includes("removida") && e.includes("0001_seguinte"))).toBe(true);

    const alterada = verificarJournal({
      base,
      head: journal(entrada(0, "0000_inicial", 1000), entrada(1, "0001_seguinte", 2500), entrada(2, "0002_nova", 3000)),
      snapshotsHead: snapshotsOk,
    });
    expect(alterada.ok).toBe(false);
    expect(alterada.erros.some((e) => e.includes("alterada") && e.includes("0001_seguinte") && e.includes("2000") && e.includes("2500"))).toBe(
      true,
    );
    expect(alterada.erros.at(-1)).toBe(COMO_CORRIGIR);
  });

  it("o CLI recusa um journal fabricado e aceita o do repositório contra origin/main", () => {
    const pasta = mkdtempSync(path.join(tmpdir(), "journal-guard-"));
    const escrever = (nome: string, dados: unknown) => {
      const caminho = path.join(pasta, nome);
      writeFileSync(caminho, `${JSON.stringify(dados, null, 2)}\n`);
      return caminho;
    };
    const journalBase = escrever("base.json", base);
    const journalHead = escrever(
      "head.json",
      journal(...base.entries, entrada(2, "0002_atrasada", 1500)),
    );
    const snapshotsHead = path.join(pasta, "snaps");
    // diretório inexistente: a cadeia (c) não entra; o caso fabricado cobre o (a)
    const relatorio = executar({
      base: "origin/main",
      caminhoJournal: journalHead,
      journalBase,
      journalHead,
      snapshotsHead,
    });
    expect(relatorio.ok).toBe(false);
    expect(relatorio.erros.some((e) => e.includes("0002_atrasada"))).toBe(true);
    expect(relatorio.erros.at(-1)).toBe(COMO_CORRIGIR);

    const real = executar({
      base: "origin/main",
      caminhoJournal: "src/core/db/migrations/meta/_journal.json",
    });
    expect(real).toEqual({ ok: true, erros: [] });
  });

  it("o CLI lê os snapshots da base no git e recusa um HEAD que não os contém", () => {
    const pasta = mkdtempSync(path.join(tmpdir(), "journal-guard-base-snaps-"));
    const relatorio = executar({
      base: "origin/main",
      caminhoJournal: "src/core/db/migrations/meta/_journal.json",
      snapshotsHead: path.join(pasta, "snaps-inexistente"),
    });
    expect(relatorio.ok).toBe(false);
    expect(relatorio.erros.some((e) => e.includes("Snapshot da base removido") && e.includes("0000_snapshot.json"))).toBe(
      true,
    );
    expect(relatorio.erros.at(-1)).toBe(COMO_CORRIGIR);
  });

  it("falha fechado quando o journal da base é {} ou não tem entries (A-1)", () => {
    const vazio = verificarJournal({
      base: {} as Journal,
      head: headOk,
      snapshotsHead: snapshotsOk,
    });
    expect(vazio.ok).toBe(false);
    expect(vazio.erros.some((e) => e.includes("entries") && e.includes("falha fechada"))).toBe(true);
    expect(vazio.erros.at(-1)).toBe(COMO_CORRIGIR);

    const indefinida = verificarJournal({
      base: { entries: undefined } as unknown as Journal,
      head: headOk,
      snapshotsHead: snapshotsOk,
    });
    expect(indefinida.ok).toBe(false);

    const semEntradas = verificarJournal({
      base: journal(),
      head: headOk,
      snapshotsHead: snapshotsOk,
    });
    expect(semEntradas.ok).toBe(false);
    expect(semEntradas.erros.some((e) => e.includes("vazia"))).toBe(true);
  });

  it("recusa --base que começa com hífen sem repassar a opção ao git (A-3)", async () => {
    const alvo = path.join(tmpdir(), `journal-guard-opcao-${process.pid}-${Date.now()}`);
    await expect(main(["--base", `--output=${alvo}`])).resolves.toBe(1);
    expect(existsSync(alvo)).toBe(false);
    expect(() =>
      executar({
        base: `--output=${alvo}`,
        caminhoJournal: "src/core/db/migrations/meta/_journal.json",
      }),
    ).toThrow(/começa com "-"[\s\S]*não ser interpretado como opção/);
  });

  it("falha quando a entrada nova tem when acima do teto de 24h (A-4)", () => {
    const dentro = verificarJournal({
      base,
      head: journal(...base.entries, entrada(2, "0002_dentro", Date.now() + FOLGA_WHEN_MS - 60_000)),
      snapshotsHead: snapshotsOk,
      snapshotsBase,
    });
    expect(dentro).toEqual({ ok: true, erros: [] });

    const longe = verificarJournal({
      base,
      head: journal(...base.entries, entrada(2, "0002_futura", 8.64e15)),
      snapshotsHead: snapshotsOk,
      snapshotsBase,
    });
    expect(longe.ok).toBe(false);
    expect(longe.erros.some((e) => e.includes("0002_futura") && e.includes("acima do teto"))).toBe(true);
    expect(longe.erros.at(-1)).toBe(COMO_CORRIGIR);
  });
});
