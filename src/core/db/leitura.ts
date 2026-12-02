import { modoLocal } from "@/core/ambiente";
import { lerConfig } from "@/core/config/leitura";

import { type Aquecimento, manterAquecido } from "./aquecimento";
import { criarDb, type Db } from "./database";
import { AQUECIMENTO, VAGAS } from "./vagas";

// Banco das leituras das telas (docs/09 §6 e M4). Em core/db para os repositórios do módulo (o Calendário, que a
// página chama direto) e os fluxos usarem o mesmo caminho.

/** O cliente do ambiente (modo local: leitura e escrita no mesmo pool). */
export async function bancoDoAmbiente(): Promise<Db> {
  // Única exceção à regra de imports no topo (docs/07 §2.2): importar o cliente no topo
  // faria o build do Next exigir DATABASE_URL.
  const { db } = await import("./client");
  return db;
}

let somenteLeitura: { db: Db; aquecimento: Aquecimento } | undefined;

/**
 * Leitura não tem trava (o Calendário lê a produção). Fora do modo local, o pool é próprio e toda transação nasce
 * somente leitura; o papel app_eventos_leitura também é configurado assim no banco. Toda requisição do time passa por
 * aqui (o ator é lido deste banco), e é isso que mantém o aquecimento ligado.
 */
export async function bancoParaLeitura(): Promise<Db> {
  if (modoLocal()) return bancoDoAmbiente();
  if (!somenteLeitura) {
    const { db, pool } = criarDb(lerConfig().DATABASE_URL, "eventos-web-leitura", { somenteLeitura: true, max: VAGAS.leitura });
    const aquecimento = manterAquecido(pool, { conexoes: AQUECIMENTO.leitura, intervaloMs: AQUECIMENTO.intervaloMs, janelaDeUsoMs: AQUECIMENTO.janelaDeUsoMs });
    somenteLeitura = { db, aquecimento };
  }
  somenteLeitura.aquecimento.usado();
  return somenteLeitura.db;
}
