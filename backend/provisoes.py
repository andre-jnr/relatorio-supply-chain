"""Provisões: pagamentos previstos lançados à mão (dados/provisoes.db).

O SISMOURA é só leitura, por isso elas ficam num SQLite local. Pendente, a provisão soma no
"a pagar" do dia previsto. Marcada como realizada, sai da soma: o título real já está no SISMOURA.
"""
import calendar
import math
import sqlite3
import threading
from contextlib import contextmanager
from datetime import date, datetime

from .config import ARQUIVO_PROVISOES

_trava = threading.Lock()
LIMITES = {"descricao": 120, "conta": 120, "observacao": 500}
REPETIR_MAX = 24


class ErroProvisao(ValueError):
    """Mensagem que pode ir para a tela."""


@contextmanager
def _sessao():
    ARQUIVO_PROVISOES.parent.mkdir(parents=True, exist_ok=True)
    con = sqlite3.connect(ARQUIVO_PROVISOES, timeout=15)
    con.row_factory = sqlite3.Row
    try:
        with con:
            con.execute("""CREATE TABLE IF NOT EXISTS provisoes (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                unidade TEXT NOT NULL,
                descricao TEXT NOT NULL,
                conta TEXT NOT NULL,
                valor REAL NOT NULL,
                data_prevista TEXT NOT NULL,
                observacao TEXT NOT NULL DEFAULT '',
                realizada INTEGER NOT NULL DEFAULT 0,
                realizada_em TEXT,
                criado_em TEXT NOT NULL,
                atualizado_em TEXT NOT NULL)""")
            yield con
    finally:
        con.close()


def _agora():
    return datetime.now().isoformat(timespec="seconds")


def _dict(r):
    return {**dict(r), "realizada": bool(r["realizada"])}


def _validar(d):
    limpo = {}
    for campo, rotulo in (("descricao", "a descrição"), ("conta", "a conta contábil"), ("observacao", "")):
        v = " ".join(str(d.get(campo) or "").split())
        if not v and rotulo:
            raise ErroProvisao(f"Informe {rotulo}.")
        if len(v) > LIMITES[campo]:
            raise ErroProvisao(f"Texto longo demais (máximo de {LIMITES[campo]} caracteres).")
        limpo[campo] = v
    try:
        valor = round(float(d.get("valor")), 2)
    except (TypeError, ValueError):
        raise ErroProvisao("Valor inválido.") from None
    if not math.isfinite(valor) or not 0 < valor < 1e9:
        raise ErroProvisao("O valor precisa ser maior que zero.")
    try:
        quando = date.fromisoformat(str(d.get("data_prevista")))
    except ValueError:
        raise ErroProvisao("Data prevista inválida.") from None
    if not 2020 <= quando.year <= 2100:
        raise ErroProvisao("Data prevista fora do intervalo aceito.")
    return {**limpo, "valor": valor, "data_prevista": quando.isoformat()}


def _soma_meses(d, n):
    """Mesmo dia, n meses depois (31 vira 30, 29 ou 28 nos meses curtos)."""
    t = d.year * 12 + d.month - 1 + n
    ano, mes = t // 12, t % 12 + 1
    return date(ano, mes, min(d.day, calendar.monthrange(ano, mes)[1]))


def listar(unidade):
    with _trava, _sessao() as con:
        return [_dict(r) for r in con.execute(
            "SELECT * FROM provisoes WHERE unidade = ? ORDER BY data_prevista, id", (unidade,))]


def criar(unidade, d):
    c = _validar(d)
    try:
        vezes = int(d.get("repetir") or 1)
    except (TypeError, ValueError):
        raise ErroProvisao("Número de meses inválido.") from None
    if not 1 <= vezes <= REPETIR_MAX:
        raise ErroProvisao(f"Repita por 1 a {REPETIR_MAX} meses.")
    base, agora = date.fromisoformat(c["data_prevista"]), _agora()
    with _trava, _sessao() as con:
        for i in range(vezes):
            con.execute(
                "INSERT INTO provisoes (unidade, descricao, conta, valor, data_prevista, observacao, criado_em, "
                "atualizado_em) VALUES (?,?,?,?,?,?,?,?)",
                (unidade, c["descricao"], c["conta"], c["valor"], _soma_meses(base, i).isoformat(),
                 c["observacao"], agora, agora))
    return vezes


def atualizar(unidade, id_, d):
    c = _validar(d)
    with _trava, _sessao() as con:
        return con.execute(
            "UPDATE provisoes SET descricao=?, conta=?, valor=?, data_prevista=?, observacao=?, atualizado_em=? "
            "WHERE id=? AND unidade=?",
            (c["descricao"], c["conta"], c["valor"], c["data_prevista"], c["observacao"], _agora(), id_, unidade)
        ).rowcount > 0


def marcar(unidade, id_, realizada):
    agora = _agora()
    with _trava, _sessao() as con:
        return con.execute(
            "UPDATE provisoes SET realizada=?, realizada_em=?, atualizado_em=? WHERE id=? AND unidade=?",
            (int(bool(realizada)), agora if realizada else None, agora, id_, unidade)).rowcount > 0


def excluir(unidade, id_):
    with _trava, _sessao() as con:
        return con.execute("DELETE FROM provisoes WHERE id=? AND unidade=?", (id_, unidade)).rowcount > 0
