import { EsqueletoDePagina } from "@/app/(time)/_componentes/ui";

// Fica acima do layout do evento de propósito. Sem este arquivo, o Next pré-carregava cada link de evento visível
// (Escalas, Calendário, Painel) rodando o layout do evento inteiro, com banco: cinco ou seis pedidos de 14 a 17
// consultas cada ocupavam o pool de leitura por segundos e seguravam o clique seguinte. Com ele, o pré-carregamento
// para aqui (sem consulta do evento) e o clique mostra o esqueleto na hora.
export default function Carregando() {
  return <EsqueletoDePagina forma="lista" />;
}
