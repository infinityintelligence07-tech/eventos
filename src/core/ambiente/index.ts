import type { QuemEscreve } from "@/core/autorizacao";
import { bancoLocalDaUrl } from "@/core/config/banco-local";
import { type ConfigDeEscrita, lerConfigDeEscrita } from "@/core/config/escrita";
import { type Config, lerConfig } from "@/core/config/leitura";
import { entradaDoProcesso, primeiroProblema, urlsDoBanco, type EntradaDasUrls } from "@/core/db/urls";

// Guarda de escrita (docs/07 §3 e docs/09 §5): dois modos, decididos pela configuração. Fora deles, somente leitura.
//   LOCAL    — EVENTOS_MODO=local: NODE_ENV ≠ production; DATABASE_URL em loopback; marcador `local` no BANCO, servidor
//              em loopback e porta conferida; ator LOCAL ou SESSAO.
//   PRODUCAO — EVENTOS_ESCRITA=producao: NODE_ENV = production (`next dev` nunca é); conexão própria de escrita
//              (DATABASE_URL_ESCRITA) no papel app_eventos; marcador `producao` no PAPEL e nenhum `local` no banco;
//              ator SESSAO.
//   TESTE    — EVENTOS_MODO=teste (docs/11): ambiente de teste publicado, com banco próprio. DATABASE_URL sem desvio,
//              fora do Supabase e sem DATABASE_URL_ESCRITA; marcador `teste` no BANCO e nenhum de produção no papel;
//              ator LOCAL ("Entrar como"). O banco da produção nunca tem o marcador `teste`.
// Travas 1 e 2 (ambiente) ficam aqui; a 3 (servidor) é lida por bancoParaEscrita() em src/fluxos/_base; a 4 (ator) aqui.

/** Mesmo id que scripts/banco-local grava em core.usuario. */
export const USUARIO_TESTE = { id: "7e570000-0000-7000-8000-000000000001", nome: "Usuário de teste" } as const;

/** Valor de eventos.ambiente no banco local (ALTER DATABASE … SET pelo banco:local). */
export const MARCADOR_DO_BANCO_LOCAL = "local";
/** Valor de eventos.ambiente no banco do ambiente de teste (ALTER DATABASE … SET pelo banco:teste). */
export const MARCADOR_DO_BANCO_DE_TESTE = "teste";
/** Valor de eventos.ambiente no papel de escrita da produção (manual; no Supabase, COMMENT ON ROLE app_eventos). */
export const MARCADOR_DO_PAPEL_DE_PRODUCAO = "producao";
export const PAPEL_DE_ESCRITA = "app_eventos";

export type ModoDeEscrita = "LOCAL" | "TESTE" | "PRODUCAO";

export type AmbienteDeEscrita = Pick<Config, "NODE_ENV" | "EVENTOS_MODO" | "DATABASE_URL"> &
  Partial<ConfigDeEscrita> &
  Partial<Pick<EntradaDasUrls, "DATABASE_URL_LEITURA" | "WORKER_DATABASE_URL" | "EVENTOS_PROCESSO" | "PERMITIR_POSTGRES_ATE_2B" | "faseDeBuild">>;

export type TravaDeEscrita =
  | "MODO_LOCAL"
  | "HOST_LOCAL"
  | "MARCADOR_NO_BANCO"
  | "SERVIDOR_LOCAL"
  | "MODO_TESTE"
  | "MODO_PRODUCAO"
  | "PAPEL_DE_ESCRITA"
  | "MARCADOR_NO_PAPEL"
  | "ATOR";

export type SituacaoDaEscrita = { liberada: true; modo: ModoDeEscrita } | { liberada: false; trava: TravaDeEscrita; motivo: string };

type Fechada = Extract<SituacaoDaEscrita, { liberada: false }>;

const fechada = (trava: TravaDeEscrita, motivo: string): Fechada => ({ liberada: false, trava, motivo });

/** Qual modo a configuração pede (sem conferir nada ainda). Os dois juntos é configuração contraditória. */
export function modoPedido(ambiente: Pick<AmbienteDeEscrita, "EVENTOS_MODO" | "EVENTOS_ESCRITA">): ModoDeEscrita | null | "CONFLITO" {
  const local = ambiente.EVENTOS_MODO === "local";
  const teste = ambiente.EVENTOS_MODO === "teste";
  const producao = ambiente.EVENTOS_ESCRITA === "producao";
  // A demo nunca grava e o teste nunca grava na produção: pedir escrita de produção junto é contraditório (fecha).
  if ((local || teste || ambiente.EVENTOS_MODO === "demo") && producao) return "CONFLITO";
  if (local) return "LOCAL";
  if (teste) return "TESTE";
  if (producao) return "PRODUCAO";
  return null;
}

/** Trava 1 do modo LOCAL: modo local e fora de produção. */
export function verificarModoLocal(ambiente: Pick<AmbienteDeEscrita, "NODE_ENV" | "EVENTOS_MODO">): SituacaoDaEscrita {
  if (ambiente.EVENTOS_MODO !== "local") return fechada("MODO_LOCAL", "EVENTOS_MODO não é local.");
  if (ambiente.NODE_ENV === "production") return fechada("MODO_LOCAL", "NODE_ENV é production.");
  return { liberada: true, modo: "LOCAL" };
}

/**
 * Travas 1 e 2 do modo TESTE: a configuração pede teste e as URLs passam por urls.ts (fora do Supabase, sem desvio,
 * sem DATABASE_URL_ESCRITA). O marcador `teste` no banco é conferido depois (trava 3).
 */
export function verificarModoTeste(ambiente: AmbienteDeEscrita): SituacaoDaEscrita {
  if (ambiente.EVENTOS_MODO !== "teste") return fechada("MODO_TESTE", "EVENTOS_MODO não é teste.");
  const urls = fecharPorUrls(ambiente, "MODO_TESTE");
  if (urls) return urls;
  return { liberada: true, modo: "TESTE" };
}

/** Travas 1 e 2 do modo PRODUCAO no ambiente (o papel e o marcador são conferidos no banco). */
export function verificarModoProducao(ambiente: AmbienteDeEscrita): SituacaoDaEscrita {
  if (ambiente.NODE_ENV !== "production") return fechada("MODO_PRODUCAO", "Escrita em produção só com NODE_ENV=production (next dev nunca grava).");
  if (!ambiente.DATABASE_URL_ESCRITA) return fechada("PAPEL_DE_ESCRITA", "Sem DATABASE_URL_ESCRITA (conexão de escrita no papel app_eventos).");
  const urls = fecharPorUrls(ambiente, "PAPEL_DE_ESCRITA");
  if (urls) return urls;
  return { liberada: true, modo: "PRODUCAO" };
}

/** As quatro URLs, pela regra única. A trava depende do modo; o texto não leva URL, senha nem host. */
function fecharPorUrls(ambiente: AmbienteDeEscrita, trava: TravaDeEscrita): Fechada | null {
  const problema = primeiroProblema(ambiente);
  if (!problema) return null;
  return fechada(trava, problema.motivo);
}

/** Travas 1 e 2 do modo pedido pela configuração. */
export function verificarAmbiente(ambiente: AmbienteDeEscrita): SituacaoDaEscrita {
  const modo = modoPedido(ambiente);
  switch (modo) {
    case null:
      return fechada("MODO_LOCAL", "Nenhum modo de escrita configurado (EVENTOS_MODO=local ou EVENTOS_ESCRITA=producao).");
    case "CONFLITO":
      return fechada("MODO_PRODUCAO", `EVENTOS_MODO=${ambiente.EVENTOS_MODO} e EVENTOS_ESCRITA=producao ao mesmo tempo.`);
    case "LOCAL": {
      const local = verificarModoLocal(ambiente);
      if (!local.liberada) return local;
      const urls = fecharPorUrls(ambiente, "HOST_LOCAL");
      if (urls) return urls;
      return local;
    }
    case "TESTE":
      return verificarModoTeste(ambiente);
    case "PRODUCAO":
      return verificarModoProducao(ambiente);
    default: {
      const desconhecido: never = modo;
      throw new Error(`modo de escrita desconhecido: ${String(desconhecido)}`);
    }
  }
}

/** Trava 3 (LOCAL): o marcador gravado no catálogo do banco (ALTER DATABASE … SET eventos.ambiente). */
export function verificarMarcador(valor: string | null | undefined): SituacaoDaEscrita {
  if (valor === MARCADOR_DO_BANCO_LOCAL) return { liberada: true, modo: "LOCAL" };
  return fechada("MARCADOR_NO_BANCO", "O banco não tem o marcador eventos.ambiente = 'local'.");
}

/** O que o próprio servidor diz da conexão (nada disso vem da URL nem da sessão). */
export type LeituraDoServidor = {
  /** eventos.ambiente gravado para o banco atual (pg_db_role_setting, setrole = 0). */
  marcador: string | null;
  /** eventos.ambiente do papel do login: pg_db_role_setting (setrole = oid do session_user) ou o comentário do papel. */
  marcadorDoPapel?: string | null;
  /** session_user: o papel do login. current_user muda com SET ROLE ou `options=-c role=…` e não serve. */
  papel?: string | null;
  /** inet_server_addr(); nulo = socket Unix. */
  endereco: string | null;
  /** inet_server_port(); nulo = socket Unix. */
  porta: number | null;
};

const ENDERECOS_DE_LOOPBACK = new Set(["127.0.0.1", "::1"]);

/**
 * Trava 3 (LOCAL e PRODUCAO). No LOCAL, porta diferente da configurada denuncia túnel (55432 local → 5432 remoto),
 * e o marcador `producao` no papel recusa (a conexão local caiu num papel da produção).
 * @param portaEsperada porta da DATABASE_URL no modo LOCAL (nula = não conferir).
 */
export function verificarServidor(leitura: LeituraDoServidor, portaEsperada: number | null, modo: ModoDeEscrita = "LOCAL"): SituacaoDaEscrita {
  switch (modo) {
    case "LOCAL": {
      const marcador = verificarMarcador(leitura.marcador);
      if (!marcador.liberada) return marcador;
      if (leitura.marcadorDoPapel === MARCADOR_DO_PAPEL_DE_PRODUCAO) {
        return fechada("MARCADOR_NO_PAPEL", "O papel da conexão tem o marcador de produção.");
      }
      if (leitura.endereco !== null && !ENDERECOS_DE_LOOPBACK.has(leitura.endereco)) {
        return fechada("SERVIDOR_LOCAL", "O servidor do banco não está no endereço de loopback.");
      }
      if (portaEsperada !== null && leitura.porta !== null && leitura.porta !== portaEsperada) {
        return fechada("SERVIDOR_LOCAL", "O servidor responde numa porta diferente da configurada (túnel?).");
      }
      return marcador;
    }
    case "TESTE":
      // O marcador vem do catálogo do banco: só quem montou o banco de teste (banco:teste) o grava.
      if (leitura.marcador !== MARCADOR_DO_BANCO_DE_TESTE) {
        return fechada("MARCADOR_NO_BANCO", "O banco não tem o marcador eventos.ambiente = 'teste'.");
      }
      if (leitura.marcadorDoPapel === MARCADOR_DO_PAPEL_DE_PRODUCAO) {
        return fechada("MARCADOR_NO_PAPEL", "O papel da conexão tem o marcador de produção.");
      }
      return { liberada: true, modo: "TESTE" };
    case "PRODUCAO":
      if (leitura.papel !== PAPEL_DE_ESCRITA) return fechada("PAPEL_DE_ESCRITA", `A conexão de escrita não está no papel ${PAPEL_DE_ESCRITA}.`);
      if (leitura.marcador === MARCADOR_DO_BANCO_LOCAL || leitura.marcador === MARCADOR_DO_BANCO_DE_TESTE) {
        return fechada("MARCADOR_NO_PAPEL", "O banco tem o marcador local ou de teste: não é a produção.");
      }
      if (leitura.marcadorDoPapel !== MARCADOR_DO_PAPEL_DE_PRODUCAO) {
        return fechada("MARCADOR_NO_PAPEL", `O papel ${PAPEL_DE_ESCRITA} não tem o marcador eventos.ambiente = 'producao'.`);
      }
      return { liberada: true, modo: "PRODUCAO" };
    default: {
      const desconhecido: never = modo;
      throw new Error(`modo de escrita desconhecido: ${String(desconhecido)}`);
    }
  }
}

/** Trava 4: quem pede a transação. Em PRODUCAO, só ator de sessão (o "Entrar como" do local nunca grava lá); o visitante da demo, em nenhum. */
export function verificarAtor(modo: ModoDeEscrita, ator: QuemEscreve | null): SituacaoDaEscrita {
  switch (modo) {
    case "LOCAL":
    case "TESTE":
      if (!ator) return fechada("ATOR", "Escrita sem usuário.");
      if (ator.origem === "DEMO") return fechada("ATOR", "O visitante da demo nunca grava.");
      return { liberada: true, modo };
    case "PRODUCAO":
      if (!ator) return fechada("ATOR", "Escrita em produção sem usuário de sessão.");
      if (ator.origem !== "SESSAO") return fechada("ATOR", "Escrita em produção só com login (ator de sessão).");
      return { liberada: true, modo };
    default: {
      const desconhecido: never = modo;
      throw new Error(`modo de escrita desconhecido: ${String(desconhecido)}`);
    }
  }
}

function ambienteAtual(): AmbienteDeEscrita | null {
  try {
    return { ...lerConfig(), ...lerConfigDeEscrita() };
  } catch {
    return null;
  }
}

/** Travas 1 e 2 no ambiente do processo. Configuração inválida conta como fechada. */
export function situacaoDoAmbiente(): SituacaoDaEscrita {
  const ambiente = ambienteAtual();
  if (!ambiente) return fechada("MODO_LOCAL", "Configuração do ambiente inválida.");
  return verificarAmbiente(ambiente);
}

/** Porta do banco configurado, se ele for local (para a trava 3 do modo LOCAL). */
export function portaDoBancoConfigurado(): number | null {
  const ambiente = ambienteAtual();
  return ambiente ? (bancoLocalDaUrl(ambiente.DATABASE_URL)?.porta ?? null) : null;
}

/** URL da conexão de escrita do modo PRODUCAO, já validada (nula fora dele ou com a configuração recusada). */
export function urlDeEscritaDeProducao(): string | null {
  try {
    return urlsDoBanco(entradaDoProcesso()).escrita?.url ?? null;
  } catch {
    return null;
  }
}

/** Demo sem login (docs/10): entra como o visitante, sempre somente leitura. */
export function modoDemo(): boolean {
  const ambiente = ambienteAtual();
  return ambiente?.EVENTOS_MODO === "demo";
}

export function modoLocal(): boolean {
  const ambiente = ambienteAtual();
  return ambiente !== null && verificarModoLocal(ambiente).liberada;
}

/** Ambiente de teste publicado (docs/11), com as travas 1 e 2 dele abertas. */
export function modoDeTeste(): boolean {
  const ambiente = ambienteAtual();
  return ambiente !== null && verificarModoTeste(ambiente).liberada;
}

/**
 * Modos em que se entra pelo "Entrar como" (usuários semeados), sem login real, e em que leitura e escrita usam o
 * mesmo banco: a versão local e o ambiente de teste. O seletor só abre com as travas do banco conferidas.
 */
export function modoComEntrarComo(): boolean {
  return modoLocal() || modoDeTeste();
}

/**
 * Travas 1 e 2, síncrona: serve só para esconder ou desabilitar botões.
 * Quem decide se grava é bancoParaEscrita(), que também confere o servidor e o ator.
 */
export function escritaLiberada(): boolean {
  return situacaoDoAmbiente().liberada;
}
