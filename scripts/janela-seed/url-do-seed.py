#!/usr/bin/env python3
"""Monta SEED_DATABASE_URL (usuário app_eventos_seed.<ref>) a partir da URL admin.

A URL sai só na stdout, para o chamador colocar no ambiente do processo do seed.
Erro vai para stderr, sem host, usuário ou senha.
"""

from __future__ import annotations

import os
import re
import sys
import urllib.parse
from pathlib import Path


def falha(mensagem: str) -> None:
    print(mensagem, file=sys.stderr)
    raise SystemExit(1)


def main() -> None:
    if len(sys.argv) != 3:
        falha("uso: url-do-seed.py ARQUIVO_SENHA ARQUIVO_REF")
    url = os.environ.get("IAM_PESSOAS_ADMIN_URL", "")
    senha = Path(sys.argv[1]).read_text(encoding="utf-8")
    ref = Path(sys.argv[2]).read_text(encoding="utf-8").strip()
    if not re.fullmatch(r"[a-z0-9]{20}", ref):
        falha("ref derivada inválida")
    if not url or not senha:
        falha("faltam a URL admin ou a senha do papel de seed")
    try:
        partes = urllib.parse.urlparse(url)
    except ValueError:
        falha("IAM_PESSOAS_ADMIN_URL inválida")
    host = (partes.hostname or "").rstrip(".").lower()
    if partes.scheme not in ("postgresql", "postgres") or partes.port != 5432:
        falha("a URL admin não serve para montar a conexão do seed")
    if not host.startswith("aws-") or not host.endswith(".pooler.supabase.com"):
        falha("a URL admin não serve para montar a conexão do seed")
    banco = urllib.parse.unquote(partes.path.lstrip("/")) or "postgres"
    query = urllib.parse.parse_qs(partes.query, keep_blank_values=True)
    sslmode = (query.get("sslmode") or ["require"])[0]
    if sslmode not in ("require", "verify-ca", "verify-full"):
        falha("sslmode da URL admin não é aceito")
    usuario = f"app_eventos_seed.{ref}"
    nova = urllib.parse.urlunparse(
        (
            "postgresql",
            f"{urllib.parse.quote(usuario, safe='')}:{urllib.parse.quote(senha, safe='')}@{host}:5432",
            f"/{banco}",
            "",
            urllib.parse.urlencode({"sslmode": sslmode}),
            "",
        )
    )
    sys.stdout.write(nova)


if __name__ == "__main__":
    main()
