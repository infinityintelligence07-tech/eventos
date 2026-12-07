import { Aviso } from "../../../_componentes/ui/aviso";
import { SecaoRecolhivel } from "../../../_componentes/ui/secao-recolhivel";

export const TEXTO_NENHUMA_FUNCAO_HABILITADA = "Nenhuma função habilitada neste tipo.";
export const TEXTO_USE_FUNCOES_DESTE_TIPO = "Use Funções deste tipo.";

/** Lista gravada no tipo, só com códigos que ainda estão ativos. */
export function funcoesHabilitadasVisiveis(habilitadas: readonly string[], ativas: readonly { codigo: string; nome: string }[]): { codigo: string; nome: string }[] {
  const permitidas = new Set(habilitadas);
  return ativas.filter((funcao) => permitidas.has(funcao.codigo));
}

/** Tipo sem função: uma faixa. Com função: a contagem, e os nomes recolhidos. */
export function AvisoDeFuncoesHabilitadas({
  habilitadas,
  funcoes,
  edita,
  nomeDoTipo,
  idDoAviso,
  idDaSecao,
}: {
  habilitadas: readonly string[];
  funcoes: readonly { codigo: string; nome: string }[];
  edita: boolean;
  nomeDoTipo: string;
  idDoAviso: string;
  idDaSecao: string;
}) {
  const visiveis = funcoesHabilitadasVisiveis(habilitadas, funcoes);
  if (visiveis.length === 0) {
    return (
      <div id={idDoAviso}>
        <Aviso tom="atencao">
          {TEXTO_NENHUMA_FUNCAO_HABILITADA} As vagas deste tipo não são geradas até a líder habilitar alguma função.
          {edita ? ` ${TEXTO_USE_FUNCOES_DESTE_TIPO}` : ""}
        </Aviso>
      </div>
    );
  }
  const titulo = visiveis.length === 1 ? `1 função habilitada em ${nomeDoTipo}` : `${visiveis.length} funções habilitadas em ${nomeDoTipo}`;
  return (
    <SecaoRecolhivel id={idDaSecao} titulo={titulo} nivel="h3">
      <ul className="grid grid-cols-1 gap-1 text-[14px]">
        {visiveis.map((funcao) => (
          <li key={funcao.codigo}>{funcao.nome}</li>
        ))}
      </ul>
    </SecaoRecolhivel>
  );
}
