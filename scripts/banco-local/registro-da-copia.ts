import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { userInfo } from "node:os";
import path from "node:path";

import { linhasDentroDaRetencao, textoDoRegistro, type RegistroDeCopia } from "@/core/db/copia-segura";
import { PASTA_DO_BANCO_LOCAL } from "@/test/credenciais-locais";

const ARQUIVO = path.join(PASTA_DO_BANCO_LOCAL, "copias.log");

/** Quem rodou o comando nesta máquina. Não é dado de pessoa copiada do banco. */
export function quemDoProcesso(): string {
  try {
    const nome = userInfo().username.trim();
    return nome.length > 0 ? nome : "desconhecido";
  } catch {
    return "desconhecido";
  }
}

/**
 * Imprime e anexa o registro. O arquivo fica em .banco-local/ (fora do Git) e perde a linha com mais de 30 dias.
 * A linha não tem senha, usuário da URL nem dado copiado.
 */
export function gravarRegistroDaCopia(registro: RegistroDeCopia, agora: Date): void {
  const linha = textoDoRegistro(registro);
  console.log(`Registro da cópia (retenção até ${registro.reter_ate}, sem senha): ${linha}`);
  mkdirSync(PASTA_DO_BANCO_LOCAL, { recursive: true, mode: 0o700 });
  const anteriores = existsSync(ARQUIVO) ? readFileSync(ARQUIVO, "utf8").split("\n").filter((item) => item.length > 0) : [];
  writeFileSync(ARQUIVO, [...linhasDentroDaRetencao(anteriores, agora), linha, ""].join("\n"), { mode: 0o600 });
  chmodSync(ARQUIVO, 0o600);
}
