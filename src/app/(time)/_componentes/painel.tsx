"use client";

import {
  BedDouble,
  CalendarCheck,
  CalendarDays,
  Contact,
  Database,
  Eye,
  ChartColumn,
  FlaskConical,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  MessageCircle,
  MessagesSquare,
  Moon,
  Plane,
  Receipt,
  Settings,
  Sun,
  type LucideIcon,
  UserRound,
  Users,
  X,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { type ReactNode, useEffect, useState } from "react";

import { sair } from "../_servidor/sessao";
import { abrirAvisoAcao, marcarTodosComoLidosAcao } from "../avisos/acoes";
import { SinoDeAvisos, type SinoNaTela } from "./avisos/sino";
import { type ContadoresDoMenu, GRUPOS_DO_MENU, type ItemDoMenu, itemAtivoDoMenu, type RotaDoMenu, rotasDoMenu } from "./menu";
import { IndicadorDeAtividade } from "./ui/atividade";
import { ProvedorDeToast } from "./ui/toast";

const ICONES: Record<ItemDoMenu, LucideIcon> = {
  "Painel de controle": LayoutDashboard,
  Dashboard: ChartColumn,
  Calendário: CalendarDays,
  Escalas: Users,
  "Central de conversas": MessagesSquare,
  Comunicação: MessageCircle,
  Disponibilidade: CalendarCheck,
  Pessoas: Contact,
  Voos: Plane,
  Hospedagem: BedDouble,
  Custos: Receipt,
  Configurações: Settings,
  "Visão da agência": Eye,
};

export type UsuarioDoPainel = {
  nome: string;
  email: string;
  origem: "SESSAO" | "LOCAL" | "DEMO";
  perfis: ("EVENTOS_TIME" | "EVENTOS_LIDER")[];
  /** Também é staff (tem pessoa_evento): ganha o atalho para "Meu cadastro". */
  ehStaff: boolean;
  /** Está na lista de quem vê a tela da agência (core/autorizacao/visao-da-agencia.ts): ganha o item no menu. */
  veAAgencia?: boolean;
};

/** Calculado no servidor pelo layout (guarda de escrita e ator da requisição). */
/** `motivoDaEscrita`: por que está somente leitura (texto da guarda, sem segredo), na dica do selo. */
/**
 * `contadores`: pendências por item do menu (as da fila do Painel de controle). Chega como promessa: a conta é a parte
 * cara do layout e não segura a tela. Sem o campo, ou enquanto ela não termina, o menu aparece sem números.
 */
export type AmbienteDoPainel = { escritaLiberada: boolean; motivoDaEscrita?: string; /** Ambiente de teste publicado (docs/11). */ teste?: boolean; usuario: UsuarioDoPainel | null; contadores?: Promise<ContadoresDoMenu>; sino?: SinoNaTela | null };

/**
 * Os números do menu, quando a conta do servidor termina. Sem Suspense de propósito: depois de uma ação que grava, o
 * layout manda uma promessa nova, e os números anteriores continuam na tela até os novos chegarem (nada pisca e a
 * tela não espera por eles).
 */
function useContadores(promessa: Promise<ContadoresDoMenu> | undefined): ContadoresDoMenu {
  const [contadores, setContadores] = useState<ContadoresDoMenu>({});
  useEffect(() => {
    if (!promessa) return;
    let atual = true;
    // Promise.resolve: também aceita o valor pronto (a promessa que vem do servidor é um thenable do React).
    Promise.resolve(promessa).then(
      (valor) => {
        if (atual) setContadores(valor);
      },
      // A resposta foi cortada no meio (saiu da tela, rede): o menu fica com o que tinha.
      () => undefined,
    );
    return () => {
      atual = false;
    };
  }, [promessa]);
  return contadores;
}

/** O sino do time (docs/08 §4.7). Sem `sino` (a conta falhou ou a tela não tem usuário), não aparece. */
function Sino({ ambiente, variante }: { ambiente: AmbienteDoPainel; variante: "menu" | "barra" }) {
  if (!ambiente.sino) return null;
  return <SinoDeAvisos sino={ambiente.sino} abrir={abrirAvisoAcao} marcarTodos={marcarTodosComoLidosAcao} todos="/avisos" variante={variante} />;
}

// `tela-baixa:` (globals.css): com a janela baixa o menu aperta os espaços para caber sem rolagem.
const TITULO_DO_GRUPO = "mb-2 px-3 text-[12px] font-medium tracking-[0.012em] text-white/55 tela-baixa:mb-1";
const ESPACO_ENTRE_GRUPOS = "mt-5 tela-baixa:mt-3";

function BarraLateral({ aberta, aoFechar, rotas, ambiente }: { aberta: boolean; aoFechar: () => void; rotas: RotaDoMenu[]; ambiente: AmbienteDoPainel }) {
  const ativoNoMenu = itemAtivoDoMenu(usePathname());
  const ehStaff = ambiente.usuario?.ehStaff ?? false;
  const contadores = useContadores(ambiente.contadores);
  return (
    <aside
      className={`app-sidebar fixed inset-y-0 left-0 z-50 flex w-[260px] flex-col px-3 transition-transform duration-200 lg:translate-x-0 ${
        aberta ? "translate-x-0" : "-translate-x-full"
      }`}
    >
      <div className="flex items-center justify-between px-3 pt-6 pb-2 tela-baixa:pt-4">
        <Link href="/inicio" className="flex items-center gap-3" onClick={aoFechar}>
          <Image src="/images/logo/logo-branco.svg" alt="IAM" width={74} height={30} className="h-7 w-auto" priority />
          <span className="text-[17px] font-semibold tracking-[-0.01em]">Eventos</span>
        </Link>
        <div className="flex items-center gap-1">
          <span className="hidden lg:block">
            <Sino ambiente={ambiente} variante="menu" />
          </span>
          <button type="button" className="rounded-lg p-2 text-white/80 hover:bg-white/10 lg:hidden" onClick={aoFechar} aria-label="Fechar menu">
            <X size={20} />
          </button>
        </div>
      </div>
      <nav className="mt-5 flex-1 overflow-y-auto pb-4 tela-baixa:mt-3 tela-baixa:pb-1" aria-label="Menu principal">
        {GRUPOS_DO_MENU.map((grupo) => {
          const itens = rotas.filter((rota) => rota.grupo === grupo);
          if (itens.length === 0) return null;
          return (
            <div key={grupo ?? "inicio"} className={grupo ? ESPACO_ENTRE_GRUPOS : ""}>
              {grupo && <h2 className={TITULO_DO_GRUPO}>{grupo}</h2>}
              <ul className="flex flex-col gap-0.5">
                {itens.map((item) => {
                  const Icone = ICONES[item.nome];
                  const ativo = item.nome === ativoNoMenu;
                  const pendencias = contadores[item.nome] ?? 0;
                  return (
                    <li key={item.nome}>
                      <Link
                        href={item.href}
                        onClick={aoFechar}
                        aria-current={ativo ? "page" : undefined}
                        className={`menu-item ${ativo ? "menu-item-active" : "menu-item-inactive"}`}
                      >
                        <Icone size={20} className="shrink-0" aria-hidden />
                        <span className="min-w-0 flex-1">
                          {item.nome}
                          {/* O nome ocupa a linha: a etiqueta vai embaixo, para o item não quebrar em duas linhas tortas. */}
                          {item.emBreve && <span className="block text-[11px] font-medium leading-[1.2] text-white/60">em breve</span>}
                        </span>
                        {pendencias > 0 && (
                          <span className="rounded-full bg-white/20 px-2 py-0.5 text-[12px] font-semibold leading-[1.3] tabular-nums text-white">
                            {pendencias}
                            <span className="sr-only">{pendencias === 1 ? " pendência" : " pendências"}</span>
                          </span>
                        )}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
        {ehStaff && (
          <div className={ESPACO_ENTRE_GRUPOS}>
            <h2 className={TITULO_DO_GRUPO}>Você no staff</h2>
            <Link href="/meu-cadastro" onClick={aoFechar} className="menu-item menu-item-inactive">
              <UserRound size={20} className="shrink-0" aria-hidden />
              Meu cadastro
            </Link>
          </div>
        )}
      </nav>
      <RodapeDoMenu ambiente={ambiente} />
    </aside>
  );
}

// Botões do rodapé do menu, com o nome escrito: ficam numa linha própria, embaixo do usuário.
const BOTAO_DO_RODAPE = "flex h-9 tela-baixa:h-8 w-full items-center justify-center gap-2 rounded-[10px] text-[13px] font-medium text-white/85 hover:bg-white/10 hover:text-white";

function AlternarTema() {
  const [escuro, setEscuro] = useState(false);
  useEffect(() => setEscuro(document.documentElement.classList.contains("dark")), []);

  function alternar() {
    const raiz = document.documentElement;
    const proximo = !escuro;
    raiz.classList.toggle("dark", proximo);
    if (proximo) raiz.dataset.dsScheme = "dark";
    else delete raiz.dataset.dsScheme;
    localStorage.setItem("tema", proximo ? "escuro" : "claro");
    setEscuro(proximo);
  }

  return (
    <button
      type="button"
      onClick={alternar}
      aria-label={escuro ? "Usar tema claro" : "Usar tema escuro"}
      className={BOTAO_DO_RODAPE}
    >
      {escuro ? <Sun size={18} aria-hidden /> : <Moon size={18} aria-hidden />}
      {escuro ? "Tema claro" : "Tema escuro"}
    </button>
  );
}

// O fundo é opaco (surface + o tom por cima): o selo aparece tanto no menu azul quanto na barra clara do celular.
function SeloDoAmbiente({ ambiente }: { ambiente: AmbienteDoPainel }) {
  const local = ambiente.usuario?.origem === "LOCAL";
  if (ambiente.teste) {
    // Sempre à vista: quem testa precisa saber que não está no sistema de verdade.
    return (
      <span
        className="inline-flex items-center gap-1.5 rounded-full bg-[var(--ds-orange-soft)] px-3 py-1 text-[12px] font-medium text-[var(--ds-orange-deep)]"
        title="Ambiente de teste: pessoas fictícias e banco separado. Nada daqui vai para o sistema de verdade."
      >
        <FlaskConical size={14} aria-hidden />
        {ambiente.escritaLiberada ? "Ambiente de teste" : "Ambiente de teste · somente leitura"}
      </span>
    );
  }
  if (ambiente.escritaLiberada) {
    // Na produção com escrita liberada é o funcionamento normal: o time não precisa de selo. Só o ambiente local avisa.
    if (!local) return null;
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--ds-surface)] [background-image:linear-gradient(var(--ds-green-soft),var(--ds-green-soft))] px-3 py-1 text-[12px] font-medium text-[var(--ds-green-deep)]">
        <Database size={14} aria-hidden />
        Versão local
      </span>
    );
  }
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full bg-[var(--ds-surface)] [background-image:linear-gradient(var(--ds-orange-soft),var(--ds-orange-soft))] px-3 py-1 text-[12px] font-medium text-[var(--ds-orange-deep)]"
      title={`Escrita desligada neste ambiente: dá para consultar, mas nada é gravado.${ambiente.motivoDaEscrita ? ` Motivo: ${ambiente.motivoDaEscrita}` : ""}`}
    >
      <Lock size={14} aria-hidden />
      {ambiente.usuario?.origem === "DEMO" ? "Demo · somente leitura" : "Somente leitura"}
    </span>
  );
}

function rotuloDosPerfis(perfis: UsuarioDoPainel["perfis"]): string {
  return perfis.includes("EVENTOS_LIDER") ? "Líder do time" : "Time de eventos";
}

/** "ANA SOUZA" → "AS"; sem nome cadastrado o que chega é o e-mail: as duas primeiras letras dele. */
function iniciais(nome: string): string {
  // Só letras contam: "Líder (teste)" é "LT", não "L(".
  const partes = nome.split("@")[0]!.split(/[\s._-]+/).map((parte) => parte.replace(/[^\p{L}]/gu, "")).filter(Boolean);
  const letras = partes.length > 1 ? `${partes[0]![0]}${partes.at(-1)![0]}` : (partes[0] ?? "?").slice(0, 2);
  return letras.toUpperCase();
}

/**
 * Rodapé do menu: selo do ambiente, quem está usando (nome, perfil, "trocar" no modo local) e, numa linha própria,
 * tema e "Sair" (docs/09 §3.3; a demo sem login não tem "Sair"). Fica aqui, e não numa barra no topo, para a tela
 * começar no conteúdo. O nome ocupa a largura toda ao lado das iniciais: dividindo a linha com os botões, um nome
 * sem espaço (a parte do e-mail antes do @) quebrava no meio.
 */
function RodapeDoMenu({ ambiente }: { ambiente: AmbienteDoPainel }) {
  const { usuario } = ambiente;
  return (
    <div className="border-t border-white/15 px-1 pt-3 pb-3 tela-baixa:pt-2 tela-baixa:pb-2">
      <div className="mb-3 empty:hidden tela-baixa:mb-2">
        <SeloDoAmbiente ambiente={ambiente} />
      </div>
      {usuario && (
        <div className="mb-2 flex items-center gap-2.5 px-2 tela-baixa:mb-1">
          <span aria-hidden className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/20 text-[13px] font-bold text-white">
            {iniciais(usuario.nome)}
          </span>
          <div className="min-w-0 flex-1">
            {/* Sem nome cadastrado o que chega é o e-mail: mostra só a parte antes do @ (o e-mail inteiro fica na dica). */}
            <p className="sem-caixa-alta text-[13px] font-semibold leading-[1.3] text-white [overflow-wrap:anywhere]" title={usuario.email}>
              {usuario.nome.includes("@") ? usuario.nome.split("@")[0] : usuario.nome}
            </p>
            <p className="text-[12px] text-white/65">
              {rotuloDosPerfis(usuario.perfis)}
              {usuario.origem === "LOCAL" && (
                <>
                  {" · "}
                  <Link href="/entrar-local" className="font-medium text-white underline-offset-2 hover:underline">
                    trocar
                  </Link>
                </>
              )}
            </p>
          </div>
        </div>
      )}
      <div className="flex gap-1">
        <div className="min-w-0 flex-1">
          <AlternarTema />
        </div>
        {usuario && usuario.origem !== "DEMO" && (
          <form action={sair} className="min-w-0 flex-1">
            <button type="submit" className={BOTAO_DO_RODAPE} aria-label={`Sair (${usuario.nome})`}>
              <LogOut size={18} aria-hidden />
              Sair
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

export function Painel({ ambiente, children }: { ambiente: AmbienteDoPainel; children: ReactNode }) {
  const [menuAberto, setMenuAberto] = useState(false);
  return (
    <div data-ds="" className="min-h-screen">
      <a
        href="#conteudo"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[70] focus:rounded-[10px] focus:bg-[var(--ds-surface)] focus:px-4 focus:py-2 focus:text-[14px] focus:font-semibold focus:text-[var(--ds-tint-text)] focus:shadow-[var(--ds-shadow-3)]"
      >
        Pular para o conteúdo
      </a>
      {/* O provedor envolve também o menu: o sino mostra toast ("3 avisos marcados como lidos"). */}
      <IndicadorDeAtividade />
      <ProvedorDeToast>
      <BarraLateral aberta={menuAberto} aoFechar={() => setMenuAberto(false)} rotas={rotasDoMenu(ambiente.usuario ?? { perfis: [] })} ambiente={ambiente} />
      {menuAberto && (
        <div className="fixed inset-0 z-40 bg-[var(--ds-scrim)] lg:hidden" onClick={() => setMenuAberto(false)} aria-hidden="true" />
      )}
      <div className="min-w-0 lg:ml-[260px]">
        {/* Só no celular e no tablet: no computador o menu está sempre à vista e o usuário fica no rodapé dele. */}
        <header className="app-header sticky top-0 z-30 flex items-center gap-3 px-4 py-3 md:px-6 lg:hidden">
          <button
            type="button"
            className="flex h-11 w-11 items-center justify-center rounded-lg border border-[var(--ds-separator)] text-[var(--ds-label-2)]"
            onClick={() => setMenuAberto(true)}
            aria-label="Abrir menu"
          >
            <Menu size={20} />
          </button>
          <span className="text-[15px] font-semibold tracking-[-0.01em]">Eventos</span>
          <div className="ml-auto flex items-center gap-2">
            <SeloDoAmbiente ambiente={ambiente} />
            <Sino ambiente={ambiente} variante="barra" />
          </div>
        </header>
        <main id="conteudo" tabIndex={-1} className="mx-auto max-w-[1536px] px-4 py-5 outline-none md:px-6 md:py-6">
          {children}
        </main>
      </div>
      </ProvedorDeToast>
    </div>
  );
}
