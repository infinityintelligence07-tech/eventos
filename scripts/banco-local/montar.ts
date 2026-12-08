// Montagem do banco de teste, usada pelo banco:local (cluster em .banco-local/) e pelo banco:teste (servidor do
// ambiente de teste publicado, docs/11). Nada é escrito na origem.
import { drizzle } from "drizzle-orm/node-postgres";
import { Client } from "pg";

import { afirmarCopiaPermitida, decidirMarcadorDoDestino, MENSAGEM_DO_MARCADOR, origemComparavel, pontoPublico, type PontoPublico } from "@/core/db/copia-segura";
import { criarDb, schema } from "@/core/db/database";
import { aplicarEstrutura, aplicarNascimentoEFotoDeTeste } from "@/test/banco";

import { colunasLocais, gravarCopia, lerProducao } from "./copiar-producao";
import { garantirPolosFicticios, semear, USUARIOS_LOCAIS } from "./semear";

const TABELAS_RESUMO = [
  "core.polo", "core.usuario", "core.pessoa", "core.vinculo",
  "eventos.tipo_evento", "eventos.funcao", "eventos.regra_custo", "eventos.modelo_copy",
  "eventos.local", "eventos.evento", "eventos.escala", "eventos.trilha_escala",
  "eventos.pessoa_evento", "eventos.pessoa_funcao", "eventos.pessoa_veiculo",
  "eventos.enquete", "eventos.enquete_evento", "eventos.disponibilidade", "eventos.convocacao",
  "eventos.carona", "eventos.mensagem", "eventos.solicitacao_custo", "eventos.deslocamento", "eventos.custo_item",
  "eventos.registro_acao", "eventos.pedido_sdc", "eventos.trecho_voo", "eventos.hospedagem", "eventos.quarto",
  "eventos.quarto_ocupante", "eventos.hospedagem_pessoa", "eventos.configuracao",
];

const RESUMOS: { titulo: string; sql: string }[] = [
  {
    titulo: "Escalas dos cenários",
    sql: `SELECT e.codigo || '=' || e.status_escala AS item FROM eventos.evento e WHERE e.status_escala <> 'SEM_ESCALA'
            AND (e.status_escala <> 'RASCUNHO' OR e.pessoas_na_fila IS NOT NULL) ORDER BY e.inicio`,
  },
  { titulo: "Convocações por status", sql: "SELECT status || '=' || count(*) AS item FROM eventos.convocacao GROUP BY status ORDER BY status" },
  { titulo: "Mensagens por status", sql: "SELECT status || '=' || count(*) AS item FROM eventos.mensagem GROUP BY status ORDER BY status" },
  {
    titulo: "Caronas",
    sql: `SELECT 'caronas=' || (SELECT count(*) FROM eventos.carona) || ', passageiros=' || count(*) FILTER (WHERE carona_id IS NOT NULL)
                 || ', sem motorista=' || count(*) FILTER (WHERE carona_id IS NULL) AS item
            FROM eventos.convocacao WHERE deslocamento = 'CARONA'`,
  },
  { titulo: "Pedidos SDC", sql: "SELECT referencia || ' ' || tipo || ' ' || situacao AS item FROM eventos.pedido_sdc ORDER BY referencia" },
  {
    titulo: "Custos (auditoria/exceção)",
    sql: "SELECT protocolo || ' ' || status_auditoria || '/' || nivel_excecao AS item FROM eventos.solicitacao_custo ORDER BY protocolo",
  },
  { titulo: "Marcador eventos.ambiente", sql: "SELECT coalesce(current_setting('eventos.ambiente', true), '(ausente)') AS item" },
];

async function noServidor(url: string, sql: string): Promise<void> {
  const cliente = new Client({ connectionString: url });
  await cliente.connect();
  try {
    await cliente.query(sql);
  } finally {
    await cliente.end();
  }
}

export type OpcoesDoBanco = {
  /** Nome final do banco (eventos_local, eventos_teste). */
  nome: string;
  /** URL de administrador (dono do cluster) para o banco informado; sem argumento, o banco de manutenção. */
  urlDoServidor: (banco?: string) => string;
  /** Valor de eventos.ambiente gravado no banco: é o que a guarda de escrita confere (trava 3). */
  marcador: "local" | "teste";
  /** Senha do papel app_eventos neste cluster (o app conecta com ele). */
  senhaDoApp: string;
  /** Banco de origem da cópia (somente leitura). Nulo no modo sem cópia. */
  urlOrigem: string | null;
  /** Nome da variável de origem usada, só para a mensagem. */
  nomeDaOrigem: string;
  /** TESTE_SEM_COPIA: estrutura e semente fictícia, sem ler a origem. */
  semCopia: boolean;
  /** Host fora do loopback, já validado (TESTE_HOST_PERMITIDO). Nulo = só loopback. */
  hostPermitido: string | null;
};

export type ResultadoDaMontagem = {
  linhasCopiadas: Record<string, number>;
  origem: PontoPublico | null;
  destino: PontoPublico;
};

const literal = (texto: string) => `'${texto.replace(/'/g, "''")}'`;

function codigoPg(erro: unknown): string | null {
  if (typeof erro === "object" && erro !== null && "code" in erro && typeof erro.code === "string") return erro.code;
  return null;
}

/**
 * O banco final, se já existe, precisa ter eventos.ambiente em local ou teste. Lê antes de qualquer DROP.
 * Banco que ainda não existe não tem o que conferir: a allowlist já recusou o host.
 */
async function exigirMarcadorSeExistir(url: string): Promise<void> {
  const cliente = new Client({ connectionString: url });
  try {
    await cliente.connect();
  } catch (erro: unknown) {
    if (codigoPg(erro) === "3D000") return;
    throw new Error("Recusado: não foi possível ler eventos.ambiente no destino. Nada foi apagado.");
  }
  try {
    const lido = await cliente.query<{ marcador: string | null }>("SELECT current_setting('eventos.ambiente', true) AS marcador");
    if (decidirMarcadorDoDestino(true, lido.rows[0]?.marcador ?? null) === "recusar") throw new Error(MENSAGEM_DO_MARCADOR);
  } catch (erro: unknown) {
    if (erro instanceof Error && erro.message === MENSAGEM_DO_MARCADOR) throw erro;
    throw new Error("Recusado: não foi possível ler eventos.ambiente no destino. Nada foi apagado.");
  } finally {
    await cliente.end();
  }
}

/**
 * Monta o banco do zero: estrutura do GH + migrations, cópia somente leitura da produção e staff fictício.
 * O banco novo é montado à parte e só toma o lugar do anterior quando fica pronto: se a leitura da produção falhar
 * (senha, rede), o banco que já existia continua como estava.
 */
export async function montarBanco({ nome, urlDoServidor, marcador, senhaDoApp, urlOrigem, nomeDaOrigem, semCopia, hostPermitido }: OpcoesDoBanco): Promise<ResultadoDaMontagem> {
  if (!semCopia && !urlOrigem) {
    throw new Error("Defina ORIGEM_DATABASE_URL com o papel app_eventos_copia. A cópia não usa DATABASE_URL.");
  }
  // O banco que este comando apaga e recria é `nome`, não o banco de manutenção da URL de administrador.
  const destino = afirmarCopiaPermitida({
    urlDestino: urlDoServidor(nome),
    hostPermitido,
    urlOrigem: semCopia ? null : urlOrigem,
  });
  const origemPublica = !semCopia && urlOrigem ? pontoPublico(origemComparavel(urlOrigem)) : null;
  await exigirMarcadorSeExistir(urlDoServidor(nome));
  const emMontagem = `${nome}_novo`;
  const urlDoBanco = urlDoServidor(emMontagem);
  const admin = (sql: string) => noServidor(urlDoServidor(), sql);
  let linhasCopiadas: Record<string, number> = {};

  console.log(`Montando o novo ${nome} (o atual só é substituído quando o novo estiver pronto) ...`);
  // Sobra de uma execução interrompida.
  await admin(`DROP DATABASE IF EXISTS ${emMontagem} WITH (FORCE)`);
  await admin(`CREATE DATABASE ${emMontagem}`);
  // Trava 3 da escrita (doc 07 §3.1 e docs/11): o app só escreve num banco com este marcador. A produção nunca o tem.
  // A configuração é do banco (pelo oid): continua valendo depois de ele ser renomeado.
  await admin(`ALTER DATABASE ${emMontagem} SET eventos.ambiente = ${literal(marcador)}`);

  const { db, pool } = criarDb(urlDoBanco, "eventos-banco-local");
  try {
    console.log("Carregando estrutura do GH (fixture) e migrations do Eventos ...");
    await aplicarEstrutura(urlDoBanco, db);
    await aplicarNascimentoEFotoDeTeste(urlDoBanco);
    // O app local conecta como app_eventos (doc 09 §6.3): os grants e as políticas são exercitados de verdade.
    await admin(`ALTER ROLE app_eventos WITH LOGIN PASSWORD ${literal(senhaDoApp)}`);
    // No ambiente de teste publicado a leitura entra como app_eventos_leitura (docs/11). A mesma senha do .env.
    if (marcador === "teste") await admin(`ALTER ROLE app_eventos_leitura WITH LOGIN PASSWORD ${literal(senhaDoApp)}`);

    const local = await pool.connect();
    try {
      if (semCopia) {
        console.log("Sem cópia de produção (TESTE_SEM_COPIA=1): estrutura, polos fictícios e a semente que já existe.");
        await local.query("BEGIN");
        await garantirPolosFicticios(local);
      } else {
        console.log(`Lendo a produção (transação somente leitura) com ${nomeDaOrigem} ...`);
        const copia = await lerProducao(urlOrigem as string, await colunasLocais(local));
        linhasCopiadas = Object.fromEntries(copia.map((item) => [`${item.tabela.schema}.${item.tabela.nome}`, item.linhas.length]));
        await local.query("BEGIN");
        const divergencias = await gravarCopia(local, copia);
        console.log("\nCadastros substituídos pelos da produção (mesmos ids; texto livre, endereço e identificador de pessoa mascarados):");
        console.table(
          divergencias.map((d) => ({ tabela: d.tabela, "semente das migrations": d.semente, "produção": d.producao, "diferentes da semente": d.diferentes })),
        );
      }
      console.log("Semeando staff fictício, enquete e convocações ...");
      await semear({ sql: local, drizzle: drizzle({ client: local, schema }) });
      await local.query("COMMIT");

      const contagens: Record<string, number> = {};
      for (const tabela of TABELAS_RESUMO) {
        const r = await local.query<{ n: string }>(`SELECT count(*) AS n FROM ${tabela}`);
        contagens[tabela] = Number(r.rows[0]?.n ?? 0);
      }
      console.log(`\nContagens no ${nome}:`);
      console.table(contagens);
      for (const { titulo, sql } of RESUMOS) {
        const r = await local.query<{ item: string }>(sql);
        console.log(`${titulo}: ${r.rows.map((linha) => linha.item).join(", ") || "nenhum"}`);
      }
    } catch (erro) {
      await local.query("ROLLBACK").catch(() => undefined);
      throw erro;
    } finally {
      local.release();
    }
  } catch (erro) {
    await pool.end();
    await admin(`DROP DATABASE IF EXISTS ${emMontagem} WITH (FORCE)`).catch(() => undefined);
    console.error(`\nO banco ${nome} que já existia foi mantido como estava.`);
    throw erro;
  }
  await pool.end();

  // Troca: só agora o banco anterior sai (derruba as conexões abertas, como o dev:local) e o novo assume o nome.
  console.log(`\nSubstituindo o ${nome} anterior pelo novo ...`);
  await admin(`DROP DATABASE IF EXISTS ${nome} WITH (FORCE)`);
  await admin(`ALTER DATABASE ${emMontagem} RENAME TO ${nome}`);

  console.log("\nUsuários do Entrar como:");
  for (const u of USUARIOS_LOCAIS) console.log(`  ${u.nome.padEnd(20)} ${(u.perfil ?? (u.staff ? "staff" : "sem perfil")).padEnd(14)} core.usuario.id = ${u.usuarioId}`);
  return { linhasCopiadas, origem: origemPublica, destino: pontoPublico(destino) };
}
