"""Classificação das contas contábeis (plano de contas e grupo), só leitura.

Na tela, o grupo aparece com o nome "Classificação".

Quem edita é o painel "Pagamentos por plano de contas" (porta 3017), na aba Classificação das contas.
Este painel lê o mesmo arquivo e o relê sozinho quando muda.
"""
import json
import logging
import threading

from .config import CLASSIFICACAO

log = logging.getLogger("contas_a_pagar")
_trava = threading.Lock()
_estado = {"arquivo": None, "mtime": None, "contas": []}


def contas():
    with _trava:
        for arq in CLASSIFICACAO:
            try:
                mtime = arq.stat().st_mtime
                if (arq, mtime) != (_estado["arquivo"], _estado["mtime"]):
                    lidas = json.loads(arq.read_text(encoding="utf-8-sig"))["contas"]
                    _estado.update(arquivo=arq, mtime=mtime, contas=[
                        {k: c.get(k) or "" for k in ("conta", "plano", "grupo")}
                        | {"fora": bool(c.get("fora"))} for c in lidas if c.get("conta")])
                    log.info("Classificação lida de %s: %d contas", arq, len(_estado["contas"]))
                return _estado["contas"]
            except (OSError, ValueError, KeyError) as e:
                log.warning("Classificação não lida de %s: %s", arq, e)
        return _estado["contas"]
