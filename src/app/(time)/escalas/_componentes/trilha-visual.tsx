import { CarFront, CircleCheck, Clock, Hourglass, Minus, Pencil, Plane, Undo2 } from "lucide-react";

import type { EstadoDaTrilha, SituacaoDePrazo, TipoDaTrilha } from "@/modules/escala";

import { Chip, type TomDoChip } from "../../_componentes/ui/situacao";

// Como as duas frentes da escala aparecem (docs/08 §6.2 e §6.3): nome, ícone, estado e prazo. Na tela elas se chamam
// "Escala de avião" e "Escala"; "trilha" é o caminho de etapas do evento. Sem estado do navegador:
// serve tanto às páginas quanto aos componentes do navegador. De @/modules/escala só entram tipos.

export const NOME_DA_TRILHA: Record<TipoDaTrilha, string> = { COM_VOO: "Escala de avião", SEM_VOO: "Escala" };
export const QUEM_E_DA_TRILHA: Record<TipoDaTrilha, string> = { COM_VOO: "Quem vai de avião", SEM_VOO: "Quem não vai de avião" };

export function IconeDaTrilha({ tipo, size = 18 }: { tipo: TipoDaTrilha; size?: number }) {
  return tipo === "COM_VOO" ? <Plane size={size} aria-hidden /> : <CarFront size={size} aria-hidden />;
}

/** Selo com o nome da frente ("Escala de avião"), para listas em que as duas aparecem misturadas. */
export function SeloDaTrilha({ tipo }: { tipo: TipoDaTrilha }) {
  return (
    <Chip tom="informacao" icone={<IconeDaTrilha tipo={tipo} size={14} />}>
      {NOME_DA_TRILHA[tipo]}
    </Chip>
  );
}

const ESTADO: Record<EstadoDaTrilha, { rotulo: string; tom: TomDoChip }> = {
  NAO_SE_APLICA: { rotulo: "Não se aplica", tom: "neutro" },
  AGUARDANDO_LIBERACAO: { rotulo: "Aguardando liberação", tom: "neutro" },
  PENDENTE_DE_CRIACAO: { rotulo: "A montar", tom: "atencao" },
  EM_PREENCHIMENTO: { rotulo: "Em preenchimento", tom: "atencao" },
  AGUARDANDO_APROVACAO: { rotulo: "Aguardando aprovação", tom: "informacao" },
  DEVOLVIDA: { rotulo: "Não aprovada", tom: "perigo" },
  APROVADA: { rotulo: "Aprovada", tom: "sucesso" },
};

function iconeDoEstado(estado: EstadoDaTrilha) {
  switch (estado) {
    case "NAO_SE_APLICA":
      return <Minus size={14} aria-hidden />;
    case "AGUARDANDO_LIBERACAO":
    case "AGUARDANDO_APROVACAO":
      return <Hourglass size={14} aria-hidden />;
    case "PENDENTE_DE_CRIACAO":
    case "EM_PREENCHIMENTO":
      return <Pencil size={14} aria-hidden />;
    case "DEVOLVIDA":
      return <Undo2 size={14} aria-hidden />;
    case "APROVADA":
      return <CircleCheck size={14} aria-hidden />;
    default: {
      const desconhecido: never = estado;
      throw new Error(`estado de trilha desconhecido: ${String(desconhecido)}`);
    }
  }
}

export function ChipDoEstado({ estado }: { estado: EstadoDaTrilha }) {
  return (
    <Chip tom={ESTADO[estado].tom} icone={iconeDoEstado(estado)}>
      {ESTADO[estado].rotulo}
    </Chip>
  );
}

/** "em 3 dias", "amanhã", "hoje", "atrasado há 2 dias". `dias` negativo = atraso. */
export function textoDosDias(dias: number): string {
  if (dias < 0) return dias === -1 ? "atrasado há 1 dia" : `atrasado há ${-dias} dias`;
  if (dias === 0) return "hoje";
  return dias === 1 ? "amanhã" : `em ${dias} dias`;
}

const TOM_DO_PRAZO: Record<SituacaoDePrazo, TomDoChip> = { NO_PRAZO: "neutro", ATENCAO: "atencao", ATRASADO: "perigo" };

/** Prazo de uma etapa que falta: a cor reforça, o texto diz (cinza no prazo, laranja atenção, vermelho atrasado). */
export function ChipDoPrazo({ rotulo, dias, situacao }: { rotulo?: string; dias: number; situacao: SituacaoDePrazo }) {
  return (
    <Chip tom={TOM_DO_PRAZO[situacao]} icone={<Clock size={14} aria-hidden />}>
      {rotulo ? `${rotulo} · ` : ""}
      {textoDosDias(dias)}
    </Chip>
  );
}

/** Etapa já feita: no prazo (azul, concluído) ou com atraso, que continua aparecendo depois de resolvido. */
export function ChipDaEtapaFeita({ noPrazo, diasDeAtraso }: { noPrazo: boolean; diasDeAtraso: number }) {
  if (noPrazo) return <Chip tom="informacao">no prazo</Chip>;
  return <Chip tom="atencao">{diasDeAtraso === 1 ? "com 1 dia de atraso" : `com ${diasDeAtraso} dias de atraso`}</Chip>;
}
