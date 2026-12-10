import { Client } from "pg";

import { conexaoSemDesvio } from "@/core/config/banco-local";
import {
  type AceiteDePessoasIam,
  type AlvoDoComando,
  type ContextoDaAuditoria,
  COMENTARIO_DE_PRODUCAO,
  comentarioConfere,
  conferirUrl,
  desvioDaPremissa,
  hashDaRef,
  marcadorLocalConfere,
  PAPEL_DO_SEED,
  PAPEL_MARCADOR,
  type PremissaLida,
  RecusaDaGuarda,
  sessaoDeProducaoConfere,
} from "@/modules/demo-seed";

import { RecusaDaPremissa } from "./precheck";

export type OpcoesDeConexao = {
  url: string;
  alvo: AlvoDoComando;
  refDigitada?: string;
  /** Valor de SEED_REF_ESPERADA. Obrigatório em produção. Não fica no código. */
  refEsperada?: string;
};

export type SessaoDoSeed = {
  cliente: Client;
  contexto: ContextoDaAuditoria;
};

export function semSegredo(mensagem: string, url: string): string {
  let limpa = mensagem.split(url).join("(url)");
  try {
    const senha = new URL(url).password;
    if (senha) limpa = limpa.split(decodeURIComponent(senha)).join("***").split(senha).join("***");
  } catch {
    // URL inválida: a guarda já recusou, ou a mensagem não carrega senha.
  }
  return limpa;
}

/** Log local da tentativa recusada. Sem URL, senha ou ref. */
export function registrarRecusa(motivo: string): void {
  console.error(`demo-seed recusado motivo=${motivo}`);
}

/** Recusa antes de abrir o socket. */
export function guardaAntesDeConectar(opcoes: OpcoesDeConexao): { host: string; usuario: string; papel: string } {
  const conexao = conexaoSemDesvio(opcoes.url);
  if (!conexao) throw new RecusaDaGuarda("url-invalida");
  const conferido = conferirUrl({
    alvo: opcoes.alvo,
    refDigitada: opcoes.refDigitada,
    refEsperada: opcoes.refEsperada,
    host: conexao.host,
    usuario: conexao.usuario,
  });
  if (conferido.motivo) throw new RecusaDaGuarda(conferido.motivo);
  return { host: conexao.host, usuario: conexao.usuario, papel: conferido.papel };
}

const LEITURA_DO_MARCADOR = `
select pg_catalog.substr(item, pg_catalog.length('eventos.ambiente=') + 1) as marcador
  from pg_catalog.pg_db_role_setting configuracao, pg_catalog.unnest(configuracao.setconfig) item
 where configuracao.setrole = 0
   and configuracao.setdatabase = (select oid from pg_catalog.pg_database where datname = pg_catalog.current_database())
   and pg_catalog.starts_with(item, 'eventos.ambiente=')
 limit 1`;

/** Marcador do banco (ALTER DATABASE … SET), lido no catálogo. Não usa current_setting. */
export async function marcadorDoBanco(cliente: Client): Promise<string | null> {
  const lido = await cliente.query<{ marcador: string | null }>(LEITURA_DO_MARCADOR);
  return lido.rows[0]?.marcador ?? null;
}

export async function conectar(opcoes: OpcoesDeConexao): Promise<SessaoDoSeed> {
  const esperado = guardaAntesDeConectar(opcoes);
  const cliente = new Client({ connectionString: opcoes.url, application_name: "eventos-demo-seed" });
  await cliente.connect();
  try {
    await cliente.query("select set_config('statement_timeout', '15s', false)");
    await cliente.query("select set_config('search_path', 'pg_catalog, pg_temp, eventos', false)");
    const sessao = await cliente.query<{
      session_user: string;
      application_name: string;
      rolsuper: boolean;
      rolbypassrls: boolean;
      rolcreaterole: boolean;
    }>(
      `select session_user::text as session_user,
              pg_catalog.current_setting('application_name') as application_name,
              r.rolsuper, r.rolbypassrls, r.rolcreaterole
         from pg_catalog.pg_roles r
        where r.rolname = session_user::text`,
    );
    const linha = sessao.rows[0];
    if (!linha) throw new RecusaDaGuarda("role-errado");
    if (linha.rolsuper || linha.rolbypassrls || linha.rolcreaterole) throw new RecusaDaGuarda("papel-privilegiado");
    if (opcoes.alvo === "producao") {
      const motivo = sessaoDeProducaoConfere({
        sessionUser: linha.session_user,
        papelEsperado: esperado.papel,
        rolsuper: linha.rolsuper,
        rolbypassrls: linha.rolbypassrls,
        rolcreaterole: linha.rolcreaterole,
      });
      if (motivo) throw new RecusaDaGuarda(motivo);
      await exigirComentarioDeProducao(cliente);
    } else {
      const motivo = marcadorLocalConfere(await marcadorDoBanco(cliente));
      if (motivo) throw new RecusaDaGuarda(motivo);
    }
    if (linha.session_user !== PAPEL_DO_SEED) await cliente.query(`SET ROLE ${PAPEL_DO_SEED}`);
    return {
      cliente,
      contexto: {
        sessionUser: linha.session_user,
        applicationName: linha.application_name,
        host: esperado.host,
        refSha256: opcoes.alvo === "producao" && opcoes.refEsperada ? hashDaRef(opcoes.refEsperada) : null,
      },
    };
  } catch (erro) {
    await cliente.end().catch(() => undefined);
    throw erro;
  }
}

export async function comentarioDoPapel(cliente: Client): Promise<string | null> {
  const lido = await cliente.query<{ comentario: string | null }>(
    "select pg_catalog.shobj_description(r.oid, 'pg_authid') as comentario from pg_catalog.pg_roles r where r.rolname = $1",
    [PAPEL_MARCADOR],
  );
  return lido.rows[0]?.comentario ?? null;
}

/** O comentário do papel guarda o ator que a política de auditoria da 0030 exige. */
export async function atorGravadoNoPapel(cliente: Client): Promise<string | null> {
  const lido = await cliente.query<{ ator: string | null }>(
    `select substring(pg_catalog.shobj_description(r.oid, 'pg_authid') from 'ator=([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})') as ator
       from pg_catalog.pg_roles r where r.rolname = $1`,
    [PAPEL_DO_SEED],
  );
  return lido.rows[0]?.ator ?? null;
}

export async function exigirAtorDoPapel(cliente: Client, atorUsuarioId: string): Promise<void> {
  const gravado = await atorGravadoNoPapel(cliente);
  if (!gravado || gravado.toLowerCase() !== atorUsuarioId.toLowerCase()) throw new RecusaDaGuarda("ator-divergente");
}

export async function exigirComentarioDeProducao(cliente: Client): Promise<void> {
  if (!comentarioConfere(await comentarioDoPapel(cliente))) throw new RecusaDaGuarda("comentario-errado");
}

/** Contagem lida depois do LOCK, dentro da transação de escrita. `contadoEm` é o now() do banco. */
export type LeituraTravada = PremissaLida & { notificacoesEmConvocacaoSemeada: number; contadoEm: Date };

export async function transacaoDoSeed<T>(
  cliente: Client,
  trabalho: (leitura: LeituraTravada | null) => Promise<T>,
  gate?: { aceite: AceiteDePessoasIam | null },
): Promise<T> {
  await cliente.query("BEGIN");
  try {
    await cliente.query(`SET LOCAL ROLE ${PAPEL_DO_SEED}`);
    await cliente.query("SET LOCAL lock_timeout = '5s'");
    await cliente.query("SET LOCAL statement_timeout = '60s'");
    const leitura = gate ? await reconferirNaTransacao(cliente, gate.aceite) : null;
    const resultado = await trabalho(leitura);
    await cliente.query("COMMIT");
    return resultado;
  } catch (erro) {
    await cliente.query("ROLLBACK");
    throw erro;
  }
}

async function reconferirNaTransacao(cliente: Client, aceite: AceiteDePessoasIam | null): Promise<LeituraTravada> {
  // SHARE e ROW SHARE dão 42501: a 0030 só concede SELECT, e no PG 17 esse GRANT só alcança ACCESS SHARE.
  await cliente.query("LOCK TABLE eventos.pessoa_evento IN ACCESS SHARE MODE");
  const lido = await cliente.query<{
    sensivel: number;
    mensagens_enviadas_fora_do_seed: number;
    registro_usuario_recente: number;
    pessoas_com_iam: number;
    pessoas_total: number;
    notificacoes_em_convocacao_semeada: number;
    contado_em: Date;
  }>("select p.*, now() as contado_em from eventos.seed_precheck() p");
  const linha = lido.rows[0];
  if (!linha) throw new RecusaDaPremissa("eventos.seed_precheck() não devolveu linha");
  const numero = (valor: unknown) => {
    const n = Number(valor);
    return Number.isFinite(n) ? n : 0;
  };
  const leitura: LeituraTravada = {
    sensivel: numero(linha.sensivel),
    mensagensEnviadasForaDoSeed: numero(linha.mensagens_enviadas_fora_do_seed),
    registroAcaoUsuarioRecente: numero(linha.registro_usuario_recente),
    pessoasComIam: numero(linha.pessoas_com_iam),
    pessoasTotal: numero(linha.pessoas_total),
    notificacoesEmConvocacaoSemeada: numero(linha.notificacoes_em_convocacao_semeada),
    contadoEm: new Date(linha.contado_em),
  };
  const desvio = desvioDaPremissa(leitura, aceite);
  if (desvio) throw new RecusaDaPremissa(desvio);
  if (leitura.notificacoesEmConvocacaoSemeada > 0) {
    throw new RecusaDaPremissa(`notificacoes_em_convocacao_semeada=${leitura.notificacoesEmConvocacaoSemeada}`);
  }
  return leitura;
}

/** Confere o FK do ator sem deixar linha: a inserção é desfeita no savepoint. */
export async function validarAtor(cliente: Client, atorUsuarioId: string): Promise<void> {
  await cliente.query("SAVEPOINT valida_ator");
  try {
    await cliente.query(
      `insert into eventos.registro_acao (entidade, entidade_id, acao, origem, usuario_id, dados)
       values ('CONFIGURACAO', gen_random_uuid(), 'SEED_DEMO_EXECUTADO', 'USUARIO', $1, '{}')`,
      [atorUsuarioId],
    );
  } catch (erro) {
    await cliente.query("ROLLBACK TO SAVEPOINT valida_ator");
    throw erro;
  }
  await cliente.query("ROLLBACK TO SAVEPOINT valida_ator");
}

export { COMENTARIO_DE_PRODUCAO };
