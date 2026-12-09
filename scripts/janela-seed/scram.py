#!/usr/bin/env python3
"""Gera um verificador SCRAM-SHA-256 no formato que o PostgreSQL grava em rolpassword.

A senha em claro entra por arquivo e não sai. O verificador (salt, StoredKey, ServerKey)
não é a senha: o ALTER ROLE recebe só isto, para o log do servidor não ter plaintext.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import os
import sys
from pathlib import Path

ITERACOES = 4096


def main() -> None:
    if len(sys.argv) != 3:
        print("uso: scram.py ARQUIVO_SENHA ARQUIVO_VERIFICADOR", file=sys.stderr)
        raise SystemExit(1)
    senha = Path(sys.argv[1]).read_bytes()
    if not senha or any(b < 32 for b in senha):
        print("senha do papel ausente ou com caractere de controle", file=sys.stderr)
        raise SystemExit(1)
    salt = os.urandom(16)
    salted = hashlib.pbkdf2_hmac("sha256", senha, salt, ITERACOES, dklen=32)
    client_key = hmac.new(salted, b"Client Key", hashlib.sha256).digest()
    stored_key = hashlib.sha256(client_key).digest()
    server_key = hmac.new(salted, b"Server Key", hashlib.sha256).digest()

    def b64(dado: bytes) -> str:
        return base64.b64encode(dado).decode("ascii")

    # Formato do PostgreSQL: SCRAM-SHA-256$<iterações>:<salt>$<StoredKey>:<ServerKey>
    verificador = f"SCRAM-SHA-256${ITERACOES}:{b64(salt)}${b64(stored_key)}:{b64(server_key)}"
    destino = Path(sys.argv[2])
    fd = os.open(destino, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    try:
        os.write(fd, verificador.encode("ascii"))
    finally:
        os.close(fd)
    os.chmod(destino, 0o600)


if __name__ == "__main__":
    main()
