# shellcheck shell=bash
# Carregado com `source` pelos passos que falam com o banco.
# Exige IAM_PESSOAS_ADMIN_URL. Exporta PGHOST/PGPORT/PGUSER/PGPASSWORD/PGDATABASE/PGSSLMODE
# e mascara a senha. Não imprime a URL.
if [ "${BASH_SOURCE[0]}" = "$0" ]; then
  echo "Este arquivo é para ser carregado com source." >&2
  exit 1
fi

set -euo pipefail

if [ -z "${RUNNER_TEMP:-}" ]; then
  echo "RUNNER_TEMP ausente." >&2
  exit 1
fi

python3 scripts/janela-seed/pg-env.py "$RUNNER_TEMP/pg.env" "$RUNNER_TEMP/senha-admin" "$RUNNER_TEMP/ref"
ref_derivada=$(cat "$RUNNER_TEMP/ref")
printf '%s\n' "::add-mask::${ref_derivada}"
hash_lido=$(printf '%s' "$ref_derivada" | sha256sum | awk '{print $1}')
hash_esperado=$(tr -d '[:space:]' < scripts/janela-seed/ref.sha256)
if [ "$hash_lido" != "$hash_esperado" ]; then
  echo "a ref derivada da URL admin não confere com o hash versionado." >&2
  exit 1
fi
unset ref_derivada hash_lido hash_esperado
set -a
# shellcheck disable=SC1090,SC1091
. "$RUNNER_TEMP/pg.env"
set +a
senha_admin=$(cat "$RUNNER_TEMP/senha-admin")
printf '%s\n' "::add-mask::${senha_admin}"
unset senha_admin
rm -f "$RUNNER_TEMP/senha-admin" "$RUNNER_TEMP/pg.env"
trap 'rm -f "$RUNNER_TEMP/pg.env" "$RUNNER_TEMP/senha-admin"' EXIT

psql_admin() {
  psql -X --no-password -v ON_ERROR_STOP=1 "$@"
}
