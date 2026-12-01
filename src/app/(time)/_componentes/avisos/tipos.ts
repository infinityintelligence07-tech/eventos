import type { TipoDeAviso } from "@/modules/avisos";

import type { ResultadoAcao } from "../ui/resultado-acao";

/** O aviso pronto para a tela (montado no servidor: o navegador não faz conta de fuso). */
export type AvisoNaTela = { id: string; tipo: TipoDeAviso; titulo: string; detalhe: string; lido: boolean; acao: string; grupo: "Hoje" | "Ontem" | "Antes"; quando: string };

export type AcaoDeAviso = (estado: ResultadoAcao, form: FormData) => Promise<ResultadoAcao>;
