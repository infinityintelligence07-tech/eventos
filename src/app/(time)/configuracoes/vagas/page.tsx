import type { Metadata } from "next";

import { permissoesDoAtor } from "@/app/(time)/_servidor/usuario-atual";
import { situacaoDaEscrita } from "@/fluxos/_base";
import { FILA_DE_EXEMPLO, listarRegrasDeVagas, PUBLICO_DE_EXEMPLO } from "@/fluxos/escalas";
import { listarEmPortugues } from "@/modules/comunicacao";
import { AVISO_AO_DESLIGAR_FUNCAO, TEXTO_DO_DESCONTO_DE_STAFF, TEXTO_SEM_DESCONTO_DE_STAFF } from "@/modules/escala";

import { Aviso, FaixaSomenteLeitura } from "../../_componentes/ui/aviso";
import { Cartao } from "../../_componentes/ui/cartao";
import { FaixaSemPermissao } from "../../_componentes/ui/permissao";
import { AvisoDeFuncoesHabilitadas, funcoesHabilitadasVisiveis } from "./_componentes/aviso-de-funcoes";
import { EditorDeFuncoes } from "./_componentes/editor-de-funcoes";
import { EditorDeRegra } from "./_componentes/editor-de-regra";
import { exigirAtor } from "@/app/(time)/_servidor/usuario-atual";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Vagas por tipo de evento" };

export default async function PaginaRegrasDeVagas() {
  await exigirAtor();
  const [{ tipos, funcoes }, escrita, permissoes] = await Promise.all([listarRegrasDeVagas(), situacaoDaEscrita(), permissoesDoAtor("config.regras_vagas")]);
  const edita = escrita.liberada && permissoes["config.regras_vagas"];
  const nomes = new Map(funcoes.map((funcao) => [funcao.codigo, funcao.nome]));

  return (
    <>
      {!escrita.liberada ? <FaixaSomenteLeitura /> : !edita && <FaixaSemPermissao permissao="config.regras_vagas" />}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {tipos.map((tipo) => {
          const semFuncao = funcoesHabilitadasVisiveis(tipo.funcoesHabilitadas, funcoes).length === 0;
          const idDoAviso = `sem-funcao-${tipo.sigla}`;
          return (
          <Cartao
            key={tipo.id}
            id={`tipo-${tipo.sigla}`}
            titulo={`${tipo.nome} (${tipo.sigla})`}
            acoes={
              <span className="flex flex-wrap items-center justify-end gap-2">
                {edita && (
                  <EditorDeFuncoes
                    tipoEventoId={tipo.id}
                    nomeDoTipo={tipo.nome}
                    sigla={tipo.sigla}
                    habilitadas={tipo.funcoesHabilitadas}
                    funcoes={funcoes}
                    avisoAoDesligar={AVISO_AO_DESLIGAR_FUNCAO}
                    idDoAviso={semFuncao ? idDoAviso : undefined}
                  />
                )}
                {!tipo.erros && (
                <EditorDeRegra
                  tipoEventoId={tipo.id}
                  nomeDoTipo={tipo.nome}
                  linhas={tipo.linhas}
                  funcoes={funcoes}
                  publicoDeExemplo={PUBLICO_DE_EXEMPLO}
                  filaDeExemplo={FILA_DE_EXEMPLO}
                  escritaLiberada={edita}
                  avisoDoStaff={TEXTO_DO_DESCONTO_DE_STAFF}
                  avisoSemDesconto={TEXTO_SEM_DESCONTO_DE_STAFF}
                />
                )}
              </span>
            }
          >
            <div className="mb-3">
              <AvisoDeFuncoesHabilitadas
                habilitadas={tipo.funcoesHabilitadas}
                funcoes={funcoes}
                edita={edita}
                nomeDoTipo={tipo.nome}
                idDoAviso={idDoAviso}
                idDaSecao={`funcoes-habilitadas-${tipo.sigla}`}
              />
            </div>
            {semFuncao ? null : tipo.erros ? (
              <Aviso tom="perigo" titulo="A regra gravada tem erro.">
                {tipo.erros.join("; ")}
              </Aviso>
            ) : tipo.linhas.length === 0 ? (
              <Aviso tom="atencao">Sem regra: estes eventos não recebem vagas sugeridas.</Aviso>
            ) : (
              <>
                <ul className="grid grid-cols-1 gap-1 text-[14px]">
                  {tipo.linhas.map((linha) => (
                    <li key={linha.funcao}>
                      <span className="font-medium">{linha.nomeDaFuncao}:</span> {linha.descricao}
                    </li>
                  ))}
                </ul>
                {tipo.previa.length > 0 && (
                  <p className="mt-3 text-[13px] text-[var(--ds-label-2)]">
                    Com {PUBLICO_DE_EXEMPLO.toLocaleString("pt-BR")} pessoas de público e {FILA_DE_EXEMPLO.toLocaleString("pt-BR")} na fila, e ninguém escalado:{" "}
                    {listarEmPortugues(tipo.previa.map((vaga) => `${vaga.quantidade.toLocaleString("pt-BR")} ${nomes.get(vaga.funcao) ?? vaga.funcao}`))}.
                  </p>
                )}
                {tipo.descontaApoio && (
                  <Aviso tom="informacao" titulo="No evento" className="mt-3">
                    {TEXTO_DO_DESCONTO_DE_STAFF}
                  </Aviso>
                )}
              </>
            )}
          </Cartao>
          );
        })}
      </div>
    </>
  );
}
