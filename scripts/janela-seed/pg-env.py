#!/usr/bin/env python3
"""Traduz IAM_PESSOAS_ADMIN_URL em variáveis libpq. Não imprime a URL nem a senha."""

from __future__ import annotations

import os
import re
import shlex
import sys
import urllib.parse
from pathlib import Path


def falha(mensagem: str) -> None:
    print(mensagem, file=sys.stderr)
    raise SystemExit(1)


def gravar(destino: Path, conteudo: str) -> None:
    destino.parent.mkdir(parents=True, exist_ok=True)
    fd = os.open(destino, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    try:
        os.write(fd, conteudo.encode("utf-8"))
    finally:
        os.close(fd)
    os.chmod(destino, 0o600)


def main() -> None:
    if len(sys.argv) != 4:
        falha("uso: pg-env.py ARQUIVO_ENV ARQUIVO_SENHA ARQUIVO_REF")
    url = os.environ.get("IAM_PESSOAS_ADMIN_URL", "")
    if not url:
        falha("IAM_PESSOAS_ADMIN_URL ausente")
    try:
        partes = urllib.parse.urlparse(url)
    except ValueError:
        falha("IAM_PESSOAS_ADMIN_URL inválida")
    if partes.scheme not in ("postgresql", "postgres"):
        falha("a URL admin precisa ser postgresql")
    host = (partes.hostname or "").rstrip(".").lower()
    if not host.startswith("aws-") or not host.endswith(".pooler.supabase.com"):
        falha("host da URL admin não é o pooler de sessão aws-*.pooler.supabase.com")
    if partes.port != 5432:
        falha("a URL admin precisa usar a porta 5432")
    usuario = urllib.parse.unquote(partes.username or "")
    casou = re.fullmatch(r"postgres\.([a-z0-9]{20})", usuario)
    if not casou:
        falha("usuário da URL admin não é postgres.<ref> do pooler de sessão")
    ref = casou.group(1)
    senha = urllib.parse.unquote(partes.password or "")
    if not senha or any(ord(c) < 32 for c in senha):
        falha("senha da URL admin ausente ou com caractere de controle")
    banco = urllib.parse.unquote(partes.path.lstrip("/"))
    if banco != "postgres":
        falha("a URL admin precisa apontar para o database postgres")
    query = urllib.parse.parse_qs(partes.query, keep_blank_values=True)
    if set(query) - {"sslmode"}:
        falha("a URL admin tem parâmetros além de sslmode")
    sslmode = (query.get("sslmode") or ["require"])[0]
    if sslmode not in ("require", "verify-ca", "verify-full"):
        falha("sslmode da URL admin não é aceito")
    linhas = [
        f"PGHOST={shlex.quote(host)}",
        "PGPORT=5432",
        f"PGUSER={shlex.quote(usuario)}",
        f"PGPASSWORD={shlex.quote(senha)}",
        "PGDATABASE=postgres",
        f"PGSSLMODE={shlex.quote(sslmode)}",
        "PGAPPNAME=eventos-janela-seed",
    ]
    gravar(Path(sys.argv[1]), "\n".join(linhas) + "\n")
    gravar(Path(sys.argv[2]), senha)
    gravar(Path(sys.argv[3]), ref)


if __name__ == "__main__":
    main()
