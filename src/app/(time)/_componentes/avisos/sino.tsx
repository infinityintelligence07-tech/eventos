"use client";

import { Bell } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

import { useAcao } from "../ui/acao";
import { Botao } from "../ui/botao";
import { PainelLateral } from "../ui/dialogo";
import { Chip } from "../ui/situacao";
import { ListaDeAvisos } from "./lista";
import type { AcaoDeAviso, AvisoNaTela } from "./tipos";

export type SinoNaTela = { naoLidos: number; avisos: AvisoNaTela[] };

/**
 * O sino (docs/08 §4.7): o número de avisos não lidos e, ao abrir, os últimos avisos. `variante`: "menu" fica sobre o
 * azul do menu lateral; "barra", sobre a barra clara (celular e área da agência).
 */
export function SinoDeAvisos({ sino, abrir, marcarTodos, todos, variante }: { sino: SinoNaTela; abrir: AcaoDeAviso; marcarTodos: AcaoDeAviso; todos: string; variante: "menu" | "barra" }) {
  const [aberto, setAberto] = useState(false);
  const caminho = usePathname();
  const marcar = useAcao(marcarTodos);
  // Abrir um aviso leva para outra tela: o painel fecha sozinho.
  useEffect(() => setAberto(false), [caminho]);

  const rotulo = sino.naoLidos === 0 ? "Avisos" : sino.naoLidos === 1 ? "Avisos: 1 não lido" : `Avisos: ${sino.naoLidos} não lidos`;
  const estilo = variante === "menu" ? "text-white hover:bg-white/10" : "border border-[var(--ds-separator)] bg-[var(--ds-surface)] text-[var(--ds-label-2)] hover:bg-[var(--ds-surface-2)]";
  return (
    <>
      <button type="button" onClick={() => setAberto(true)} aria-label={rotulo} aria-haspopup="dialog" className={`relative flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] ${estilo} ${aberto && variante === "menu" ? "bg-white/15" : ""}`}>
        <Bell size={20} aria-hidden />
        {sino.naoLidos > 0 && (
          <span aria-hidden className="absolute -top-1 -right-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[var(--ds-red)] px-1 text-[10.5px] font-bold leading-none tabular-nums text-white">
            {sino.naoLidos > 99 ? "99+" : sino.naoLidos}
          </span>
        )}
      </button>
      <PainelLateral
        aberto={aberto}
        aoFechar={() => setAberto(false)}
        titulo="Avisos"
        subtitulo={<Chip tom={sino.naoLidos > 0 ? "informacao" : "neutro"}>{sino.naoLidos === 0 ? "Nenhum não lido" : sino.naoLidos === 1 ? "1 não lido" : `${sino.naoLidos} não lidos`}</Chip>}
        rodape={
          <>
            <Link href={todos} className="mr-auto self-center text-[14px] font-semibold text-[var(--ds-tint-text)] hover:underline">
              Ver todos os avisos
            </Link>
            {sino.naoLidos > 0 && (
              <form action={marcar.despachar}>
                <Botao type="submit" carregando={marcar.pendente} textoCarregando="Marcando…">
                  Marcar todos como lidos
                </Botao>
              </form>
            )}
          </>
        }
      >
        <div className="-mx-5 -my-2">
          <ListaDeAvisos avisos={sino.avisos} abrir={abrir} vazio="Nenhum aviso por enquanto." />
        </div>
      </PainelLateral>
    </>
  );
}
