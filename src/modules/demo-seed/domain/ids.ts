import { createHash } from "node:crypto";

/** Namespace URL do RFC 4122 (`uuid_ns_url()`). */
const NAMESPACE_URL = "6ba7b811-9dad-11d1-80b4-00c04fd430c8";

/** `uuid_generate_v5(uuid_ns_url(), 'urn:eventos:demo-seed:v1')`. */
export const NAMESPACE_DEMO = "a9139660-d0fe-52a1-b82d-88889e37a602";

export const PK2_VAZIO = "00000000-0000-0000-0000-000000000000";

function bytesDoUuid(uuid: string): Buffer {
  const hex = uuid.replace(/-/g, "");
  if (!/^[0-9a-f]{32}$/i.test(hex)) throw new Error("uuid de namespace inválido");
  return Buffer.from(hex, "hex");
}

function uuidDosBytes(bytes: Buffer): string {
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** UUIDv5 (RFC 4122): SHA-1 do namespace e do nome, com versão 5 e variante RFC. */
export function uuidV5(nome: string, namespace: string): string {
  const hash = createHash("sha1").update(bytesDoUuid(namespace)).update(nome, "utf8").digest();
  const bytes = Buffer.from(hash.subarray(0, 16));
  bytes[6] = (bytes[6]! & 0x0f) | 0x50;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  return uuidDosBytes(bytes);
}

/** Id estável da demo. A chave não vai para coluna nenhuma: o marcador é só o manifesto. */
export function idDemo(chave: string): string {
  return uuidV5(chave, NAMESPACE_DEMO);
}

export function namespaceConferido(): boolean {
  return uuidV5("urn:eventos:demo-seed:v1", NAMESPACE_URL) === NAMESPACE_DEMO;
}
