export const TITULO_SEM_EVENTOS = "Não há eventos para responder nesta enquete.";
export const TEXTO_SEM_EVENTOS =
  "Os eventos foram cancelados. Sua resposta antiga, se houver, permanece no histórico. Fale com o time de eventos se tiver dúvida.";

/** Mesma tipografia da enquete encerrada (h1 e .login-lead da moldura escura). Sem formulário. */
export function SemEventosParaResponder() {
  return (
    <>
      <h1>{TITULO_SEM_EVENTOS}</h1>
      <p className="login-lead">{TEXTO_SEM_EVENTOS}</p>
    </>
  );
}
