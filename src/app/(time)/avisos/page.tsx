import { CheckCheck } from "lucide-react";
import type { Metadata } from "next";

import { AtalhosDeFiltro, BarraDeFiltros, CabecalhoDaPagina, CARTAO, SeletorDeFiltro, TITULO_DE_CARTAO } from "@/app/(time)/_componentes/ui";
import { exigirAtor } from "@/app/(time)/_servidor/usuario-atual";
import { carregarAvisos, GRUPOS_DE_AVISO } from "@/fluxos/avisos";
import { CATALOGO_DE_AVISOS, DIAS_DE_GUARDA } from "@/modules/avisos";

import { ListaDeAvisos } from "../_componentes/avisos/lista";
import { avisosParaATela } from "../_servidor/avisos";
import { BotaoDeMarcarTodos } from "./_componentes/marcar-todos";
import { abrirAvisoAcao } from "./acoes";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Avisos" };

type Parametros = { ver?: string | string[]; tipo?: string | string[] };
const texto = (valor: string | string[] | undefined) => (typeof valor === "string" ? valor : null);

/** Todos os avisos de quem entrou (docs/08 §4.7): os mesmos do sino, com filtro, e quem recebe cada tipo. */
export default async function PaginaDeAvisos({ searchParams }: { searchParams: Promise<Parametros> }) {
  const ator = await exigirAtor();
  const parametros = await searchParams;
  const pagina = await carregarAvisos(ator, { ver: texto(parametros.ver), tipo: texto(parametros.tipo) });
  const naoLidos = pagina.naoLidos === 0 ? "Nenhum não lido" : pagina.naoLidos === 1 ? "1 não lido" : `${pagina.naoLidos} não lidos`;

  return (
    <>
      <CabecalhoDaPagina
        titulo="Avisos"
        subtitulo={`${naoLidos} · cada aviso sai uma vez e fica guardado por ${DIAS_DE_GUARDA} dias`}
        acoes={pagina.naoLidos > 0 ? <BotaoDeMarcarTodos icone={<CheckCheck size={18} aria-hidden />} /> : undefined}
      />

      <BarraDeFiltros nomes={["tipo"]} resultado={`${pagina.avisos.length} avisos na lista`}>
        <AtalhosDeFiltro
          nome="ver"
          rotulo="Mostrar"
          estilo="segmentado"
          opcoes={[
            { valor: null, rotulo: "Todos", quantidade: pagina.total },
            { valor: "nao-lidos", rotulo: "Não lidos", quantidade: pagina.naoLidos },
          ]}
        />
        <SeletorDeFiltro nome="tipo" rotulo="Tipo" todos="Todos os tipos" valor={pagina.filtros.grupo} opcoes={GRUPOS_DE_AVISO.map((grupo) => ({ valor: grupo.valor, rotulo: grupo.rotulo }))} />
      </BarraDeFiltros>

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <section aria-label="Avisos" className={`${CARTAO} min-w-0 overflow-hidden pb-2`}>
          <ListaDeAvisos
            avisos={avisosParaATela(pagina.avisos, new Date())}
            abrir={abrirAvisoAcao}
            comAcao
            vazio={pagina.filtros.soNaoLidos || pagina.filtros.grupo ? "Nenhum aviso com esse filtro." : "Nenhum aviso por enquanto. Eles aparecem aqui quando uma trilha libera, um prazo se aproxima ou algo muda."}
          />
        </section>

        <section aria-labelledby="quem-recebe" className={`${CARTAO} p-5`}>
          <h2 id="quem-recebe" className={TITULO_DE_CARTAO}>
            Quem recebe o quê
          </h2>
          <p className="mt-1 text-[12.5px] text-[var(--ds-label-2)]">Os avisos ficam dentro do sistema. Cada prazo tem três lembretes: antes, no dia e ao vencer.</p>
          <ul className="mt-3 divide-y divide-[var(--ds-separator)]">
            {CATALOGO_DE_AVISOS.map((item) => (
              <li key={item.tipo} className="py-2.5">
                <p className="sem-caixa-alta text-[13px] font-semibold">{item.nome}</p>
                <p className="text-[12.5px] text-[var(--ds-label-2)]">{item.quem}</p>
              </li>
            ))}
          </ul>
          <p className="mt-3 border-t border-[var(--ds-separator)] pt-3 text-[12.5px] text-[var(--ds-label-2)]">
            Quem fez a ação não recebe o aviso dela. Etapa concluída ou evento cancelado não gera lembrete.
          </p>
        </section>
      </div>
    </>
  );
}
