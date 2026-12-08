import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { Db } from "@/core/db/database";
import { criarRepositorioColaboradores, type PlanoDoColaborador } from "@/modules/pessoas";
import { type BancoDeTeste, criarBancoDeTeste, TEST_DATABASE_URL } from "@/test/banco";

// A função real (0031) e o repositório, com o papel app_eventos_worker. Depende do SQL do Dados no banco de teste.
// Dados fictícios. Sem skip: com TEST_DATABASE_URL o teste roda; sem ela o describe inteiro fica de fora, como os outros.

const plano = (mudanca: Partial<PlanoDoColaborador> & Pick<PlanoDoColaborador, "iamControlUserId" | "email">): PlanoDoColaborador => ({
  nome: "Pessoa Ficticia",
  telefone: "11900001111",
  ativo: true,
  escalavel: true,
  funcoesDoEventos: ["STAFF"],
  ...mudanca,
});

function codigo(erro: unknown): string | undefined {
  const vistos = new Set<unknown>();
  let atual: unknown = erro;
  while (atual && typeof atual === "object" && !vistos.has(atual)) {
    vistos.add(atual);
    const valor = (atual as { code?: unknown }).code;
    if (typeof valor === "string" && /^[0-9A-Z]{5}$/.test(valor)) return valor;
    atual = atual instanceof Error ? atual.cause : (atual as { cause?: unknown }).cause;
  }
  return undefined;
}

describe.skipIf(!TEST_DATABASE_URL)("eventos.sincronizar_colaborador no Postgres, como app_eventos_worker", () => {
  let banco: BancoDeTeste;
  let worker: ReturnType<BancoDeTeste["dbComoPapel"]>;
  let repositorio: ReturnType<typeof criarRepositorioColaboradores>;

  const usuario = async (email: string) =>
    ((await banco.sql(`select id, ativo, telefone from core.usuario where email = $1`, [email])) as { id: string; ativo: boolean; telefone: string | null }[])[0];

  const pessoa = async (email: string) =>
    ((await banco.sql(`select id, nome_completo, email, telefone, ativo, usuario_id from core.pessoa where email = $1`, [email])) as {
      id: string;
      nome_completo: string;
      email: string;
      telefone: string | null;
      ativo: boolean;
      usuario_id: string | null;
    }[])[0];

  const trilha = async (acao: string) =>
    (await banco.sql(`select acao, origem, dados from eventos.registro_acao where acao = $1`, [acao])) as { acao: string; origem: string; dados: { campos?: string[] } }[];

  beforeAll(async () => {
    banco = await criarBancoDeTeste();
    worker = banco.dbComoPapel("app_eventos_worker");
    repositorio = criarRepositorioColaboradores(worker.db as Db);
  }, 60_000);

  afterAll(async () => {
    await worker?.encerrar();
    await banco?.encerrar();
  });

  it("o repositório contra a função real devolve os sete resultados", async () => {
    const criado = await repositorio.salvarColaborador(plano({ iamControlUserId: 501, email: "criado.sync@exemplo.test", nome: "Criado Sync" }));
    expect(criado.resultado).toBe("CRIADO");
    expect(criado.usuarioId).toBeTruthy();
    expect(criado.pessoaId).toBeTruthy();

    const atualizado = await repositorio.salvarColaborador(
      plano({ iamControlUserId: 501, email: "criado.sync@exemplo.test", nome: "Criado Sync", telefone: "11900002222" }),
    );
    expect(atualizado.resultado).toBe("ATUALIZADO");
    expect(atualizado.campos).toContain("usuario.telefone");

    const igual = await repositorio.salvarColaborador(
      plano({ iamControlUserId: 501, email: "criado.sync@exemplo.test", nome: "Criado Sync", telefone: "11900002222" }),
    );
    expect(igual.resultado).toBe("SEM_MUDANCA");
    expect(igual.campos).toEqual([]);

    const desativado = await repositorio.salvarColaborador(
      plano({ iamControlUserId: 501, email: "criado.sync@exemplo.test", nome: "Criado Sync", telefone: "11900002222", ativo: false, escalavel: false, funcoesDoEventos: [] }),
    );
    expect(desativado.resultado).toBe("DESATIVADO");
    expect(await usuario("criado.sync@exemplo.test")).toMatchObject({ ativo: false });

    const ignorado = await repositorio.salvarColaborador(
      plano({ iamControlUserId: 502, email: "inativo.novo@exemplo.test", ativo: false, escalavel: false, funcoesDoEventos: [] }),
    );
    expect(ignorado).toMatchObject({ resultado: "IGNORADO_INATIVO", usuarioId: null, pessoaId: null, campos: [] });
    expect(await usuario("inativo.novo@exemplo.test")).toBeUndefined();

    await banco.sql(
      `insert into core.usuario (email, ativo) values ('ana.vinculo@exemplo.test', true), ('bia.conflito@exemplo.test', true)`,
    );
    const ana = await usuario("ana.vinculo@exemplo.test");
    const pessoaAna = ((await banco.sql(
      `insert into core.pessoa (usuario_id, nome_completo, email, ativo) values ($1, 'Ana Vinculo', 'ana.vinculo@exemplo.test', true) returning id`,
      [ana!.id],
    )) as { id: string }[])[0]!;
    await banco.sql(`insert into eventos.pessoa_evento (pessoa_id, iam_control_user_id) values ($1, 510)`, [pessoaAna.id]);

    const conflito = await repositorio.salvarColaborador(
      plano({ iamControlUserId: 510, email: "bia.conflito@exemplo.test", nome: "Bia Conflito", ativo: false, escalavel: false, funcoesDoEventos: [] }),
    );
    expect(conflito.resultado).toBe("CONFLITO_DE_VINCULO");
    expect(conflito.campos).toEqual(["usuario.ativo"]);
    expect(await usuario("bia.conflito@exemplo.test")).toMatchObject({ ativo: false });
    expect(await usuario("ana.vinculo@exemplo.test")).toMatchObject({ ativo: true });
    const pessoaAnaDepois = await pessoa("ana.vinculo@exemplo.test");
    expect(pessoaAnaDepois?.usuario_id).toBe(ana!.id);

    await banco.sql(`insert into core.usuario (email, ativo) values ('ex.time@exemplo.test', false)`);
    const ex = await usuario("ex.time@exemplo.test");
    await banco.sql(
      `insert into core.usuario_perfil (usuario_id, perfil_id, escopo) select $1, id, 'GLOBAL' from core.perfil where codigo = 'EVENTOS_LIDER'`,
      [ex!.id],
    );
    const antes = await usuario("ex.time@exemplo.test");
    const bloqueado = await repositorio.salvarColaborador(
      plano({ iamControlUserId: 520, email: "ex.time@exemplo.test", nome: "Ex Time", telefone: "11900003333", ativo: true }),
    );
    expect(bloqueado.resultado).toBe("REATIVACAO_BLOQUEADA");
    expect(bloqueado.campos).toEqual([]);
    expect(await usuario("ex.time@exemplo.test")).toMatchObject({ ativo: false, telefone: antes!.telefone });
    expect(await trilha("SINCRONIZACAO_REATIVACAO_BLOQUEADA")).toEqual([expect.objectContaining({ origem: "SISTEMA" })]);
  });

  it("22023 é parâmetro inválido e não é 42501", async () => {
    await expect(
      repositorio.salvarColaborador(plano({ iamControlUserId: 530, email: "sem-arroba", nome: "Nome Valido" })),
    ).rejects.toSatisfy((erro: unknown) => codigo(erro) === "22023");
  });

  it("a marca nome_completo_editado_em impede a sincronização de trocar o nome", async () => {
    const salvo = await repositorio.salvarColaborador(
      plano({ iamControlUserId: 540, email: "editado.nome@exemplo.test", nome: "Nome Do Iam", telefone: "11900004444" }),
    );
    expect(salvo.resultado).toBe("CRIADO");
    await banco.sql(
      `update core.pessoa set nome_completo = 'Nome Da Pessoa' where id = $1`,
      [salvo.pessoaId],
    );
    await banco.sql(`update eventos.pessoa_evento set nome_completo_editado_em = now() where pessoa_id = $1`, [salvo.pessoaId]);

    const deNovo = await repositorio.salvarColaborador(
      plano({ iamControlUserId: 540, email: "editado.nome@exemplo.test", nome: "Outro Nome Do Iam", telefone: "11900004444" }),
    );
    expect(["SEM_MUDANCA", "ATUALIZADO"]).toContain(deNovo.resultado);
    expect(deNovo.campos).not.toContain("pessoa.nome_completo");
    expect(await pessoa("editado.nome@exemplo.test")).toMatchObject({ nome_completo: "Nome Da Pessoa" });
  });

  it("a trilha do conflito registra o campo e não o valor", async () => {
    const linhas = await trilha("SINCRONIZACAO_CONFLITO_DE_VINCULO");
    expect(linhas).toHaveLength(1);
    expect(linhas[0]?.dados.campos).toEqual(["usuario.ativo"]);
    expect(JSON.stringify(linhas[0]?.dados)).not.toContain("bia.conflito@exemplo.test");
    expect(JSON.stringify(linhas[0]?.dados)).not.toContain("1190000");
  });
});
