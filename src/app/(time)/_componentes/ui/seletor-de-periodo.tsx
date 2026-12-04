import type { ReactNode } from "react";

import { CAMPO, classesDoBotao, idDoCampo } from "./classes";

// Seletor de início e fim na URL (GET), para a Dashboard da agência e, depois, Custos e Voos.
// Não valida: a página confere com `lerIntervalo` antes de consultar. Os outros filtros voltam como campos ocultos.

export type NomesDoPeriodo = { inicio: string; fim: string };

export type PropsDoSeletorDePeriodo = {
  /** Valor atual do campo (AAAA-MM-DD ou o que a URL trouxe). */
  inicio: string;
  fim: string;
  /** Caminho do GET, sem a consulta. */
  caminho: string;
  /** Parâmetros da URL que o formulário devolve junto (polo, tipo, ver). */
  preservar?: Record<string, string | string[] | undefined>;
  nomes?: NomesDoPeriodo;
  /** Mensagem já decidida pela página, quando a URL não passou na validação. */
  erro?: string | null;
  id?: string;
};

const NOMES_PADRAO: NomesDoPeriodo = { inicio: "inicio", fim: "fim" };

/** Só devolve o que cabe num campo oculto: texto curto, chave simples, e nunca as próprias datas (senão duplicam). */
export function parametrosOcultosDoSeletor(preservar: Record<string, string | string[] | undefined> | undefined, nomes: NomesDoPeriodo): { nome: string; valor: string }[] {
  if (!preservar) return [];
  const pulados = new Set([nomes.inicio, nomes.fim]);
  return Object.entries(preservar).flatMap(([nome, valor]) => {
    if (pulados.has(nome) || !/^[A-Za-z][A-Za-z0-9_-]{0,40}$/.test(nome)) return [];
    if (typeof valor !== "string") return [];
    const texto = valor.trim();
    if (!texto || texto.length > 80) return [];
    return [{ nome, valor: texto }];
  });
}

const valorDoInput = (texto: string) => (/^\d{4}-\d{2}-\d{2}$/.test(texto) ? texto : "");

function CampoDeData({ id, nome, rotulo, valor, limite, descritoPor, invalido }: { id: string; nome: string; rotulo: string; valor: string; limite: { min?: string; max?: string }; descritoPor?: string; invalido: boolean }) {
  return (
    <label htmlFor={id} className="flex items-center gap-2 text-[13px] text-[var(--ds-label-2)]">
      {rotulo}
      <input
        id={id}
        type="date"
        name={nome}
        defaultValue={valorDoInput(valor)}
        min={limite.min}
        max={limite.max}
        aria-invalid={invalido ? true : undefined}
        aria-describedby={descritoPor}
        className={`${CAMPO} w-[9.5rem]`}
      />
    </label>
  );
}

export function SeletorDePeriodo({ inicio, fim, caminho, preservar, nomes = NOMES_PADRAO, erro, id = "seletor-periodo" }: PropsDoSeletorDePeriodo): ReactNode {
  const inicioId = idDoCampo(`${id}-${nomes.inicio}`);
  const fimId = idDoCampo(`${id}-${nomes.fim}`);
  const fusoId = `${id}-fuso`;
  const erroId = `${id}-erro`;
  const descritoPor = [fusoId, erro ? erroId : null].filter(Boolean).join(" ") || undefined;
  const inicioValor = valorDoInput(inicio);
  const fimValor = valorDoInput(fim);
  const ocultos = parametrosOcultosDoSeletor(preservar, nomes);

  return (
    <form method="get" action={caminho} className="flex flex-wrap items-center gap-2">
      <fieldset className="flex flex-wrap items-center gap-2">
        <legend className="sr-only">Período</legend>
        {ocultos.map((campo) => (
          <input key={campo.nome} type="hidden" name={campo.nome} value={campo.valor} />
        ))}
        <CampoDeData id={inicioId} nome={nomes.inicio} rotulo="Início" valor={inicio} limite={{ max: fimValor || undefined }} descritoPor={descritoPor} invalido={Boolean(erro)} />
        <CampoDeData id={fimId} nome={nomes.fim} rotulo="Fim" valor={fim} limite={{ min: inicioValor || undefined }} descritoPor={descritoPor} invalido={Boolean(erro)} />
        <button type="submit" className={classesDoBotao({ variante: "secundario", tamanho: "normal" })}>
          Aplicar
        </button>
        <p id={fusoId} className="text-[12px] text-[var(--ds-label-2)]">
          Datas em São Paulo (America/Sao_Paulo).
        </p>
        {erro ? (
          <p id={erroId} role="alert" className="w-full text-[12px] font-medium text-[var(--ds-red-deep)]">
            {erro}
          </p>
        ) : null}
      </fieldset>
    </form>
  );
}
