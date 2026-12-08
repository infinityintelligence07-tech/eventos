#!/usr/bin/env bash
# Falha se algum `uses:` em YAML do .github não for action local (./) nem SHA de 40 hex.
set -euo pipefail

raiz="${1:-.}"
if [ ! -d "$raiz/.github" ]; then
  echo "Não achei $raiz/.github" >&2
  exit 1
fi

falhou=0
while IFS= read -r arquivo; do
  n=0
  while IFS= read -r linha || [ -n "$linha" ]; do
    n=$((n + 1))
    sem_comentario="${linha%%#*}"
    if [[ "$sem_comentario" =~ uses:[[:space:]]*[\'\"]?([^\'\"[:space:]]+) ]]; then
      uso="${BASH_REMATCH[1]}"
      if [[ "$uso" == ./* ]]; then
        continue
      fi
      if [[ ! "$uso" =~ ^[^@[:space:]]+@[0-9a-fA-F]{40}$ ]]; then
        echo "$arquivo:$n: uses sem SHA de 40 hex: $uso" >&2
        falhou=1
      fi
    fi
  done < "$arquivo"
done < <(find "$raiz/.github" -type f \( -name '*.yml' -o -name '*.yaml' \) | sort)

if [ "$falhou" -ne 0 ]; then
  echo "Actions precisam estar fixadas por SHA de 40 caracteres. Actions locais (./) são a exceção." >&2
  exit 1
fi

echo "Actions fixadas por SHA."
