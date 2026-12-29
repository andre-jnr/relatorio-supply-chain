"""Títulos de Contas_Pagar (somente leitura), sempre pela data de vencimento.

- Em aberto: todos (Pago diferente de 'S'), vencidos e a vencer. Valor = Valor.
- Pagos: só os que vencem a partir do mês inicial da janela. Valor = Valor_Pago.
Excluídos (Data_Exclusao preenchida) nunca entram. Os totais e filtros são feitos no navegador.
"""
from datetime import date, datetime

SQL = """
SELECT cp.Codigo, pe.Nome AS Fornecedor, cc.Descricao AS Conta,
       cp.Data_Emissao, cp.Data_Pagamento, cp.Data_Vencimento,
       CASE WHEN cp.Pago = 'S' THEN ISNULL(cp.Valor_Pago, 0) ELSE ISNULL(cp.Valor, 0) END AS Valor,
       LEFT(CAST(cp.Observacao AS NVARCHAR(MAX)), 1000) AS Observacao,
       CASE WHEN cp.Pago = 'S' THEN 1 ELSE 0 END AS Pago,
       CASE WHEN CAST(cp.Conta_Corrente AS VARCHAR(20)) = '2' THEN 1 ELSE 0 END AS Transferencia
FROM Contas_Pagar cp
LEFT JOIN Conta_Contabil cc ON cc.Codigo = cp.Conta_Contabil
LEFT JOIN Pessoa pe ON pe.Codigo = cp.Codigo_Fornecedor
WHERE cp.Data_Exclusao IS NULL AND cp.Data_Vencimento IS NOT NULL
  AND (ISNULL(cp.Pago, 'N') <> 'S' OR (cp.Data_Vencimento >= ? AND cp.Data_Vencimento < ?))
ORDER BY cp.Data_Vencimento, cp.Codigo"""

CAMPOS = ["codigo", "fornecedor", "conta", "emissao", "pagamento", "vencimento", "valor",
          "observacao", "origem", "pago"]


def _iso(v):
    if isinstance(v, datetime):
        return v.date().isoformat()
    return v.isoformat() if isinstance(v, date) else None


def _txt(v):
    return " ".join(str(v).split()) if v is not None else ""


def origem(transferencia, emissao, referencia):
    """Mesma regra dos outros relatórios. Referência = pagamento ou, se ainda não foi pago, vencimento."""
    if transferencia:
        return "Transferência"
    if not emissao:
        return "Sem emissão"
    e, r = emissao[:7], (referencia or "")[:7]
    return "Mesmo mês" if e == r else "Meses anteriores" if e < r else "Outros"


def titulos(con, ini, fim):
    linhas = []
    for r in con.consultar(SQL, (datetime(ini.year, ini.month, 1), datetime(fim.year, fim.month, 1))):
        pago = bool(r["Pago"])
        emissao, venc = _iso(r["Data_Emissao"]), _iso(r["Data_Vencimento"])
        pagamento = _iso(r["Data_Pagamento"]) if pago else None
        linhas.append([
            int(r["Codigo"]), _txt(r["Fornecedor"]) or "SEM FORNECEDOR", _txt(r["Conta"]) or "SEM CONTA CONTÁBIL",
            emissao, pagamento, venc, round(float(r["Valor"] or 0), 2), _txt(r["Observacao"]),
            origem(r["Transferencia"], emissao, pagamento or venc), int(pago),
        ])
    return linhas
