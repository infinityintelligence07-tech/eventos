import { Check, Clock, CircleCheck } from "lucide-react";
import Link from "next/link";

import type { ConclusaoDoEvento } from "@/fluxos/escalas";

import { Cartao } from "../../../_componentes/ui/cartao";
import { Chip } from "../../../_componentes/ui/situacao";

// "Escala e logística" no Resumo do evento (docs/08 §5, docs/07 §4.11): o evento fica concluído com as trilhas
// aprovadas, os voos emitidos e o hotel reservado. Cada linha diz o que falta e leva para onde se resolve.

const NOME_DA_TRILHA = { COM_VOO: "com voo", SEM_VOO: "sem voo" } as const;

function Marcador({ feito }: { feito: boolean }) {
  return feito ? (
    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--ds-green-deep)] text-white">
      <Check size={13} strokeWidth={3} aria-hidden />
    </span>
  ) : (
    <span className="h-5 w-5 shrink-0 rounded-full border-2 border-[var(--ds-separator)] bg-[var(--ds-surface)]" />
  );
}

function textoDaEscala({ escala }: ConclusaoDoEvento, masterclass: boolean): string {
  if (escala.aprovada) return masterclass ? "Escala concluída." : "As trilhas estão aprovadas.";
  if (masterclass) return "Falta concluir a escala.";
  return `Falta aprovar a trilha ${escala.faltam.map((tipo) => NOME_DA_TRILHA[tipo]).join(" e a trilha ")}.`;
}

function textoDosVoos({ voos }: ConclusaoDoEvento): string {
  if (voos.deAviao === 0) return "Ninguém da escala vai de avião.";
  if (voos.ok) return voos.deAviao === 1 ? "O voo de quem vai de avião está emitido." : `Os ${voos.deAviao} voos estão emitidos.`;
  return `${voos.emitidos} de ${voos.deAviao} ${voos.deAviao === 1 ? "voo emitido" : "voos emitidos"}. Falta a agência emitir os demais.`;
}

function textoDoHotel({ hotel }: ConclusaoDoEvento): string {
  if (hotel.naoSeAplica) return hotel.precisam === 0 ? "Ninguém precisa de hotel." : "Evento marcado como sem hospedagem.";
  const pessoas = hotel.precisam === 1 ? "1 pessoa precisa" : `${hotel.precisam} pessoas precisam`;
  if (hotel.ok) return `${pessoas} de hotel e todas têm reserva registrada pela agência.`;
  return `${pessoas} de hotel; ${hotel.comReserva} com reserva registrada pela agência.`;
}

export function EscalaELogistica({ eventoId, conclusao, masterclass, className = "" }: { eventoId: string; conclusao: ConclusaoDoEvento; masterclass: boolean; className?: string }) {
  const itens = [
    { nome: "Escala", feito: conclusao.escala.aprovada, texto: textoDaEscala(conclusao, masterclass), link: "Ver escala", href: `/eventos/${eventoId}/escala` },
    { nome: "Voos", feito: conclusao.voos.ok, texto: textoDosVoos(conclusao), link: "Ver voos", href: `/logistica/voos?evento=${eventoId}` },
    { nome: "Hotel", feito: conclusao.hotel.ok, texto: textoDoHotel(conclusao), link: "Ver hospedagem", href: `/logistica/hospedagem?evento=${eventoId}` },
  ];
  const faltam = itens.filter((item) => !item.feito).length;
  return (
    <Cartao
      id="escala-e-logistica"
      titulo="Escala e logística"
      explicacao="O evento fica concluído com as trilhas aprovadas, os voos emitidos e o hotel reservado."
      className={className}
      acoes={
        conclusao.concluido ? (
          <Chip tom="sucesso" icone={<CircleCheck size={14} aria-hidden />}>
            Concluído
          </Chip>
        ) : (
          <Chip tom="atencao" icone={<Clock size={14} aria-hidden />}>
            {faltam === 1 ? "Falta 1 de 3" : `Faltam ${faltam} de 3`}
          </Chip>
        )
      }
    >
      <ul className="grid text-[14px]">
        {itens.map((item) => (
          <li key={item.nome} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-[var(--ds-separator)] py-2.5 first:border-t-0">
            <Marcador feito={item.feito} />
            <span className="w-16 font-medium">
              {item.nome}
              <span className="sr-only">: {item.feito ? "feito" : "falta"}</span>
            </span>
            <span className="min-w-0 flex-1 text-[var(--ds-label-2)]">{item.texto}</span>
            <Link href={item.href} className="font-medium text-[var(--ds-tint-text)] hover:underline">
              {item.link}
            </Link>
          </li>
        ))}
      </ul>
    </Cartao>
  );
}
