// Guarda o journal do drizzle contra o pulo silencioso do migrator (drizzle-orm 0.45.4).
// Evidência: node_modules/drizzle-orm/migrator.js:12-28 copia cada `when` para `folderMillis`;
// node_modules/drizzle-orm/pg-core/dialect.js:56-69 aplica a migration só se
// `created_at` da última linha em drizzle.__drizzle_migrations_eventos for estritamente menor
// que `folderMillis`. Uma entrada nova com `when` menor ou igual ao da última aplicada é
// pulada para sempre, sem erro.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const CAMINHO_JOURNAL_PADRAO = "src/core/db/migrations/meta/_journal.json";
export const PREV_ID_RAIZ = "00000000-0000-0000-0000-000000000000";
export const COMO_CORRIGIR =
  "Para corrigir: faça rebase na main e rode `drizzle-kit generate` de novo (`npm run db:generate`).";

/** Entrada nova não pode passar disto: um `when` no futuro distante faz o migrator pular as seguintes. */
export const FOLGA_WHEN_MS = 24 * 60 * 60 * 1000;

export type EntradaJournal = {
  idx: number;
  version?: string;
  when: number;
  tag: string;
  breakpoints?: boolean;
};

export type Journal = {
  version?: string;
  dialect?: string;
  entries: EntradaJournal[];
};

export type SnapshotElo = {
  arquivo: string;
  id: string;
  prevId: string;
};

export type Relatorio = {
  ok: boolean;
  erros: string[];
};

function chaveDaEntrada(entrada: EntradaJournal): string {
  return JSON.stringify({
    idx: entrada.idx,
    version: entrada.version ?? null,
    when: entrada.when,
    tag: entrada.tag,
    breakpoints: entrada.breakpoints ?? null,
  });
}

function descrever(entrada: EntradaJournal): string {
  return `${entrada.tag} (idx ${entrada.idx}, when ${entrada.when})`;
}

export function verificarJournal(entrada: {
  base: Journal;
  head: Journal;
  snapshotsHead: SnapshotElo[];
  snapshotsBase?: SnapshotElo[];
}): Relatorio {
  const erros: string[] = [];
  const entriesDaBase = entrada.base && Array.isArray(entrada.base.entries) ? entrada.base.entries : null;
  if (!entriesDaBase || entriesDaBase.length === 0) {
    erros.push(
      "O journal da base não tem a lista `entries` ou ela está vazia. A guarda falha fechada: sem a base, os checks (a) e (d) não rodariam.",
    );
    return { ok: false, erros: [...erros, COMO_CORRIGIR] };
  }
  const base = entriesDaBase;

  if (!Array.isArray(entrada.head.entries)) {
    erros.push("O journal do HEAD não tem a lista `entries`.");
    return { ok: false, erros: [...erros, COMO_CORRIGIR] };
  }
  const head = entrada.head.entries;

  const tagsDaBase = new Map<string, EntradaJournal>();
  for (const item of base) {
    if (tagsDaBase.has(item.tag)) {
      erros.push(`A base tem a tag repetida ${item.tag}.`);
    }
    tagsDaBase.set(item.tag, item);
  }

  const tagsDoHead = new Map<string, EntradaJournal>();
  for (const item of head) {
    if (typeof item.tag !== "string" || item.tag.length === 0) {
      erros.push(`Entrada do HEAD sem tag válida (idx ${String(item.idx)}).`);
      continue;
    }
    if (typeof item.when !== "number" || !Number.isFinite(item.when)) {
      erros.push(`A entrada ${item.tag} tem \`when\` inválido (${String(item.when)}).`);
    }
    if (tagsDoHead.has(item.tag)) {
      erros.push(`O HEAD tem a tag repetida ${item.tag}.`);
    }
    tagsDoHead.set(item.tag, item);
  }

  // (d) entrada da base alterada ou removida
  for (const item of base) {
    const atual = tagsDoHead.get(item.tag);
    if (!atual) {
      erros.push(`Entrada da base removida no HEAD: ${descrever(item)}.`);
      continue;
    }
    if (chaveDaEntrada(atual) !== chaveDaEntrada(item)) {
      erros.push(
        `Entrada da base alterada no HEAD: ${item.tag} era idx ${item.idx}, when ${item.when}` +
          ` e passou a idx ${atual.idx}, when ${atual.when}.`,
      );
    }
  }

  // (b) idx sequenciais e contínuos a partir de 0, na ordem do journal
  for (const [i, item] of head.entries()) {
    if (item.idx !== i) {
      erros.push(
        `Os idx do journal não são sequenciais e contínuos: na posição ${i} veio idx ${item.idx} (tag ${item.tag}).`,
      );
    }
  }

  // (a) entrada nova com when <= maior when da base, ou when acima do teto (agora + 24h)
  const maiorWhenDaBase = base.reduce((maior, item) => (item.when > maior ? item.when : maior), -Infinity);
  const tetoWhen = Date.now() + FOLGA_WHEN_MS;
  for (const item of head) {
    if (tagsDaBase.has(item.tag)) continue;
    if (typeof item.when === "number" && Number.isFinite(item.when) && item.when > tetoWhen) {
      erros.push(
        `A entrada nova ${descrever(item)} tem \`when\` acima do teto (agora + 24h). ` +
          "Depois de entrar na main, o drizzle-orm 0.45.4 compara só o created_at da última aplicada e pula as migrations seguintes em silêncio.",
      );
    }
    if (Number.isFinite(maiorWhenDaBase) && item.when <= maiorWhenDaBase) {
      erros.push(
        `A entrada nova ${descrever(item)} tem \`when\` menor ou igual ao maior \`when\` da base (${maiorWhenDaBase}). ` +
          "O drizzle-orm 0.45.4 (pg-core/dialect.js:62) só aplica a migration se o created_at da última aplicada for " +
          "estritamente menor que esse `when`; do contrário ela é pulada para sempre, sem erro.",
      );
    }
  }

  // (c) cadeia prevId → id dos snapshots
  erros.push(...verificarCadeiaDeSnapshots(entrada.snapshotsHead));

  if (entrada.snapshotsBase) {
    const porArquivo = new Map(entrada.snapshotsHead.map((s) => [s.arquivo, s]));
    for (const antigo of entrada.snapshotsBase) {
      const atual = porArquivo.get(antigo.arquivo);
      if (!atual) {
        erros.push(`Snapshot da base removido no HEAD: ${antigo.arquivo} (id ${antigo.id}).`);
        continue;
      }
      if (atual.id !== antigo.id || atual.prevId !== antigo.prevId) {
        erros.push(
          `Snapshot da base alterado no HEAD: ${antigo.arquivo} (id ${antigo.id} → ${atual.id}, prevId ${antigo.prevId} → ${atual.prevId}).`,
        );
      }
    }
  }

  if (erros.length > 0 && !erros.includes(COMO_CORRIGIR)) erros.push(COMO_CORRIGIR);
  return { ok: erros.length === 0, erros };
}

export function verificarCadeiaDeSnapshots(snapshots: SnapshotElo[]): string[] {
  const erros: string[] = [];
  if (snapshots.length === 0) return erros;

  const porId = new Map<string, SnapshotElo>();
  const filhos = new Map<string, SnapshotElo[]>();
  for (const snapshot of snapshots) {
    if (!snapshot.id) {
      erros.push(`Snapshot ${snapshot.arquivo} sem id.`);
      continue;
    }
    if (porId.has(snapshot.id)) {
      erros.push(`Id de snapshot repetido: ${snapshot.id} (${porId.get(snapshot.id)!.arquivo} e ${snapshot.arquivo}).`);
    }
    porId.set(snapshot.id, snapshot);
    const irmaos = filhos.get(snapshot.prevId) ?? [];
    irmaos.push(snapshot);
    filhos.set(snapshot.prevId, irmaos);
  }

  for (const [prevId, irmaos] of filhos) {
    if (irmaos.length > 1) {
      erros.push(
        `Cadeia de snapshots com bifurcação: prevId ${prevId} é apontado por ${irmaos.map((s) => s.arquivo).join(", ")}.`,
      );
    }
  }

  for (const snapshot of snapshots) {
    if (snapshot.prevId !== PREV_ID_RAIZ && !porId.has(snapshot.prevId)) {
      erros.push(
        `Cadeia de snapshots quebrada: ${snapshot.arquivo} aponta prevId ${snapshot.prevId}, que não existe.`,
      );
    }
  }

  const raizes = snapshots.filter((s) => s.prevId === PREV_ID_RAIZ);
  if (raizes.length === 0) {
    erros.push("Cadeia de snapshots quebrada: nenhum snapshot tem o prevId raiz (00000000-0000-0000-0000-000000000000).");
    return erros;
  }
  if (raizes.length > 1) {
    erros.push(`Cadeia de snapshots com bifurcação na raiz: ${raizes.map((s) => s.arquivo).join(", ")}.`);
    return erros;
  }

  const vistos = new Set<string>();
  let atual: SnapshotElo | undefined = raizes[0];
  while (atual) {
    if (vistos.has(atual.id)) {
      erros.push(`Cadeia de snapshots com ciclo em ${atual.arquivo}.`);
      break;
    }
    vistos.add(atual.id);
    atual = (filhos.get(atual.id) ?? [])[0];
  }
  const desconectados = snapshots.filter((s) => !vistos.has(s.id)).map((s) => s.arquivo);
  if (desconectados.length > 0) {
    erros.push(`Cadeia de snapshots quebrada: fora da cadeia linear a partir da raiz: ${desconectados.join(", ")}.`);
  }
  return erros;
}

export function lerJournalDeArquivo(caminho: string): Journal {
  const bruto = JSON.parse(readFileSync(caminho, "utf8")) as Journal;
  if (!bruto || !Array.isArray(bruto.entries)) {
    throw new Error(`Journal inválido em ${caminho}: falta a lista entries.`);
  }
  return bruto;
}

export function lerSnapshotsDoDiretorio(diretorio: string): SnapshotElo[] {
  if (!existsSync(diretorio)) return [];
  return readdirSync(diretorio)
    .filter((nome) => nome.endsWith("_snapshot.json"))
    .sort()
    .map((nome) => {
      const bruto = JSON.parse(readFileSync(path.join(diretorio, nome), "utf8")) as { id?: string; prevId?: string };
      return { arquivo: nome, id: bruto.id ?? "", prevId: bruto.prevId ?? "" };
    });
}

function afirmarArgumentoDeGit(valor: string, nome: string): void {
  if (valor.length === 0 || valor.startsWith("-") || valor.includes("\0")) {
    throw new Error(
      `${nome} inválido: vazio ou começa com "-". Recusado antes de chamar o git, para não ser interpretado como opção.`,
    );
  }
}

function gitShow(ref: string, caminho: string): string {
  afirmarArgumentoDeGit(ref, "Ref da base");
  afirmarArgumentoDeGit(caminho, "Caminho no git");
  try {
    return execFileSync("git", ["show", "--end-of-options", `${ref}:${caminho}`], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (erro) {
    const detalhe = erro instanceof Error ? erro.message : String(erro);
    throw new Error(
      `Não achei ${caminho} em ${ref}. No CI, faça checkout com fetch-depth: 0 (ou \`git fetch origin main\`) para ter a base. ${detalhe}`,
    );
  }
}

function gitListar(ref: string, diretorio: string): string[] {
  afirmarArgumentoDeGit(ref, "Ref da base");
  afirmarArgumentoDeGit(diretorio, "Diretório no git");
  try {
    // Sem -r, `git ls-tree` de um diretório devolve só o próprio diretório, e a
    // comparação dos snapshots da base nunca roda. `--end-of-options` impede que ref ou
    // diretório que comece com "-" vire opção do git.
    const saida = execFileSync("git", ["ls-tree", "-r", "--name-only", "--end-of-options", ref, diretorio], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    return saida
      .split("\n")
      .map((linha) => linha.trim())
      .filter((linha) => linha.endsWith("_snapshot.json"));
  } catch (erro) {
    const detalhe = erro instanceof Error ? erro.message : String(erro);
    throw new Error(`Não listei snapshots em ${ref}:${diretorio}. ${detalhe}`);
  }
}

function lerSnapshotsDoGit(ref: string, diretorio: string): SnapshotElo[] {
  return gitListar(ref, diretorio).map((caminho) => {
    const bruto = JSON.parse(gitShow(ref, caminho)) as { id?: string; prevId?: string };
    return { arquivo: path.basename(caminho), id: bruto.id ?? "", prevId: bruto.prevId ?? "" };
  });
}

function argumento(argv: string[], nome: string): string | undefined {
  const i = argv.indexOf(nome);
  if (i < 0) return undefined;
  return argv[i + 1];
}

export type OpcoesCli = {
  base: string;
  caminhoJournal: string;
  journalBase?: string;
  journalHead?: string;
  snapshotsBase?: string;
  snapshotsHead?: string;
};

export function lerOpcoes(argv: string[], env: NodeJS.ProcessEnv = process.env): OpcoesCli {
  return {
    base: argumento(argv, "--base") ?? env.EVENTOS_JOURNAL_BASE ?? "origin/main",
    caminhoJournal: argumento(argv, "--journal") ?? env.EVENTOS_JOURNAL_CAMINHO ?? CAMINHO_JOURNAL_PADRAO,
    journalBase: argumento(argv, "--journal-base"),
    journalHead: argumento(argv, "--journal-head"),
    snapshotsBase: argumento(argv, "--snapshots-base"),
    snapshotsHead: argumento(argv, "--snapshots-head"),
  };
}

export function executar(opcoes: OpcoesCli): Relatorio {
  const diretorioMeta = path.dirname(opcoes.caminhoJournal);
  const base = opcoes.journalBase
    ? lerJournalDeArquivo(opcoes.journalBase)
    : (JSON.parse(gitShow(opcoes.base, opcoes.caminhoJournal)) as Journal);
  const head = lerJournalDeArquivo(opcoes.journalHead ?? opcoes.caminhoJournal);
  const snapshotsHead = opcoes.snapshotsHead
    ? lerSnapshotsDoDiretorio(opcoes.snapshotsHead)
    : lerSnapshotsDoDiretorio(diretorioMeta);
  const snapshotsBase = opcoes.snapshotsBase
    ? lerSnapshotsDoDiretorio(opcoes.snapshotsBase)
    : opcoes.journalBase
      ? undefined
      : lerSnapshotsDoGit(opcoes.base, diretorioMeta);
  return verificarJournal({ base, head, snapshotsHead, snapshotsBase });
}

export async function main(argv = process.argv.slice(2)): Promise<number> {
  try {
    const relatorio = executar(lerOpcoes(argv));
    if (relatorio.ok) {
      console.log("Journal das migrations ok em relação à base.");
      return 0;
    }
    console.error("Journal das migrations recusado:");
    for (const erro of relatorio.erros) console.error(`- ${erro}`);
    return 1;
  } catch (erro) {
    const mensagem = erro instanceof Error ? erro.message : String(erro);
    console.error(mensagem);
    return 1;
  }
}

const esteArquivo = fileURLToPath(import.meta.url);
const invocado = process.argv[1] ? path.resolve(process.argv[1]) : "";
if (invocado === esteArquivo) {
  process.exit(await main());
}
