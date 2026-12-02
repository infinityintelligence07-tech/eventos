import { bancoParaLeitura } from "@/fluxos/_base";
import { carregarResumoDoEvento } from "@/fluxos/eventos";
import { quemEstaSemDadosDeVoo } from "@/fluxos/logistica";
import { type EtapasDoEvento, etapasDoEvento, type FrenteDaEscala } from "@/modules/escala";

import { carregarConclusaoDoEvento } from "./conclusao";
import { carregarTrilhasDoEvento, type TrilhaDoEvento } from "./trilhas";

// A trilha em etapas do evento (docs/07 §4.18): junta o que cada parte do sistema já sabe e devolve o passo a passo.
// Só leitura: nenhuma etapa é gravada.

export type EtapasCarregadas = EtapasDoEvento & { eventoId: string; hoje: string };

function frente(trilha: TrilhaDoEvento, hoje: string): FrenteDaEscala {
  return {
    status: trilha.status,
    pessoas: trilha.pessoas,
    liberacao: trilha.marcos.liberacao,
    liberada: hoje >= trilha.marcos.liberacao,
    pendencia: trilha.pendencia,
    enviadaNoDia: trilha.envio?.dia ?? null,
    aprovadaNoDia: trilha.aprovacao?.dia ?? null,
  };
}

/** Nulo = evento não encontrado, ou Masterclass (não tem trilha: a escala é concluída por quem monta). */
export async function carregarEtapasDoEvento(eventoId: string, agora: Date): Promise<EtapasCarregadas | null> {
  const asTrilhas = carregarTrilhasDoEvento(eventoId, agora);
  // Quem está sem dados de voo só depende da trilha com voo: começa assim que ela chega, sem esperar o resto.
  const osSemDadosDeVoo = asTrilhas.then(async (carregadas) => {
    const deAviao = carregadas?.trilhas.find((trilha) => trilha.tipo === "COM_VOO");
    return deAviao?.aplicavel && deAviao.pessoas > 0 ? (await quemEstaSemDadosDeVoo(await bancoParaLeitura(), eventoId)).length : 0;
  });
  const [resumo, trilhas, conclusao, semDadosDeVoo] = await Promise.all([carregarResumoDoEvento(eventoId), asTrilhas, carregarConclusaoDoEvento(eventoId), osSemDadosDeVoo]);
  if (!resumo || !trilhas || !conclusao || trilhas.trilhas.length === 0) return null;
  const comVoo = trilhas.trilhas.find((trilha) => trilha.tipo === "COM_VOO");
  const semVoo = trilhas.trilhas.find((trilha) => trilha.tipo === "SEM_VOO");
  if (!semVoo) return null;
  const envio = resumo.vagas.envio;

  return {
    eventoId,
    hoje: trilhas.hoje,
    ...etapasDoEvento({
      vagas: { total: resumo.vagas.vagas, faltam: envio.pode ? [] : envio.motivos },
      aviao: comVoo?.aplicavel ? { ...frente(comVoo, trilhas.hoje), semDadosDeVoo } : null,
      local: { ...frente(semVoo, trilhas.hoje), vagasAbertas: resumo.vagas.vagasAbertas, semDeslocamento: trilhas.semClassificacao },
      voos: { deAviao: conclusao.voos.deAviao, emitidos: conclusao.voos.emitidos },
      comunicada: resumo.evento.statusEscala === "COMUNICADA",
      hotel: conclusao.hotel,
    }),
  };
}
