import { CircleCheck, FilePlus, Hourglass, Pencil, Send, Undo2 } from "lucide-react";
import type { Metadata } from "next";

import { BarraDeFiltros, CabecalhoDaPagina, SeletorDeFiltro } from "@/app/(time)/_componentes/ui";
import { exigirAtor } from "@/app/(time)/_servidor/usuario-atual";
import { carregarDashboardOperacional, type VisaoDoOperacional } from "@/fluxos/dashboard";

import { AbasDaDashboard, diaPorExtenso, enderecoCom, type Parametros, texto } from "../_componentes/comum";
import {
  ANCORA_DA_LISTA,
  CabecalhoDaLista,
  FaixaDePrazo,
  mesesDosPrazos,
  noPrazoEComAtraso,
  NumeroQueAbreALista,
  parteDoPercentual,
  RotuloDeBloco,
  TabelaDeEtapas,
  TabelaDeTrilhas,
  textoDoPercentual,
} from "../_componentes/prazos";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Dashboard do operacional" };

const CAMINHO = "/dashboard/operacional";

const trilhas = (quantidade: number) => (quantidade === 1 ? "escala" : "escalas");

/** Título da lista de cada número e o que dizer quando ela está vazia. */
const LISTA: Record<VisaoDoOperacional | "todas", { titulo: string; explicacao: string; vazio: string }> = {
  todas: { titulo: "Escalas a enviar", explicacao: "A mais apertada primeiro.", vazio: "Nenhuma escala esperando envio." },
  criar: { titulo: "Para criar", explicacao: "Liberadas, ainda sem ninguém.", vazio: "Nenhuma escala para criar." },
  preenchimento: { titulo: "Em preenchimento", explicacao: "Com gente, ainda não enviadas.", vazio: "Nenhuma escala em preenchimento." },
  "nao-aprovadas": { titulo: "Não aprovadas", explicacao: "A líder pediu correção.", vazio: "Nenhuma escala esperando correção." },
  liberacao: { titulo: "Aguardando liberação", explicacao: "Ainda sem prazo correndo. A que libera antes primeiro.", vazio: "Nenhuma escala aguardando liberação." },
  "no-prazo": { titulo: "A enviar · no prazo", explicacao: "Faltam mais dias do que o limite de atenção.", vazio: "Nenhuma escala a enviar no prazo." },
  atencao: { titulo: "A enviar · em atenção", explicacao: "O prazo de envio está acabando.", vazio: "Nenhuma escala em atenção." },
  atrasadas: { titulo: "A enviar · atrasadas", explicacao: "O prazo de envio já passou.", vazio: "Nenhuma escala com o envio atrasado." },
  enviadas: { titulo: "Enviadas no mês", explicacao: "Pela data do envio. As com atraso primeiro.", vazio: "Nenhuma escala enviada neste mês." },
  voltaram: { titulo: "Voltaram para correção no mês", explicacao: "Pela data em que a líder não aprovou.", vazio: "Nenhuma escala voltou para correção neste mês." },
};

export default async function PaginaDaDashboardOperacional({ searchParams }: { searchParams: Promise<Parametros> }) {
  await exigirAtor();
  const parametros = await searchParams;
  const dashboard = await carregarDashboardOperacional({ polo: texto(parametros.polo), tipo: texto(parametros.tipo), trilha: texto(parametros.trilha), ver: texto(parametros.ver) }, new Date());
  const { numeros, mes, ver, filtros, opcoes } = dashboard;
  const abrir = (visao: VisaoDoOperacional) => enderecoCom(CAMINHO, parametros, { ver: ver === visao ? null : visao }, ANCORA_DA_LISTA);
  const meses = mesesDosPrazos(mes, (cumprimento) => cumprimento.envios);
  const { envios, naoAprovadas } = mes.cumprimento;
  const lista = LISTA[ver ?? "todas"];
  const doMes = ver === "enviadas" || ver === "voltaram";

  return (
    <>
      <CabecalhoDaPagina titulo="Dashboard" subtitulo={`Escalas que o time monta e envia · hoje, ${diaPorExtenso(dashboard.hoje)}`} />
      <AbasDaDashboard />

      <BarraDeFiltros nomes={["polo", "tipo", "trilha"]} resultado={`${numeros.aEnviar} ${trilhas(numeros.aEnviar)} a enviar`}>
        <SeletorDeFiltro nome="polo" rotulo="Polo" todos="Todos os polos" valor={filtros.polo} opcoes={opcoes.polos.map((polo) => ({ valor: polo.codigo, rotulo: polo.nome }))} />
        <SeletorDeFiltro nome="tipo" rotulo="Tipo" todos="Todos os tipos" valor={filtros.tipo} opcoes={opcoes.tipos.map((tipo) => ({ valor: tipo.sigla, rotulo: tipo.nome }))} />
        <SeletorDeFiltro
          nome="trilha"
          rotulo="Escala"
          todos="De avião e as demais"
          valor={filtros.trilha === "COM_VOO" ? "com" : filtros.trilha === "SEM_VOO" ? "sem" : null}
          opcoes={[
            { valor: "com", rotulo: "Escala de avião" },
            { valor: "sem", rotulo: "Escala" },
          ]}
        />
      </BarraDeFiltros>

      <RotuloDeBloco titulo="AGORA">Escalas liberadas e ainda não enviadas. Cada escala conta em um cartão só.</RotuloDeBloco>
      <div className="mb-4 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <NumeroQueAbreALista icone={FilePlus} rotulo="Para criar" valor={String(numeros.paraCriar)} unidade={trilhas(numeros.paraCriar)} contexto="Liberadas, ainda sem ninguém" href={abrir("criar")} escolhido={ver === "criar"} />
        <NumeroQueAbreALista icone={Pencil} rotulo="Em preenchimento" valor={String(numeros.emPreenchimento)} unidade={trilhas(numeros.emPreenchimento)} contexto="Com gente, ainda não enviadas" href={abrir("preenchimento")} escolhido={ver === "preenchimento"} />
        <NumeroQueAbreALista icone={Undo2} rotulo="Não aprovadas" valor={String(numeros.naoAprovadas)} unidade={trilhas(numeros.naoAprovadas)} contexto="A líder pediu correção" tom="atencao" href={abrir("nao-aprovadas")} escolhido={ver === "nao-aprovadas"} />
        <NumeroQueAbreALista
          icone={Hourglass}
          rotulo="Aguardando liberação"
          valor={String(numeros.aguardandoLiberacao)}
          unidade={trilhas(numeros.aguardandoLiberacao)}
          contexto={numeros.proximaLiberacao ? `Próxima libera em ${numeros.proximaLiberacao.slice(8, 10)}/${numeros.proximaLiberacao.slice(5, 7)}` : "Nenhuma esperando liberar"}
          tom="neutro"
          href={abrir("liberacao")}
          escolhido={ver === "liberacao"}
        />
      </div>

      <FaixaDePrazo
        titulo="PELO PRAZO DE ENVIO"
        explicacao={`${numeros.aEnviar === 1 ? "A mesma escala" : `As mesmas ${numeros.aEnviar} escalas`}, por outro recorte. Não some com os cartões acima.`}
        partes={[
          { situacao: "NO_PRAZO", rotulo: "No prazo", quantidade: numeros.noPrazo, href: abrir("no-prazo"), escolhida: ver === "no-prazo" },
          { situacao: "ATENCAO", rotulo: "Em atenção", quantidade: numeros.emAtencao, href: abrir("atencao"), escolhida: ver === "atencao" },
          { situacao: "ATRASADO", rotulo: "Atrasadas", quantidade: numeros.atrasadas, href: abrir("atrasadas"), escolhida: ver === "atrasadas" },
        ]}
      />

      <RotuloDeBloco titulo={`EM ${meses.mes.toUpperCase()}`}>Pela data em que a escala foi enviada (não pela data do evento).</RotuloDeBloco>
      <div className="mb-8 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <NumeroQueAbreALista icone={Send} rotulo="Enviadas para aprovação" valor={String(envios.total)} unidade={trilhas(envios.total)} contexto={noPrazoEComAtraso(envios)} href={abrir("enviadas")} escolhido={ver === "enviadas"} />
        <NumeroQueAbreALista icone={CircleCheck} rotulo="Envio no prazo" valor={textoDoPercentual(envios)} unidade={parteDoPercentual(envios)} contexto={meses.anterior} tom="sucesso" href={abrir("enviadas")} />
        <NumeroQueAbreALista
          icone={Undo2}
          rotulo="Voltaram para correção"
          valor={String(naoAprovadas.total)}
          unidade={trilhas(naoAprovadas.total)}
          contexto={naoAprovadas.total === 0 ? "Nenhuma neste mês" : `${naoAprovadas.reenviadas} já ${naoAprovadas.reenviadas === 1 ? "reenviada" : "reenviadas"} · ${naoAprovadas.comOTime} ainda com o time`}
          tom="atencao"
          href={abrir("voltaram")}
          escolhido={ver === "voltaram"}
        />
      </div>

      <CabecalhoDaLista
        titulo={lista.titulo}
        quantidade={doMes ? dashboard.etapas.length : dashboard.trilhas.length}
        explicacao={lista.explicacao}
        escolha={ver ? { rotulo: lista.titulo, limpar: enderecoCom(CAMINHO, parametros, { ver: null }, ANCORA_DA_LISTA) } : null}
      />
      {doMes ? (
        <TabelaDeEtapas etapas={dashboard.etapas} acao={ver === "enviadas" ? "ENVIADA_APROVACAO" : "DEVOLVIDA"} vazio={lista.vazio} />
      ) : (
        <TabelaDeTrilhas trilhas={dashboard.trilhas} modo={ver === "liberacao" ? "liberacao" : "envio"} vazio={lista.vazio} />
      )}
      <p className="mt-3 text-[12.5px] text-[var(--ds-label-2)]">Clicar em qualquer número troca a lista. Sem número escolhido, ela mostra todas as escalas a enviar, a mais apertada primeiro.</p>
    </>
  );
}
