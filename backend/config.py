"""Configuração lida do .env: porta, unidades, login de cada banco SISMOURA e ajustes.

Nada daqui vai para o navegador, a não ser o apelido e o nome de cada unidade.
"""
import os
import re
import unicodedata
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent


def _ler_env():
    """Carrega o .env da pasta do projeto (sem sobrescrever variáveis já definidas no ambiente)."""
    arq = RAIZ / ".env"
    if not arq.exists():
        return
    for linha in arq.read_text(encoding="utf-8-sig").splitlines():
        linha = linha.strip()
        if not linha or linha.startswith("#") or "=" not in linha:
            continue
        nome, valor = linha.split("=", 1)
        os.environ.setdefault(nome.strip(), valor.strip().strip('"').strip("'"))


_ler_env()


def _int(nome, padrao):
    try:
        return int(os.getenv(nome) or padrao)
    except ValueError:
        return int(padrao)


PORTA = _int("PORT", 3021)
CACHE_MINUTOS = _int("CACHE_MINUTOS", 5)
TIMEOUT_BANCO = _int("DB_TIMEOUT", 60)
MESES_PASSADOS = max(0, _int("MESES_PASSADOS", 6))
ARQUIVO_PROVISOES = RAIZ / (os.getenv("ARQUIVO_PROVISOES") or "dados/provisoes.db")

# Classificação das contas: a do painel 3017, se estiver acessível; senão, a cópia local.
CLASSIFICACAO = [p for p in (
    (RAIZ / os.environ["ARQUIVO_CONTAS"]).resolve() if os.getenv("ARQUIVO_CONTAS") else None,
    RAIZ / "dados" / "classificacao.json",
) if p]


def normaliza(s):
    """Maiúsculas, sem acento e sem espaços (a grafia das contas varia entre os bancos)."""
    if not s:
        return ""
    s = unicodedata.normalize("NFD", str(s))
    s = "".join(c for c in s if unicodedata.category(c) != "Mn")
    return re.sub(r"\s+", "", s).upper()


def _unidades():
    lista = []
    for apelido in os.getenv("LOJAS", "").split(","):
        apelido = re.sub(r"[^a-z0-9_]", "", apelido.strip().lower())
        if not apelido or any(u["id"] == apelido for u in lista):
            continue
        p = f"LOJA_{apelido.upper()}_"
        banco = {
            "servidor": os.getenv(p + "SERVIDOR", ""),
            "banco": os.getenv(p + "BANCO", ""),
            "usuario": os.getenv(p + "USUARIO", "") or os.getenv("DB_USUARIO", ""),
            "senha": os.getenv(p + "SENHA", "") or os.getenv("DB_SENHA", ""),
        }
        lista.append({"id": apelido, "nome": os.getenv(p + "NOME", "") or apelido,
                      "banco": banco, "configurada": all(banco.values())})
    return lista


UNIDADES = _unidades()
UNIDADES_POR_ID = {u["id"]: u for u in UNIDADES}
