import { BotaoLink } from "@/app/(time)/_componentes/ui/botao-link";
import { CARTAO } from "@/app/(time)/_componentes/ui/classes";
import { EstadoVazio } from "@/app/(time)/_componentes/ui/estados";

export const TITULO_ENQUETE_CANCELADA = "Todos os eventos desta enquete foram cancelados.";
export const TEXTO_ENQUETE_CANCELADA =
  "Eles saíram da matriz e do convite. As respostas antigas ficam só no histórico. Não é possível marcar disponibilidade.";

/** Sem matriz, sem convite e sem atalhos de resposta. A única ação é voltar. */
export function EnqueteSemEventos() {
  return (
    <section className={CARTAO}>
      <EstadoVazio
        titulo={TITULO_ENQUETE_CANCELADA}
        nivel="h2"
        acao={
          <BotaoLink href="/disponibilidade" variante="primario">
            Voltar para a lista
          </BotaoLink>
        }
      >
        {TEXTO_ENQUETE_CANCELADA}
      </EstadoVazio>
    </section>
  );
}
