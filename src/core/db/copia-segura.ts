import { createHash } from "node:crypto";

import { conexaoSemDesvio, type ConexaoSemDesvio } from "@/core/config/banco-local";
import { HOSTS_LOCAIS } from "@/core/config/leitura";

// Regras da cópia para o banco de teste e para o banco local. Puras: não leem ambiente, não conectam
// e não montam mensagem com URL, senha ou dado copiado. A allowlist do destino recusa o que não for
// loopback ou o host canônico de TESTE_HOST_PERMITIDO. Cada coluna copiada tem decisão explícita.

export const PAPEL_DA_ORIGEM = "app_eventos_copia";
export const DIAS_DE_RETENCAO = 30;

const MENSAGEM_DE_ORIGEM = `Defina ORIGEM_DATABASE_URL com o papel ${PAPEL_DA_ORIGEM}. A cópia não usa DATABASE_URL.`;
const MENSAGEM_DE_DESTINO_INVALIDO = "Destino recusado: URL inválida, host vazio ou com desvio (host, hostaddr ou options).";
const MENSAGEM_DE_TRUQUE = "Destino recusado: o host não está na forma canônica da allowlist.";
const MENSAGEM_DE_ALLOWLIST = "Destino recusado: o host não está na allowlist (127.0.0.1, localhost, ::1 ou TESTE_HOST_PERMITIDO).";
const MENSAGEM_DE_HOST_EXPLICITO = "TESTE_HOST_PERMITIDO recusado: informe só o host canônico do Postgres de teste, sem URL e sem credencial.";
const MENSAGEM_DE_PRODUCAO = "Destino recusado: host ou usuário de produção (Supabase) não pode ser o destino, nem via TESTE_HOST_PERMITIDO.";
const MENSAGEM_DE_MESMO_BANCO = "Recusado: a origem e o destino são o mesmo banco (host, porta e nome já normalizados).";
export const MENSAGEM_DO_MARCADOR =
  "Recusado: o banco de destino não tem eventos.ambiente em 'local' ou 'teste' no catálogo (pg_db_role_setting, setrole = 0). Nada foi apagado. " +
  "Para marcar o banco antigo: ALTER DATABASE eventos_teste SET eventos.ambiente = 'teste'; ou ALTER DATABASE eventos_local SET eventos.ambiente = 'local';. " +
  "Ou apague esse banco à mão e rode de novo. " +
  "O servidor também precisa de ALTER DATABASE postgres SET eventos.ambiente = 'teste'; (Postgres de teste) ou 'local' (cluster local).";

export const MENSAGEM_DO_SERVIDOR =
  "Recusado: o banco postgres deste servidor não tem eventos.ambiente em 'local' ou 'teste' no catálogo (pg_db_role_setting, setrole = 0). Nada foi criado nem apagado. " +
  "Postgres de teste (uma vez, no banco de manutenção): ALTER DATABASE postgres SET eventos.ambiente = 'teste';. " +
  "Cluster local antigo: ALTER DATABASE postgres SET eventos.ambiente = 'local';. " +
  "Banco de destino antigo sem marcador: ALTER DATABASE eventos_teste SET eventos.ambiente = 'teste'; ou ALTER DATABASE eventos_local SET eventos.ambiente = 'local';. " +
  "Ou apague o banco de destino à mão. Um restore do cluster perde o marcador do postgres: confira de novo e reaplique.";

export const MENSAGEM_DE_PAPEL_SUPABASE =
  "Recusado: o servidor tem papel de Supabase (supabase_admin, supabase_auth_admin, authenticator ou pgbouncer). Nada foi alterado.";

export const PAPEIS_DE_SUPABASE = ["supabase_admin", "supabase_auth_admin", "authenticator", "pgbouncer"] as const;

/** Ref do projeto de produção. Entra na recusa do destino; a mensagem de erro não o repete. */
const REF_DA_PRODUCAO = "rpnyvqinqdvqwripqlxj";

type Copiar = { acao: "copiar" };
type MascararTexto = { acao: "mascarar"; tipo: "texto"; rotulo: string };
type MascararNulo = { acao: "mascarar"; tipo: "nulo" };
type Decisao = Copiar | MascararTexto | MascararNulo;

const copiar = (...colunas: readonly string[]): Record<string, Decisao> =>
  Object.fromEntries(colunas.map((coluna) => [coluna, { acao: "copiar" } satisfies Decisao]));

const texto = (rotulo: string): MascararTexto => ({ acao: "mascarar", tipo: "texto", rotulo });
const nulo: MascararNulo = { acao: "mascarar", tipo: "nulo" };

/**
 * Decisão de cada coluna que a cópia pode ver. `copiar` só entra no calendário e no cadastro que não
 * identifica pessoa. `mascarar` troca texto livre, endereço e identificador de pessoa por valor fictício
 * e determinístico (ou nulo, quando o tipo não carrega texto). Coluna nova quebra a cópia até alguém decidir.
 */
export const DECISOES_DA_COPIA: Record<string, Record<string, Decisao>> = {
  // Nome e código do polo são o rótulo do calendário (POA, Porto Alegre), não o nome de uma pessoa.
  // lider_id aponta para uma pessoa do GH e não vem.
  "core.polo": {
    ...copiar("id", "codigo", "nome", "ativo", "criado_em", "atualizado_em", "deleted_at"),
    lider_id: nulo,
  },
  "eventos.tipo_evento": copiar("id", "sigla", "nome", "dias", "regra_vagas", "funcoes_habilitadas", "ativo", "criado_em", "atualizado_em"),
  "eventos.funcao": copiar("id", "codigo", "nome", "ativo", "cargo_do_evento", "criado_em"),
  // Cidade e UF ficam: o calendário mostra onde o evento acontece. Rua, número, CEP e coordenada não.
  "eventos.local": {
    ...copiar("id", "nome", "tipo", "cidade", "uf", "capacidade", "origem", "iam_control_endereco_id", "criado_em", "atualizado_em", "deleted_at"),
    logradouro: texto("Rua Ficticia"),
    numero: texto("0"),
    complemento: texto("Complemento ficticio"),
    bairro: texto("Bairro Ficticio"),
    cep: texto("00000-000"),
    lat: nulo,
    lng: nulo,
  },
  // Nome, código, datas e status são o calendário. A descrição é texto livre. aprovado_por é um usuário.
  "eventos.evento": {
    ...copiar(
      "id",
      "nome",
      "polo_id",
      "inicio",
      "fim",
      "status",
      "tipo_evento_id",
      "codigo",
      "edicao",
      "iam_control_turma_id",
      "local_id",
      "expectativa_publico",
      "meta_turma",
      "publico_origem",
      "vagas_treinador",
      "alunos_confirmados",
      "pessoas_na_fila",
      "sem_voo",
      "sem_hospedagem",
      "status_escala",
      "aprovado_em",
      "sincronizado_em",
      "criado_em",
      "atualizado_em",
      "deleted_at",
    ),
    descricao: texto("Descricao ficticia"),
    aprovado_por: nulo,
  },
  "eventos.escala": {
    ...copiar(
      "id",
      "evento_id",
      "cargo_id",
      "data",
      "hora_inicio",
      "hora_fim",
      "quantidade_vagas",
      "status",
      "funcao_id",
      "origem",
      "confirmada_em",
      "criado_em",
      "atualizado_em",
      "deleted_at",
    ),
    confirmada_por: nulo,
  },
  "eventos.regra_custo": {
    ...copiar(
      "id",
      "categoria",
      "codigo",
      "nome",
      "tipo_evento_id",
      "uf",
      "unidade",
      "valor_centavos",
      "parametros",
      "vigente_desde",
      "ativo",
      "criado_em",
      "atualizado_em",
    ),
    observacao: texto("Observacao ficticia"),
  },
  // O corpo do modelo é texto livre (pode ter sido escrito com nome de pessoa). O tipo e o nome do modelo ficam.
  "eventos.modelo_copy": {
    ...copiar("id", "tipo", "nome", "ativo", "criado_em", "atualizado_em"),
    corpo: texto("Corpo ficticio"),
  },
};

export function tabelasDaCopia(): string[] {
  return Object.keys(DECISOES_DA_COPIA);
}

export function colunasDecididas(tabela: string): string[] {
  const decisoes = DECISOES_DA_COPIA[tabela];
  if (!decisoes) throw new Error(`Tabela sem decisão explícita: ${tabela}.`);
  return Object.keys(decisoes);
}

export function decisaoDaColuna(tabela: string, coluna: string): "copiar" | "mascarar" {
  const decisoes = DECISOES_DA_COPIA[tabela];
  const decisao = decisoes?.[coluna];
  if (!decisao) throw new Error(`Coluna sem decisão explícita em ${tabela}: ${coluna}. A cópia não segue.`);
  return decisao.acao;
}

/** ORIGEM_DATABASE_URL preenchida. Não há outro lugar de onde ler a origem. */
export function exigirOrigem(valor: string | undefined): string {
  if (typeof valor !== "string" || valor.trim() === "") throw new Error(MENSAGEM_DE_ORIGEM);
  return valor;
}

/** TESTE_SEM_COPIA=1 monta só estrutura e semente fictícia. Qualquer outro valor recusa. */
export function semCopiaPedida(valor: string | undefined): boolean {
  if (valor === undefined || valor === "") return false;
  if (valor === "1") return true;
  throw new Error("TESTE_SEM_COPIA só aceita 1 ou vazio.");
}

function hostDeLoopback(host: string): boolean {
  return HOSTS_LOCAIS.has(host) || HOSTS_LOCAIS.has(`[${host}]`);
}

/** Forma que não é a canônica da allowlist: decimal, octal, hex, IPv4 mapeado, Unicode, punycode, zona. */
export function hostDeTruque(host: string): boolean {
  if (host.length === 0) return true;
  if (/[^\u0000-\u007F]/.test(host)) return true;
  if (host.includes("xn--") || host.includes("%") || host.includes("0x")) return true;
  if (host.startsWith("::ffff:")) return true;
  if (/^\d+$/.test(host)) return true;
  if (host.split(".").some((parte) => /^0\d/.test(parte))) return true;
  return false;
}

function hostCanonico(valor: string): string {
  return valor.trim().replace(/^\[|\]$/g, "").replace(/\.$/, "").toLowerCase();
}

/** Minúsculas e sem ponto final, para comparar com a allowlist e com o host de produção. */
export function hostJaNormalizado(host: string): string {
  return host.trim().replace(/^\[|\]$/g, "").replace(/\.+$/, "").toLowerCase();
}

/**
 * Supabase (qualquer `.supabase.<tld>`, inclusive o pooler) ou o ref do projeto de produção no host ou no usuário.
 * Vale depois da normalização, também quando o host veio de TESTE_HOST_PERMITIDO.
 */
export function identificaProducao(host: string, usuario: string): boolean {
  const hostLimpo = hostJaNormalizado(host);
  const usuarioLimpo = usuario.trim().toLowerCase();
  if (hostLimpo.includes(REF_DA_PRODUCAO) || usuarioLimpo.includes(REF_DA_PRODUCAO)) return true;
  return /(^|\.)supabase\.[a-z0-9-]+$/.test(hostLimpo);
}

/** Banco de destino ausente: ainda não há o que apagar. Banco presente: só 'local' ou 'teste' no catálogo. */
export function decidirMarcadorDoDestino(existe: boolean, valor: string | null | undefined): "seguir" | "recusar" {
  if (!existe) return "seguir";
  if (valor === "local" || valor === "teste") return "seguir";
  return "recusar";
}

/** Marcador gravado no catálogo. Ausência nunca serve para o banco postgres do servidor. */
export function marcadorGravadoAceito(valor: string | null | undefined): boolean {
  return valor === "local" || valor === "teste";
}

const NOME_DE_BANCO = /^[a-z_][a-z0-9_]{0,62}$/;

/** Nome que pode ir para format('%I'). Recusa aspas, ponto e tamanho acima do identificador do Postgres. */
export function exigirNomeDeBanco(nome: string): string {
  if (!NOME_DE_BANCO.test(nome)) throw new Error("Recusado: nome de banco fora da allowlist (letras minúsculas, dígitos e _).");
  return nome;
}

/** localhost, 127.0.0.1 e ::1 são o mesmo servidor na comparação da URL. */
export function hostParaComparar(host: string): string {
  const limpo = hostJaNormalizado(host);
  if (limpo === "localhost" || limpo === "127.0.0.1" || limpo === "::1") return "loopback";
  return limpo;
}

/** A URL que o driver abre tem de trazer usuário e porta. PGUSER e PGPORT não completam o que falta. */
export function urlComUsuarioEPortaExplicitos(url: string): boolean {
  try {
    const lida = new URL(url);
    return lida.username.length > 0 && lida.port.length > 0;
  } catch {
    return false;
  }
}

/** Tira PGOPTIONS, PGUSER, PGPORT e o resto de PG*, menos PG_BIN (caminho dos binários locais). */
export function limparAmbienteDoPostgres(env: NodeJS.ProcessEnv): void {
  for (const chave of Object.keys(env)) {
    if (chave.startsWith("PG") && chave !== "PG_BIN") delete env[chave];
  }
}

export function mesmoClusterEBanco(a: { identificador: string; banco: string }, b: { identificador: string; banco: string }): boolean {
  return a.identificador.length > 0 && a.identificador === b.identificador && a.banco.toLowerCase() === b.banco.toLowerCase();
}

function hostExplicitoValido(host: string): boolean {
  if (host.length === 0 || hostDeTruque(host)) return false;
  if (hostDeLoopback(host)) return true;
  if (host.includes(":") || host.includes("@") || host.includes("/") || host.includes(" ") || host.includes("?")) return false;
  if (/^(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(?:\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/.test(host)) return true;
  return /^[a-z0-9]([a-z0-9-]{0,62}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,62}[a-z0-9])?)*$/.test(host);
}

/** Host solto (não é URL). Vazio = só loopback. Truque ou URL no valor recusa. */
export function hostExplicito(valor: string | undefined): string | null {
  if (valor === undefined || valor.trim() === "") return null;
  const host = hostCanonico(valor);
  if (identificaProducao(host, "")) throw new Error(MENSAGEM_DE_PRODUCAO);
  if (!hostExplicitoValido(host)) throw new Error(MENSAGEM_DE_HOST_EXPLICITO);
  return host;
}

function conexaoOuRecusa(url: string, mensagem: string): ConexaoSemDesvio {
  if (!urlComUsuarioEPortaExplicitos(url)) {
    throw new Error("Recusado: a URL precisa trazer usuário e porta explícitos. Nada foi alterado.");
  }
  const conexao = conexaoSemDesvio(url);
  if (!conexao || conexao.host.length === 0 || conexao.banco.length === 0) throw new Error(mensagem);
  return { ...conexao, banco: conexao.banco.toLowerCase() };
}

/** Destino da cópia: loopback, ou o host de TESTE_HOST_PERMITIDO. Produção recusa antes da allowlist. A mensagem não leva a URL. */
export function destinoPermitido(url: string, hostPermitido: string | null): ConexaoSemDesvio {
  const conexao = conexaoOuRecusa(url, MENSAGEM_DE_DESTINO_INVALIDO);
  if (identificaProducao(conexao.host, conexao.usuario) || (hostPermitido !== null && identificaProducao(hostPermitido, ""))) {
    throw new Error(MENSAGEM_DE_PRODUCAO);
  }
  if (hostDeTruque(conexao.host)) throw new Error(MENSAGEM_DE_TRUQUE);
  if (hostDeLoopback(conexao.host)) return conexao;
  if (hostPermitido && conexao.host === hostPermitido) return conexao;
  throw new Error(MENSAGEM_DE_ALLOWLIST);
}

/** Origem para comparar com o destino. Pode ser remota. URL inválida recusa, sem ecoar o valor. */
export function origemComparavel(url: string): ConexaoSemDesvio {
  return conexaoOuRecusa(url, "ORIGEM_DATABASE_URL inválida ou com desvio (host, hostaddr ou options).");
}

export function mesmoBanco(a: ConexaoSemDesvio, b: ConexaoSemDesvio): boolean {
  return hostParaComparar(a.host) === hostParaComparar(b.host) && a.porta === b.porta && a.banco.toLowerCase() === b.banco.toLowerCase();
}

export function afirmarCopiaPermitida(args: { urlDestino: string; hostPermitido: string | null; urlOrigem: string | null }): ConexaoSemDesvio {
  const destino = destinoPermitido(args.urlDestino, args.hostPermitido);
  if (args.urlOrigem && mesmoBanco(origemComparavel(args.urlOrigem), destino)) throw new Error(MENSAGEM_DE_MESMO_BANCO);
  return destino;
}

export type LeituraDaTabela = { ler: string[]; faltandoNaOrigem: string[] };

/** Colunas da decisão que existem dos dois lados, na ordem da decisão. Coluna fora da decisão recusa. */
export function colunasParaLer(tabela: string, naOrigem: readonly string[], noDestino: readonly string[]): LeituraDaTabela {
  const decisoes = DECISOES_DA_COPIA[tabela];
  if (!decisoes) throw new Error(`Tabela sem decisão explícita: ${tabela}.`);
  const conhecidas = new Set(Object.keys(decisoes));
  const desconhecidas = [...new Set([...naOrigem, ...noDestino].filter((coluna) => !conhecidas.has(coluna)))].sort();
  if (desconhecidas.length > 0) {
    throw new Error(`Coluna sem decisão explícita em ${tabela}: ${desconhecidas.join(", ")}. A cópia não segue.`);
  }
  const ler: string[] = [];
  const faltandoNaOrigem: string[] = [];
  for (const coluna of Object.keys(decisoes)) {
    if (!noDestino.includes(coluna)) throw new Error(`A decisão de ${tabela}.${coluna} não existe no destino. A cópia não segue.`);
    if (!naOrigem.includes(coluna)) faltandoNaOrigem.push(coluna);
    else ler.push(coluna);
  }
  if (ler.length === 0) throw new Error(`Nenhuma coluna explícita para ler em ${tabela}.`);
  return { ler, faltandoNaOrigem };
}

/** Lista do SELECT. Só identificadores da decisão; nunca asterisco. */
export function listaDoSelect(colunas: readonly string[]): string {
  if (colunas.length === 0) throw new Error("Nenhuma coluna explícita para ler.");
  if (colunas.some((coluna) => !/^[a-z_][a-z0-9_]*$/.test(coluna))) throw new Error("Nome de coluna recusado.");
  return colunas.map((coluna) => `"${coluna}"`).join(", ");
}

function textoFicticio(rotulo: string, valor: unknown): string {
  const digest = createHash("sha256").update(`${rotulo}\0${String(valor)}`).digest("hex").slice(0, 12);
  return `${rotulo} ${digest}`;
}

function valorMascarado(coluna: string, decisao: MascararTexto | MascararNulo, valor: unknown): unknown {
  const tipo = decisao.tipo;
  switch (tipo) {
    case "nulo":
      return null;
    case "texto":
      return textoFicticio(decisao.rotulo, valor);
    default: {
      const tipoDesconhecido: never = tipo;
      throw new Error(`Máscara desconhecida em ${coluna}: ${String(tipoDesconhecido)}`);
    }
  }
}

function aplicarMascara(coluna: string, decisao: Decisao, valor: unknown): unknown {
  const acao = decisao.acao;
  switch (acao) {
    case "copiar":
      return valor;
    case "mascarar":
      if (valor === null || valor === undefined || valor === "") return valor === "" ? "" : null;
      return valorMascarado(coluna, decisao, valor);
    default: {
      const acaoDesconhecida: never = acao;
      throw new Error(`Decisão desconhecida em ${coluna}: ${String(acaoDesconhecida)}`);
    }
  }
}

/** Troca o que a decisão manda mascarar. Não inclui coluna fora da decisão. */
export function mascararLinha(tabela: string, linha: Record<string, unknown>): Record<string, unknown> {
  const decisoes = DECISOES_DA_COPIA[tabela];
  if (!decisoes) throw new Error(`Tabela sem decisão explícita: ${tabela}.`);
  const saida: Record<string, unknown> = {};
  for (const [coluna, valor] of Object.entries(linha)) {
    const decisao = decisoes[coluna];
    if (!decisao) throw new Error(`Coluna sem decisão explícita em ${tabela}: ${coluna}. A cópia não segue.`);
    saida[coluna] = aplicarMascara(coluna, decisao, valor);
  }
  return saida;
}

export type PontoPublico = { host: string; porta: number; banco: string };

export type RegistroDeCopia = {
  quando: string;
  reter_ate: string;
  quem: string;
  sem_copia: boolean;
  origem: PontoPublico | null;
  destino: PontoPublico;
  linhas: Record<string, number>;
};

export function pontoPublico(conexao: ConexaoSemDesvio): PontoPublico {
  return { host: conexao.host, porta: conexao.porta, banco: conexao.banco.toLowerCase() };
}

export function reterAte(quandoIso: string): string {
  const data = new Date(quandoIso);
  if (Number.isNaN(data.getTime())) throw new Error("Instante da cópia inválido.");
  data.setUTCDate(data.getUTCDate() + DIAS_DE_RETENCAO);
  return data.toISOString();
}

export function registroDeCopia(entrada: {
  quando: string;
  quem: string;
  semCopia: boolean;
  origem: PontoPublico | null;
  destino: PontoPublico;
  linhas: Record<string, number>;
}): RegistroDeCopia {
  return {
    quando: entrada.quando,
    reter_ate: reterAte(entrada.quando),
    quem: entrada.quem,
    sem_copia: entrada.semCopia,
    origem: entrada.origem,
    destino: entrada.destino,
    linhas: entrada.linhas,
  };
}

/** Uma linha, sem senha e sem usuário da URL. Quem chama só passa host, porta e banco. */
export function textoDoRegistro(registro: RegistroDeCopia): string {
  return JSON.stringify(registro);
}

/** Linhas do arquivo de log ainda dentro da retenção. Linha ilegível sai. */
export function linhasDentroDaRetencao(linhas: readonly string[], agora: Date): string[] {
  return linhas.filter((linha) => {
    try {
      const registro = JSON.parse(linha) as { quando?: unknown };
      if (typeof registro.quando !== "string") return false;
      const limite = new Date(reterAte(registro.quando));
      return limite.getTime() > agora.getTime();
    } catch {
      return false;
    }
  });
}
