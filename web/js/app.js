/* Supply Chain (contas a pagar): filtros, gráficos, tabela de pagamentos e provisões. */
(function () {
  const { esc, fmtMoeda, fmtNumero, fmtCompacto, fmtPct, fmtData, dataISO, parseISO, rotuloMes, somaMeses, api, aviso, janela, simplifica } = window.U;
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const SEMANA = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
  const PROX = "prox30";
  const SEM = "NÃO CLASSIFICADO", DEMAIS = "DEMAIS";
  const dec1 = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

  // séries de cada divisão, em ordem fixa (a cor é da categoria, nunca da posição)
  const SERIES = {
    situacao: [["aberto", "A pagar", "--aberto"], ["provisao", "Provisão", "--provisao"], ["vencido", "Vencido", "--vencido"], ["pago", "Pago", "--pago"]],
    plano: [["CUSTO VARIAVEL", "Custos variáveis", "--variavel"], ["CUSTO FIXO", "Custos fixos", "--fixo"], ["ATIVO (COMPRAS)", "Ativos (revenda e produção)", "--ativo"], [SEM, "Não classificado", "--sem"]],
    // na tela, "Classificação" é o grupo de pagamentos. No gráfico por dia, os 7 maiores grupos têm cor própria e o resto vira "Demais".
    grupo: [["FORNECEDORES", "Fornecedores", "--g1"], ["FORNECEDOR LOJAS / CD", "Fornecedor lojas / CD", "--g2"], ["SALARIOS, DIARIAS, BONIFICAÇÕES...", "Salários, diárias, bonificações", "--g3"],
      ["DESPESAS PRODUÇÃO", "Despesas produção", "--g4"], ["DESPESAS RH", "Despesas RH", "--g5"], ["SERVIÇOS TERCERIZADOS E OUTROS", "Serviços terceirizados e outros", "--g6"],
      ["EMBALAGENS, DESCARTAVEIS, BANDEJAS, ETIQUETAS, BOBINAS...", "Embalagens, descartáveis, etiquetas", "--g7"], [DEMAIS, "Demais classificações", "--sem"]],
  };
  const nomeSerie = (dim, v) => (SERIES[dim].find((s) => s[0] === v) || [v, v])[1];
  const corSerie = (dim, v) => `var(${(SERIES[dim].find((s) => s[0] === v) || [0, 0, "--sem"])[2]})`;

  const S = {
    dados: null, linhas: [], periodo: PROX, sit: "apagar", inc: { prov: true, transf: true, fora: true },
    cor: "situacao", vista: "grafico", sel: null, filtro: { plano: null, grupo: null, conta: null },
    todas: { conta: false, grupo: false }, aba: "painel", unidade: "", pedido: 0,
  };
  let tPag, tProv;

  // ---------------------------------------------------------------- dados
  const chaveConta = (s) => simplifica(s).replace(/\s+/g, "");
  const soma = (ls) => ls.reduce((a, l) => a + l.valor, 0);
  const plural = (n, um, varios) => `${fmtNumero(n)} ${n === 1 ? um : varios}`;
  const maisDias = (iso, n) => { const d = parseISO(iso); d.setDate(d.getDate() + n); return dataISO(d); };

  function preparar() {
    const d = S.dados, mapa = new Map(d.contas.map((c) => [chaveConta(c.conta), c]));
    const completa = (l) => {
      const c = mapa.get(chaveConta(l.conta)) || {};
      l.plano = c.plano || SEM;
      l.grupo = c.grupo || SEM;
      l.fora = !!c.fora;
      l.mes = l.vencimento.slice(0, 7);
      return l;
    };
    S.titulos = d.titulos.map((t) => {
      const l = Object.fromEntries(d.campos.map((c, i) => [c, t[i]]));
      l.sit = l.pago ? "pago" : l.vencimento < d.hoje ? "vencido" : "aberto";
      return completa(l);
    });
    S.provisoes = d.provisoes.map((p) => completa({
      prov: p, codigo: null, fornecedor: p.descricao, conta: p.conta, emissao: null, pagamento: null,
      vencimento: p.data_prevista, valor: p.valor, observacao: p.observacao, origem: "Provisão", sit: "provisao",
    }));
    S.linhas = [...S.titulos, ...S.provisoes.filter((l) => !l.prov.realizada)];
  }

  /** Dias do período escolhido: [início, fim]. */
  function faixa(periodo = S.periodo) {
    if (periodo === PROX) return [S.dados.hoje, maisDias(S.dados.hoje, 29)];
    return [`${periodo}-01`, maisDias(`${somaMeses(periodo, 1)}-01`, -1)];
  }
  const entre = (l, [a, b]) => l.vencimento >= a && l.vencimento <= b;

  /** Linhas com os filtros que valem para todas as telas. "sem" ignora o filtro da própria dimensão. */
  function base({ sit = S.sit, sem = null } = {}) {
    return S.linhas.filter((l) =>
      (sit === "tudo" || (sit === "pagas") === (l.sit === "pago"))
      && (S.inc.prov || l.sit !== "provisao") && (S.inc.transf || l.origem !== "Transferência") && (S.inc.fora || !l.fora)
      && Object.entries(S.filtro).every(([k, v]) => v == null || k === sem || l[k] === v));
  }
  const recorte = () => S.sel || faixa();

  // ---------------------------------------------------------------- textos
  const curta = (iso) => `${iso.slice(8)}/${iso.slice(5, 7)}`;
  const nomePeriodo = () => (S.periodo === PROX ? "nos próximos 30 dias" : `em ${rotuloMes(S.periodo, true)}`);
  const nomeFaixa = ([a, b]) => (a === b ? `${curta(a)} (${SEMANA[parseISO(a).getDay()]})` : `${curta(a)} a ${curta(b)}`);
  const verbo = () => ({ apagar: "A pagar", pagas: "Pago", tudo: "Total" })[S.sit];

  // ---------------------------------------------------------------- filtros
  function desenharFiltros() {
    const b = base(), porMes = new Map();
    for (const l of b) porMes.set(l.mes, (porMes.get(l.mes) || 0) + l.valor);
    const atual = S.dados.hoje.slice(0, 7);
    // vai do primeiro mês carregado até o último com algo a pagar (ou provisionado)
    let ultimo = somaMeses(atual, 3);
    for (const l of S.linhas) if (l.sit !== "pago" && l.mes > ultimo) ultimo = l.mes;
    const meses = [];
    for (let m = S.dados.primeiroMes; m <= ultimo && meses.length < 120; m = somaMeses(m, 1)) meses.push(m);
    const maior = Math.max(1, ...meses.map((m) => porMes.get(m) || 0));
    const prox = soma(b.filter((l) => entre(l, faixa(PROX))));
    const el = $("#meses"), rolagem = el.scrollLeft, primeira = !el.children.length;
    const pill = (v, nome, total, classe = "") => `<button class="mes ${classe}" data-p="${v}" aria-pressed="${S.periodo === v}">
      <b>${nome}</b><span>${total ? fmtCompacto(total) : "–"}</span><i style="--p:${Math.min(100, total / maior * 100).toFixed(1)}%"></i></button>`;
    el.innerHTML = pill(PROX, "Próximos 30 dias", prox, "prox")
      + meses.map((m) => pill(m, rotuloMes(m), porMes.get(m) || 0, m === atual ? "atual" : "")).join("");
    el.scrollLeft = primeira ? 0 : rolagem;
    if (primeira) el.scrollLeft = el.querySelector(".atual").offsetLeft - 280; // um mês antes do atual

    for (const [id, v] of [["situacao", S.sit], ["cor", S.cor], ["vista", S.vista]]) {
      $$(`#${id} button`).forEach((x) => x.setAttribute("aria-pressed", x.dataset.v === v));
    }
    $$("[data-inc]").forEach((x) => { x.checked = S.inc[x.dataset.inc]; });

    const chips = [];
    if (S.sel) chips.push(["sel", "Dias", nomeFaixa(S.sel)]);
    for (const [k, rot] of [["plano", "Plano"], ["grupo", "Classificação"], ["conta", "Conta"]]) {
      if (S.filtro[k]) chips.push([k, rot, k === "plano" ? nomeSerie(k, S.filtro[k]) : S.filtro[k]]);
    }
    $("#ativos").innerHTML = chips.map(([k, r, v]) => `<span class="chip"><b>${r}:</b> ${esc(v)}<button data-tirar="${k}" aria-label="Tirar o filtro ${r}">×</button></span>`).join("");
  }

  // ---------------------------------------------------------------- indicadores
  function desenharIndicadores() {
    const r = recorte(), hoje = S.dados.hoje;
    const tudo = base({ sit: "tudo" }), abertas = tudo.filter((l) => l.sit !== "pago");
    const atuais = base().filter((l) => entre(l, r));
    const doPeriodo = tudo.filter((l) => entre(l, r));
    const pago = soma(doPeriodo.filter((l) => l.sit === "pago")), total = soma(doPeriodo);
    const prov = atuais.filter((l) => l.sit === "provisao");
    const titulos = atuais.length - prov.length;
    const deHoje = abertas.filter((l) => l.vencimento === hoje);
    const sete = abertas.filter((l) => entre(l, [hoje, maisDias(hoje, 6)]));
    const vencidos = abertas.filter((l) => l.sit === "vencido");
    const porDia = new Map();
    for (const l of base().filter((x) => entre(x, faixa()))) porDia.set(l.vencimento, (porDia.get(l.vencimento) || 0) + l.valor);
    const pico = [...porDia].sort((a, b) => b[1] - a[1])[0];
    const card = (acao, rot, valor, sub, classe = "") => `<button class="ind ${classe}" data-ir="${acao}"><span class="ind-rotulo">${rot}</span><span class="ind-valor">${valor}</span><span class="ind-sub">${sub}</span></button>`;

    $("#indicadores").innerHTML = `
      <div class="ind heroi">
        <span class="ind-rotulo">${verbo()} ${S.sel ? `· ${nomeFaixa(S.sel)}` : nomePeriodo()}</span>
        <span class="valorzao">${fmtMoeda(soma(atuais))}</span>
        <span class="ind-sub">${plural(titulos, "título", "títulos")}${prov.length ? ` + ${plural(prov.length, "provisão", "provisões")} (${fmtCompacto(soma(prov))})` : ""}</span>
        ${pago > 0 ? `<div class="medidor"><span style="width:${(pago / total * 100).toFixed(1)}%"></span></div>
        <span class="ind-sub">${fmtPct(pago / total)} já pago: ${fmtCompacto(pago)} de ${fmtCompacto(total)}</span>` : ""}
      </div>
      ${card("hoje", `A pagar hoje, ${curta(hoje)}`, fmtMoeda(soma(deHoje)), plural(deHoje.length, "lançamento", "lançamentos"))}
      ${card("sete", "A pagar em 7 dias", fmtMoeda(soma(sete)), `até ${nomeFaixa([maisDias(hoje, 6), maisDias(hoje, 6)])}`)}
      ${card("pico", "Dia mais pesado", pico ? fmtMoeda(pico[1]) : "–", pico ? nomeFaixa([pico[0], pico[0]]) : "sem valores no período")}
      ${card("vencidos", "Vencidos sem baixa", fmtMoeda(soma(vencidos)), vencidos.length ? `${plural(vencidos.length, "título", "títulos")}, ver lista` : "nenhum título", vencidos.length ? "alerta" : "")}`;
    $("#indicadores")._pico = pico && pico[0];
  }

  // ---------------------------------------------------------------- por dia
  const PASSOS = [1, 2, 2.5, 5, 10];
  function escala(max) {
    const bruto = (max || 1) / 4, pot = 10 ** Math.floor(Math.log10(bruto));
    const passo = PASSOS.find((p) => p * pot >= bruto) * pot;
    const n = Math.ceil((max || 1) / passo);
    return { topo: n * passo, marcas: Array.from({ length: n + 1 }, (_, i) => i * passo) };
  }

  function agruparDias() {
    const f = faixa(), dias = [];
    for (let d = f[0]; d <= f[1]; d = maisDias(d, 1)) dias.push({ d, total: 0, n: 0, pago: 0, partes: {} });
    const idx = new Map(dias.map((x) => [x.d, x]));
    for (const l of base({ sit: "tudo" })) {
      const x = idx.get(l.vencimento);
      if (x && l.sit === "pago") x.pago += l.valor;
    }
    for (const l of base()) {
      const x = idx.get(l.vencimento);
      if (!x) continue;
      x.total += l.valor; x.n++;
      let k = l[S.cor === "situacao" ? "sit" : S.cor];
      if (S.cor === "grupo" && !SERIES.grupo.some((s) => s[0] === k)) k = DEMAIS;
      x.partes[k] = (x.partes[k] || 0) + l.valor;
    }
    return dias;
  }

  function desenharDias() {
    const dias = agruparDias(), hoje = S.dados.hoje;
    S.dias = new Map(dias.map((x) => [x.d, x]));
    $("#dia-titulo").textContent = `${verbo()} por dia`;
    const [a, b] = faixa();
    $("#dia-sub").textContent = `${curta(a)} a ${curta(b)}. ${S.vista === "grafico" ? "Rótulos em R$ mil. " : ""}Clique num dia ou arraste para somar vários.`;
    const usadas = SERIES[S.cor].filter(([k]) => dias.some((x) => x.partes[k]));
    $("#legenda").innerHTML = usadas.map(([k, n, c]) => `<span><i class="quad ${k === "provisao" ? "hachura" : ""}" style="--c:var(${c})"></i>${n}</span>`).join("");
    $("#legenda").hidden = $("#cor").hidden = S.vista === "calendario"; // no calendário a cor é só a intensidade
    const max = Math.max(0, ...dias.map((x) => x.total));
    const classes = (x) => {
      const w = parseISO(x.d).getDay();
      return `dia ${w === 0 || w === 6 ? "fds" : ""} ${x.d === hoje ? "hoje" : x.d < hoje ? "passado" : ""}`;
    };
    const rotulo = (x) => `${fmtData(x.d)}, ${SEMANA[parseISO(x.d).getDay()]}: ${fmtMoeda(x.total)}, ${plural(x.n, "lançamento", "lançamentos")}`;
    const quitado = (x) => S.sit === "apagar" && !x.total && x.pago > 0;

    if (S.vista === "grafico") {
      const ALT = 312 - 44 - 24, e = escala(max);
      $("#dias").innerHTML = `<div class="plot">
        ${e.marcas.map((m) => `<div class="eixo-y ${m ? "" : "zero"}" style="bottom:${44 + m / e.topo * ALT}px"><span>${m ? (m >= 1000 ? `${fmtNumero(m / 1000)} mil` : fmtNumero(m)) : "0"}</span></div>`).join("")}
        <div class="colunas">${dias.map((x) => `<button class="${classes(x)}" data-d="${x.d}" aria-label="${rotulo(x)}">
          <span class="pilha">${usadas.filter(([k]) => x.partes[k] > 0).map(([k, , c], i) => { // altura exata; o espaço entre fatias sai de dentro da fatia, e só se ela comportar
            const h = x.partes[k] / e.topo * ALT;
            return `<i class="${k === "provisao" ? "hachura" : ""} ${i && h >= 5 ? "vao" : ""}" style="--c:var(${c});height:${h.toFixed(2)}px"></i>`;
          }).join("")}
          ${x.total ? `<b>${x.total >= 1e5 ? fmtNumero(Math.round(x.total / 1000)) : dec1.format(x.total / 1000)}</b>` : quitado(x) ? '<span class="ok">✓</span>' : ""}</span>
          <span class="dia-num"><em>${Number(x.d.slice(8))}</em><small>${SEMANA[parseISO(x.d).getDay()]}</small></span></button>`).join("")}</div></div>`;
    } else {
      const antes = (parseISO(a).getDay() + 6) % 7;
      $("#dias").innerHTML = `<div class="cal">${[1, 2, 3, 4, 5, 6, 0].map((w) => `<div class="cal-cab">${SEMANA[w]}</div>`).join("")}
        ${'<div class="vazio"></div>'.repeat(antes)}
        ${dias.map((x) => `<button class="${classes(x)}" data-d="${x.d}" aria-label="${rotulo(x)}" style="--t:${max ? (x.total / max * 34).toFixed(0) : 0}%">
          <span class="dia-num"><em>${Number(x.d.slice(8))}</em>${x.d.slice(8) === "01" || x.d === a ? `<small>${rotuloMes(x.d.slice(0, 7)).slice(0, 3).toLowerCase()}</small>` : ""}</span>
          ${x.total ? `<strong>${fmtCompacto(x.total)}</strong><small>${plural(x.n, "lançamento", "lançamentos")}</small>` : quitado(x) ? "<small style='margin-top:auto'>✓ tudo pago</small>" : ""}</button>`).join("")}</div>`;
    }
    marcarSelecao(S.sel);
    desenharSelecao();
  }

  function marcarSelecao(sel) {
    $$("#dias .dia").forEach((x) => x.classList.toggle("sel", !!sel && x.dataset.d >= sel[0] && x.dataset.d <= sel[1]));
    $("#dias").classList.toggle("tem-sel", !!sel);
  }

  function desenharSelecao() {
    const el = $("#selecao"), ls = base().filter((l) => entre(l, recorte()));
    el.innerHTML = `${S.sel ? `<strong>${nomeFaixa(S.sel)}</strong>` : "<span>Período inteiro</span>"}
      <strong>${fmtMoeda(soma(ls))}</strong><span>${plural(ls.length, "lançamento", "lançamentos")}</span>
      <span class="fim">${S.sel ? '<button class="btn" data-ir="limpar">Limpar seleção</button>' : ""}<button class="btn" data-ir="lista">Ver pagamentos</button></span>`;
  }

  // ---------------------------------------------------------------- quebras
  function agrupar(dim) {
    const m = new Map();
    for (const l of base({ sem: dim })) {
      if (!entre(l, recorte())) continue;
      const g = m.get(l[dim]) || m.set(l[dim], { k: l[dim], v: 0, n: 0, plano: l.plano }).get(l[dim]);
      g.v += l.valor; g.n++;
    }
    return [...m.values()].sort((a, b) => b.v - a.v);
  }

  function item(dim, g, total, cor, barra) {
    const nome = dim === "plano" ? nomeSerie(dim, g.k) : g.k;
    return `<button class="item" data-dim="${dim}" data-k="${esc(g.k)}" aria-pressed="${S.filtro[dim] === g.k}" title="${esc(nome)}: ${plural(g.n, "lançamento", "lançamentos")}">
      <span class="item-linha">${barra == null ? `<i class="quad" style="--c:${cor}"></i>` : ""}<span class="item-nome">${esc(nome)}</span>
      <span class="item-valor">${fmtMoeda(g.v)}</span><span class="item-pct">${fmtPct(total ? g.v / total : 0)}</span></span>
      ${barra == null ? "" : `<span class="item-barra"><i style="--c:${cor};width:${Math.max(0, barra * 100).toFixed(1)}%"></i></span>`}</button>`;
  }

  function desenharQuebras() {
    const vazio = '<div class="vazio-bloco">Nada neste período com esses filtros.</div>';
    {
      const dim = "plano", gs = agrupar(dim), total = gs.reduce((a, g) => a + g.v, 0), el = $(`#g-${dim}`);
      const ordem = SERIES[dim].map((s) => s[0]);
      const fixos = [...gs].sort((a, b) => ordem.indexOf(a.k) - ordem.indexOf(b.k));
      el.classList.toggle("tem-filtro", !!S.filtro[dim]);
      el.innerHTML = gs.length ? `<div class="composicao" aria-hidden="true">${fixos.map((g) => `<i style="--c:${corSerie(dim, g.k)};flex:${Math.max(0, g.v)} 0 0"></i>`).join("")}</div>
        ${gs.map((g) => item(dim, g, total, corSerie(dim, g.k))).join("")}` : vazio;
    }
    // listas com barras: contas (cor do plano de contas) e classificações (uma cor só)
    for (const [dim, lim, nome] of [["conta", 10, "contas"], ["grupo", 8, "classificações"]]) {
      const gs = agrupar(dim), total = gs.reduce((a, g) => a + g.v, 0), el = $(`#g-${dim}`), mais = $(`#mais-${dim}`);
      let mostra = S.todas[dim] ? gs : gs.slice(0, lim);
      if (S.filtro[dim] && !mostra.some((g) => g.k === S.filtro[dim])) mostra = [...mostra, ...gs.filter((g) => g.k === S.filtro[dim])];
      el.classList.toggle("tem-filtro", !!S.filtro[dim]);
      el.innerHTML = mostra.map((g) => `<li>${item(dim, g, total, dim === "conta" ? corSerie("plano", g.plano) : "var(--aberto)", gs[0].v ? g.v / gs[0].v : 0)}</li>`).join("") || vazio;
      mais.hidden = gs.length <= lim;
      mais.textContent = S.todas[dim] ? `Mostrar só as ${lim} maiores` : `Mostrar as ${gs.length} ${nome}`;
    }
  }

  // ---------------------------------------------------------------- tabelas
  const selo = (dim) => (v) => `<span class="selo"><i class="quad ${v === "provisao" ? "hachura" : ""}" style="--c:${corSerie(dim, v)}"></i>${esc(nomeSerie(dim, v))}</span>`;
  const obs = (v) => (v ? `<span class="obs" title="${esc(v)}">${esc(v)}</span>` : "");

  function criarTabelas() {
    const sub = () => `${S.dados.unidade.nome} · vencimento de ${fmtData(recorte()[0])} a ${fmtData(recorte()[1])}`;
    tPag = new Tabela($("#t-pagamentos"), {
      titulo: "Pagamentos", subtitulo: "Um pagamento por linha. Use o funil de cada coluna para filtrar como no Excel.",
      arquivo: () => `Supply Chain - Contas a pagar - ${S.dados.unidade.nome} - ${recorte().join(" a ")}`, subtituloExport: sub,
      ordem: { chave: "vencimento", dir: "asc" }, porPagina: 50, dica: "Provisões abrem para editar",
      colunas: [
        { chave: "codigo", titulo: "Código", tipo: "numero", fmt: (v) => (v == null ? "–" : String(v)) },
        { chave: "sit", titulo: "Situação", tipo: "texto", valor: (l) => nomeSerie("situacao", l.sit), fmt: (v, l) => selo("situacao")(l.sit) + (l.prov ? ' <button class="link" data-editar>editar</button>' : "") },
        { chave: "fornecedor", titulo: "Fornecedor", tipo: "texto", largura: 200 },
        { chave: "conta", titulo: "Conta contábil", tipo: "texto", largura: 180 },
        { chave: "emissao", titulo: "Data de emissão", tipo: "data" },
        { chave: "pagamento", titulo: "Data de pagamento", tipo: "data" },
        { chave: "vencimento", titulo: "Data de vencimento", tipo: "data" },
        { chave: "valor", titulo: "Valor", tipo: "moeda", soma: true },
        { chave: "observacao", titulo: "Observação", tipo: "texto", classe: "col-obs", largura: 220, fmt: obs },
        { chave: "origem", titulo: "Origem", tipo: "texto" },
        { chave: "grupo", titulo: "Classificação", tipo: "texto", largura: 210 },
        { chave: "plano", titulo: "Plano de conta", tipo: "texto", fmt: selo("plano") },
        { chave: "mes", titulo: "Mês", tipo: "texto", fmt: (v) => rotuloMes(v), exportar: (l) => rotuloMes(l.mes), classe: "col-suave" },
      ],
    });
    $("#t-pagamentos").addEventListener("click", (e) => {
      const b = e.target.closest("[data-editar]");
      if (b) abrirProvisao(tPag._pagina[Number(b.closest("tr").dataset.i)].prov);
    });
    const estado = (l) => (l.prov.realizada ? "Realizada" : l.vencimento < S.dados.hoje ? "Atrasada" : "Pendente");
    tProv = new Tabela($("#t-provisoes"), {
      titulo: "Provisões", subtitulo: "Pagamentos previstos que ainda não estão no SISMOURA. Quando o título real for lançado, marque como realizada para não somar duas vezes.",
      arquivo: () => `Supply Chain - Provisoes - ${S.dados.unidade.nome}`, subtituloExport: () => S.dados.unidade.nome,
      ordem: { chave: "vencimento", dir: "asc" }, porPagina: 50, vazio: "Nenhuma provisão lançada. Use o botão + Provisão, no topo.",
      colunas: [
        { chave: "vencimento", titulo: "Data prevista", tipo: "data" },
        { chave: "estado", titulo: "Situação", tipo: "texto", valor: estado },
        { chave: "fornecedor", titulo: "Descrição", tipo: "texto", largura: 220, fmt: (v, l) => {
          const t = !l.prov.realizada && parecido(l);
          return esc(v) + (t ? `<span class="sugestao">Parece já lançada: título ${t.codigo}, ${esc(t.fornecedor)}, ${fmtMoeda(t.valor)}</span>` : "");
        } },
        { chave: "conta", titulo: "Conta contábil", tipo: "texto", largura: 180 },
        { chave: "valor", titulo: "Valor", tipo: "moeda", soma: true },
        { chave: "plano", titulo: "Plano de conta", tipo: "texto", fmt: selo("plano") },
        { chave: "grupo", titulo: "Classificação", tipo: "texto", largura: 180 },
        { chave: "observacao", titulo: "Observação", tipo: "texto", classe: "col-obs", fmt: obs },
        { chave: "acoes", titulo: "Ações", tipo: "texto", semFiltro: true, semExportar: true, valor: () => "",
          fmt: (_, l) => `<span class="acoes"><button class="link" data-acao="marcar">${l.prov.realizada ? "Reabrir" : "Realizada"}</button><button class="link" data-acao="editar">Editar</button></span>` },
      ],
    });
    $("#t-provisoes").addEventListener("click", (e) => {
      const b = e.target.closest("[data-acao]");
      if (!b) return;
      const p = tProv._pagina[Number(b.closest("tr").dataset.i)].prov;
      if (b.dataset.acao === "editar") abrirProvisao(p);
      else { b.disabled = true; gravar(`/${p.id}/realizada`, "POST", { realizada: !p.realizada }, p.realizada ? "Provisão reaberta." : "Provisão realizada: saiu do total a pagar.").catch((x) => { b.disabled = false; aviso(x.message, "erro"); }); }
    });
  }

  /** Título do SISMOURA que parece ser o desta provisão: mesma conta, valor até 5% e até 10 dias de diferença. */
  function parecido(l) {
    const c = chaveConta(l.conta), t0 = parseISO(l.vencimento);
    return S.titulos.find((t) => Math.abs(t.valor - l.valor) <= l.valor * 0.05 && chaveConta(t.conta) === c
      && Math.abs(parseISO(t.vencimento) - t0) <= 10.1 * 864e5);
  }

  function desenharProvisoes(manterPagina) {
    const pend = S.provisoes.filter((l) => !l.prov.realizada), atras = pend.filter((l) => l.vencimento < S.dados.hoje);
    $("#resumo-prov").innerHTML = `<span><b>${fmtMoeda(soma(pend))}</b> em ${plural(pend.length, "provisão pendente", "provisões pendentes")}</span>
      ${atras.length ? `<span><b>${fmtMoeda(soma(atras))}</b> com data já passada</span>` : ""}`;
    tProv.definir(S.provisoes, null, { manterPagina });
  }

  // ---------------------------------------------------------------- provisão: criar e editar
  function lerValor(t) {
    t = t.replace(/[R$\s]/g, "");
    if (t.includes(",")) t = t.replace(/\./g, "").replace(",", ".");
    else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, "");
    return /^\d+(\.\d+)?$/.test(t) ? Number(t) : NaN;
  }

  async function gravar(caminho, metodo, corpo, msg) {
    const uni = S.dados.unidade.id;
    const r = await api(`/api/provisoes${caminho}?unidade=${encodeURIComponent(uni)}`, { method: metodo, headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) });
    if (S.dados.unidade.id === uni) { S.dados.provisoes = r.provisoes; preparar(); desenhar(true); }
    aviso(msg, "ok");
  }

  function abrirProvisao(p) {
    // contas da classificação + contas que aparecem nos títulos desta unidade
    const contas = new Map(S.dados.contas.map((c) => [chaveConta(c.conta), c.conta]));
    for (const t of S.titulos) if (!contas.has(chaveConta(t.conta))) contas.set(chaveConta(t.conta), t.conta);
    const dia = p ? p.data_prevista : S.sel ? S.sel[0] : S.dados.hoje;
    const d = janela({
      titulo: p ? "Editar provisão" : "Nova provisão", largura: 560,
      corpo: `
        <label class="campo largo">Descrição ou fornecedor<input name="descricao" maxlength="120" required value="${esc(p?.descricao || "")}" placeholder="Ex.: 13º salário, aluguel de janeiro"></label>
        <label class="campo">Valor (R$)<input name="valor" inputmode="decimal" required autocomplete="off" placeholder="0,00" value="${p ? p.valor.toLocaleString("pt-BR", { minimumFractionDigits: 2 }) : ""}"></label>
        <label class="campo">Data prevista<input name="data_prevista" type="date" required value="${dia}"></label>
        <label class="campo largo">Conta contábil<input name="conta" list="lista-contas" required autocomplete="off" placeholder="Digite para procurar" value="${esc(p?.conta || "")}"><small id="info-conta">Define o plano de contas e a classificação nos gráficos.</small></label>
        <datalist id="lista-contas">${[...contas.values()].sort((a, b) => a.localeCompare(b, "pt-BR")).map((c) => `<option value="${esc(c)}">`).join("")}</datalist>
        ${p ? "" : `<label class="campo largo">Repetir<select name="repetir"><option value="1">Não repetir</option>${[2, 3, 6, 12, 24].map((n) => `<option value="${n}">Todo mês, ${n} vezes</option>`).join("")}</select></label>`}
        <label class="campo largo">Observação<textarea name="observacao" rows="2" maxlength="500">${esc(p?.observacao || "")}</textarea></label>
        <div class="janela-erro" role="alert"></div>`,
    });
    const f = d.querySelector("form"), erro = d.querySelector(".janela-erro"), campo = (n) => f.elements[n];
    d.querySelector(".janela-rodape").innerHTML = `${p ? '<button type="button" class="btn btn-perigo" data-excluir>Excluir</button>' : ""}
      <button type="button" class="btn" data-cancelar>Cancelar</button><button type="submit" class="btn btn-primario">${p ? "Salvar" : "Lançar provisão"}</button>`;
    d.querySelector("[data-cancelar]").onclick = () => d.close();
    const info = () => {
      const c = S.dados.contas.find((x) => chaveConta(x.conta) === chaveConta(campo("conta").value));
      if (c) d.querySelector("#info-conta").textContent = `${nomeSerie("plano", c.plano || SEM)} · ${c.grupo || SEM}`;
      else d.querySelector("#info-conta").textContent = "Define o plano de contas e a classificação nos gráficos.";
    };
    campo("conta").addEventListener("input", info);
    info();
    campo("valor").addEventListener("blur", () => { const v = lerValor(campo("valor").value); if (v > 0) campo("valor").value = v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); });
    const enviar = async (...args) => {
      const bs = [...d.querySelectorAll(".janela-rodape button")];
      bs.forEach((b) => { b.disabled = true; });
      try { await gravar(...args); d.close(); } catch (e) { erro.textContent = e.message; bs.forEach((b) => { b.disabled = false; }); }
    };
    f.addEventListener("submit", (e) => {
      e.preventDefault();
      const valor = lerValor(campo("valor").value), conta = contas.get(chaveConta(campo("conta").value));
      if (!(valor > 0)) { erro.textContent = "Digite um valor maior que zero, por exemplo 1.250,00."; campo("valor").focus(); return; }
      if (!conta) { erro.textContent = "Escolha uma conta contábil da lista."; campo("conta").focus(); return; }
      const corpo = { descricao: campo("descricao").value, valor, conta, data_prevista: campo("data_prevista").value, observacao: campo("observacao").value };
      if (p) enviar(`/${p.id}`, "PUT", corpo, "Provisão salva.");
      else {
        const n = Number(campo("repetir").value);
        enviar("", "POST", { ...corpo, repetir: n }, n > 1 ? `${n} provisões lançadas.` : "Provisão lançada.");
      }
    });
    const ex = d.querySelector("[data-excluir]");
    if (ex) ex.onclick = () => {
      if (!ex.dataset.certeza) { ex.dataset.certeza = "1"; ex.textContent = "Clique de novo para excluir"; return; }
      enviar(`/${p.id}/excluir`, "POST", {}, "Provisão excluída.");
    };
    campo("descricao").focus();
  }

  // ---------------------------------------------------------------- desenho geral e navegação
  function desenhar(manterPagina = false) {
    desenharFiltros();
    if (S.aba === "painel") { desenharIndicadores(); desenharDias(); desenharQuebras(); }
    if (S.aba === "pagamentos") tPag.definir(base().filter((l) => entre(l, recorte())), null, { manterPagina });
    if (S.aba === "provisoes") desenharProvisoes(manterPagina);
    const n = S.provisoes.filter((l) => !l.prov.realizada).length;
    $("#n-prov").textContent = n;
    $("#n-prov").hidden = !n;
  }

  function irPara(aba) {
    S.aba = ["painel", "pagamentos", "provisoes"].includes(aba) ? aba : "painel";
    $$(".abas button").forEach((b) => b.setAttribute("aria-selected", b.dataset.aba === S.aba));
    for (const a of ["painel", "pagamentos", "provisoes"]) $(`#aba-${a}`).hidden = a !== S.aba;
    $("#filtros").hidden = S.aba === "provisoes";
    if (location.hash.slice(1) !== S.aba) history.replaceState(null, "", `#${S.aba}`);
    if (S.dados) desenhar();
  }

  /** Mostra um intervalo de dias, trocando o período se ele não couber no atual. */
  function verDias(a, b) {
    const f = faixa();
    if (a < f[0] || b > f[1]) S.periodo = a >= S.dados.hoje ? PROX : a.slice(0, 7);
    S.sel = [a, b];
    if (S.sit === "pagas") S.sit = "apagar";
    desenhar();
  }

  function ligarEventos() {
    $(".abas").addEventListener("click", (e) => { const b = e.target.closest("[data-aba]"); if (b) irPara(b.dataset.aba); });
    window.addEventListener("hashchange", () => irPara(location.hash.slice(1)));
    $("#meses").addEventListener("click", (e) => { const b = e.target.closest("[data-p]"); if (b) { S.periodo = b.dataset.p; S.sel = null; desenhar(); } });
    for (const [id, k] of [["situacao", "sit"], ["cor", "cor"], ["vista", "vista"]]) {
      $(`#${id}`).addEventListener("click", (e) => { const b = e.target.closest("[data-v]"); if (b) { S[k] = b.dataset.v; desenhar(); } });
    }
    $(".incluir").addEventListener("change", (e) => { S.inc[e.target.dataset.inc] = e.target.checked; desenhar(); });
    $("#ativos").addEventListener("click", (e) => {
      const k = e.target.dataset.tirar;
      if (k === "sel") S.sel = null; else if (k) S.filtro[k] = null;
      if (k) desenhar();
    });
    $("#aba-painel").addEventListener("click", (e) => {
      const i = e.target.closest(".item");
      if (i) { S.filtro[i.dataset.dim] = S.filtro[i.dataset.dim] === i.dataset.k ? null : i.dataset.k; desenhar(); return; }
      const ir = e.target.closest("[data-ir]")?.dataset.ir, hoje = S.dados.hoje;
      if (ir === "hoje") verDias(hoje, hoje);
      if (ir === "sete") verDias(hoje, maisDias(hoje, 6));
      if (ir === "pico" && $("#indicadores")._pico) verDias($("#indicadores")._pico, $("#indicadores")._pico);
      if (ir === "limpar") { S.sel = null; desenhar(); }
      if (ir === "lista") { tPag.limparFiltros(); irPara("pagamentos"); }
      if (ir === "vencidos") verVencidos();
    });
    for (const dim of ["conta", "grupo"]) $(`#mais-${dim}`).addEventListener("click", () => { S.todas[dim] = !S.todas[dim]; desenharQuebras(); });
    $$("[data-nova-provisao]").forEach((b) => b.addEventListener("click", () => { if (S.dados) abrirProvisao(null); }));
    $("#btn-atualizar").addEventListener("click", () => carregar(true));
    $("#btn-tema").addEventListener("click", () => {
      const t = document.documentElement.dataset.tema === "escuro" ? "claro" : "escuro";
      document.documentElement.dataset.tema = t;
      try { localStorage.setItem("cap-tema", t); } catch { /* sem armazenamento */ }
    });
    $("#unidade").addEventListener("change", (e) => { S.unidade = e.target.value; S.sel = null; S.filtro = { plano: null, grupo: null, conta: null }; carregar(); });

    // seleção de dias: clique, arrastar com o mouse ou Shift + clique
    let ancora = null, solta = null;
    const dias = $("#dias"), ordem = (a, b) => (a <= b ? [a, b] : [b, a]);
    const alternar = (sel) => { S.sel = S.sel && S.sel[0] === sel[0] && S.sel[1] === sel[1] ? null : sel; desenhar(); };
    dias.addEventListener("mousedown", (e) => {
      const b = e.target.closest("[data-d]");
      if (!b || e.button) return;
      ancora = e.shiftKey && S.sel ? S.sel[0] : b.dataset.d;
      solta = b.dataset.d;
      marcarSelecao(ordem(ancora, solta));
    });
    dias.addEventListener("mouseover", (e) => {
      const b = e.target.closest("[data-d]");
      if (!b) return;
      if (ancora) { solta = b.dataset.d; marcarSelecao(ordem(ancora, solta)); }
      dicaDia(b);
    });
    dias.addEventListener("mouseleave", () => $("#dica").classList.remove("on"));
    dias.addEventListener("focusin", (e) => { const b = e.target.closest("[data-d]"); if (b && b.matches(":focus-visible")) dicaDia(b); });
    dias.addEventListener("focusout", () => $("#dica").classList.remove("on"));
    window.addEventListener("mouseup", () => { if (ancora) { const s = ordem(ancora, solta); ancora = null; alternar(s); } });
    dias.addEventListener("click", (e) => { // teclado (Enter ou espaço)
      const b = e.target.closest("[data-d]");
      if (!b || e.detail) return;
      const d = b.dataset.d;
      alternar(e.shiftKey && S.sel ? ordem(S.sel[0], d) : [d, d]);
      $(`#dias [data-d="${d}"]`)?.focus();
    });
  }

  /** Lista todos os vencidos sem baixa, de qualquer mês. */
  function verVencidos() {
    const v = base({ sit: "tudo" }).filter((l) => l.sit === "vencido");
    if (!v.length) return;
    S.sit = "apagar";
    S.periodo = v.reduce((m, l) => (l.mes < m ? l.mes : m), v[0].mes);
    S.sel = [`${S.periodo}-01`, maisDias(S.dados.hoje, -1)];
    tPag.limparFiltros();
    tPag.filtros.sit = { valores: new Set(["Vencido"]) };
    irPara("pagamentos");
  }

  function dicaDia(b) {
    const x = S.dias.get(b.dataset.d), el = $("#dica");
    if (!x) return;
    el.innerHTML = `<b>${fmtData(x.d)}, ${SEMANA[parseISO(x.d).getDay()]}</b>
      ${SERIES[S.cor].filter(([k]) => x.partes[k]).map(([k, n, c]) => `<div><i class="quad ${k === "provisao" ? "hachura" : ""}" style="--c:var(${c})"></i>${n}<span>${fmtMoeda(x.partes[k])}</span></div>`).join("")}
      <div class="total">${plural(x.n, "lançamento", "lançamentos")}<span>${fmtMoeda(x.total)}</span></div>
      ${S.sit === "apagar" && x.pago ? `<small>Já pago neste vencimento: ${fmtMoeda(x.pago)}</small>` : ""}`;
    const r = b.getBoundingClientRect(), w = el.offsetWidth, h = el.offsetHeight;
    el.style.left = `${Math.max(8, Math.min(r.left + r.width / 2 - w / 2, innerWidth - w - 8))}px`;
    el.style.top = `${r.top - h - 8 > 70 ? r.top - h - 8 : Math.min(r.bottom + 8, innerHeight - h - 8)}px`;
    el.classList.add("on");
  }

  // ---------------------------------------------------------------- carga
  async function carregar(atualizar = false, silencioso = false) {
    const pedido = ++S.pedido, bt = $("#btn-atualizar");
    bt.classList.add("girando");
    try {
      const d = await api(`/api/dados?unidade=${encodeURIComponent(S.unidade)}${atualizar ? "&atualizar=1" : ""}`);
      if (pedido !== S.pedido) return;
      const primeira = !S.dados;
      S.dados = d;
      S.unidade = d.unidade.id;
      preparar();
      $("#erro").hidden = true;
      $("#carregando").hidden = true;
      $("#conteudo").hidden = false;
      const varias = d.unidades.length > 1, sel = $("#unidade");
      sel.hidden = !varias;
      $("#unidade-nome").hidden = varias;
      $("#unidade-nome").textContent = d.unidade.nome;
      sel.innerHTML = d.unidades.map((u) => `<option value="${esc(u.id)}" ${u.id === d.unidade.id ? "selected" : ""}>${esc(u.nome)}</option>`).join("");
      $("#atualizado").textContent = `Atualizado às ${new Date(d.atualizadoEm).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`;
      document.title = `Supply Chain · ${d.unidade.nome}`;
      if (primeira) irPara(location.hash.slice(1)); else desenhar(true);
      if (atualizar && !silencioso) aviso("Dados atualizados.", "ok");
    } catch (e) {
      if (pedido !== S.pedido) return;
      $("#carregando").hidden = true;
      if (S.dados) $("#unidade").value = S.unidade = S.dados.unidade.id; // continua na unidade que está na tela
      $("#erro").textContent = `${e.message} ${S.dados ? "A tela mostra a última consulta." : "Tente atualizar em instantes."}`;
      $("#erro").hidden = false;
    } finally {
      if (pedido === S.pedido) bt.classList.remove("girando");
    }
  }

  criarTabelas();
  ligarEventos();
  carregar();
  setInterval(() => { if (!document.hidden && !document.querySelector("dialog[open]")) carregar(false, true); }, 5 * 60 * 1000);
})();
