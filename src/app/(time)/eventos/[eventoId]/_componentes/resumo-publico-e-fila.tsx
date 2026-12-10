"use client";

import { type KeyboardEvent, useActionState, useEffect, useRef, useState } from "react";

import type { ResultadoAcao } from "../../../_servidor/formulario";
import { useAtividade } from "../../../_componentes/ui/atividade";
import { CampoDeTexto } from "../../../_componentes/ui/campo";
import { type EstadoDoSalvamento, IndicadorDeSalvamento } from "../../../_componentes/ui/indicador-de-salvamento";
import { useToastDoResultado } from "../../../_componentes/ui/toast";
import { ajudaDaExpectativa } from "./ajuda-do-publico";

type Acao = (estado: ResultadoAcao, form: FormData) => Promise<ResultadoAcao>;

const texto = (valor: number | null) => (valor === null ? "" : String(valor));

/** Salva ao sair do campo (doc 08 §3.6); em erro o valor digitado fica. */
export function PublicoEFila({
  acao,
  eventoId,
  atualizadoEm,
  expectativaPublico,
  pessoasNaFila,
  publicoOrigem,
  usaFila,
  filaPresumida,
  mostraTreinador,
  vagasTreinador,
  editavel,
}: {
  acao: Acao;
  eventoId: string;
  atualizadoEm: string;
  expectativaPublico: number | null;
  pessoasNaFila: number | null;
  publicoOrigem: string | null;
  usaFila: boolean;
  /** Metade do público: vale enquanto o campo da fila está vazio. */
  filaPresumida: number | null;
  /** O tipo contém TREINADOR. Desligado, o campo não entra no formulário e o valor gravado fica. */
  mostraTreinador: boolean;
  vagasTreinador: number | null;
  editavel: boolean;
}) {
  const [estado, despachar, pendente] = useActionState(acao, { ok: true } as ResultadoAcao);
  useAtividade("salvando", pendente);
  useToastDoResultado(estado);
  const formulario = useRef<HTMLFormElement>(null);
  const [salvamento, setSalvamento] = useState<EstadoDoSalvamento>({ situacao: "ocioso" });
  const [publico, setPublico] = useState(texto(expectativaPublico));
  const [naFila, setNaFila] = useState(texto(pessoasNaFila));
  const [treinador, setTreinador] = useState(texto(vagasTreinador));
  const salvos = useRef({ publico: texto(expectativaPublico), naFila: texto(pessoasNaFila), treinador: texto(vagasTreinador) });
  const anterior = useRef(estado);

  useEffect(() => {
    if (pendente) setSalvamento({ situacao: "salvando" });
  }, [pendente]);

  useEffect(() => {
    if (estado === anterior.current) return;
    anterior.current = estado;
    setSalvamento(estado.ok ? { situacao: "salvo", em: new Date() } : { situacao: "erro" });
    if (estado.ok) salvos.current = { publico, naFila, treinador };
  }, [estado, publico, naFila, treinador]);

  useEffect(() => {
    if (window.location.hash === "#fila") document.getElementById("campo-pessoasNaFila")?.focus();
  }, []);

  function salvarComEnter(evento: KeyboardEvent<HTMLInputElement>) {
    if (evento.key !== "Enter") return;
    evento.preventDefault();
    salvarSeMudou();
  }

  function salvarSeMudou() {
    if (publico.trim() === salvos.current.publico && naFila.trim() === salvos.current.naFila && treinador.trim() === salvos.current.treinador) return;
    formulario.current?.requestSubmit();
  }

  const erros = estado.ok ? {} : (estado.campos ?? {});
  if (!editavel) {
    return (
      <dl className="grid grid-cols-1 gap-3 text-[14px]">
        <div>
          <dt className="text-[12px] text-[var(--ds-label-2)]">Expectativa de público</dt>
          <dd className="tabular-nums">{expectativaPublico ?? "Não informada"}</dd>
        </div>
        {usaFila && (
          <div>
            <dt className="text-[12px] text-[var(--ds-label-2)]">Pessoas na fila</dt>
            <dd className="tabular-nums">{pessoasNaFila ?? (filaPresumida === null ? "Não informada" : `${filaPresumida} (metade do público)`)}</dd>
          </div>
        )}
        {mostraTreinador && (
          <div>
            <dt className="text-[12px] text-[var(--ds-label-2)]">Vagas de treinador</dt>
            <dd className="tabular-nums">{vagasTreinador ?? "Não informadas"}</dd>
          </div>
        )}
      </dl>
    );
  }

  return (
    <form ref={formulario} action={despachar} className="grid grid-cols-1 gap-4" onSubmit={() => setSalvamento({ situacao: "salvando" })}>
      <input type="hidden" name="eventoId" value={eventoId} />
      <input type="hidden" name="atualizadoEm" value={atualizadoEm} />
      <CampoDeTexto
        nome="expectativaPublico"
        rotulo="Expectativa de público"
        numerico
        value={publico}
        onChange={(evento) => setPublico(evento.target.value)}
        onBlur={salvarSeMudou}
        onKeyDown={salvarComEnter}
        erros={erros.expectativaPublico}
        ajuda={ajudaDaExpectativa(publicoOrigem)}
      />
      {usaFila && (
        <div id="fila">
          <CampoDeTexto
            nome="pessoasNaFila"
            rotulo="Pessoas na fila"
            numerico
            value={naFila}
            onChange={(evento) => setNaFila(evento.target.value)}
            onBlur={salvarSeMudou}
            onKeyDown={salvarComEnter}
            erros={erros.pessoasNaFila}
            ajuda={
              filaPresumida === null
                ? "Vazio, o sistema usa metade do público. Informe a expectativa de público."
                : `Vazio, o sistema usa metade do público (${filaPresumida}). Digite só se o número for outro.`
            }
          />
        </div>
      )}
      {mostraTreinador && (
        <>
          <input type="hidden" name="vagasTreinadorInformado" value="1" />
          <CampoDeTexto
            nome="vagasTreinador"
            rotulo="Vagas de treinador"
            numerico
            value={treinador}
            onChange={(evento) => setTreinador(evento.target.value)}
            onBlur={salvarSeMudou}
            onKeyDown={salvarComEnter}
            erros={erros.vagasTreinador}
            ajuda="De 1 a 500. Vazio não gera vaga de treinador."
          />
        </>
      )}
      <IndicadorDeSalvamento estado={salvamento} aoTentarDeNovo={() => formulario.current?.requestSubmit()} />
    </form>
  );
}
