import { z } from "zod";

// Entradas das server actions da escala (docs/07 §6.2 e §6.8). Reaproveitadas nos testes.

const id = z.uuid("Identificador inválido.");
const textoOpcional = (maximo: number) =>
  z
    .string()
    .trim()
    .max(maximo, `Use até ${maximo} caracteres.`)
    .optional()
    .transform((texto) => (texto ? texto : undefined));
const quantidadeDeVagas = z.coerce
  .number({ error: "Informe um número." })
  .int("Use um número inteiro.")
  .min(1, "Informe pelo menos 1 vaga.")
  .max(500, "Use até 500 vagas.");

export const confirmarVagasSchema = z.object({
  eventoId: id,
  linhas: z.array(z.object({ escalaId: id, quantidade: quantidadeDeVagas })).min(1, "Nenhuma função para confirmar.").max(100, "Até 100 funções."),
});

/** Muda o número sem confirmar (desfaz a confirmação, se havia). */
export const alterarVagasSchema = z.object({ eventoId: id, escalaId: id, quantidade: quantidadeDeVagas });

// Sem "dia" (Vitor, 26/11/2026): a função acrescentada vale para o evento inteiro, com o mesmo número de vagas.
export const adicionarVagaManualSchema = z.object({ eventoId: id, funcaoId: id, quantidade: quantidadeDeVagas });

/** Função digitada da regra (Staff do Confronto): cria a linha já com o número confirmado. */
export const definirVagaDigitadaSchema = z.object({ eventoId: id, funcao: z.string().regex(/^[A-Z0-9_]{2,30}$/, "Função inválida."), quantidade: quantidadeDeVagas });

export const removerVagaManualSchema = z.object({ eventoId: id, escalaId: id });

export const porNaVagaSchema = z.object({
  eventoId: id,
  escalaId: id,
  pessoaId: id,
  sugestaoScore: z.coerce.number().min(0).max(9999).optional(),
  /** "sim": a pessoa entra já marcada como Avião, na trilha com voo. */
  deAviao: z
    .literal("sim")
    .optional()
    .transform((valor) => valor === "sim"),
});

export const tirarDaVagaSchema = z.object({ eventoId: id, convocacaoId: id });

/** Valores do CHECK convocacao_deslocamento_check (Moto, A pé e Não se aplica saíram na migration 0013). */
export const DESLOCAMENTOS = ["CARRO_PROPRIO", "CARONA", "CARRO_IAM", "UBER", "ONIBUS", "VOO"] as const;
export type Deslocamento = (typeof DESLOCAMENTOS)[number];

/** Um campo por envio: o formulário diz qual mudou, e os outros ficam como estão. */
export const CAMPOS_DA_CONVOCACAO = ["deslocamento", "montagem", "hotel"] as const;
export type CampoDaConvocacao = (typeof CAMPOS_DA_CONVOCACAO)[number];

export const atualizarConvocacaoSchema = z.object({
  eventoId: id,
  convocacaoId: id,
  campo: z.enum(CAMPOS_DA_CONVOCACAO).default("deslocamento"),
  /** Ausente = "Não definido". */
  deslocamento: z.enum(DESLOCAMENTOS).optional(),
  /** Caixa de seleção: só chega quando marcada. */
  montagem: z
    .literal("sim")
    .optional()
    .transform((valor) => valor === "sim"),
  /** Caixa de seleção "precisa de hotel": só chega quando marcada. */
  hotel: z
    .literal("sim")
    .optional()
    .transform((valor) => valor === "sim"),
});

export type MudancaDaConvocacao =
  | { campo: "deslocamento"; deslocamento: Deslocamento | null }
  | { campo: "montagem"; montagem: boolean }
  | { campo: "hotel"; precisaHotel: boolean };

export function mudancaDaConvocacao(dados: z.output<typeof atualizarConvocacaoSchema>): MudancaDaConvocacao {
  switch (dados.campo) {
    case "deslocamento":
      return { campo: "deslocamento", deslocamento: dados.deslocamento ?? null };
    case "montagem":
      return { campo: "montagem", montagem: dados.montagem };
    case "hotel":
      return { campo: "hotel", precisaHotel: dados.hotel };
    default: {
      const desconhecido: never = dados.campo;
      throw new Error(`campo da convocação desconhecido: ${String(desconhecido)}`);
    }
  }
}

export const enviarParaAprovacaoSchema = z.object({ eventoId: id, statusEsperado: z.enum(["RASCUNHO", "DEVOLVIDA"]) });

export const aprovarEscalaSchema = z.object({ eventoId: id });

export const devolverEscalaSchema = z.object({ eventoId: id, comentario: textoOpcional(1000) });

// Por trilha (docs/07 §4.10). Não aprovar pede o motivo: quem montou precisa saber o que corrigir.
const tipoDaTrilha = z.enum(["COM_VOO", "SEM_VOO"]);

export const enviarTrilhaSchema = z.object({ eventoId: id, tipo: tipoDaTrilha, statusEsperado: z.enum(["EM_MONTAGEM", "DEVOLVIDA"]) });

export const aprovarTrilhaSchema = z.object({ eventoId: id, tipo: tipoDaTrilha });

export const devolverTrilhaSchema = z.object({
  eventoId: id,
  tipo: tipoDaTrilha,
  motivo: z.string({ error: "Escreva o motivo." }).trim().min(3, "Escreva o motivo para não aprovar.").max(500, "Use até 500 caracteres."),
});

export const reabrirTrilhaSchema = z.object({
  eventoId: id,
  tipo: tipoDaTrilha,
  // Obrigatório desde a fase 6: fica no histórico e vai no aviso para o time.
  motivo: z.string({ error: "Escreva o motivo." }).trim().min(3, "Escreva o motivo para reabrir.").max(1000, "Use até 1.000 caracteres."),
});

export const reabrirEscalaSchema = z.object({
  eventoId: id,
  statusEsperado: z.enum(["APROVADA", "COMUNICADA"]),
  motivo: textoOpcional(1000),
});

export const registrarRespostaDoStaffSchema = z
  .object({
    eventoId: id,
    convocacaoId: id,
    resposta: z.enum(["ACEITA", "RECUSADA"], { error: "Escolha Confirmou ou Não pode." }),
    motivoRecusa: textoOpcional(500),
  })
  .transform((entrada) => (entrada.resposta === "ACEITA" ? { ...entrada, motivoRecusa: undefined } : entrada));

const codigoDaFuncao = z.string().regex(/^[A-Z0-9_]{2,30}$/, "Escolha a função.");

const linhaDaRegraSchema = z.discriminatedUnion("modo", [
  z.object({ funcao: codigoDaFuncao, modo: z.literal("FIXO"), quantidade: z.coerce.number().int("Use um número inteiro.").min(0).max(500) }),
  z.object({ funcao: codigoDaFuncao, modo: z.literal("POR_PUBLICO"), cada: z.coerce.number().int("Use um número inteiro.").min(1, "Informe pelo menos 1.").max(10000) }),
  z.object({ funcao: codigoDaFuncao, modo: z.literal("POR_FILA"), cada: z.coerce.number().int("Use um número inteiro.").min(1, "Informe pelo menos 1.").max(10000) }),
  z.object({
    funcao: codigoDaFuncao,
    modo: z.literal("POR_FUNCAO"),
    multiplicador: z.coerce.number().int("Use um número inteiro.").min(1).max(50),
    base: z.string().regex(/^[A-Z0-9_]{2,30}$/, "Escolha a função de base."),
  }),
  z.object({ funcao: codigoDaFuncao, modo: z.literal("DIGITADO") }),
  z.object({ funcao: codigoDaFuncao, modo: z.literal("PERSONALIZADA"), formula: z.string().min(1).max(500, "Use até 500 caracteres.") }),
]);

export const salvarRegraDeVagasSchema = z.object({
  tipoEventoId: id,
  funcoes: z.array(linhaDaRegraSchema).max(50, "Até 50 funções.").default([]),
});

export const recalcularVagasDoTipoSchema = z.object({ tipoEventoId: id });

/**
 * Códigos marcados na tela. Ausente = nenhuma função marcada (lista vazia válida).
 * Formato, código inativo e o teto de 80 são recusa do domínio, com trilha. O teto daqui só corta um payload enorme.
 */
export const salvarFuncoesHabilitadasSchema = z.object({
  tipoEventoId: id,
  codigos: z.array(z.string().max(80)).max(400).default([]),
});
