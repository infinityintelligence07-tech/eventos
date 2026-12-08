import type { Pool } from "pg";
import { cache } from "react";

import { modoComEntrarComo } from "@/core/ambiente";
import { lerConfig } from "@/core/config/leitura";

import { type Aquecimento, manterAquecido } from "./aquecimento";
import { CADASTROS_LEMBRADOS, type CadastrosLembrados, lembrarCadastros } from "./cadastros-lembrados";
import { desligarMemoDeConsultas, novoMemoDeConsultas, PoolComConsultaUnica } from "./consulta-unica";
import { criarDb, type Db, dbSobre } from "./database";
import { AQUECIMENTO, VAGAS } from "./vagas";

// Banco das leituras das telas (docs/09 §6 e M4). Em core/db para os repositórios do módulo (o Calendário, que a
// página chama direto) e os fluxos usarem o mesmo caminho.

/** O cliente do ambiente (modo local e ambiente de teste: leitura e escrita no mesmo pool). */
export async function bancoDoAmbiente(): Promise<Db> {
  // Única exceção à regra de imports no topo (docs/07 §2.2): importar o cliente no topo
  // faria o build do Next exigir DATABASE_URL.
  const { db } = await import("./client");
  return db;
}

// A memória de consultas da renderização em curso (consulta-unica.ts). O cache() do React só lembra dentro de uma
// renderização de Server Components: numa server action, num job ou num teste, cada chamada devolve uma memória nova
// e vazia, ou seja, nada é reaproveitado.
const memoDaRenderizacao = cache(novoMemoDeConsultas);

// Cadastros lembrados entre requisições (cadastros-lembrados.ts). Um só por processo, guardado no globalThis: o Next
// empacota as telas e as server actions em camadas separadas, e cada camada carrega a própria cópia deste módulo.
// Com uma variável comum do módulo, a action que grava apagaria a memória da cópia dela e a tela continuaria lendo
// a outra (visto no teste local: o valor antigo ficava na tela por 30 s).
const CHAVE_DOS_CADASTROS = Symbol.for("eventos.core.db.cadastros-lembrados");
const doProcesso = globalThis as { [CHAVE_DOS_CADASTROS]?: CadastrosLembrados };
const cadastros = (doProcesso[CHAVE_DOS_CADASTROS] ??= lembrarCadastros(CADASTROS_LEMBRADOS));

/**
 * As leituras passam pela fachada: consulta idêntica na mesma renderização vai uma vez só ao banco, e a leitura
 * simples de um cadastro vale por alguns segundos entre requisições.
 */
function leituraSobre(pool: Pool): Db {
  // Nos testes os cadastros não são lembrados: cada teste monta o próprio banco e leria o cadastro do anterior.
  const lembrados = lerConfig().NODE_ENV === "test" ? null : cadastros;
  return dbSobre(new PoolComConsultaUnica(pool, memoDaRenderizacao, lembrados) as unknown as Pool);
}

/**
 * Chamado por quem vai escrever (fluxos/_base). Os cadastros lembrados são apagados (o que for gravado aparece na
 * leitura seguinte). E, se a escrita acontecer no meio de uma renderização, o que ela leu antes deixa de valer e o
 * resto é lido do banco; numa server action não há memória de renderização e essa parte não faz nada.
 */
export function esquecerLeituras(): void {
  cadastros.esquecer();
  desligarMemoDeConsultas(memoDaRenderizacao());
}

let doAmbiente: Db | undefined;
let somenteLeitura: { db: Db; pool: Pool; aquecimento: Aquecimento } | undefined;

/** Pool de leitura, criado uma vez. O boot consulta o session_user aqui; a requisição não. */
export async function poolDaLeitura(): Promise<Pool> {
  if (modoComEntrarComo()) {
    return (await import("./client")).pool;
  }
  if (!somenteLeitura) {
    const { pool } = criarDb(lerConfig().DATABASE_URL, "eventos-web-leitura", { somenteLeitura: true, max: VAGAS.leitura });
    const aquecimento = manterAquecido(pool, { conexoes: AQUECIMENTO.leitura, intervaloMs: AQUECIMENTO.intervaloMs, janelaDeUsoMs: AQUECIMENTO.janelaDeUsoMs });
    somenteLeitura = { db: leituraSobre(pool), pool, aquecimento };
  }
  return somenteLeitura.pool;
}

/**
 * Leitura não tem trava (o Calendário lê a produção). Fora do modo local, o pool é próprio e toda transação nasce
 * somente leitura; o papel app_eventos_leitura também é configurado assim no banco. Toda requisição do time passa por
 * aqui (o ator é lido deste banco), e é isso que mantém o aquecimento ligado.
 */
export async function bancoParaLeitura(): Promise<Db> {
  if (modoComEntrarComo()) {
    // Modo local e ambiente de teste: o mesmo pool do ambiente (leitura e escrita juntas), com a mesma fachada da produção na frente.
    doAmbiente ??= leituraSobre(await poolDaLeitura());
    return doAmbiente;
  }
  await poolDaLeitura();
  somenteLeitura!.aquecimento.usado();
  return somenteLeitura!.db;
}
