import { createHmac } from "node:crypto";

import { chaveDoHmacDoLog } from "@/core/config/leitura";

/** 16 hex de HMAC-SHA256. Sem chave, não há marca: o id do IAM não vai para o log. */
export function marcaDoIam(id: number, chave: string | undefined = chaveDoHmacDoLog()): string | undefined {
  if (!chave) return undefined;
  return createHmac("sha256", chave).update(String(id)).digest("hex").slice(0, 16);
}
