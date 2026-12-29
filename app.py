"""Supply Chain (contas a pagar): por dia, por mês, por plano de contas, classificação e conta contábil, com provisões.

  python app.py             -> modo local: só este computador (http://localhost:PORTA)
  python app.py --producao  -> servidor da empresa: Waitress, aceita acesso da rede
  python app.py --testar    -> testa a conexão com o banco de cada unidade

Títulos ao vivo do SISMOURA (somente leitura). As provisões ficam em dados/provisoes.db.
"""
import json
import logging
import socket
import sys
import threading
import time
from datetime import date
from urllib.parse import quote, urlparse

from flask import Flask, Response, request, send_from_directory

from backend import classificacao, consultas, exportar, provisoes
from backend.banco import Conexao, ErroBanco
from backend.config import CACHE_MINUTOS, MESES_PASSADOS, PORTA, RAIZ, UNIDADES, UNIDADES_POR_ID

PORTA_OCUPADA = 3
WEB = RAIZ / "web"

logging.basicConfig(level=logging.INFO, format="%(asctime)s  %(message)s", datefmt="%Y-%m-%d %H:%M:%S")
log = logging.getLogger("contas_a_pagar")

app = Flask(__name__, static_folder=None)
app.config["MAX_CONTENT_LENGTH"] = 60 * 1024 * 1024  # exportação de tabelas grandes

_cache = {}
_travas = {u["id"]: threading.Lock() for u in UNIDADES}


def _json(obj, status=200):
    return Response(json.dumps(obj, ensure_ascii=False, separators=(",", ":")), status=status,
                    mimetype="application/json")


def _erro(texto, status=400):
    return _json({"erro": texto}, status)


def _unidade():
    uid = (request.args.get("unidade") or "").strip().lower()
    return UNIDADES_POR_ID.get(uid) if uid else (UNIDADES[0] if UNIDADES else None)


def _soma_meses(d, n):
    m = d.year * 12 + d.month - 1 + n
    return date(m // 12, m % 12 + 1, 1)


def _titulos(unidade, atualizar):
    """Títulos da unidade, reaproveitados por CACHE_MINUTOS (e nunca de um dia para o outro)."""
    hoje = date.today()
    with _travas[unidade["id"]]:
        item = _cache.get(unidade["id"])
        if not atualizar and item and item["dia"] == hoje and time.time() - item["quando"] < CACHE_MINUTOS * 60:
            return item
        inicio = time.time()
        # pagos com vencimento digitado errado (ex.: 2047) ficam fora: janela de 24 meses à frente
        with Conexao(unidade) as con:
            linhas = consultas.titulos(con, _soma_meses(hoje, -MESES_PASSADOS), _soma_meses(hoje, 25))
        log.info("[%s] %d títulos (%.1fs)", unidade["id"], len(linhas), time.time() - inicio)
        _cache[unidade["id"]] = {"linhas": linhas, "quando": time.time(), "dia": hoje}
        return _cache[unidade["id"]]


@app.before_request
def _mesma_origem():
    # pedidos que alteram algo precisam vir do próprio painel
    if request.method not in ("GET", "HEAD", "OPTIONS"):
        origem = request.headers.get("Origin")
        if origem and urlparse(origem).netloc != request.host:
            return _erro("Origem não permitida.", 403)
        if not request.is_json:
            return _erro("Pedido inválido.", 415)
    return None


@app.after_request
def _cabecalhos(resp):
    resp.headers["Cache-Control"] = "no-store" if request.path.startswith("/api/") else "no-cache"
    resp.headers["X-Content-Type-Options"] = "nosniff"
    return resp


@app.get("/")
def index():
    return send_from_directory(WEB, "index.html")


@app.get("/<path:arquivo>")
def estaticos(arquivo):
    return send_from_directory(WEB, arquivo)  # só o que está em web/


@app.get("/api/dados")
def api_dados():
    unidade = _unidade()
    if not unidade:
        return _erro("Unidade não configurada no .env.")
    try:
        item = _titulos(unidade, request.args.get("atualizar") == "1")
    except ErroBanco as e:
        return _erro(f"Não foi possível consultar o SISMOURA ({unidade['nome']}): {e}.", 502)
    hoje = date.today()
    return _json({
        "unidades": [{"id": u["id"], "nome": u["nome"]} for u in UNIDADES],
        "unidade": {"id": unidade["id"], "nome": unidade["nome"]},
        "hoje": hoje.isoformat(),
        "primeiroMes": _soma_meses(hoje, -MESES_PASSADOS).isoformat()[:7],
        "atualizadoEm": int(item["quando"] * 1000),
        "campos": consultas.CAMPOS,
        "titulos": item["linhas"],
        "contas": classificacao.contas(),
        "provisoes": provisoes.listar(unidade["id"]),
    })


# ---------------------------------------------------------------- provisões
def _alterar(acao, texto):
    unidade = _unidade()
    if not unidade:
        return _erro("Unidade não configurada no .env.")
    try:
        feito = acao(unidade["id"], request.get_json(silent=True) or {})
    except provisoes.ErroProvisao as e:
        return _erro(str(e))
    if not feito:
        return _erro("Esta provisão não existe mais. Atualize a página.", 404)
    log.info("[%s] provisão %s (%s)", unidade["id"], texto, request.remote_addr)
    return _json({"provisoes": provisoes.listar(unidade["id"])})


@app.post("/api/provisoes")
def api_criar():
    return _alterar(provisoes.criar, "criada")


@app.put("/api/provisoes/<int:id_>")
def api_atualizar(id_):
    return _alterar(lambda u, d: provisoes.atualizar(u, id_, d), f"{id_} alterada")


@app.post("/api/provisoes/<int:id_>/realizada")
def api_marcar(id_):
    return _alterar(lambda u, d: provisoes.marcar(u, id_, d.get("realizada")), f"{id_} marcada")


@app.post("/api/provisoes/<int:id_>/excluir")
def api_excluir(id_):
    return _alterar(lambda u, d: provisoes.excluir(u, id_), f"{id_} excluída")


@app.post("/api/exportar")
def api_exportar():
    d = request.get_json(silent=True) or {}
    colunas, linhas = d.get("colunas") or [], d.get("linhas") or []
    if not colunas or not isinstance(linhas, list):
        return _erro("Nada para exportar.")
    try:
        conteudo = exportar.gerar(str(d.get("titulo") or "Tabela"), colunas, linhas, str(d.get("subtitulo") or ""))
    except ValueError as e:
        return _erro(str(e))
    nome = exportar.nome_arquivo(d.get("arquivo") or d.get("titulo"))
    return Response(conteudo, mimetype="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    headers={"Content-Disposition": f"attachment; filename*=UTF-8''{quote(nome)}"})


# ---------------------------------------------------------------- inicialização
def _testar():
    falhas = 0
    for u in UNIDADES:
        try:
            with Conexao(u) as con:
                con.consultar("SELECT TOP 1 Codigo FROM Contas_Pagar")
            print(f"{u['nome']}: OK")
        except ErroBanco as e:
            falhas += 1
            print(f"{u['nome']}: FALHOU ({e})")
    return 1 if falhas or not UNIDADES else 0


def main():
    if "--testar" in sys.argv:
        sys.exit(_testar())
    if not UNIDADES:
        log.warning("Nenhuma unidade em LOJAS no .env. Veja o README.")
    with socket.socket() as s:
        if s.connect_ex(("127.0.0.1", PORTA)) == 0:
            log.error("A porta %s já está em uso. Feche o outro programa ou ajuste PORT no .env.", PORTA)
            sys.exit(PORTA_OCUPADA)
    if "--producao" in sys.argv:
        from waitress import serve
        log.info("Supply Chain na rede: http://%s:%d", socket.gethostname(), PORTA)
        serve(app, host="0.0.0.0", port=PORTA, threads=8)
    else:
        log.info("Supply Chain em http://localhost:%d", PORTA)
        app.run(host="127.0.0.1", port=PORTA, debug=False, threaded=True)


if __name__ == "__main__":
    main()
