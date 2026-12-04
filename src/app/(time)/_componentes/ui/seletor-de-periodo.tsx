"use client";

import { CircleAlert } from "lucide-react";
import { type FormEvent, useEffect, useId, useRef, useState, useTransition } from "react";

import { type CampoDoErroDoIntervalo, FUSO_DO_INTERVALO, lerIntervalo } from "@/modules/indicadores";

import { useRoteador } from "./atividade";
import { CAMPO, classesDoBotao } from "./classes";
import { concluirEnvio, limitesCruzados, NAVEGACAO_DO_PERIODO, tratarEnvio } from "./seletor-de-periodo-logica";
import { type NomesDoPeriodo, NOMES_PADRAO_DO_PERIODO } from "./seletor-de-periodo-parametros";

export { parametrosOcultosDoSeletor, type NomesDoPeriodo } from "./seletor-de-periodo-parametros";

// Seletor de início e fim na URL, para a Dashboard da agência e, depois, Custos e Voos.
// O botão navega com o roteador (`scroll: false`). Polo e tipo continuam nos seletores deles.

export type PropsDoSeletorDePeriodo = {
  /** Valor atual do campo (AAAA-MM-DD ou o que a URL trouxe). */
  inicio: string;
  fim: string;
  /** Dia de hoje (AAAA-MM-DD, São Paulo), para a mesma janela do servidor. */
  hoje: string;
  /** Limite inferior do calendário. A agência manda 2020-01-01. */
  min: string;
  /** Limite superior do calendário. A agência manda 31/12 do ano de hoje + 2. */
  max: string;
  /** Caminho da tela, sem a consulta. */
  caminho: string;
  /** Parâmetros da URL que a navegação devolve junto (polo, tipo, ver). Não inclui mês/ano na agência. */
  preservar?: Record<string, string | string[] | undefined>;
  nomes?: NomesDoPeriodo;
  /** Mensagem da página quando a URL não passou na validação. A lista já está no padrão. */
  erro?: string | null;
  /** O que o intervalo recorta. Na agência: "Pelo dia em que o evento começa." */
  ajudaCriterio?: string;
};

function campoInvalido(campo: CampoDoErroDoIntervalo | undefined, qual: "inicio" | "fim"): boolean {
  if (!campo) return false;
  switch (campo) {
    case "ambos":
      return true;
    case "inicio":
      return qual === "inicio";
    case "fim":
      return qual === "fim";
    default: {
      const desconhecido: never = campo;
      return desconhecido;
    }
  }
}

export function SeletorDePeriodo({ inicio, fim, hoje, min, max, caminho, preservar, nomes = NOMES_PADRAO_DO_PERIODO, erro, ajudaCriterio }: PropsDoSeletorDePeriodo) {
  const router = useRoteador();
  const baseId = useId();
  const inicioId = `${baseId}-inicio`;
  const fimId = `${baseId}-fim`;
  const fusoId = `${baseId}-fuso`;
  const ajudaId = `${baseId}-ajuda`;
  const erroId = `${baseId}-erro`;
  const alertaRef = useRef<HTMLParagraphElement>(null);
  const [erroLocal, setErroLocal] = useState<{ motivo: string; campo: CampoDoErroDoIntervalo } | null>(null);
  const [pendente, iniciar] = useTransition();
  const mensagem = erroLocal?.motivo ?? erro ?? null;
  const leituraDaUrl = !erroLocal && erro ? lerIntervalo({ inicio, fim }, hoje, { mesAno: false }) : null;
  const campo = erroLocal?.campo ?? (leituraDaUrl && !leituraDaUrl.ok ? leituraDaUrl.campo : undefined);
  const descritoPor = [ajudaCriterio ? ajudaId : null, fusoId, mensagem ? erroId : null].filter(Boolean).join(" ") || undefined;
  const cruzado = limitesCruzados({ min, max }, inicio, fim);

  useEffect(() => {
    // Só o erro de um envio leva o foco. O que veio na URL fica visível, sem roubar o foco.
    if (erroLocal) alertaRef.current?.focus({ preventScroll: true });
  }, [erroLocal]);

  function aoEnviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    const dados = new FormData(evento.currentTarget);
    const decisao = tratarEnvio({
      inicio: String(dados.get(nomes.inicio) ?? ""),
      fim: String(dados.get(nomes.fim) ?? ""),
      caminho,
      preservar,
      nomes,
      hoje,
    });
    if (!decisao.ok) setErroLocal({ motivo: decisao.motivo, campo: decisao.campo });
    else setErroLocal(null);
    concluirEnvio(decisao, {
      focar: () => alertaRef.current?.focus(),
      navegar: (href) => iniciar(() => router.push(href, NAVEGACAO_DO_PERIODO)),
    });
  }

  return (
    <form onSubmit={aoEnviar} aria-busy={pendente || undefined} className="flex flex-wrap items-center gap-2" noValidate>
      <fieldset className="flex flex-wrap items-center gap-2">
        <legend className="sr-only">Período</legend>
        <CampoDeData
          id={inicioId}
          nome={nomes.inicio}
          rotulo="Data de início"
          valor={inicio}
          min={cruzado.inicio.min}
          max={cruzado.inicio.max}
          descritoPor={descritoPor}
          invalido={campoInvalido(campo, "inicio")}
        />
        <CampoDeData id={fimId} nome={nomes.fim} rotulo="Data de fim" valor={fim} min={cruzado.fim.min} max={cruzado.fim.max} descritoPor={descritoPor} invalido={campoInvalido(campo, "fim")} />
        <button type="submit" className={classesDoBotao({ variante: "secundario", tamanho: "normal" })}>
          {pendente ? "Aplicando…" : "Aplicar período"}
        </button>
        {ajudaCriterio ? (
          <p id={ajudaId} className="text-[13px] text-[var(--ds-label-2)]">
            {ajudaCriterio}
          </p>
        ) : null}
        <p id={fusoId} title={FUSO_DO_INTERVALO} className="text-[13px] text-[var(--ds-label-2)]">
          Datas no horário de Brasília.
        </p>
        {mensagem ? (
          <p id={erroId} ref={alertaRef} role="alert" tabIndex={-1} className="mt-1 flex w-full items-center gap-1 text-[12px] font-medium text-[var(--ds-red-deep)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ds-focus)]">
            <CircleAlert size={14} aria-hidden className="shrink-0" />
            {mensagem}
          </p>
        ) : null}
      </fieldset>
    </form>
  );
}

function CampoDeData({ id, nome, rotulo, valor, min, max, descritoPor, invalido }: { id: string; nome: string; rotulo: string; valor: string; min: string; max: string; descritoPor?: string; invalido: boolean }) {
  const valorDoInput = /^\d{4}-\d{2}-\d{2}$/.test(valor) ? valor : "";
  return (
    <label htmlFor={id} className="flex items-center gap-2 text-[13px] text-[var(--ds-label-2)]">
      {rotulo}
      <input
        id={id}
        type="date"
        name={nome}
        defaultValue={valorDoInput}
        min={min}
        max={max}
        aria-invalid={invalido ? true : undefined}
        aria-describedby={descritoPor}
        className={`${CAMPO} w-[9.5rem] ${invalido ? "border-[var(--ds-red-deep)]" : ""}`}
      />
    </label>
  );
}
