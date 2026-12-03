import type { Ator } from "./ator";

/**
 * Quem, do time, enxerga a tela da agência como ela é (menu "Visão da agência", só leitura): serve para conferir se os
 * pedidos de voo e de hospedagem estão chegando lá. É uma lista de pessoas, não um perfil: core.usuario.id de cada uma.
 */
const QUEM_VE_A_AGENCIA: ReadonlySet<string> = new Set([
  "01a1c1a0-fdd0-71c5-8c6f-f2b2d15bb328", // Vitor Guedes
  "01a1c56f-7301-7027-81d5-09c6ff184898", // Vitor Guedes (segunda conta)
  "01a1c56f-90d7-749a-8f5f-6eebb72c75b6", // Tiago Fiel
]);

/** No "Entrar como" (máquina de quem desenvolve e ambiente de teste) todo ator vê, para dar para conferir a tela. */
export function veAVisaoDaAgencia(ator: Pick<Ator, "usuarioId" | "origem">): boolean {
  return ator.origem === "LOCAL" || QUEM_VE_A_AGENCIA.has(ator.usuarioId);
}
