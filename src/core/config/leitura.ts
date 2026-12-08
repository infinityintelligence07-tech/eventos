import { z } from "zod";

const environmentSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.string().min(1),
  // No processo web, urls.ts exige esta variável: a leitura das telas não cai na DATABASE_URL.
  // O papel esperado é app_eventos_leitura. A DATABASE_URL de produção ainda é a do postgres;
  // a troca desse papel é a etapa 2b. O worker não usa esta variável.
  DATABASE_URL_LEITURA: z
    .string()
    .optional()
    .transform((value) => (value === "" ? undefined : value)),
  WORKER_DATABASE_URL: z
    .string()
    .optional()
    .transform((value) => (value === "" ? undefined : value)),
  // IAM Control: leitura das turmas (GET /api/webhooks/eventos/turmas), token exclusivo do Eventos.
  IAM_CONTROL_URL: z
    .string()
    .optional()
    .transform((value) => (value === "" ? undefined : value))
    .pipe(z.string().url().optional()),
  IAM_CONTROL_EVENTOS_TOKEN: z
    .string()
    .optional()
    .transform((value) => (value === "" ? undefined : value)),
  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
    .default("info"),
  // "local": npm run dev:local, banco em .banco-local/ com staff fictício. Ausente = ambiente normal.
  // "demo": sem login, entra direto como o visitante da demo (docs/10); a porta é o Cloudflare Access e nada grava.
  // "teste": ambiente de teste publicado (docs/11): banco próprio com staff fictício, "Entrar como" e escrita só nele;
  //          a porta é o Cloudflare Access.
  EVENTOS_MODO: z
    .string()
    .optional()
    .transform((value) => (value === "" ? undefined : value))
    .pipe(z.enum(["local", "demo", "teste"]).optional()),
  // Qual processo é este: "worker" (pg-boss) não tem tela de login e não precisa das variáveis dele. Ausente = web.
  // Definida pela imagem do worker (Dockerfile.worker e target worker) e pelo npm run worker, nunca no Easypanel da web.
  EVENTOS_PROCESSO: z
    .string()
    .optional()
    .transform((value) => (value === "" ? undefined : value))
    .pipe(z.enum(["web", "worker"]).optional()),
  // Login (Supabase Auth do iam-pessoas, só a chave pública). Opcionais fora de produção: o modo local usa "Entrar como".
  NEXT_PUBLIC_SUPABASE_URL: z
    .string()
    .optional()
    .transform((value) => (value === "" ? undefined : value))
    .pipe(z.string().url().optional()),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z
    .string()
    .optional()
    .transform((value) => (value === "" ? undefined : value)),
  // Login com e-mail e senha do IAM Control (docs/10): assina o cookie da sessão própria. Sem ela, só Google.
  EVENTOS_SESSAO_SEGREDO: z
    .string()
    .optional()
    .transform((value) => (value === "" ? undefined : value))
    .pipe(z.string().min(32, "pelo menos 32 caracteres").optional()),
  // Endereço público do Eventos: monta o redirectTo do Google e o destino do callback (nunca o Host da requisição).
  EVENTOS_URL_PUBLICA: z
    .string()
    .optional()
    .transform((value) => (value === "" ? undefined : value))
    .pipe(z.string().url().optional()),
  // Só o valor "1" relaxa, e só em produção: o papel postgres na DATABASE_URL e na WORKER_DATABASE_URL
  // vira aviso em vez de derrubar o boot. Qualquer outro valor exige o papel. O DevOps remove na etapa 2b.
  PERMITIR_POSTGRES_ATE_2B: z
    .string()
    .optional()
    .transform((value) => (value === "" ? undefined : value)),
})
  .refine(
    (env) => env.EVENTOS_MODO !== "local" || apontaParaLocalhost(env.DATABASE_URL),
    { path: ["DATABASE_URL"], message: "com EVENTOS_MODO=local, DATABASE_URL precisa apontar para localhost" },
  )
  .superRefine((env, contexto) => {
    if (env.NODE_ENV !== "production" || env.EVENTOS_MODO === "demo" || env.EVENTOS_MODO === "teste" || env.EVENTOS_PROCESSO === "worker") return;
    for (const nome of ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "EVENTOS_URL_PUBLICA"] as const) {
      if (!env[nome]) contexto.addIssue({ code: "custom", path: [nome], message: "obrigatória em produção (login)" });
    }
  });

// Triagem na subida (o instrumentation.ts também roda no runtime edge, sem o pg-connection-string). A decisão de
// escrita usa bancoLocalDaUrl (banco-local.ts), com o mesmo parser do driver.
export const HOSTS_LOCAIS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

/** host/hostaddr trocam o servidor e options injeta parâmetros na sessão (-c eventos.ambiente=local). */
export const PARAMETROS_QUE_DESVIAM = new Set(["host", "hostaddr", "options"]);

export function apontaParaLocalhost(url: string): boolean {
  try {
    const lida = new URL(url);
    if ([...lida.searchParams.keys()].some((nome) => PARAMETROS_QUE_DESVIAM.has(nome.toLowerCase()))) return false;
    return HOSTS_LOCAIS.has(lida.hostname);
  } catch {
    return false;
  }
}

export type Config = z.infer<typeof environmentSchema>;

export function parseEnvironment(environment: NodeJS.ProcessEnv): Config {
  const result = environmentSchema.safeParse(environment);

  if (result.success) {
    return result.data;
  }

  const invalidVariables = result.error.issues
    .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
    .join("; ");

  throw new Error(`Configuração inválida: ${invalidVariables}`);
}

// Usados pelo next.config.ts, que roda antes de qualquer validação do ambiente (por isso recebem os valores crus).

export type CabecalhoHttp = { key: string; value: string };

/**
 * Hosts https da foto da pessoa no Meu cadastro. Procurado em leitura.ts, na CSP, em .env.example
 * e nos docs: não há host de Storage de foto do GH. COMPROVANTES_S3_* é o bucket privado dos
 * comprovantes de custo, não a foto. Lista vazia: nenhuma foto entra em `<img src>` e a CSP fica `img-src 'self'`.
 */
export const HOSTS_DE_FOTO: readonly string[] = [];

/** Hostname puro: sem esquema, porta, curinga ou pontuação de CSP. */
const HOSTNAME_DE_FOTO = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(?:\.(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?))*$/i;

export function hostDeFotoValido(host: string): boolean {
  return HOSTNAME_DE_FOTO.test(host);
}

/** Descarta entrada que não é hostname. A lista de produção continua vazia. */
export function hostsDeFotoAceitos(hosts: readonly string[]): string[] {
  return hosts.filter(hostDeFotoValido);
}

function diretivaImgSrc(hosts: readonly string[]): string {
  return ["'self'", ...hostsDeFotoAceitos(hosts).map((host) => `https://${host}`)].join(" ");
}

/** Em toda resposta. frame-ancestors segue 'none'. img-src é 'self' mais os hosts de foto, se houver. */
export function cabecalhosDeSeguranca(producao: boolean, hostsDeFoto: readonly string[] = HOSTS_DE_FOTO): CabecalhoHttp[] {
  const cabecalhos: CabecalhoHttp[] = [
    { key: "Content-Security-Policy", value: `frame-ancestors 'none'; img-src ${diretivaImgSrc(hostsDeFoto)}` },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "Referrer-Policy", value: "same-origin" },
  ];
  // HSTS só em produção: no localhost ele prenderia o navegador em https.
  if (producao) cabecalhos.push({ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" });
  return cabecalhos;
}

/**
 * Hosts aceitos pelo Next na checagem Origin × Host das server actions (atrás do proxy, docs/09 §2.3).
 * Vazio = só o próprio Host (padrão do Next). URL inválida ou fora de http(s) não libera nada.
 */
export function origensDasServerActions(urlPublica: string | undefined): string[] {
  if (!urlPublica) return [];
  try {
    const url = new URL(urlPublica);
    return url.protocol === "https:" || url.protocol === "http:" ? [url.host] : [];
  } catch {
    return [];
  }
}

/**
 * Verdadeiro só no `next build`, enquanto o processo ainda não é um servidor.
 *
 * O `next build` define `NEXT_PHASE=phase-production-build` no processo que avalia os
 * módulos (a coleta de páginas). Nesse processo `NEXT_RUNTIME` não existe: não há
 * servidor. `next start` e `next dev` definem `NEXT_RUNTIME` como `nodejs` ou `edge`.
 *
 * `NEXT_PHASE` sozinha não serve de sinal. O operador controla essa env e, gravada no
 * serviço, ela desligaria a exigência de `DATABASE_URL_LEITURA` e o boot. Com runtime
 * de servidor, a fase de build é recusada.
 */
export function faseDeBuildDoNext(): boolean {
  const runtime = process.env.NEXT_RUNTIME;
  if (runtime === "nodejs" || runtime === "edge") return false;
  return process.env.NEXT_PHASE === "phase-production-build";
}

let lida: Config | undefined;

/** Lê o ambiente na primeira chamada. Quem roda no build do Next usa esta função, não `config`. */
export function lerConfig(): Config {
  lida ??= parseEnvironment(process.env);
  return lida;
}
