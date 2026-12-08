import { bancoParaLeitura } from "@/fluxos/_base";
import { compararFuncoes, ordenarFuncoes } from "@/modules/escala";
import {
  comPendencias,
  criarConsultaPessoas,
  type FichaDaPessoa,
  filtrarStaff,
  type FiltrosDaLista,
  type ItemDoHistorico,
  lerBooleanosAtuais,
  type OpcoesDePessoas,
  type PendenciaDoCadastro,
  type StaffComPendencias,
} from "@/modules/pessoas";

const FORMATO_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type ListaDePessoas = {
  pessoas: StaffComPendencias[];
  /** Total do staff cadastrado (sem filtro), para distinguir "vazio de verdade" de "vazio por filtro". */
  totalDoStaff: number;
  opcoes: OpcoesDePessoas;
};

function comFuncoesNaOrdem<T extends { funcoes: { codigo: string; nome: string }[] }>(pessoa: T): T {
  return { ...pessoa, funcoes: ordenarFuncoes(pessoa.funcoes) };
}

function historicoNaOrdem(historico: (ItemDoHistorico & { codigo: string | null })[]): ItemDoHistorico[] {
  return [...historico]
    .sort(
      (a, b) =>
        b.dataInicio.localeCompare(a.dataInicio) ||
        compararFuncoes({ codigo: a.codigo, nome: a.funcao ?? "" }, { codigo: b.codigo, nome: b.funcao ?? "" }) ||
        a.convocacaoId.localeCompare(b.convocacaoId),
    )
    .map((item) => ({
      convocacaoId: item.convocacaoId,
      eventoId: item.eventoId,
      eventoCodigo: item.eventoCodigo,
      eventoNome: item.eventoNome,
      dataInicio: item.dataInicio,
      dataFim: item.dataFim,
      funcao: item.funcao,
      situacao: item.situacao,
      respondidaEm: item.respondidaEm,
      registradoPor: item.registradoPor,
      presenca: item.presenca,
    }));
}

export async function listarPessoas(filtros: FiltrosDaLista, agora: Date): Promise<ListaDePessoas> {
  const consulta = criarConsultaPessoas(await bancoParaLeitura());
  const [staff, opcoes] = await Promise.all([consulta.listarStaff(agora), consulta.opcoes()]);
  return {
    pessoas: filtrarStaff(staff, filtros).map(comFuncoesNaOrdem),
    totalDoStaff: staff.length,
    opcoes: { ...opcoes, funcoes: ordenarFuncoes(opcoes.funcoes) },
  };
}

export type PessoaCarregada = FichaDaPessoa & {
  pendencias: PendenciaDoCadastro[];
  historico: ItemDoHistorico[];
  funcoesDisponiveis: OpcoesDePessoas["funcoes"];
};

/** Os três sim/não como estão no banco, para o 409 atualizar o `antes`. Nulo = não é staff. */
export async function valoresAtuaisDosBooleanos(pessoaId: string) {
  if (!FORMATO_UUID.test(pessoaId)) return null;
  return lerBooleanosAtuais(await bancoParaLeitura(), pessoaId);
}

/** Nulo = não existe ou não é staff (sem pessoa_evento). */
export async function carregarPessoa(pessoaId: string, agora: Date): Promise<PessoaCarregada | null> {
  if (!FORMATO_UUID.test(pessoaId)) return null;
  const consulta = criarConsultaPessoas(await bancoParaLeitura());
  const ficha = await consulta.ficha(pessoaId, agora);
  if (!ficha) return null;
  const [historico, opcoes] = await Promise.all([consulta.historico(pessoaId), consulta.opcoes()]);
  return {
    ...ficha,
    funcoes: ordenarFuncoes(ficha.funcoes),
    pendencias: comPendencias(ficha).pendencias,
    historico: historicoNaOrdem(historico),
    funcoesDisponiveis: ordenarFuncoes(opcoes.funcoes),
  };
}
