import { config } from "@/core/config";

// Valida o ambiente na subida do servidor, não na primeira requisição.
// O parser de URL e o pg só entram no runtime node: no edge o pg-connection-string puxa o fs.
// A comparação com NEXT_RUNTIME fica neste arquivo: é o que o compilador do Next usa para tirar o import do bundle edge.
export async function register(): Promise<void> {
  void config;
  // eslint-disable-next-line no-restricted-properties
  if (process.env.NEXT_RUNTIME === "nodejs") {
    // eslint-disable-next-line no-restricted-properties
    if (process.env.NEXT_PHASE === "phase-production-build") return;
    const { subirBanco } = await import("@/core/db/boot");
    await subirBanco();
  }
}
