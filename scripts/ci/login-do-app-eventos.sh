#!/usr/bin/env bash
# Dá LOGIN ao papel app_eventos no Postgres do CI, com senha só desse runner.
# A migration 0005 cria o papel NOLOGIN se ele não existe e não tira o LOGIN de quem já existe.
# Este passo roda antes dos testes e pode repetir: se o papel já está lá, só troca a senha e o LOGIN.
# Não mexe em listen_addresses. A conexão de prova é em 127.0.0.1, como TEST_DATABASE_URL.
set -euo pipefail

url="${TEST_APP_EVENTOS_URL:?Defina TEST_APP_EVENTOS_URL}"
admin="${TEST_DATABASE_URL:?Defina TEST_DATABASE_URL}"

if [[ ! "$url" =~ ^postgres(ql)?://app_eventos:([A-Za-z0-9-]{16,})@127\.0\.0\.1:5432/[A-Za-z0-9_]+$ ]]; then
  echo "TEST_APP_EVENTOS_URL precisa ser postgresql://app_eventos:<senha>@127.0.0.1:5432/<banco>" >&2
  echo "com senha de 16 ou mais (só letras, números e hífen), sem query." >&2
  exit 1
fi
senha="${BASH_REMATCH[2]}"

if [[ ! "$admin" =~ ^postgres(ql)?://postgres:([^@]+)@127\.0\.0\.1:5432/ ]]; then
  echo "TEST_DATABASE_URL do CI precisa continuar em postgresql://postgres:<senha>@127.0.0.1:5432/." >&2
  exit 1
fi
senha_postgres="${BASH_REMATCH[2]}"

if [[ "$senha" == "$senha_postgres" || "$senha" == "postgres" ]]; then
  echo "A senha do app_eventos de teste não pode ser a do usuário postgres." >&2
  exit 1
fi
if [[ -n "${TESTE_SENHA_DO_APP:-}" && "$senha" == "$TESTE_SENHA_DO_APP" ]]; then
  echo "A senha do app_eventos de teste não pode ser a TESTE_SENHA_DO_APP." >&2
  exit 1
fi

escuta="$(sudo -u postgres psql -v ON_ERROR_STOP=1 -Atc "SHOW listen_addresses")"
case "$escuta" in
  *'*'*|*0.0.0.0*)
    echo "Postgres do CI escuta fora do loopback (listen_addresses=$escuta). O script não altera isso." >&2
    exit 1
    ;;
esac

existe="$(sudo -u postgres psql -v ON_ERROR_STOP=1 -Atc "SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'app_eventos'")"
if [[ "$existe" == "1" ]]; then
  comando='ALTER ROLE app_eventos WITH LOGIN PASSWORD %L'
else
  comando='CREATE ROLE app_eventos LOGIN PASSWORD %L NOINHERIT NOCREATEDB NOCREATEROLE NOBYPASSRLS'
fi

# A senha entra só como literal do psql (:'senha'), não no texto deste arquivo nem na saída.
sudo -u postgres psql -v ON_ERROR_STOP=1 -v senha="$senha" -v comando="$comando" <<'SQL'
SELECT format(:'comando', :'senha')
\gexec
SQL

quem="$(PGPASSWORD="$senha" psql -w -h 127.0.0.1 -p 5432 -U app_eventos -d postgres -v ON_ERROR_STOP=1 -Atc "SELECT current_user")"
if [[ "$quem" != "app_eventos" ]]; then
  echo "app_eventos não entrou em 127.0.0.1:5432." >&2
  exit 1
fi

echo "app_eventos com LOGIN em 127.0.0.1:5432."
