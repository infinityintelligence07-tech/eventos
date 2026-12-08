# Regras estruturais do verificar-docker-pr.sh. Entrada: um workflow já convertido para JSON.
# Saída: uma linha JSON por item. O bash confere o `if` (a expressão não é estrutura).
# tipo=gatilho   {nome}
# tipo=violacao  {mensagem}
# tipo=job       {id, classe, cond}  classe = docker-pr | push-ou-deploy

def raiz_on:
  if .on != null then .on
  elif .["true"] != null then .["true"]
  else null end;

def gatilhos:
  raiz_on as $on
  | if $on == null then []
    elif ($on | type) == "array" then $on
    elif ($on | type) == "string" then [$on]
    elif ($on | type) == "object" then ($on | keys)
    else [] end;

def textos:
  [.. | strings] | join("\n");

# Todo `push` do job só é seguro se for o literal false (booleano) ou a string "false".
# true, expressão ${{ ... }} e qualquer outro valor são violação (fail-closed).
def push_literal_false:
  . == false or ((type == "string") and (ascii_downcase == "false"));

def push_nao_literal_false:
  [ .. | objects
    | select(has("push"))
    | .push
    | select(push_literal_false | not)
  ] | length > 0;

def traco_push:
  textos | test("--push([^[:alnum:]]|$)");

# `docker push` e `docker buildx ... --push` publicam imagem mesmo sem a chave push.
def docker_push_comando:
  (textos | test("docker[[:space:]]+push([^[:alnum:]_]|\n|$)"))
  or (textos | test("docker[[:space:]]+buildx[[:space:]]+.*--push"));

# outputs: type=registry ou push=true (build-push-action) publica no registry.
def outputs_registry_ou_push:
  [ .. | objects
    | select(has("outputs"))
    | .outputs
    | if type == "string" then .
      elif (type == "object" or type == "array") then (.. | strings)
      else empty end
    | select(test("type=registry") or test("push=true"))
  ] | length > 0;

def login_registry:
  (textos | test("docker/login-action")) or (textos | test("docker[[:space:]]+login"));

def tem_secrets:
  textos | test("secrets\\.");

def passo_deploy:
  [ (.steps // [])[]
    | .name, .id, .uses
    | select(type == "string")
    | select(test("deploy"; "i"))
  ] | length > 0;

def permissao_escrita:
  (.permissions // null) as $p
  | if $p == null then true
    elif ($p | type) == "string" then (($p | ascii_downcase) == "write-all")
    elif ($p | type) == "object" then
      [ $p | to_entries[]
        | select((.value | type) == "string" and ((.value | ascii_downcase) == "write"))
      ] | length > 0
    else true end;

def condicao_de:
  if (.if | type) == "string" then .if
  elif .if == null then ""
  else "" end;

def violacoes_docker_pr:
  (if tem_secrets then ["referencia a secrets."] else [] end)
  + (if login_registry then ["login em registry (docker/login-action ou docker login)"] else [] end)
  + (if push_nao_literal_false then ["push que não é o literal false"] else [] end)
  + (if (traco_push or docker_push_comando) then ["docker push ou --push"] else [] end)
  + (if outputs_registry_ou_push then ["outputs com type=registry ou push=true"] else [] end)
  + (if permissao_escrita then ["permissão de escrita ou permissions ausente"] else [] end)
  + (if passo_deploy then ["passo de deploy"] else [] end)
  + (if (.if != null and (.if | type) != "string") then ["if que não é texto"] else [] end);

def conteudo_push_ou_deploy:
  push_nao_literal_false or traco_push or docker_push_comando or outputs_registry_ou_push or login_registry or passo_deploy;

(gatilhos[] | {tipo: "gatilho", nome: .}),

(if (gatilhos | index("pull_request_target")) != null
  then {tipo: "violacao", mensagem: "gatilho pull_request_target"}
  else empty end),

(if ([.. | strings | select(test("pull_request_target"))] | length) > 0
  then {tipo: "violacao", mensagem: "texto pull_request_target"}
  else empty end),

((.jobs // {}) | to_entries[] | .key as $id | .value as $job
  | if $id == "docker-pr" then
      ( ($job | violacoes_docker_pr[]) as $msg
        | {tipo: "violacao", mensagem: ("job docker-pr tem " + $msg)} ),
      {tipo: "job", id: $id, classe: "docker-pr", cond: ($job | condicao_de)}
    elif ($id == "docker" or $id == "deploy" or ($job | conteudo_push_ou_deploy)) then
      {tipo: "job", id: $id, classe: "push-ou-deploy", cond: ($job | condicao_de)}
    else empty end)
