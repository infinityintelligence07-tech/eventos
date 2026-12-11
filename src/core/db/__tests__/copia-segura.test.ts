import { readFileSync } from "node:fs";
import path from "node:path";

import { getTableColumns } from "drizzle-orm/utils";
import { describe, expect, it } from "vitest";

import { polo } from "@/core/db/schema/core";
import { funcao, local, tipoEvento } from "@/core/db/schema/eventos/cadastros";
import { modeloCopy } from "@/core/db/schema/eventos/comunicacao";
import { regraCusto } from "@/core/db/schema/eventos/custos";
import { escala, evento } from "@/core/db/schema/eventos/evento";

import {
  afirmarCopiaPermitida,
  colunasDecididas,
  colunasParaLer,
  DECISOES_DA_COPIA,
  decidirMarcadorDoDestino,
  decisaoDaColuna,
  destinoPermitido,
  DIAS_DE_RETENCAO,
  exigirNomeDeBanco,
  exigirOrigem,
  hostExplicito,
  hostParaComparar,
  limparAmbienteDoPostgres,
  linhasDentroDaRetencao,
  listaDoSelect,
  mascararLinha,
  MENSAGEM_DO_MARCADOR,
  MENSAGEM_DO_SERVIDOR,
  mesmoBanco,
  origemComparavel,
  pontoPublico,
  registroDeCopia,
  semCopiaPedida,
  textoDoRegistro,
} from "../copia-segura";

const SENHA = "senha-ficticia";
const url = (host: string, banco = "eventos_teste", porta = "5432") =>
  `postgresql://papel:${SENHA}@${host}${porta === "" ? "" : `:${porta}`}/${banco}`;

function semSegredo(mensagem: string): void {
  expect(mensagem).not.toContain(SENHA);
  expect(mensagem).not.toContain("postgresql://");
  expect(mensagem).not.toContain("postgres://");
}

const TABELAS_DO_SCHEMA = [
  ["core.polo", polo],
  ["eventos.tipo_evento", tipoEvento],
  ["eventos.funcao", funcao],
  ["eventos.local", local],
  ["eventos.evento", evento],
  ["eventos.escala", escala],
  ["eventos.regra_custo", regraCusto],
  ["eventos.modelo_copy", modeloCopy],
] as const;

function nomesDaTabela(tabela: (typeof TABELAS_DO_SCHEMA)[number][1]): string[] {
  return Object.values(getTableColumns(tabela)).map((coluna) => coluna.name);
}

function colunasDoPoloNaFixture(): string[] {
  const sql = readFileSync(path.resolve(import.meta.dirname, "../../../test/fixtures/gh-schema.sql"), "utf8");
  const inicio = sql.indexOf("CREATE TABLE core.polo (");
  const fim = sql.indexOf(");", inicio);
  const corpo = sql.slice(inicio, fim);
  return [...corpo.matchAll(/^\s+([a-z_][a-z0-9_]*)\s+/gm)].map((achado) => achado[1] as string);
}

/** Nome que, se um dia existir na tabela, não pode ser copiado cru. `nome` sozinho fica de fora: é rótulo de polo, tipo e evento. */
const PARECE_PESSOAL = /^(cpf|email|telefone|data_nascimento|nascimento|nome_completo|nome_social|pix|senha|logradouro|complemento|bairro|cep|lat|lng|lider_id|aprovado_por|confirmada_por|descricao|observacao|corpo)$/;

describe("origem explícita", () => {
  it("exige ORIGEM_DATABASE_URL e a mensagem não leva URL", () => {
    for (const valor of [undefined, "", "   "]) {
      expect(() => exigirOrigem(valor)).toThrow(/ORIGEM_DATABASE_URL/);
      try {
        exigirOrigem(valor);
      } catch (erro) {
        const mensagem = erro instanceof Error ? erro.message : String(erro);
        semSegredo(mensagem);
        expect(mensagem).not.toContain("postgresql://papel");
        expect(mensagem).toContain("não usa DATABASE_URL");
      }
    }
  });

  it("devolve o valor quando a variável existe e não consulta outro nome", () => {
    expect(exigirOrigem(url("db.origem.exemplo", "iam"))).toBe(url("db.origem.exemplo", "iam"));
  });
});

describe("modo sem cópia", () => {
  it("só liga com 1; vazio desliga; outro valor recusa", () => {
    expect(semCopiaPedida(undefined)).toBe(false);
    expect(semCopiaPedida("")).toBe(false);
    expect(semCopiaPedida("1")).toBe(true);
    expect(() => semCopiaPedida("sim")).toThrow(/TESTE_SEM_COPIA/);
  });

  it("sem origem o destino local ainda passa, e um host de fora continua recusado", () => {
    expect(afirmarCopiaPermitida({ urlDestino: url("127.0.0.1"), hostPermitido: null, urlOrigem: null }).banco).toBe("eventos_teste");
    expect(() => afirmarCopiaPermitida({ urlDestino: url("db.exemplo.test"), hostPermitido: null, urlOrigem: null })).toThrow(/allowlist/);
  });
});

describe("allowlist do destino", () => {
  it.each([
    ["127.0.0.1", null],
    ["localhost", null],
    ["LOCALHOST", null],
    ["localhost.", null],
    ["127.0.0.1.", null],
    ["[::1]", null],
  ] as const)("aceita %s", (host, permitido) => {
    const conexao = destinoPermitido(url(host), permitido);
    expect(["127.0.0.1", "localhost", "::1"]).toContain(conexao.host);
    expect(conexao.porta).toBe(5432);
  });

  it("aceita o host explícito, também com maiúsculas e ponto final", () => {
    expect(destinoPermitido(url("eventos-teste-db"), hostExplicito("eventos-teste-db")).host).toBe("eventos-teste-db");
    expect(destinoPermitido(url("Eventos-Teste-Db."), hostExplicito("eventos-teste-db.")).host).toBe("eventos-teste-db");
    expect(destinoPermitido(url("203.0.113.10"), hostExplicito("203.0.113.10")).host).toBe("203.0.113.10");
  });

  it("recusa URL sem usuário ou sem porta, para PGUSER e PGPORT não completarem a guarda", () => {
    expect(() => destinoPermitido(`postgresql://127.0.0.1:5432/eventos_teste`, null)).toThrow(/usuário e porta/);
    expect(() => destinoPermitido(`postgresql://papel:${SENHA}@127.0.0.1/eventos_teste`, null)).toThrow(/usuário e porta/);
    expect(() => origemComparavel(`postgresql://papel:${SENHA}@127.0.0.1/origem_ficticia`)).toThrow(/usuário e porta/);
  });

  it.each([
    ["2130706433", "decimal"],
    ["0177.0.0.1", "octal"],
    ["0x7f000001", "hex"],
    ["0x7f.0.0.1", "hex com pontos"],
    ["0X7F000001", "hex maiúsculo"],
    ["[::ffff:127.0.0.1]", "IPv4 mapeado em loopback"],
    ["[::ffff:8.8.8.8]", "IPv4 mapeado público"],
    ["l\u043ecalhost", "cirílico"],
    ["é", "unicode"],
    ["db.exemplo.test", "host de fora"],
    ["DB.EXEMPLO.TEST", "host de fora em maiúsculas"],
    ["db.exemplo.test.", "host de fora com ponto final"],
    ["db.ref.supabase.co", "supabase"],
    ["eventos-teste-db", "nome interno sem a variável"],
  ])("recusa %s (%s) e a mensagem não leva o host nem a senha", (host) => {
    expect(() => destinoPermitido(url(host), null)).toThrow(/recusado|Recusado|inválida/);
    try {
      destinoPermitido(url(host), null);
    } catch (erro) {
      const mensagem = erro instanceof Error ? erro.message : String(erro);
      semSegredo(mensagem);
      // Host de um caractere (o "é") aparece dentro de "está". Os demais não podem vazar na mensagem.
      if (host.length > 2) {
        expect(mensagem).not.toContain(host);
        expect(mensagem).not.toContain(host.replace(/\.$/, "").toLowerCase());
      }
    }
  });

  it("recusa host vazio", () => {
    expect(() => destinoPermitido(`postgresql://papel:${SENHA}@/eventos_teste`, null)).toThrow(/inválida|vazio|usuário e porta/);
    try {
      destinoPermitido(`postgresql://papel:${SENHA}@/eventos_teste`, null);
    } catch (erro) {
      semSegredo(erro instanceof Error ? erro.message : String(erro));
    }
  });

  it("recusa desvio por host, hostaddr ou options", () => {
    expect(() => destinoPermitido(`${url("127.0.0.1")}?host=db.exemplo.test`, null)).toThrow(/desvio/);
    expect(() => destinoPermitido(`${url("127.0.0.1")}?hostaddr=203.0.113.10`, null)).toThrow(/desvio/);
    expect(() => destinoPermitido(`${url("127.0.0.1")}?options=-c%20role%3Dpostgres`, null)).toThrow(/desvio/);
  });

  it("a variável dedicada não aceita truque, URL nem host vazio disfarçado", () => {
    for (const valor of ["2130706433", "0177.0.0.1", "0x7f000001", "[::ffff:127.0.0.1]", "l\u043ecalhost", "postgresql://papel:senha@eventos-teste-db/eventos_teste"]) {
      expect(() => hostExplicito(valor)).toThrow(/TESTE_HOST_PERMITIDO/);
      try {
        hostExplicito(valor);
      } catch (erro) {
        semSegredo(erro instanceof Error ? erro.message : String(erro));
      }
    }
    expect(hostExplicito(undefined)).toBeNull();
    expect(hostExplicito("")).toBeNull();
  });

  it("o host explícito não libera um segundo host", () => {
    expect(() => destinoPermitido(url("outro-db"), hostExplicito("eventos-teste-db"))).toThrow(/allowlist/);
  });
});

const REF_DA_PRODUCAO = "rpnyvqinqdvqwripqlxj";

describe("destino de produção, mesmo com TESTE_HOST_PERMITIDO", () => {
  it.each([
    "db.ref.supabase.co",
    "db.ref.supabase.com",
    "pooler.supabase.com",
    "aws-1-sa-east-1.pooler.supabase.com",
    "foo.supabase.net",
    "DB.REF.SUPABASE.CO.",
    "POOLER.SUPABASE.COM.",
    `${REF_DA_PRODUCAO}.exemplo.test`,
  ])("recusa o host %s", (host) => {
    const normalizado = host.replace(/\.+$/, "").toLowerCase();
    expect(() => destinoPermitido(url(host), normalizado)).toThrow(/produção/);
    expect(() => hostExplicito(host)).toThrow(/produção/);
    for (const ler of [() => destinoPermitido(url(host), normalizado), () => hostExplicito(host)]) {
      try {
        ler();
      } catch (erro) {
        const mensagem = erro instanceof Error ? erro.message : String(erro);
        semSegredo(mensagem);
        expect(mensagem).not.toContain(normalizado);
        expect(mensagem).not.toContain(REF_DA_PRODUCAO);
        expect(mensagem).not.toContain("pooler.supabase.com");
      }
    }
  });

  it("recusa o usuário com o ref, em loopback e com maiúsculas", () => {
    for (const usuario of [`postgres.${REF_DA_PRODUCAO}`, `app.${REF_DA_PRODUCAO.toUpperCase()}`]) {
      const destino = `postgresql://${usuario}:${SENHA}@127.0.0.1:5432/eventos_teste`;
      expect(() => destinoPermitido(destino, null)).toThrow(/produção/);
      try {
        destinoPermitido(destino, null);
      } catch (erro) {
        const mensagem = erro instanceof Error ? erro.message : String(erro);
        semSegredo(mensagem);
        expect(mensagem).not.toContain(REF_DA_PRODUCAO);
        expect(mensagem).not.toContain(usuario);
      }
    }
  });
});

describe("marcador eventos.ambiente antes de apagar", () => {
  it("banco que ainda não existe segue: a allowlist já decidiu o host", () => {
    expect(decidirMarcadorDoDestino(false, null)).toBe("seguir");
    expect(decidirMarcadorDoDestino(false, undefined)).toBe("seguir");
  });

  it.each([null, undefined, "", "producao"])("banco existente com %s recusa", (valor) => {
    expect(decidirMarcadorDoDestino(true, valor)).toBe("recusar");
  });

  it.each(["local", "teste"])("banco existente com %s segue", (valor) => {
    expect(decidirMarcadorDoDestino(true, valor)).toBe("seguir");
  });

  it("a mensagem do servidor sem marcador traz os ALTER DATABASE do runbook", () => {
    expect(MENSAGEM_DO_SERVIDOR).toContain("ALTER DATABASE postgres SET eventos.ambiente = 'teste'");
    expect(MENSAGEM_DO_SERVIDOR).toContain("ALTER DATABASE postgres SET eventos.ambiente = 'local'");
    expect(MENSAGEM_DO_MARCADOR).toContain("ALTER DATABASE eventos_teste SET eventos.ambiente = 'teste'");
    expect(MENSAGEM_DO_MARCADOR).toContain("ALTER DATABASE eventos_local SET eventos.ambiente = 'local'");
    expect(MENSAGEM_DO_SERVIDOR).not.toMatch(/postgresql:\/\//);
  });

  it("o marcador do servidor é lido no catálogo, antes de criar, e revalidado antes do DROP", () => {
    const montar = readFileSync(path.resolve(import.meta.dirname, "../../../../scripts/banco-local/montar.ts"), "utf8");
    const guarda = readFileSync(path.resolve(import.meta.dirname, "../../../../scripts/banco-local/guarda-do-servidor.ts"), "utf8");
    const corpo = montar.slice(montar.indexOf("export async function montarBanco"));
    expect(corpo.indexOf("await exigirMarcadorDoServidor")).toBeLessThan(corpo.indexOf("CREATE DATABASE %I"));
    expect(corpo.indexOf("await revalidarDestino")).toBeLessThan(corpo.indexOf('DROP DATABASE IF EXISTS %I WITH (FORCE)", [nome]'));
    expect(corpo).not.toContain("current_setting");
    expect(guarda).toContain("pg_db_role_setting");
    expect(guarda).toContain("setrole = 0");
    expect(guarda).not.toMatch(/current_setting\(/);
  });
});

describe("origem igual ao destino", () => {
  it("recusa o mesmo host, porta e banco já normalizados, mesmo com senha, caixa e ponto final diferentes", () => {
    const origem = `postgresql://app_eventos_copia:${SENHA}@LOCALHOST.:5432/Eventos_Teste`;
    const destino = `postgresql://postgres:outra-ficticia@localhost:5432/eventos_teste`;
    expect(() => afirmarCopiaPermitida({ urlDestino: destino, hostPermitido: null, urlOrigem: origem })).toThrow(/mesmo banco/);
    try {
      afirmarCopiaPermitida({ urlDestino: destino, hostPermitido: null, urlOrigem: origem });
    } catch (erro) {
      const mensagem = erro instanceof Error ? erro.message : String(erro);
      semSegredo(mensagem);
      expect(mensagem).not.toContain("outra-ficticia");
      expect(mensagem).not.toContain("Eventos_Teste");
    }
  });

  it("localhost, 127.0.0.1 e ::1 com a mesma porta e o mesmo banco são o mesmo destino", () => {
    const origem = `postgresql://app_eventos_copia:${SENHA}@localhost:5432/eventos_teste`;
    const v4 = `postgresql://postgres:${SENHA}@127.0.0.1:5432/eventos_teste`;
    const v6 = `postgresql://postgres:${SENHA}@[::1]:5432/eventos_teste`;
    expect(hostParaComparar("localhost")).toBe(hostParaComparar("127.0.0.1"));
    expect(hostParaComparar("::1")).toBe("loopback");
    expect(() => afirmarCopiaPermitida({ urlDestino: v4, hostPermitido: null, urlOrigem: origem })).toThrow(/mesmo banco/);
    expect(() => afirmarCopiaPermitida({ urlDestino: v6, hostPermitido: null, urlOrigem: origem })).toThrow(/mesmo banco/);
  });

  it("aceita o mesmo servidor quando o banco é outro", () => {
    const origem = url("127.0.0.1", "origem_ficticia");
    const destino = url("127.0.0.1", "eventos_teste");
    expect(mesmoBanco(origemComparavel(origem), origemComparavel(destino))).toBe(false);
    expect(afirmarCopiaPermitida({ urlDestino: destino, hostPermitido: null, urlOrigem: origem }).banco).toBe("eventos_teste");
  });

  it("porta diferente não é o mesmo banco", () => {
    const origem = url("127.0.0.1", "eventos_teste", "5432");
    const destino = url("127.0.0.1", "eventos_teste", "5433");
    expect(mesmoBanco(origemComparavel(origem), origemComparavel(destino))).toBe(false);
  });
});

describe("máscara e lista explícita", () => {
  const sentinela = "TEXTO-SENTINELA-FICTICIO-NAO-COPIAR";

  it("mascara texto livre e endereço de forma determinística e não devolve o original", () => {
    const linha = mascararLinha("eventos.evento", {
      nome: "ASM Calendario 1",
      inicio: "2026-12-01T12:00:00Z",
      descricao: sentinela,
      aprovado_por: "7e570000-0000-7000-8000-000000000099",
    });
    expect(linha.nome).toBe("ASM Calendario 1");
    expect(linha.inicio).toBe("2026-12-01T12:00:00Z");
    expect(linha.descricao).not.toBe(sentinela);
    expect(String(linha.descricao)).not.toContain(sentinela);
    expect(String(linha.descricao).startsWith("Descricao ficticia ")).toBe(true);
    expect(linha.aprovado_por).toBeNull();
    expect(mascararLinha("eventos.evento", { descricao: sentinela }).descricao).toBe(linha.descricao);
  });

  it("nulo continua nulo e string vazia não vira texto inventado", () => {
    expect(mascararLinha("eventos.local", { logradouro: null, lat: null, cidade: "Cidade Calendario" })).toEqual({
      logradouro: null,
      lat: null,
      cidade: "Cidade Calendario",
    });
    expect(mascararLinha("eventos.evento", { descricao: "" }).descricao).toBe("");
  });

  it("mascara rua, CEP, coordenada, observação, corpo e líder", () => {
    const localMascarado = mascararLinha("eventos.local", {
      nome: "Sala Calendario",
      cidade: "Cidade Calendario",
      uf: "SP",
      logradouro: "Rua Sentinela 999",
      cep: "01310-100",
      lat: "-23.5",
      lng: "-46.6",
    });
    expect(localMascarado.nome).toBe("Sala Calendario");
    expect(localMascarado.cidade).toBe("Cidade Calendario");
    expect(String(localMascarado.logradouro)).not.toContain("Sentinela");
    expect(String(localMascarado.cep)).not.toContain("01310-100");
    expect(localMascarado.lat).toBeNull();
    expect(localMascarado.lng).toBeNull();
    expect(String(mascararLinha("eventos.regra_custo", { observacao: sentinela }).observacao)).not.toContain(sentinela);
    expect(String(mascararLinha("eventos.modelo_copy", { corpo: sentinela }).corpo)).not.toContain(sentinela);
    expect(mascararLinha("core.polo", { nome: "Polo Calendario", lider_id: "7e570000-0000-7000-8000-000000000099" }).lider_id).toBeNull();
  });

  it("a lista do SELECT é explícita e não tem asterisco", () => {
    const { ler } = colunasParaLer("eventos.evento", colunasDecididas("eventos.evento"), colunasDecididas("eventos.evento"));
    const lista = listaDoSelect(ler);
    expect(lista).not.toContain("*");
    expect(lista.startsWith('"id"')).toBe(true);
    expect(lista).toContain('"descricao"');
    expect(lista).toContain('"inicio"');
  });

  it("coluna nova, fora da decisão, recusa a leitura", () => {
    const conhecidas = colunasDecididas("eventos.evento");
    expect(() => colunasParaLer("eventos.evento", [...conhecidas, "cpf"], conhecidas)).toThrow(/cpf/);
    expect(() => colunasParaLer("core.polo", colunasDecididas("core.polo"), [...colunasDecididas("core.polo"), "email"])).toThrow(/email/);
    expect(() => mascararLinha("eventos.local", { cpf: "00000000000" })).toThrow(/cpf/);
  });

  it("coluna que já existe na decisão e falta na origem fica de fora da leitura, com o padrão local", () => {
    const destino = colunasDecididas("eventos.local");
    const origem = destino.filter((coluna) => coluna !== "iam_control_endereco_id");
    const leitura = colunasParaLer("eventos.local", origem, destino);
    expect(leitura.faltandoNaOrigem).toEqual(["iam_control_endereco_id"]);
    expect(leitura.ler).not.toContain("iam_control_endereco_id");
    expect(leitura.ler).toContain("cidade");
  });
});

describe("toda coluna da tabela tem decisão", () => {
  it.each(TABELAS_DO_SCHEMA)("%s: o schema não tem coluna fora da lista", (nome, tabela) => {
    const decididas = new Set(colunasDecididas(nome));
    const doSchema = nomesDaTabela(tabela);
    expect(doSchema.filter((coluna) => !decididas.has(coluna))).toEqual([]);
    if (nome !== "core.polo") expect([...decididas].filter((coluna) => !doSchema.includes(coluna))).toEqual([]);
  });

  it("core.polo cobre o fixture do GH, inclusive criado_em e atualizado_em", () => {
    const decididas = new Set(colunasDecididas("core.polo"));
    const daFixture = colunasDoPoloNaFixture();
    expect(daFixture.length).toBeGreaterThan(0);
    expect(daFixture.filter((coluna) => !decididas.has(coluna))).toEqual([]);
    expect([...decididas].filter((coluna) => !daFixture.includes(coluna))).toEqual([]);
  });

  it("coluna com cara de dado pessoal não está marcada para copiar", () => {
    for (const [tabela, decisoes] of Object.entries(DECISOES_DA_COPIA)) {
      for (const coluna of Object.keys(decisoes)) {
        if (PARECE_PESSOAL.test(coluna)) expect(decisaoDaColuna(tabela, coluna)).toBe("mascarar");
      }
    }
  });
});

describe("registro da cópia", () => {
  it("leva quem, quando, origem, destino e contagens, sem usuário nem senha", () => {
    const destino = destinoPermitido(url("127.0.0.1", "eventos_teste"), null);
    const origem = origemComparavel(`postgresql://app_eventos_copia:${SENHA}@db.origem.exemplo:5432/iam`);
    const registro = registroDeCopia({
      quando: "2026-12-08T12:00:00.000Z",
      quem: "operador-teste",
      semCopia: false,
      origem: pontoPublico(origem),
      destino: pontoPublico(destino),
      linhas: { "eventos.evento": 2, "eventos.local": 1 },
    });
    expect(registro.quem).toBe("operador-teste");
    expect(registro.reter_ate).toBe("2027-01-07T12:00:00.000Z");
    expect(DIAS_DE_RETENCAO).toBe(30);
    expect(registro.origem).toEqual({ host: "db.origem.exemplo", porta: 5432, banco: "iam" });
    expect(registro.destino).toEqual({ host: "127.0.0.1", porta: 5432, banco: "eventos_teste" });
    const texto = textoDoRegistro(registro);
    expect(texto).not.toContain(SENHA);
    expect(texto).not.toContain("app_eventos_copia");
    expect(texto).not.toContain("postgresql://");
    expect(JSON.parse(texto).linhas["eventos.evento"]).toBe(2);
  });

  it("o modo sem cópia registra origem nula", () => {
    const registro = registroDeCopia({
      quando: "2026-12-08T12:00:00.000Z",
      quem: "operador-teste",
      semCopia: true,
      origem: null,
      destino: pontoPublico(destinoPermitido(url("127.0.0.1"), null)),
      linhas: {},
    });
    expect(registro.sem_copia).toBe(true);
    expect(registro.origem).toBeNull();
  });

  it("a retenção de 30 dias tira a linha velha e a linha ilegível", () => {
    const agora = new Date("2026-12-08T12:00:00.000Z");
    const recente = textoDoRegistro(
      registroDeCopia({
        quando: "2026-12-01T12:00:00.000Z",
        quem: "operador-teste",
        semCopia: true,
        origem: null,
        destino: { host: "127.0.0.1", porta: 5432, banco: "eventos_teste" },
        linhas: {},
      }),
    );
    const velha = textoDoRegistro(
      registroDeCopia({
        quando: "2026-10-01T12:00:00.000Z",
        quem: "operador-teste",
        semCopia: true,
        origem: null,
        destino: { host: "127.0.0.1", porta: 5432, banco: "eventos_teste" },
        linhas: {},
      }),
    );
    expect(linhasDentroDaRetencao([recente, velha, "não é json", ""], agora)).toEqual([recente]);
  });
});

describe("ambiente do processo e nome do banco", () => {
  it("apaga PGOPTIONS, PGUSER e PGPORT e preserva PG_BIN", () => {
    const env = { NODE_ENV: "test", PGOPTIONS: "-c eventos.ambiente=teste", PGUSER: "postgres.ref", PGPORT: "6543", PG_BIN: "/bin", DATABASE_URL: "fica" } as NodeJS.ProcessEnv;
    limparAmbienteDoPostgres(env);
    expect(env.PGOPTIONS).toBeUndefined();
    expect(env.PGUSER).toBeUndefined();
    expect(env.PGPORT).toBeUndefined();
    expect(env.PG_BIN).toBe("/bin");
    expect(env.DATABASE_URL).toBe("fica");
  });

  it("recusa nome de banco fora da allowlist", () => {
    expect(exigirNomeDeBanco("eventos_teste")).toBe("eventos_teste");
    expect(exigirNomeDeBanco("eventos_teste_novo")).toBe("eventos_teste_novo");
    for (const nome of ["Eventos", "eventos-teste", "eventos_teste;drop", "", "a".repeat(64)]) {
      expect(() => exigirNomeDeBanco(nome)).toThrow(/allowlist/);
    }
  });
});

describe("os scripts não caem na DATABASE_URL", () => {
  const raiz = path.resolve(import.meta.dirname, "../../../..");
  const fonte = (arquivo: string) => readFileSync(path.join(raiz, arquivo), "utf8");

  it("banco:teste e banco:local leem a origem só de ORIGEM_DATABASE_URL", () => {
    for (const arquivo of ["scripts/banco-teste.ts", "scripts/banco-local/index.ts"]) {
      expect(fonte(arquivo)).not.toContain("process.env.DATABASE_URL");
      expect(fonte(arquivo)).toContain("ORIGEM_DATABASE_URL");
    }
    expect(fonte("scripts/banco-teste.ts")).toContain("TESTE_SEM_COPIA");
    expect(fonte("scripts/banco-teste.ts")).toContain("TESTE_HOST_PERMITIDO");
    expect(fonte("scripts/banco-teste.ts")).toContain("limparAmbienteDoPostgres");
    expect(fonte("scripts/banco-local/index.ts")).toContain("limparAmbienteDoPostgres");
    expect(fonte("scripts/banco-teste.ts")).not.toContain("HOSTS_DA_PRODUCAO");
    expect(fonte("scripts/banco-local/copiar-producao.ts")).not.toContain("console.warn");
  });
});
