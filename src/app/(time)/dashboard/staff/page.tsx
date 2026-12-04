import { CalendarCheck, CalendarOff, Contact, type LucideIcon, MapPin, Medal, MessageCircleOff, MessageCircleReply, Sparkles, UserX, Users } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { AtalhosDeFiltro, BarraDeFiltros, BotaoLink, BuscaDeFiltro, CabecalhoDaPagina, CARTAO, Chip, EstadoVazio, formatar, SeletorDeFiltro, TITULO_DE_CARTAO, TITULO_DE_SECAO } from "@/app/(time)/_componentes/ui";
import { CabecaDaTabela, CelulaDaTabela, ColunaDaTabela, LinhaDaTabela, RodapeDaTabela, Tabela } from "@/app/(time)/_componentes/ui/tabela";
import { exigirAtor } from "@/app/(time)/_servidor/usuario-atual";
import { carregarDashboardDoStaff } from "@/fluxos/dashboard";
import { agruparPorPolo, cortarSemServir, limiteDoStaff, MINIMO_DE_EVENTOS_SEM_SERVIR, nuncaRespondeu, type OrdemDoStaff, PAGINA_DO_STAFF, PERIODOS_DO_STAFF, type PessoaSemServir, rotuloDoBlocoSemServir, rotuloDoPeriodoDoStaff, type StaffDosIndicadores, TETO_DO_BLOCO_SEM_SERVIR, verTodasSemServir } from "@/modules/indicadores";

import { AbasDaDashboard, BarraDeProporcao, enderecoCom, LinkDoCartao, NumeroDaDashboard, type Parametros, texto } from "../_componentes/comum";
import { linksDoBlocoSemServir } from "./links-do-bloco";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Dashboard do staff" };

const CAMINHO = "/dashboard/staff";
const FILTROS = ["busca", "periodo", "polo", "funcao"];
const FUNCOES_VISIVEIS = 2;

const plural = (quantidade: number, um: string, varios: string) => `${quantidade.toLocaleString("pt-BR")} ${quantidade === 1 ? um : varios}`;
const vezes = (quantidade: number) => plural(quantidade, "vez", "vezes");

function iniciais(nome: string): string {
  const partes = nome.split(/\s+/).filter((parte) => /^\p{L}/u.test(parte) && parte.length > 2);
  return (partes.length > 0 ? partes : [nome]).slice(0, 2).map((parte) => parte.charAt(0).toUpperCase()).join("");
}

const poloEFuncao = (pessoa: { poloNome: string | null; funcoes: { nome: string }[] }) => [pessoa.poloNome, pessoa.funcoes[0]?.nome].filter(Boolean).join(" · ") || "Sem polo";

type Destaque = {
  id: string;
  titulo: string;
  explicacao: string;
  icone: LucideIcon;
  azulejo: string;
  barra: string | null;
  ordem: OrdemDoStaff;
  pessoas: StaffDosIndicadores[];
  vazio: string;
  /** Valor principal e a linha menor embaixo dele. */
  valor: (pessoa: StaffDosIndicadores) => { principal: string; detalhe?: string; medida?: number };
  verTodos: string;
};

function BlocoDeDestaque({ destaque, parametros }: { destaque: Destaque; parametros: Parametros }) {
  const Icone = destaque.icone;
  const maior = Math.max(1, ...destaque.pessoas.map((pessoa) => destaque.valor(pessoa).medida ?? 0));
  return (
    <section aria-labelledby={`${destaque.id}-titulo`} className={`${CARTAO} min-w-0 p-5`}>
      <div className="flex items-start gap-3">
        <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] ${destaque.azulejo}`}>
          <Icone size={18} aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id={`${destaque.id}-titulo`} className={TITULO_DE_CARTAO}>
            {destaque.titulo}
          </h2>
          <p className="text-[12px] text-[var(--ds-label-2)]">{destaque.explicacao}</p>
        </div>
        {destaque.pessoas.length > 0 && (
          <LinkDoCartao href={enderecoCom(CAMINHO, parametros, { ordem: destaque.ordem === "serviu" ? null : destaque.ordem, limite: null }, "todos-os-staffs")}>{destaque.verTodos}</LinkDoCartao>
        )}
      </div>
      {destaque.pessoas.length === 0 ? (
        <p className="mt-4 rounded-[var(--ds-radius-md)] bg-[var(--ds-surface-2)] px-4 py-6 text-center text-[13px] text-[var(--ds-label-2)]">{destaque.vazio}</p>
      ) : (
        <ol className="mt-3 divide-y divide-[var(--ds-separator)] border-t border-[var(--ds-separator)]">
          {destaque.pessoas.map((pessoa, indice) => {
            const { principal, detalhe, medida } = destaque.valor(pessoa);
            return (
              <li key={pessoa.pessoaId} className="flex items-center gap-3 py-2.5">
                <span aria-hidden className="w-4 shrink-0 text-center text-[13px] text-[var(--ds-label-3)] tabular-nums">
                  {indice + 1}
                </span>
                <span aria-hidden className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--ds-surface-2)] text-[11px] font-medium text-[var(--ds-label-2)]">
                  {iniciais(pessoa.nome)}
                </span>
                <span className="min-w-0 flex-1">
                  <Link href={`/pessoas/${pessoa.pessoaId}`} className="text-[14px] font-medium text-[var(--ds-label)] hover:text-[var(--ds-tint-text)] hover:underline">
                    {pessoa.nome}
                  </Link>
                  <span className="block text-[12px] text-[var(--ds-label-2)]">{poloEFuncao(pessoa)}</span>
                </span>
                {destaque.barra && medida !== undefined && <BarraDeProporcao parte={medida} total={maior} cor={destaque.barra} className="hidden w-24 shrink-0 sm:block" />}
                <span className="shrink-0 text-right">
                  <span className="block text-[13px] font-medium tabular-nums">{principal}</span>
                  {detalhe && <span className="block text-[12px] text-[var(--ds-label-2)] tabular-nums">{detalhe}</span>}
                </span>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

function BlocoSemServir({
  pessoas,
  total,
  verTodas,
  vazio,
  verTodasHref,
  verMenosHref,
  rotuloVerMenos,
  scroll,
}: {
  pessoas: PessoaSemServir[];
  total: number;
  verTodas: boolean;
  vazio: ReactNode;
  verTodasHref: string;
  verMenosHref: string;
  rotuloVerMenos: string;
  scroll: false;
}) {
  const passaDoTeto = total > TETO_DO_BLOCO_SEM_SERVIR;
  return (
    <section id="sem-servir" aria-labelledby="sem-servir-titulo" className={`${CARTAO} mt-4 scroll-mt-4 p-5`}>
      <div className="flex items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-[var(--ds-orange-soft)] text-[var(--ds-orange-deep)]">
          <CalendarOff size={18} aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id="sem-servir-titulo" className={TITULO_DE_CARTAO}>
            Há {MINIMO_DE_EVENTOS_SEM_SERVIR} ou mais eventos seguidos sem servir
          </h2>
          <p className="text-[12px] text-[var(--ds-label-2)]">
            Eventos do polo da pessoa que já começaram, no horário de São Paulo. Cancelado não entra. O período e a busca não mudam esta conta.
          </p>
        </div>
        {total > 0 && (
          <div className="flex shrink-0 flex-col items-end gap-1">
            <Chip tom="neutro">{rotuloDoBlocoSemServir(total)}</Chip>
            {passaDoTeto &&
              (verTodas ? (
                <LinkDoCartao href={verMenosHref} scroll={scroll} aria-label={rotuloVerMenos}>
                  Ver menos
                </LinkDoCartao>
              ) : (
                <LinkDoCartao href={verTodasHref} scroll={scroll}>{`Ver todas (${total.toLocaleString("pt-BR")})`}</LinkDoCartao>
              ))}
          </div>
        )}
      </div>
      {total === 0 ? (
        <p className="mt-4 rounded-[var(--ds-radius-md)] bg-[var(--ds-surface-2)] px-4 py-6 text-center text-[13px] text-[var(--ds-label-2)]">{vazio}</p>
      ) : (
        <ol className="mt-3 divide-y divide-[var(--ds-separator)] border-t border-[var(--ds-separator)]">
          {pessoas.map((pessoa, indice) => (
            <li key={pessoa.pessoaId} className="flex flex-col gap-1 py-2.5 sm:flex-row sm:items-center sm:gap-3">
              <span className="flex min-w-0 flex-1 items-center gap-3">
                <span aria-hidden className="min-w-6 shrink-0 text-center text-[13px] text-[var(--ds-label-3)] tabular-nums">
                  {indice + 1}
                </span>
                <span aria-hidden className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--ds-surface-2)] text-[11px] font-medium text-[var(--ds-label-2)]">
                  {iniciais(pessoa.nome)}
                </span>
                <Link href={`/pessoas/${pessoa.pessoaId}`} className="min-w-0 text-[14px] font-medium text-[var(--ds-label)] hover:text-[var(--ds-tint-text)] hover:underline">
                  {pessoa.nome}
                </Link>
              </span>
              <span className="pl-9 text-left sm:shrink-0 sm:pl-0 sm:text-right">
                <span className="block text-[13px] font-medium tabular-nums">{plural(pessoa.eventosSemServir, "evento seguido", "eventos seguidos")}</span>
                {pessoa.ultimoServico ? (
                  <span className="block text-[12px] text-[var(--ds-label-2)] tabular-nums">serviu em {formatar.dataCompleta(pessoa.ultimoServico)}</span>
                ) : (
                  <span className="mt-0.5 block">
                    <Chip tom="atencao">Nunca serviu</Chip>
                  </span>
                )}
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function ColunaOrdenavel({ ordem, atual, parametros, children }: { ordem: OrdemDoStaff; atual: OrdemDoStaff; parametros: Parametros; children: ReactNode }) {
  const ativa = ordem === atual;
  return (
    <ColunaDaTabela numero={ordem !== "nome"} aria-sort={ativa ? (ordem === "nome" ? "ascending" : "descending") : undefined}>
      <Link
        href={enderecoCom(CAMINHO, parametros, { ordem: ordem === "serviu" ? null : ordem, limite: null }, "todos-os-staffs")}
        scroll={false}
        className={`hover:underline ${ativa ? "text-[var(--ds-tint-text)]" : ""}`}
      >
        {children}
        {ativa && <span aria-hidden> {ordem === "nome" ? "↑" : "↓"}</span>}
      </Link>
    </ColunaDaTabela>
  );
}

export default async function PaginaDaDashboardDoStaff({ searchParams }: { searchParams: Promise<Parametros> }) {
  await exigirAtor();
  const parametros = await searchParams;
  const agora = new Date();
  const dashboard = await carregarDashboardDoStaff(
    {
      periodo: texto(parametros.periodo),
      polo: texto(parametros.polo),
      funcao: texto(parametros.funcao),
      busca: texto(parametros.busca),
      ordem: texto(parametros.ordem),
      agrupar: texto(parametros.agrupar),
      semServir: parametros.semServir,
    },
    agora,
  );
  const { numeros, destaques, pessoas, periodo, filtros, opcoes, hoje } = dashboard;
  const limite = limiteDoStaff(parametros.limite);
  const grupos = agruparPorPolo(pessoas, filtros.porPolo, limite);
  const mostrando = grupos.reduce((soma, grupo) => soma + grupo.pessoas.length, 0);
  const poloEscolhido = opcoes.polos.find((polo) => polo.codigo === filtros.polo)?.nome;
  // A ordem "quem não responde" troca a coluna de enquetes para subir quem respondeu menos.
  const ordemDasEnquetes: OrdemDoStaff = filtros.ordem === "nao-responde" ? "nao-responde" : "responde";
  const verTodas = verTodasSemServir(parametros.semServir);
  const semServirVisivel = cortarSemServir(dashboard.semServir, verTodas);
  const linksDoBloco = linksDoBlocoSemServir(parametros);
  const vazioSemServir =
    filtros.polo || filtros.funcao ? (
      <>
        Ninguém com este polo ou função está há {MINIMO_DE_EVENTOS_SEM_SERVIR} ou mais eventos seguidos sem servir.{" "}
        <BotaoLink href={linksDoBloco.limparPoloEFuncao.href} scroll={linksDoBloco.limparPoloEFuncao.scroll} variante="texto">
          Limpar polo e função
        </BotaoLink>
      </>
    ) : (
      "Todo o staff deste recorte já serviu recentemente no próprio polo."
    );

  const blocos: Destaque[] = [
    {
      id: "mais-servem",
      titulo: "Quem mais serve",
      explicacao: "Na escala de eventos que já aconteceram",
      icone: Medal,
      azulejo: "bg-[var(--ds-tint-soft)] text-[var(--ds-tint-text)]",
      barra: "bg-[var(--viz-1)]",
      ordem: "serviu",
      pessoas: destaques.maisServem,
      vazio: "Ninguém serviu em evento neste período.",
      valor: (pessoa) => ({ principal: plural(pessoa.serviu, "evento", "eventos"), medida: pessoa.serviu }),
      verTodos: "Ver todos",
    },
    {
      id: "mais-desmarcam",
      titulo: "Quem mais desmarca",
      explicacao: "Recusou ou saiu da escala depois de avisado",
      icone: UserX,
      azulejo: "bg-[var(--ds-orange-soft)] text-[var(--ds-orange-deep)]",
      barra: "bg-[var(--ds-orange)]",
      ordem: "desmarcou",
      pessoas: destaques.maisDesmarcam,
      vazio: "Ninguém desmarcou neste período.",
      valor: (pessoa) => ({ principal: vezes(pessoa.desmarcou), detalhe: `de ${plural(pessoa.convocacoes, "convocação", "convocações")}`, medida: pessoa.desmarcou }),
      verTodos: "Ver todos",
    },
    {
      id: "mais-respondem",
      titulo: "Quem mais responde",
      explicacao: "Enquetes de disponibilidade respondidas",
      icone: MessageCircleReply,
      azulejo: "bg-[var(--ds-green-soft)] text-[var(--ds-green-deep)]",
      barra: null,
      ordem: "responde",
      pessoas: destaques.maisRespondem,
      vazio: "Nenhuma enquete respondida neste período.",
      valor: (pessoa) => ({ principal: formatar.quantidadeDe(pessoa.enquetesRespondidas, pessoa.enquetesRecebidas) }),
      verTodos: "Ver todos",
    },
    {
      id: "nunca-respondem",
      titulo: "Quem nunca responde",
      explicacao: "Recebeu enquete e não respondeu nenhuma",
      icone: MessageCircleOff,
      azulejo: "bg-[var(--ds-red-soft)] text-[var(--ds-red-deep)]",
      barra: null,
      ordem: "nao-responde",
      pessoas: destaques.nuncaRespondem,
      vazio: "Todo mundo que recebeu enquete respondeu ao menos uma.",
      valor: (pessoa) => ({ principal: formatar.quantidadeDe(0, pessoa.enquetesRecebidas) }),
      verTodos: numeros.nuncaResponderam === 1 ? "Ver a pessoa" : `Ver as ${numeros.nuncaResponderam.toLocaleString("pt-BR")} pessoas`,
    },
  ];

  return (
    <>
      <CabecalhoDaPagina
        titulo="Dashboard"
        subtitulo={[periodo.rotulo, poloEscolhido ?? "todos os polos", `${plural(numeros.serviram, "staff serviu", "staffs serviram")} no período`].join(" · ")}
      />
      <AbasDaDashboard />

      {dashboard.totalDoStaff === 0 ? (
        <section className={CARTAO}>
          <EstadoVazio icone={<Users size={32} aria-hidden />} titulo="Nenhum staff cadastrado ainda." nivel="h2">
            Os apontamentos aparecem aqui conforme o staff se cadastra e as escalas acontecem.
          </EstadoVazio>
        </section>
      ) : (
        <>
          <BarraDeFiltros nomes={FILTROS} resultado={plural(pessoas.length, "pessoa encontrada", "pessoas encontradas")}>
            <BuscaDeFiltro rotulo="Buscar pessoa" placeholder="Buscar pessoa" />
            <SeletorDeFiltro
              nome="periodo"
              rotulo="Período"
              todos={rotuloDoPeriodoDoStaff("12-meses", hoje)}
              valor={periodo.chave === "12-meses" ? null : periodo.chave}
              opcoes={PERIODOS_DO_STAFF.filter((chave) => chave !== "12-meses").map((chave) => ({ valor: chave, rotulo: rotuloDoPeriodoDoStaff(chave, hoje) }))}
            />
            <SeletorDeFiltro nome="polo" rotulo="Polo" todos="Todos" valor={filtros.polo} opcoes={opcoes.polos.map((polo) => ({ valor: polo.codigo, rotulo: polo.nome }))} />
            <SeletorDeFiltro nome="funcao" rotulo="Função" todos="Todas" valor={filtros.funcao} opcoes={opcoes.funcoes.map((funcao) => ({ valor: funcao.codigo, rotulo: funcao.nome }))} />
          </BarraDeFiltros>

          <div className="mb-4 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <NumeroDaDashboard
              icone={Contact}
              rotulo="Staffs que serviram"
              valor={numeros.serviram.toLocaleString("pt-BR")}
              unidade={numeros.serviram === 1 ? "pessoa" : "pessoas"}
              detalhe={`de ${plural(numeros.cadastrados, "cadastrada", "cadastradas")}`}
            />
            <NumeroDaDashboard
              icone={CalendarCheck}
              rotulo="Participações"
              valor={numeros.participacoes.toLocaleString("pt-BR")}
              detalhe={numeros.mediaPorPessoa === null ? "Nenhuma no período" : `${numeros.mediaPorPessoa.toLocaleString("pt-BR")} ${numeros.mediaPorPessoa === 1 ? "evento" : "eventos"} por pessoa`}
            />
            <NumeroDaDashboard
              icone={UserX}
              rotulo="Desmarcações"
              valor={numeros.desmarcacoes.toLocaleString("pt-BR")}
              detalhe={numeros.taxaDeDesmarcacao === null ? "Nenhuma convocação no período" : `${numeros.taxaDeDesmarcacao}% das convocações`}
              tom={numeros.desmarcacoes > 0 ? "atencao" : "neutro"}
            />
            <NumeroDaDashboard
              icone={MessageCircleReply}
              rotulo="Resposta às enquetes"
              valor={numeros.taxaDeResposta === null ? "—" : `${numeros.taxaDeResposta}%`}
              detalhe={numeros.taxaDeResposta === null ? "Nenhuma enquete no período" : numeros.nuncaResponderam === 1 ? "1 nunca respondeu" : `${numeros.nuncaResponderam.toLocaleString("pt-BR")} nunca responderam`}
            />
          </div>

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            {blocos.map((destaque) => (
              <BlocoDeDestaque key={destaque.id} destaque={destaque} parametros={parametros} />
            ))}
          </div>

          <BlocoSemServir
            pessoas={semServirVisivel}
            total={dashboard.totalSemServir}
            verTodas={verTodas}
            vazio={vazioSemServir}
            verTodasHref={linksDoBloco.verTodas.href}
            verMenosHref={linksDoBloco.verMenos.href}
            rotuloVerMenos={linksDoBloco.verMenos["aria-label"]}
            scroll={linksDoBloco.verTodas.scroll}
          />

          <div id="todos-os-staffs" className="mt-6 scroll-mt-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <h2 className={`flex items-center gap-2.5 ${TITULO_DE_SECAO}`}>
                Todos os staffs
                <Chip tom="neutro">{pessoas.length.toLocaleString("pt-BR")}</Chip>
              </h2>
              <AtalhosDeFiltro
                nome="agrupar"
                rotulo="Separar por polo"
                estilo="segmentado"
                opcoes={[
                  { valor: null, rotulo: "Separado por polo" },
                  { valor: "nao", rotulo: "Todos juntos" },
                ]}
              />
            </div>

            {pessoas.length === 0 ? (
              <section className={CARTAO}>
                <EstadoVazio titulo="Nenhuma pessoa com esses filtros.">
                  <BotaoLink href={CAMINHO} variante="texto">
                    Limpar filtros
                  </BotaoLink>
                </EstadoVazio>
              </section>
            ) : (
              <Tabela
                legenda="Apontamentos de cada staff no período"
                rodape={
                  pessoas.length > PAGINA_DO_STAFF && (
                    <RodapeDaTabela mostrando={mostrando} total={pessoas.length}>
                      {mostrando < pessoas.length && (
                        <BotaoLink href={enderecoCom(CAMINHO, parametros, { limite: String(limite + PAGINA_DO_STAFF) })} variante="texto" scroll={false}>
                          Mostrar mais {Math.min(PAGINA_DO_STAFF, pessoas.length - mostrando)}
                        </BotaoLink>
                      )}
                    </RodapeDaTabela>
                  )
                }
              >
                <CabecaDaTabela>
                  <ColunaOrdenavel ordem="nome" atual={filtros.ordem} parametros={parametros}>
                    Pessoa
                  </ColunaOrdenavel>
                  <ColunaDaTabela>Funções</ColunaDaTabela>
                  <ColunaOrdenavel ordem="serviu" atual={filtros.ordem} parametros={parametros}>
                    Serviu
                  </ColunaOrdenavel>
                  <ColunaOrdenavel ordem="desmarcou" atual={filtros.ordem} parametros={parametros}>
                    Desmarcou
                  </ColunaOrdenavel>
                  <ColunaOrdenavel ordem={ordemDasEnquetes} atual={filtros.ordem} parametros={parametros}>
                    Enquetes
                  </ColunaOrdenavel>
                  <ColunaDaTabela>Último evento</ColunaDaTabela>
                </CabecaDaTabela>
                {grupos.map((grupo) => (
                  <tbody key={grupo.poloCodigo ?? "sem-polo"}>
                    {filtros.porPolo && (
                      <tr className="border-t border-[var(--ds-separator)] bg-[var(--ds-surface-2)]">
                        <th scope="rowgroup" colSpan={6} className="px-4 py-2 text-left text-[12px]">
                          <span className="flex items-center gap-2">
                            <MapPin size={14} aria-hidden className="shrink-0 text-[var(--ds-tint-text)]" />
                            <span className="font-semibold tracking-[0.02em]">{grupo.poloNome}</span>
                            <span className="font-normal text-[var(--ds-label-2)]">{plural(grupo.total, "pessoa", "pessoas")}</span>
                          </span>
                        </th>
                      </tr>
                    )}
                    {grupo.pessoas.map((pessoa) => (
                      <LinhaDaTabela key={pessoa.pessoaId}>
                        <CelulaDaTabela cabecalhoDaLinha className="whitespace-nowrap">
                          <Link href={`/pessoas/${pessoa.pessoaId}`} className="text-[var(--ds-tint-text)] hover:underline">
                            {pessoa.nome}
                          </Link>
                          {!filtros.porPolo && <span className="block text-[12px] font-normal text-[var(--ds-label-2)]">{pessoa.poloNome ?? "Sem polo"}</span>}
                        </CelulaDaTabela>
                        <CelulaDaTabela>
                          {pessoa.funcoes.length === 0 ? (
                            "—"
                          ) : (
                            <span className="text-[13px] text-[var(--ds-label-2)]">
                              {pessoa.funcoes.slice(0, FUNCOES_VISIVEIS).map((funcao) => funcao.nome).join(" · ")}
                              {pessoa.funcoes.length > FUNCOES_VISIVEIS && (
                                <span title={pessoa.funcoes.slice(FUNCOES_VISIVEIS).map((funcao) => funcao.nome).join(", ")}> +{pessoa.funcoes.length - FUNCOES_VISIVEIS}</span>
                              )}
                            </span>
                          )}
                        </CelulaDaTabela>
                        <CelulaDaTabela numero>{pessoa.serviu === 0 ? "—" : plural(pessoa.serviu, "evento", "eventos")}</CelulaDaTabela>
                        <CelulaDaTabela numero>
                          {pessoa.desmarcou === 0 ? "—" : pessoa.desmarcou >= 3 ? <Chip tom="atencao">{vezes(pessoa.desmarcou)}</Chip> : vezes(pessoa.desmarcou)}
                        </CelulaDaTabela>
                        <CelulaDaTabela numero>
                          {pessoa.enquetesRecebidas === 0 ? (
                            "—"
                          ) : nuncaRespondeu(pessoa) ? (
                            <Chip tom="perigo">{formatar.quantidadeDe(0, pessoa.enquetesRecebidas)}</Chip>
                          ) : (
                            formatar.quantidadeDe(pessoa.enquetesRespondidas, pessoa.enquetesRecebidas)
                          )}
                        </CelulaDaTabela>
                        <CelulaDaTabela className="whitespace-nowrap text-[13px] text-[var(--ds-label-2)]">
                          {pessoa.ultimoEvento ? `${pessoa.ultimoEvento.codigo ?? pessoa.ultimoEvento.nome} · ${formatar.dataCurta(pessoa.ultimoEvento.dataInicio)}` : "—"}
                        </CelulaDaTabela>
                      </LinhaDaTabela>
                    ))}
                  </tbody>
                ))}
              </Tabela>
            )}
            <p className="mt-2 text-[12px] text-[var(--ds-label-2)]">Clique no título da coluna para ordenar e no nome para abrir o histórico da pessoa. Só entra o staff ativo.</p>
          </div>

          <aside className="mt-6 flex items-start gap-4 rounded-[var(--ds-radius-lg)] border border-dashed border-[var(--ds-separator-strong)] bg-[var(--ds-tint-soft)] p-5">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px] bg-[var(--ds-surface)] text-[var(--ds-tint-text)]">
              <Sparkles size={20} aria-hidden />
            </span>
            <div>
              <p className="text-[14px] font-semibold">Próxima etapa · sugestão de staff na escala</p>
              <p className="mt-1 text-[13px] text-[var(--ds-label-2)]">
                Com estes números, a tela da escala vai sugerir quem colocar em cada função: quem já serviu nela, mora perto, disse que pode e não costuma desmarcar.
              </p>
            </div>
          </aside>
        </>
      )}
    </>
  );
}
