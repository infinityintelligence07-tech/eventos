import { config } from "@/core/config";
import { faseDeBuildDoNext } from "@/core/config/leitura";

// Valida o ambiente na subida do servidor, não na primeira requisição.
// O parser de URL e o pg só entram no runtime node: no edge o pg-connection-string puxa o fs.
// A comparação com NEXT_RUNTIME fica neste arquivo: é o que o compilador do Next usa para tirar o import do bundle edge.
// faseDeBuildDoNext recusa NEXT_PHASE de build quando NEXT_RUNTIME já é de servidor: essa env não desliga o boot.
export async function register(): Promise<void> {
  void config;
  // eslint-disable-next-line no-restricted-properties
  if (process.env.NEXT_RUNTIME === "nodejs") {
    if (faseDeBuildDoNext()) return;
    const { subirBanco } = await import("@/core/db/boot");
    await subirBanco();
  }
}
