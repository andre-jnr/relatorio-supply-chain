# Supply Chain (contas a pagar)

Painel do que há para pagar por dia e por mês, dividido por conta contábil, plano de contas e classificação, com lançamento de provisões. Os títulos vêm ao vivo do SISMOURA, somente leitura.

- **Porta:** 3021 (`PORT` no `.env`)
- **Tecnologia:** Python 3.10+ com Flask (Waitress em produção). A página não usa nada da internet.
- **Unidades:** `LOJAS` no `.env`. Hoje só a Morada do Sol; com mais de uma, aparece um seletor no topo.

## Como iniciar

Dois cliques em **Abrir Painel.bat**, ou:

```bat
pip install -r requirements.txt
python app.py            :: só neste computador -> http://localhost:3021
python app.py --producao :: acessível pela rede
python app.py --testar   :: testa a conexão com cada unidade
```

O painel **não tem login**. No modo `--producao`, qualquer pessoa da rede vê os valores e pode mexer nas provisões.

## Telas

| Aba | O que mostra |
| --- | --- |
| **Painel** | Total do período, hoje, 7 dias, dia mais pesado e vencidos. Valor por dia em gráfico ou calendário. Divisão por conta contábil, plano de contas e classificação. |
| **Pagamentos** | Um pagamento por linha, com as colunas do relatório por plano de contas mais a Situação (a coluna Classificação traz o grupo). Filtro por coluna e exportação para Excel. Segue o período e os filtros do painel. |
| **Provisões** | Lançar, editar, repetir por vários meses, marcar como realizada e excluir. |

- Clique num dia para ver só ele. Arraste (ou Shift + clique) para somar vários dias.
- Clique numa conta, plano ou classificação para filtrar tudo. Clique de novo para tirar.

## Regras

- **Classificação**, nos gráficos, filtros e provisões, é o **grupo de pagamentos** dos outros relatórios (campo Grupo do painel 3017). A divisão revenda/despesas do 3017 não é usada aqui.
- Tudo é organizado pela **data de vencimento**. Por isso o "Pago" de um mês pode diferir do painel 3017, que usa a data de pagamento.
- **A pagar:** `Pago` diferente de `S`, valor em `Valor`. **Pago:** `Pago = 'S'`, valor em `Valor_Pago`. Excluídos não entram.
- **Vencido:** em aberto com vencimento antes de hoje.
- **Origem:** conta corrente 2 = Transferência; as demais comparam a emissão com o pagamento (ou com o vencimento, se em aberto).
- **Transferências** e contas **fora do gerencial** entram no total; as caixas no topo tiram.
- **Provisão pendente** soma no dia previsto. Quando o título real entrar no SISMOURA, marque como realizada para não somar duas vezes. O painel avisa quando acha um título parecido (mesma conta, valor até 5% e data até 10 dias de diferença).
- A **classificação das contas** é a do painel 3017 (`ARQUIVO_CONTAS` no `.env`). O que for classificado lá aparece aqui. Se aquele arquivo não for encontrado, vale a cópia em `dados/classificacao.json`.

## Dados

As provisões ficam em `dados/provisoes.db`: inclua no backup e não sobrescreva ao atualizar o sistema.
