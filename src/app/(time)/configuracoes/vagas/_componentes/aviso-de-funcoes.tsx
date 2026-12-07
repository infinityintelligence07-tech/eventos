import { Aviso } from "../../../_componentes/ui/aviso";

export const TEXTO_NENHUMA_FUNCAO_HABILITADA = "Nenhuma função habilitada neste tipo.";

/** Lista gravada no tipo, só com códigos que ainda estão ativos. */
export function funcoesHabilitadasVisiveis(habilitadas: readonly string[], ativas: readonly { codigo: string; nome: string }[]): { codigo: string; nome: string }[] {
  const permitidas = new Set(habilitadas);
  return ativas.filter((funcao) => permitidas.has(funcao.codigo));
}

/** Tipo sem função habilitada: a geração não cria vaga até a líder marcar alguma. */
export function AvisoDeFuncoesHabilitadas({
  habilitadas,
  funcoes,
}: {
  habilitadas: readonly string[];
  funcoes: readonly { codigo: string; nome: string }[];
}) {
  const visiveis = funcoesHabilitadasVisiveis(habilitadas, funcoes);
  if (visiveis.length === 0) {
    return (
      <Aviso tom="atencao">
        {TEXTO_NENHUMA_FUNCAO_HABILITADA} As vagas deste tipo não são geradas até a líder habilitar alguma função.
      </Aviso>
    );
  }
  return (
    <p className="text-[14px]">
      <span className="font-medium">Funções habilitadas:</span> {visiveis.map((funcao) => funcao.nome).join(", ")}.
    </p>
  );
}
