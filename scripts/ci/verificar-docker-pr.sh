#!/usr/bin/env bash
# Confere, lendo o YAML (yq + jq, sem casar o arquivo por regex solta), que o build de PR não publica imagem
# nem lê segredo. Uso: bash scripts/ci/verificar-docker-pr.sh [raiz-do-repositório]
#
# Recusa (exit 1, fail-closed) se, em algum workflow de .github/workflows:
#   - o job docker-pr referencia secrets., faz login em registry (docker/login-action ou `docker login`),
#     tem `push` que não seja o literal false, `docker push` / `--push`, outputs type=registry ou push=true,
#     permissão de escrita (ou permissions ausente) ou passo de deploy;
#   - o job docker-pr pode rodar com o evento diferente de pull_request;
#   - o workflow tem o gatilho pull_request_target;
#   - um job de push (id docker, ou qualquer job que publique/faça login/deploy) ou o job deploy pode rodar
#     em pull_request. O if precisa excluir esse evento quando o workflow escuta pull_request;
#   - um workflow com gatilho workflow_run tem job de push ou deploy cujo if não exige
#     github.event.workflow_run.event == 'push' em cada ramo (com &&; || interno é dúvida e recusa).
# Também recusa YAML ilegível, chave repetida, yq que não seja o mikefarah v4, ou jq ausente.
set -euo pipefail

raiz="${1:-.}"
dir="$raiz/.github/workflows"
if [ ! -d "$dir" ]; then
  echo "Não achei $dir" >&2
  exit 1
fi
for ferramenta in yq jq; do
  if ! command -v "$ferramenta" >/dev/null 2>&1; then
    echo "Falta a ferramenta '$ferramenta' (fail-closed)." >&2
    exit 1
  fi
done
if ! yq --version 2>&1 | grep -Eq 'mikefarah/yq.* version v?4\.'; then
  echo "O yq precisa ser o do mikefarah, versão 4 (achei: $(yq --version 2>&1 | head -n 1))." >&2
  exit 1
fi

aqui="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
regras="$aqui/docker-pr.jq"
if [ ! -f "$regras" ]; then
  echo "Não achei $regras" >&2
  exit 1
fi

normalizar_if() {
  local s="$1"
  s="${s//\$\{\{/}"
  s="${s//\}\}/}"
  s="${s//$'\n'/ }"
  s="${s//$'\r'/ }"
  printf '%s' "$s"
}

trim() {
  local s="$1"
  s="${s#"${s%%[![:space:]]*}"}"
  s="${s%"${s##*[![:space:]]}"}"
  printf '%s' "$s"
}

# Partes separadas pelo || de nível zero (fora de parênteses e de aspas).
dividir_ou() {
  local expr="$1" i=0 n=${#expr} depth=0 quote='' buf='' c dois
  local -a partes=()
  while [ "$i" -lt "$n" ]; do
    c="${expr:$i:1}"
    dois="${expr:$i:2}"
    if [ -n "$quote" ]; then
      buf="$buf$c"
      if [ "$c" = "$quote" ]; then quote=''; fi
      i=$((i + 1))
      continue
    fi
    if [ "$c" = "'" ] || [ "$c" = '"' ]; then
      quote="$c"
      buf="$buf$c"
      i=$((i + 1))
      continue
    fi
    if [ "$c" = '(' ]; then
      depth=$((depth + 1))
      buf="$buf$c"
      i=$((i + 1))
      continue
    fi
    if [ "$c" = ')' ]; then
      if [ "$depth" -gt 0 ]; then depth=$((depth - 1)); fi
      buf="$buf$c"
      i=$((i + 1))
      continue
    fi
    if [ "$depth" -eq 0 ] && [ "$dois" = '||' ]; then
      partes+=("$buf")
      buf=''
      i=$((i + 2))
      continue
    fi
    buf="$buf$c"
    i=$((i + 1))
  done
  partes+=("$buf")
  local p
  for p in "${partes[@]}"; do
    printf '%s\n' "$p"
  done
}

# 0 se este pedaço pode ser verdadeiro com event_name = pull_request.
disjunto_permite_pull_request() {
  local parte linha valor n=0 tem_pr=0 outro=0
  parte="$(trim "$1")"
  if printf '%s\n' "$parte" | grep -Eq "github\.event_name[[:space:]]*!=[[:space:]]*['\"]pull_request['\"]"; then
    return 1
  fi
  while IFS= read -r linha || [ -n "${linha:-}" ]; do
    [ -z "${linha:-}" ] && continue
    valor=$(printf '%s\n' "$linha" | sed -E "s/.*['\"]([^'\"]*)['\"][[:space:]]*$/\\1/")
    n=$((n + 1))
    if [ "$valor" = "pull_request" ]; then tem_pr=1; else outro=1; fi
  done < <(printf '%s\n' "$parte" | grep -oE "github\.event_name[[:space:]]*==[[:space:]]*['\"][^'\"]*['\"]" || true)
  if [ "$n" -eq 0 ]; then
    return 0
  fi
  if [ "$tem_pr" -eq 1 ] && [ "$outro" -eq 0 ]; then
    return 0
  fi
  return 1
}

# 0 se o if inteiro pode acontecer em pull_request (algum || não exclui o evento).
if_permite_pull_request() {
  local expr parte
  expr="$(normalizar_if "$1")"
  while IFS= read -r parte || [ -n "${parte:-}" ]; do
    if disjunto_permite_pull_request "$parte"; then
      return 0
    fi
  done < <(dividir_ou "$expr")
  return 1
}

# 0 se, num workflow_run, cada || de topo ou não é esse evento, ou exige
# github.event.workflow_run.event == 'push' sem || interno. Na dúvida, recusa.
if_exige_push_no_workflow_run() {
  local expr parte linha valor n so_outro
  expr="$(normalizar_if "$1")"
  while IFS= read -r parte || [ -n "${parte:-}" ]; do
    parte="$(trim "$parte")"
    if printf '%s' "$parte" | grep -q '||'; then
      return 1
    fi
    n=0
    so_outro=1
    while IFS= read -r linha || [ -n "${linha:-}" ]; do
      [ -z "${linha:-}" ] && continue
      valor=$(printf '%s\n' "$linha" | sed -E "s/.*['\"]([^'\"]*)['\"][[:space:]]*$/\\1/")
      n=$((n + 1))
      if [ "$valor" = "workflow_run" ]; then so_outro=0; fi
    done < <(printf '%s\n' "$parte" | grep -oE "github\.event_name[[:space:]]*==[[:space:]]*['\"][^'\"]*['\"]" || true)
    if [ "$n" -gt 0 ] && [ "$so_outro" -eq 1 ]; then
      continue
    fi
    if printf '%s' "$parte" | grep -Eq "github\.event\.workflow_run\.event[[:space:]]*==[[:space:]]*['\"]push['\"]"; then
      continue
    fi
    return 1
  done < <(dividir_ou "$expr")
  return 0
}

# 0 se cada || exige event_name == pull_request (não roda em push, workflow_dispatch, etc.).
if_so_em_pull_request() {
  local expr parte algum=0 tem_pr outro n linha valor
  expr="$(normalizar_if "$1")"
  while IFS= read -r parte || [ -n "${parte:-}" ]; do
    algum=1
    parte="$(trim "$parte")"
    n=0
    tem_pr=0
    outro=0
    while IFS= read -r linha || [ -n "${linha:-}" ]; do
      [ -z "${linha:-}" ] && continue
      valor=$(printf '%s\n' "$linha" | sed -E "s/.*['\"]([^'\"]*)['\"][[:space:]]*$/\\1/")
      n=$((n + 1))
      if [ "$valor" = "pull_request" ]; then tem_pr=1; else outro=1; fi
    done < <(printf '%s\n' "$parte" | grep -oE "github\.event_name[[:space:]]*==[[:space:]]*['\"][^'\"]*['\"]" || true)
    if [ "$tem_pr" -ne 1 ] || [ "$outro" -ne 0 ]; then
      return 1
    fi
  done < <(dividir_ou "$expr")
  [ "$algum" -eq 1 ]
}

falhou=0
arquivos=0
while IFS= read -r arquivo; do
  arquivos=$((arquivos + 1))
  if ! json="$(yq eval -o=json '.' "$arquivo" 2>/dev/null)"; then
    echo "$arquivo: YAML ilegível. Recusado (fail-closed)." >&2
    falhou=$((falhou + 1))
    continue
  fi
  repetidas="$(yq '[.. | select(kind == "map") | (keys | length) - (keys | unique | length)] | map(select(. > 0)) | length' "$arquivo" 2>/dev/null || echo erro)"
  if [ "$repetidas" != "0" ]; then
    echo "$arquivo: chave repetida no mesmo mapa (ou erro ao inspecionar). Recusado (fail-closed)." >&2
    falhou=$((falhou + 1))
    continue
  fi

  if ! saida="$(printf '%s' "$json" | jq -c -f "$regras" 2>/dev/null)"; then
    echo "$arquivo: erro ao analisar o YAML convertido. Recusado (fail-closed)." >&2
    falhou=$((falhou + 1))
    continue
  fi

  tem_pr=0
  tem_workflow_run=0
  linhas_job=()
  while IFS= read -r linha || [ -n "${linha:-}" ]; do
    [ -z "${linha:-}" ] && continue
    tipo=$(printf '%s' "$linha" | jq -r '.tipo')
    case "$tipo" in
      gatilho)
        nome=$(printf '%s' "$linha" | jq -r '.nome')
        if [ "$nome" = "pull_request" ]; then tem_pr=1; fi
        if [ "$nome" = "workflow_run" ]; then tem_workflow_run=1; fi
        ;;
      violacao)
        echo "$arquivo: $(printf '%s' "$linha" | jq -r '.mensagem')" >&2
        falhou=$((falhou + 1))
        ;;
      job)
        linhas_job+=("$linha")
        ;;
      *)
        echo "$arquivo: saída desconhecida da análise. Recusado (fail-closed)." >&2
        falhou=$((falhou + 1))
        ;;
    esac
  done <<< "$saida"

  if [ "${#linhas_job[@]}" -eq 0 ]; then
    continue
  fi
  for linha in "${linhas_job[@]}"; do
    id=$(printf '%s' "$linha" | jq -r '.id')
    classe=$(printf '%s' "$linha" | jq -r '.classe')
    cond=$(printf '%s' "$linha" | jq -r '.cond')
    case "$classe" in
      docker-pr)
        if ! if_so_em_pull_request "$cond"; then
          echo "$arquivo: job docker-pr pode rodar fora de pull_request. O if precisa exigir esse evento." >&2
          falhou=$((falhou + 1))
        fi
        ;;
      push-ou-deploy)
        if [ "$tem_pr" -eq 1 ] && if_permite_pull_request "$cond"; then
          echo "$arquivo: job $id pode rodar em pull_request. O if precisa excluir esse evento." >&2
          falhou=$((falhou + 1))
        fi
        if [ "$tem_workflow_run" -eq 1 ] && ! if_exige_push_no_workflow_run "$cond"; then
          echo "$arquivo: job $id faz push ou deploy em workflow_run sem exigir github.event.workflow_run.event == 'push' (com &&, fora de ||). Recusado (fail-closed)." >&2
          falhou=$((falhou + 1))
        fi
        ;;
      *)
        echo "$arquivo: classe de job desconhecida ($classe). Recusado (fail-closed)." >&2
        falhou=$((falhou + 1))
        ;;
    esac
  done
done < <(find -L "$dir" -type f \( -name '*.yml' -o -name '*.yaml' \) | sort)

if [ "$arquivos" -eq 0 ]; then
  echo "Nenhum workflow em $dir. Recusado (fail-closed)." >&2
  exit 1
fi
if [ "$falhou" -ne 0 ]; then
  echo "Build de PR recusado: docker-pr só pode ter push literal false, sem segredo, login, registry, escrita nem deploy; push e deploy não rodam em pull_request; workflow_run de push ou deploy exige event == 'push'; pull_request_target é proibido." >&2
  exit 1
fi
echo "Checagem do build de PR: nenhuma violação (sem pull_request_target; docker-pr com push literal false, sem segredo, login, registry, escrita nem deploy; jobs de push e deploy fora de pull_request; workflow_run exige event == 'push')."
