"use client";

import { useEffect, useRef, useState } from "react";

import { useAcao } from "../../../_componentes/ui/acao";
import { Botao } from "../../../_componentes/ui/botao";
import { Confirmacao, PainelLateral } from "../../../_componentes/ui/dialogo";
import { salvarFuncoesHabilitadas } from "../acoes";
import { conjuntoMudou, descricaoDaConfirmacao, nomesDesligados, tituloDaConfirmacao } from "./editor-de-funcoes-logica";

type Funcao = { codigo: string; nome: string };

export function ListaDeFuncoesDoTipo({
  sigla,
  funcoes,
  marcadas,
  aoAlternar,
  primeiro,
}: {
  sigla: string;
  funcoes: readonly Funcao[];
  marcadas: ReadonlySet<string>;
  aoAlternar: (codigo: string, marcado: boolean) => void;
  primeiro?: { current: HTMLInputElement | null };
}) {
  return (
    <fieldset className="grid grid-cols-1">
      <legend className="sr-only">Funções que geram vaga em {sigla}</legend>
      {funcoes.map((funcao, indice) => (
        <label key={funcao.codigo} className="flex min-h-6 items-center gap-2 py-1 text-[14px]">
          <input
            ref={indice === 0 ? primeiro : undefined}
            autoFocus={indice === 0}
            type="checkbox"
            name="codigos"
            value={funcao.codigo}
            checked={marcadas.has(funcao.codigo)}
            onChange={(evento) => aoAlternar(funcao.codigo, evento.target.checked)}
          />
          {funcao.nome}
        </label>
      ))}
    </fieldset>
  );
}

/** A líder marca o conjunto. Desligar avisa antes de gravar. Código inativo sai no servidor. */
export function EditorDeFuncoes({
  tipoEventoId,
  nomeDoTipo,
  sigla,
  habilitadas,
  funcoes,
  avisoAoDesligar,
  idDoAviso,
}: {
  tipoEventoId: string;
  nomeDoTipo: string;
  sigla: string;
  habilitadas: readonly string[];
  funcoes: readonly Funcao[];
  avisoAoDesligar: string;
  /** Liga o botão à faixa de tipo sem função, quando ela está na tela. */
  idDoAviso?: string;
}) {
  const [aberto, setAberto] = useState(false);
  const [confirmando, setConfirmando] = useState(false);
  const [marcadas, setMarcadas] = useState<string[]>(() => habilitadas.filter((codigo) => funcoes.some((funcao) => funcao.codigo === codigo)));
  const formulario = useRef<HTMLFormElement>(null);
  const primeiro = useRef<HTMLInputElement>(null);
  const salvar = useAcao(salvarFuncoesHabilitadas, () => setAberto(false));
  const ativas = new Set(funcoes.map((funcao) => funcao.codigo));
  const selecionadas = new Set(marcadas);
  const sujo = conjuntoMudou(habilitadas, selecionadas, ativas);
  const nomes = nomesDesligados(habilitadas, selecionadas, funcoes);

  useEffect(() => {
    if (aberto) primeiro.current?.focus();
  }, [aberto]);

  function abrir() {
    setMarcadas(habilitadas.filter((codigo) => ativas.has(codigo)));
    setAberto(true);
  }

  function alternar(codigo: string, marcado: boolean) {
    setMarcadas((atuais) => (marcado ? [...atuais, codigo] : atuais.filter((item) => item !== codigo)));
  }

  function pedirSalvar() {
    if (nomes.length > 0) {
      setConfirmando(true);
      return;
    }
    formulario.current?.requestSubmit();
  }

  return (
    <>
      <Botao type="button" onClick={abrir} aria-label={`Funções deste tipo de ${nomeDoTipo}`} aria-describedby={idDoAviso}>
        Funções deste tipo
      </Botao>
      <PainelLateral
        aberto={aberto}
        aoFechar={() => setAberto(false)}
        titulo={`Funções de ${nomeDoTipo}`}
        subtitulo="Só as marcadas geram vaga neste tipo."
        alteracoesNaoSalvas={sujo}
        rodape={(fechar) => (
          <>
            <Botao type="button" onClick={fechar} data-fechar-painel="descarte">
              Cancelar
            </Botao>
            <Botao variante="primario" type="button" onClick={pedirSalvar} carregando={salvar.pendente} textoCarregando="Salvando…">
              Salvar funções
            </Botao>
          </>
        )}
      >
        <form ref={formulario} action={salvar.despachar}>
          <input type="hidden" name="tipoEventoId" value={tipoEventoId} />
          <ListaDeFuncoesDoTipo sigla={sigla} funcoes={funcoes} marcadas={selecionadas} aoAlternar={alternar} primeiro={primeiro} />
        </form>
      </PainelLateral>
      <Confirmacao
        aberto={confirmando}
        aoFechar={() => setConfirmando(false)}
        titulo={tituloDaConfirmacao(sigla, nomes, marcadas.length === 0)}
        descricao={descricaoDaConfirmacao(nomes, avisoAoDesligar, marcadas.length === 0)}
        rotuloConfirmar="Salvar mesmo assim"
        aoConfirmar={() => {
          setConfirmando(false);
          formulario.current?.requestSubmit();
        }}
      />
    </>
  );
}
