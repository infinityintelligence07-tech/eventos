import { CircleAlert, CircleCheck, Clock, Hourglass, Percent, TriangleAlert, Undo2 } from "lucide-react";
import type { Metadata } from "next";

import { BarraDeFiltros, CabecalhoDaPagina, formatar, SeletorDeFiltro } from "@/app/(time)/_componentes/ui";
import { exigirAtor } from "@/app/(time)/_servidor/usuario-atual";
import { carregarDashboardTatico, type VisaoDoTatico } from "@/fluxos/dashboard";

import { AbasDaDashboard, diaPorExtenso, enderecoCom, type Parametros, texto } from "../_componentes/comum";
import { ANCORA_DA_LISTA, CabecalhoDaLista, mesesDosPrazos, noPrazoEComAtraso, NumeroQueAbreALista, parteDoPercentual, RotuloDeBloco, TabelaDeEtapas, TabelaDeTrilhas, textoDoPercentual } from "../_componentes/prazos";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Dashboard do tático" };

const CAMINHO = "/dashboard/tatico";

const trilhas = (quantidade: number) => (quantidade === 1 ? "escala" : "escalas");

function haQuantosDias(dia: string, hoje: string): string {
  const dias = Math.round((Date.parse(`${hoje}T00:00:00Z`) - Date.parse(`${dia}T00:00:00Z`)) / 86_400_000);
  if (dias <= 0) return "A mais antiga foi enviada hoje";
  return dias === 1 ? "A mais antiga foi enviada há 1 dia" : `A mais antiga foi enviada há ${dias} dias`;
}

const LISTA: Record<Exclude<VisaoDoTatico, "em-risco">, { titulo: string; explicacao: string; vazio: string }> = {
  aguardando: { titulo: "Aguardando aprovação", explicacao: "O prazo mais apertado primeiro.", vazio: "Nenhuma escala esperando aprovação." },
  vencendo: { titulo: "Aprovação vencendo", explicacao: "O prazo da líder está acabando.", vazio: "Nenhuma aprovação vencendo." },
  atrasadas: { titulo: "Aprovação atrasada", explicacao: "O prazo da líder já passou.", vazio: "Nenhuma aprovação atrasada." },
  aprovadas: { titulo: "Aprovadas no mês", explicacao: "Pela data da decisão. As com atraso primeiro.", vazio: "Nenhuma escala aprovada neste mês." },
  "nao-aprovadas": { titulo: "Não aprovadas no mês", explicacao: "Pela data da decisão, com o motivo.", vazio: "Nenhuma escala deixou de ser aprovada neste mês." },
};

export default async function PaginaDaDashboardTatica({ searchParams }: { searchParams: Promise<Parametros> }) {
  await exigirAtor();
  const parametros = await searchParams;
  const dashboard = await carregarDashboardTatico({ polo: texto(parametros.polo), tipo: texto(parametros.tipo), trilha: texto(parametros.trilha), ver: texto(parametros.ver) }, new Date());
  const { numeros, mes, ver, filtros, opcoes } = dashboard;
  const abrir = (visao: VisaoDoTatico) => enderecoCom(CAMINHO, parametros, { ver: ver === visao ? null : visao }, ANCORA_DA_LISTA);
  const limpar = enderecoCom(CAMINHO, parametros, { ver: null }, ANCORA_DA_LISTA);
  const meses = mesesDosPrazos(mes, (cumprimento) => cumprimento.aprovacoes);
  const { aprovacoes, naoAprovadas } = mes.cumprimento;
  const doMes = ver === "aprovadas" || ver === "nao-aprovadas";
  const daLider = ver === "em-risco" ? null : LISTA[ver ?? "aguardando"];
  const { diasDeAtencao } = dashboard;

  return (
    <>
      <CabecalhoDaPagina titulo="Dashboard" subtitulo={`Escalas que a líder aprova · hoje, ${diaPorExtenso(dashboard.hoje)}`} />
      <AbasDaDashboard />

      <BarraDeFiltros nomes={["polo", "tipo", "trilha"]} resultado={`${numeros.aguardando} ${trilhas(numeros.aguardando)} aguardando aprovação`}>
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

      <RotuloDeBloco titulo="AGORA">Escalas enviadas, esperando a decisão da líder.</RotuloDeBloco>
      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <NumeroQueAbreALista
          icone={Hourglass}
          rotulo="Aguardando aprovação"
          valor={String(numeros.aguardando)}
          unidade={trilhas(numeros.aguardando)}
          contexto={numeros.maisAntiga ? haQuantosDias(numeros.maisAntiga, dashboard.hoje) : "Nenhuma esperando a líder"}
          href={abrir("aguardando")}
          escolhido={ver === "aguardando"}
        />
        <NumeroQueAbreALista
          icone={Clock}
          rotulo={`Vencem em até ${diasDeAtencao} ${diasDeAtencao === 1 ? "dia" : "dias"}`}
          valor={String(numeros.vencendo)}
          unidade={trilhas(numeros.vencendo)}
          contexto="O prazo da líder está acabando"
          tom="atencao"
          href={abrir("vencendo")}
          escolhido={ver === "vencendo"}
        />
        <NumeroQueAbreALista icone={CircleAlert} rotulo="Aprovação atrasada" valor={String(numeros.atrasadas)} unidade={trilhas(numeros.atrasadas)} contexto="O prazo da líder já passou" tom="perigo" href={abrir("atrasadas")} escolhido={ver === "atrasadas"} />
        <NumeroQueAbreALista
          icone={TriangleAlert}
          rotulo="Em risco: ainda não enviadas"
          valor={String(numeros.emRisco)}
          unidade={trilhas(numeros.emRisco)}
          contexto="Prazo da líder acabando, sem a escala"
          tom="atencao"
          href={abrir("em-risco")}
          escolhido={ver === "em-risco"}
        />
      </div>

      <RotuloDeBloco titulo={`EM ${meses.mes.toUpperCase()}`}>Pela data da decisão da líder.</RotuloDeBloco>
      <div className="mb-8 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <NumeroQueAbreALista icone={CircleCheck} rotulo="Aprovadas" valor={String(aprovacoes.total)} unidade={trilhas(aprovacoes.total)} contexto={noPrazoEComAtraso(aprovacoes)} tom="sucesso" href={abrir("aprovadas")} escolhido={ver === "aprovadas"} />
        <NumeroQueAbreALista icone={Percent} rotulo="Aprovação no prazo" valor={textoDoPercentual(aprovacoes)} unidade={parteDoPercentual(aprovacoes)} contexto={meses.anterior} tom="sucesso" href={abrir("aprovadas")} />
        <NumeroQueAbreALista
          icone={Undo2}
          rotulo="Não aprovadas"
          valor={String(naoAprovadas.total)}
          unidade={trilhas(naoAprovadas.total)}
          contexto={naoAprovadas.total === 0 ? "Nenhuma neste mês" : "Com o motivo registrado"}
          tom="atencao"
          href={abrir("nao-aprovadas")}
          escolhido={ver === "nao-aprovadas"}
        />
      </div>

      {daLider && (
        <>
          <CabecalhoDaLista titulo={daLider.titulo} quantidade={doMes ? dashboard.etapas.length : dashboard.aguardando.length} explicacao={daLider.explicacao} escolha={ver ? { rotulo: daLider.titulo, limpar } : null} />
          {doMes ? (
            <TabelaDeEtapas etapas={dashboard.etapas} acao={ver === "aprovadas" ? "APROVADA" : "DEVOLVIDA"} vazio={daLider.vazio} />
          ) : (
            <TabelaDeTrilhas trilhas={dashboard.aguardando} modo="aprovacao" vazio={daLider.vazio} />
          )}
        </>
      )}

      {(ver === null || ver === "em-risco") && (
        <div className={daLider ? "mt-8" : ""}>
          <CabecalhoDaLista
            id={daLider ? "em-risco" : ANCORA_DA_LISTA}
            titulo="Em risco"
            quantidade={dashboard.emRisco.length}
            explicacao="Não dá para aprovar ainda: o time não enviou e o prazo da líder está acabando."
            escolha={ver === "em-risco" ? { rotulo: "Em risco", limpar } : null}
          />
          <TabelaDeTrilhas trilhas={dashboard.emRisco} modo="risco" vazio="Nenhuma escala em risco." />
        </div>
      )}
      <p className="mt-3 text-[12.5px] text-[var(--ds-label-2)]">
        Hoje é {formatar.dataCurta(dashboard.hoje)}. Clicar em qualquer número troca a lista; sem número escolhido aparecem as escalas que aguardam aprovação e, à parte, as em risco.
      </p>
    </>
  );
}
