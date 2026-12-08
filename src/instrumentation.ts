import { config } from "@/core/config";

// Valida o ambiente na subida do servidor, não na primeira requisição.
// O `process.env.NEXT_RUNTIME` tem de aparecer aqui: o bundler do Next tira o import do runtime de borda.
export async function register(): Promise<void> {
  void config;
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { conferirPapeisNoBootDaWeb } = await import("@/fluxos/_base");
    await conferirPapeisNoBootDaWeb();
  }
}
