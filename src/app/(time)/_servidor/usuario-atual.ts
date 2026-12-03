import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";

import { modoComEntrarComo, modoDemo } from "@/core/ambiente";
import {
  type Ator,
  type AtorSdc,
  ATOR_DA_DEMO,
  COOKIE_ATOR_LOCAL,
  COOKIE_SESSAO,
  criarSupabaseDoServidor,
  lerSessao,
  resolverAcessoPorEmail,
  resolverAcessoPorId,
  resolverAtorPorEmail,
  segredoDaSessao,
  sessaoAutenticadaPeloGoogle,
  usuarioDoCookieLocal,
} from "@/core/auth";
import { type Permissao, pode } from "@/core/autorizacao";
import { bancoParaLeitura, situacaoDaEscrita } from "@/fluxos/_base";
import type { IdentidadeDaSessao } from "@/fluxos/pessoas";

export type { Ator, PerfilDoEventos } from "@/core/auth";

// Quem está usando o app (docs/09 §3). Login real pelo Supabase (Google) ou com e-mail e senha do IAM Control (cookie
// assinado, docs/10); no modo local, "Entrar como" (cookie eventos_ator_local),
// que só vale com as três travas do banco local abertas. Resolvido do banco a cada requisição (cache só dentro dela).

export type SituacaoDoAtor =
  | { situacao: "OK"; ator: Ator }
  /** Sem sessão: `destino` é a tela de entrada do ambiente. */
  | { situacao: "SEM_SESSAO"; destino: "/login" | "/entrar-local" }
  /** Sessão válida sem core.usuario ativo: sai da sessão e volta ao login com aviso. */
  | { situacao: "SEM_CADASTRO" }
  | { situacao: "SEM_PERFIL"; email: string }
  /**
   * Alguém da SDC (ativo em eventos.acesso_sdc e que não é do time). NÃO é um ator do time: `obterAtor()` devolve nulo
   * e `exigirAtor()` manda para /sdc, então nenhuma página nem action do time aceita esta situação.
   */
  | { situacao: "SDC"; sdc: AtorSdc };

/**
 * Modo local ou ambiente de teste com as travas abertas (a mesma decisão da guarda de escrita, inclusive o marcador no
 * banco): só assim o "Entrar como" existe e o cookie dele vale.
 */
export async function entradaLocalLiberada(): Promise<boolean> {
  if (!modoComEntrarComo()) return false;
  return (await situacaoDaEscrita()).liberada;
}

async function situacaoLocal(): Promise<SituacaoDoAtor> {
  if (!(await entradaLocalLiberada())) return { situacao: "SEM_SESSAO", destino: "/login" };
  const usuarioId = usuarioDoCookieLocal((await cookies()).get(COOKIE_ATOR_LOCAL)?.value);
  if (!usuarioId) return { situacao: "SEM_SESSAO", destino: "/entrar-local" };
  const resolucao = await resolverAcessoPorId(usuarioId, await bancoParaLeitura());
  return resolucao.situacao === "SEM_CADASTRO" ? { situacao: "SEM_SESSAO", destino: "/entrar-local" } : resolucao;
}

/** Login com e-mail e senha do IAM Control: nulo = sem essa sessão (ou desligada), segue para a do Google. */
async function situacaoDaSessaoPropria(): Promise<SituacaoDoAtor | null> {
  const segredo = segredoDaSessao();
  if (!segredo) return null;
  const email = lerSessao((await cookies()).get(COOKIE_SESSAO)?.value, segredo, new Date());
  if (!email) return null;
  return resolverAtorPorEmail(email, await bancoParaLeitura());
}

/**
 * A sessão do Supabase (login com Google), conferida no Supabase Auth: getUser() vai pela rede e o Auth confere a
 * assinatura, a validade e se a sessão não foi encerrada; o e-mail confirmado e as identidades vêm dessa resposta, não
 * do cookie. É a ÚNICA ida ao Auth da requisição (docs/09 §2.3): o middleware não pergunta, cache() junta as leituras
 * da mesma renderização e o cliente (criarSupabaseDoServidor) reaproveita a resposta entre a action e a tela que ela
 * redesenha. Nulo = sem sessão válida, ou login não configurado.
 */
const sessaoDoSupabase = cache(async () => {
  const supabase = await criarSupabaseDoServidor();
  if (!supabase) return null;
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  return error || !user ? null : { supabase, user };
});

async function situacaoDaSessao(): Promise<SituacaoDoAtor> {
  const propria = await situacaoDaSessaoPropria();
  if (propria) return propria;
  const sessao = await sessaoDoSupabase();
  if (!sessao) return { situacao: "SEM_SESSAO", destino: "/login" };
  const { supabase, user } = sessao;
  // O Google confirma o e-mail; sem confirmação, o e-mail não identifica ninguém.
  if (!user.email || !user.email_confirmed_at) return { situacao: "SEM_CADASTRO" };
  // Só aqui a lista da SDC é consultada, só para e-mail que não é de ninguém da IAM e só se ESTA sessão foi autenticada
  // pelo Google (docs/09 §15.2). As claims vêm de getClaims(), que confere o token (com a chave pública do projeto ou,
  // se a chave for simétrica, com um getUser() do mesmo token, que não vai de novo pela rede); erro = não é SDC.
  return resolverAcessoPorEmail(user.email, await bancoParaLeitura(), {
    pelaContaGoogle: async () => {
      try {
        const { data, error: erroDasClaims } = await supabase.auth.getClaims();
        return !erroDasClaims && sessaoAutenticadaPeloGoogle(user, data?.claims);
      } catch {
        return false;
      }
    },
  });
}

/**
 * Quem está logado, sem exigir perfil do Eventos (para "Meu cadastro", docs/10): o e-mail da sessão (senha ou Google) ou,
 * no modo local, o usuário do "Entrar como". Nulo = sem sessão (ou demo, que não tem pessoa).
 */
export const identidadeDaSessao = cache(async (): Promise<{ identidade: IdentidadeDaSessao; origem: "SESSAO" | "LOCAL" } | null> => {
  if (modoDemo()) return null;
  if (modoComEntrarComo()) {
    if (!(await entradaLocalLiberada())) return null;
    const usuarioId = usuarioDoCookieLocal((await cookies()).get(COOKIE_ATOR_LOCAL)?.value);
    return usuarioId ? { identidade: { usuarioId }, origem: "LOCAL" } : null;
  }
  const segredo = segredoDaSessao();
  const daSenha = segredo ? lerSessao((await cookies()).get(COOKIE_SESSAO)?.value, segredo, new Date()) : null;
  if (daSenha) return { identidade: { email: daSenha }, origem: "SESSAO" };
  const user = (await sessaoDoSupabase())?.user;
  if (!user?.email || !user.email_confirmed_at) return null;
  return { identidade: { email: user.email }, origem: "SESSAO" };
});

/** Uma vez por requisição. */
export const situacaoDoAtor = cache(async (): Promise<SituacaoDoAtor> => {
  if (modoDemo()) return { situacao: "OK", ator: ATOR_DA_DEMO };
  return modoComEntrarComo() ? situacaoLocal() : situacaoDaSessao();
});

/** Contrato com a autorização (docs/09 §3.2, `atorDaRequisicao`): nulo = sem sessão, sem cadastro ou sem perfil do Eventos. */
export async function obterAtor(): Promise<Ator | null> {
  const atual = await situacaoDoAtor();
  return atual.situacao === "OK" ? atual.ator : null;
}

/** Para o layout do (time): sem ator, leva à tela certa. Nada do Eventos é lido antes desta decisão. */
export async function exigirAtor(): Promise<Ator> {
  const atual = await situacaoDoAtor();
  switch (atual.situacao) {
    case "OK":
      return atual.ator;
    case "SEM_SESSAO":
      redirect(atual.destino);
    case "SEM_CADASTRO":
      // Server Component não apaga cookie: /auth/encerrar envia o POST que encerra a sessão.
      redirect("/auth/encerrar?motivo=sem-cadastro");
    case "SEM_PERFIL":
      redirect("/sem-acesso");
    case "SDC":
      // A SDC nunca entra nas telas do time: o lugar dela é a área própria.
      redirect("/sdc");
    default: {
      const desconhecida: never = atual;
      throw new Error(`situação do ator desconhecida: ${JSON.stringify(desconhecida)}`);
    }
  }
}

/**
 * Para as páginas esconderem o que o ator não pode fazer (camada 1 da autorização, docs/09 §4.1). Só esconde:
 * quem decide é executarAcao, que confere a permissão de novo.
 */
export async function permissoesDoAtor<P extends Permissao>(...permissoes: P[]): Promise<Record<P, boolean>> {
  const ator = await exigirAtor();
  return Object.fromEntries(permissoes.map((permissao) => [permissao, pode(ator, permissao)])) as Record<P, boolean>;
}
