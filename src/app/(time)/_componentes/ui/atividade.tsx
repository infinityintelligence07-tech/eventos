"use client";

import { LoaderCircle } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

import { type Atividade, atividade, levaAOutraTela } from "./atividade-logica";

const TEXTO: Record<Atividade, string> = { salvando: "Salvando…", carregando: "Carregando…" };

/** A barra aparece na hora; o aviso com texto espera um instante para não piscar em resposta rápida. */
const ESPERA_DO_AVISO_MS = 250;

/** Liga o `pendente` de quem dispara trabalho (ação, envio de formulário) ao indicador da tela. */
export function useAtividade(tipo: Atividade, ativa: boolean) {
  useEffect(() => {
    if (!ativa) return;
    return atividade.iniciar(tipo);
  }, [tipo, ativa]);
}

/**
 * useRouter que avisa o indicador ao trocar de tela por código (fechar painel, filtro, "Cancelar"). O `refresh` não
 * muda o endereço: quem usa mostra o próprio estado.
 */
export function useRoteador() {
  const router = useRouter();
  return useMemo(() => {
    const avisando =
      <A extends unknown[]>(ir: (href: string, ...resto: A) => void) =>
      (href: string, ...resto: A) => {
        if (levaAOutraTela({ destino: new URL(href, window.location.href).href, aqui: window.location.href })) atividade.navegacaoIniciada();
        ir(href, ...resto);
      };
    return { ...router, push: avisando(router.push), replace: avisando(router.replace) };
  }, [router]);
}

/** O endereço mudou = a tela pedida chegou. Separado por causa do Suspense que o useSearchParams exige. */
function FimDaNavegacao() {
  const caminho = usePathname();
  const busca = useSearchParams().toString();
  useEffect(() => {
    atividade.navegacaoConcluida();
  }, [caminho, busca]);
  return null;
}

/**
 * Todo clique que faz o servidor trabalhar mostra na hora que foi recebido: barra no topo, cursor de espera e, se
 * passar de um instante, o aviso "Salvando…" ou "Carregando…" (docs/08 §3.12). Fica no layout do time.
 */
export function IndicadorDeAtividade() {
  const atual = useSyncExternalStore(atividade.assinar, atividade.atual, () => null);
  const [comAviso, setComAviso] = useState(false);
  const camadaRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function aoClicar(evento: MouseEvent) {
      const link = (evento.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!link) return;
      const vaiTrocar = levaAOutraTela({
        destino: link.href,
        aqui: window.location.href,
        target: link.target,
        download: link.hasAttribute("download"),
        botao: evento.button,
        comTecla: evento.metaKey || evento.ctrlKey || evento.shiftKey || evento.altKey,
      });
      if (vaiTrocar) atividade.navegacaoIniciada();
    }
    // Na captura: o <Link> do Next cancela o evento para navegar ele mesmo.
    document.addEventListener("click", aoClicar, true);
    return () => document.removeEventListener("click", aoClicar, true);
  }, []);

  useEffect(() => {
    if (atual) document.documentElement.dataset.ocupado = "";
    else delete document.documentElement.dataset.ocupado;
    if (!atual) {
      setComAviso(false);
      return;
    }
    // Camada do topo do navegador: o painel lateral é um <dialog> modal e cobriria qualquer z-index. Mostrado depois
    // dele, o indicador fica por cima. Navegador sem a API só perde isso (o indicador segue fixo no topo).
    const camada = camadaRef.current;
    try {
      camada?.showPopover?.();
    } catch {
      // Já estava aberta.
    }
    const espera = setTimeout(() => setComAviso(true), ESPERA_DO_AVISO_MS);
    return () => {
      clearTimeout(espera);
      try {
        camada?.hidePopover?.();
      } catch {
        // Já estava fechada.
      }
    };
  }, [atual]);

  return (
    <>
      <Suspense fallback={null}>
        <FimDaNavegacao />
      </Suspense>
      {/* Quem usa leitor de tela ouve o texto daqui: a região existe antes de o texto mudar. */}
      <p role="status" aria-live="polite" className="sr-only">
        {atual && comAviso ? TEXTO[atual] : ""}
      </p>
      <div ref={camadaRef} popover="manual" aria-hidden="true" className="camada-de-atividade">
        {atual && <div className="barra-de-atividade" />}
        {atual && comAviso && (
          <div className="pointer-events-none fixed inset-x-0 top-3 flex justify-center px-4">
            <span className="aviso-de-atividade inline-flex items-center gap-2 rounded-full bg-[var(--ds-label)] px-4 py-2 text-[14px] font-semibold tracking-normal text-[var(--ds-surface)] normal-case shadow-[var(--ds-shadow-3)]">
              <LoaderCircle size={16} aria-hidden className="animate-spin motion-reduce:animate-none" />
              {TEXTO[atual]}
            </span>
          </div>
        )}
      </div>
    </>
  );
}
