#!/usr/bin/env bash
# Teste da checagem do build de PR (scripts/ci/verificar-docker-pr.sh).
# recusar/: o check precisa sair diferente de 0. aceitar/: precisa sair 0.
# O caso verde A01 aponta para os workflows reais do repositório (symlink), inclusive o ci.yml.
# Uso: bash scripts/ci/testes/docker-pr/rodar.sh [caminho-do-check] [pasta-de-fixtures]
# Sai 0 se todas as expectativas batem; sai 1 se alguma falha; sai 2 em erro de uso.
set -uo pipefail

aqui="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
check="${1:-$aqui/../../verificar-docker-pr.sh}"
fixtures="${2:-$aqui/fixtures}"

if [ -z "$check" ] || [ ! -f "$check" ]; then
  echo "Uso: bash $0 [caminho-do-check] [pasta-de-fixtures]" >&2
  exit 2
fi
if [ ! -d "$fixtures/recusar" ] || [ ! -d "$fixtures/aceitar" ]; then
  echo "Não achei $fixtures/recusar e $fixtures/aceitar" >&2
  exit 2
fi

total=0
falhas=0
printf '%-52s %-9s %-8s %s\n' "FIXTURE" "ESPERADO" "OBTIDO" "RESULTADO"

rodar_grupo() {
  local grupo="$1" esperado="$2" d rc obtido resultado
  for d in "$fixtures/$grupo"/*/; do
    d="${d%/}"
    total=$((total + 1))
    bash "$check" "$d" >/dev/null 2>&1
    rc=$?
    if [ "$rc" -eq 0 ]; then obtido="aceita"; else obtido="recusa"; fi
    if { [ "$esperado" = "recusa" ] && [ "$rc" -ne 0 ]; } || { [ "$esperado" = "aceita" ] && [ "$rc" -eq 0 ]; }; then
      resultado="OK"
    else
      resultado="FALHA"
      falhas=$((falhas + 1))
    fi
    printf '%-52s %-9s %-8s %s\n' "$grupo/$(basename "$d")" "$esperado" "$obtido (exit $rc)" "$resultado"
  done
}

rodar_grupo recusar recusa
rodar_grupo aceitar aceita

echo
echo "Check testado: $check"
echo "Total: $total | falhas de expectativa: $falhas"
if [ "$falhas" -ne 0 ]; then
  exit 1
fi
exit 0
