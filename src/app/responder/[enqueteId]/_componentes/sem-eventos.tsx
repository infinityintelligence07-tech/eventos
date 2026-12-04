import { EstadoVazio } from "@/app/(time)/_componentes/ui/estados";

export const TITULO_SEM_EVENTOS = "Não há eventos para responder nesta enquete.";
export const TEXTO_SEM_EVENTOS =
  "Os eventos foram cancelados. Sua resposta antiga, se houver, permanece no histórico. Fale com o time de eventos se tiver dúvida.";

/** A enquete existe, mas não resta evento que aceite resposta. Sem formulário. */
export function SemEventosParaResponder() {
  return (
    <EstadoVazio nivel="h1" titulo={TITULO_SEM_EVENTOS}>
      {TEXTO_SEM_EVENTOS}
    </EstadoVazio>
  );
}
