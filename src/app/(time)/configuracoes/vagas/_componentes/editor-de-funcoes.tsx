"use client";

import { useRef, useState } from "react";

import { useAcao } from "../../../_componentes/ui/acao";
import { Botao } from "../../../_componentes/ui/botao";
import { Confirmacao, PainelLateral } from "../../../_componentes/ui/dialogo";
import { salvarFuncoesHabilitadas } from "../acoes";

type Funcao = { codigo: string; nome: string };

/** A líder marca o conjunto. Desligar avisa antes de gravar. Código inativo sai no servidor. */
export function EditorDeFuncoes({
  tipoEventoId,
  nomeDoTipo,
  habilitadas,
  funcoes,
  avisoAoDesligar,
}: {
  tipoEventoId: string;
  nomeDoTipo: string;
  habilitadas: readonly string[];
  funcoes: readonly Funcao[];
  avisoAoDesligar: string;
}) {
  const [aberto, setAberto] = useState(false);
  const [confirmando, setConfirmando] = useState(false);
  const formulario = useRef<HTMLFormElement>(null);
  const salvar = useAcao(salvarFuncoesHabilitadas, () => setAberto(false));
  const marcadas = new Set(habilitadas);

  function pedirSalvar() {
    const dados = new FormData(formulario.current ?? undefined);
    const selecionados = new Set(dados.getAll("codigos").filter((valor): valor is string => typeof valor === "string"));
    const desligou = habilitadas.some((codigo) => !selecionados.has(codigo));
    if (desligou) {
      setConfirmando(true);
      return;
    }
    formulario.current?.requestSubmit();
  }

  return (
    <>
      <Botao type="button" tamanho="pequeno" onClick={() => setAberto(true)}>
        Funções deste tipo
      </Botao>
      <PainelLateral
        aberto={aberto}
        aoFechar={() => setAberto(false)}
        titulo={`Funções de ${nomeDoTipo}`}
        subtitulo="Só as marcadas geram vaga neste tipo."
        rodape={
          <>
            <Botao type="button" onClick={() => setAberto(false)}>
              Cancelar
            </Botao>
            <Botao variante="primario" type="button" onClick={pedirSalvar}>
              Salvar funções
            </Botao>
          </>
        }
      >
        <form ref={formulario} action={salvar.despachar} className="grid grid-cols-1 gap-2">
          <input type="hidden" name="tipoEventoId" value={tipoEventoId} />
          {funcoes.map((funcao) => (
            <label key={funcao.codigo} className="flex items-center gap-2 text-[14px]">
              <input type="checkbox" name="codigos" value={funcao.codigo} defaultChecked={marcadas.has(funcao.codigo)} />
              {funcao.nome}
            </label>
          ))}
        </form>
      </PainelLateral>
      <Confirmacao
        aberto={confirmando}
        aoFechar={() => setConfirmando(false)}
        titulo="Desligar função"
        descricao={avisoAoDesligar}
        rotuloConfirmar="Salvar mesmo assim"
        aoConfirmar={() => {
          setConfirmando(false);
          formulario.current?.requestSubmit();
        }}
      />
    </>
  );
}
