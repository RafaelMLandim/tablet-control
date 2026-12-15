/* Controle de Aparelhos — interface */
import { api, exportarBackup, importarBackup, listarLixeira, restaurarDaLixeira, apagarDaLixeira,
  copiaDiaria, listarCopias, restaurarCopia, textoCopia } from './dados.js';
import { ABAS_FEFO, iniciarFefo, recarregarFefo } from './fefo.js';
const $ = (s, r = document) => r.querySelector(s);
const main = $('#conteudo');
const dlg = $('#dialogo');
const dlgForm = $('#dialogo-form');

let E = null;                       // estado (guardado no navegador)
const filtros = { busca: '', tipo: '', operacao: '', vinculo: '', situacao: '' };

/* ---------- utilidades ---------- */
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const inteiro = new Intl.NumberFormat('pt-BR');
const fmtData = d => (d ? d.split('-').reverse().join('/') : '—');
const utc = d => { const [a, m, dd] = d.split('-').map(Number); return Date.UTC(a, m - 1, dd); };
// null quando a data de entrada na TI não é conhecida (veio da planilha sem data)
const dias = (de, ate) => (de ? Math.max(0, Math.round((utc(ate || E.hoje) - utc(de)) / 864e5)) : null);
const porDias = (x, y) => (y.d ?? -1) - (x.d ?? -1);
const txtDias = n => (n == null ? 'sem data' : n === 0 ? 'hoje' : n === 1 ? '1 dia' : `${inteiro.format(n)} dias`);
const nz = n => (n ? `<span class="num">${inteiro.format(n)}</span>` : '<span class="zero">0</span>');
const plural = (n, um, varios) => `${inteiro.format(n)} ${n === 1 ? um : varios}`;
const soma = (lista, f) => lista.reduce((t, x) => t + (f(x) || 0), 0);

const opPorId = id => E.operacoes.find(o => o.id === id);
const nomeOp = id => (id == null ? 'Sem operação' : opPorId(id)?.nome ?? '—');
/** Manutenções marcadas nas tabelas para lançar o valor gasto de uma vez. */
const selOrc = new Set();
const btnOrcamento = () => {
  if (!E.manutencoes.some(m => !m.saida)) return '';
  const n = E.manutencoes.filter(m => selOrc.has(m.id) && !m.saida).length;
  return `<button class="btn pequeno${n ? ' primario' : ''}" data-acao="lancar-valor">Lançar valor${n ? ` (${n})` : ''}</button>`;
};
/** Caixa de seleção à esquerda do aparelho, para lançar o valor em vários de uma vez. */
const chkOrc = m =>
  `<input type="checkbox" class="sel-orc" data-sel-orc="${m.id}" title="Marcar para lançar o valor" ${selOrc.has(m.id) ? 'checked' : ''} aria-label="Marcar para lançar o valor">`;
// marcado/parcial é acertado em aplicarBuscaTI(), conforme as linhas visíveis
const chkOrcTodos = () =>
  '<input type="checkbox" class="sel-orc" data-sel-orc="todos" title="Marcar todos os aparelhos visíveis" aria-label="Marcar todos os aparelhos visíveis">';

/* ---------- pesquisa nas tabelas de aparelhos na TI ---------- */
let buscaTI = '';
/** Minúsculas e sem acento, para "tela" achar "Tela" e "operacao" achar "operação". */
const norm = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
/** Tudo o que pode ser pesquisado em uma linha de aparelho na TI. */
function textoBuscaTI(m, a, d) {
  return norm([
    a.identificacao, a.tipo, nomeOp(a.operacao_id), a.vinculo, a.responsavel, a.obs,
    m.defeito, m.defeito_obs, m.obs, m.entrada ? fmtData(m.entrada) : 'sem data', txtDias(d),
    m.valor != null ? `valor gasto ${brl.format(m.valor)}` : 'sem valor',
  ].join(' '));
}
const campoBuscaTI = () =>
  `<input type="search" class="busca-ti" data-busca-ti placeholder="Pesquisar número, defeito, operação…" value="${esc(buscaTI)}" aria-label="Pesquisar aparelhos na TI">`;
/** Esconde as linhas que não batem com a pesquisa (todas as palavras precisam aparecer). */
function aplicarBuscaTI() {
  const termos = norm(buscaTI).split(/\s+/).filter(Boolean);
  main.querySelectorAll('table:has(tr[data-busca])').forEach(tab => {
    let visiveis = 0;
    tab.querySelectorAll('tr[data-busca]').forEach(tr => {
      const ok = termos.every(t => tr.dataset.busca.includes(t));
      tr.hidden = !ok;
      if (ok) visiveis++;
    });
    const vazio = tab.closest('.cartao').querySelector('.busca-vazia');
    if (vazio) vazio.hidden = visiveis > 0;
    const todos = tab.querySelector('[data-sel-orc="todos"]');
    if (todos) {
      const caixas = [...tab.querySelectorAll('tr:not([hidden]) [data-sel-orc]:not([data-sel-orc="todos"]):not(:disabled)')];
      const n = caixas.filter(c => c.checked).length;
      todos.disabled = !caixas.length;
      todos.checked = caixas.length > 0 && n === caixas.length;
      todos.indeterminate = n > 0 && n < caixas.length;
    }
  });
}
const semResultado = '<p class="vazio busca-vazia" hidden>Nenhum aparelho encontrado para essa pesquisa.</p>';
const abertaDe = aparelhoId => E.manutencoes.find(m => m.aparelho_id === aparelhoId && !m.saida);

function tagTempo(n) {
  const cls = n == null ? '' : n >= 30 ? 'perigo' : n >= 15 ? 'alerta' : '';
  return `<span class="tag ${cls} num">${txtDias(n)}</span>`;
}
function tagSituacao(a) {
  if (a.situacao === 'Funcionando') return '<span class="tag ok">Funcionando</span>';
  const def = a.defeito ? `<div class="secundario" title="${esc(a.defeito_obs)}">${esc(a.defeito)}${a.defeito_obs ? ' · ' + esc(a.defeito_obs) : ''}</div>` : '';
  if (a.situacao === 'Na TI') {
    const m = abertaDe(a.id);
    return `<span class="tag alerta">Na TI${m ? ' · ' + txtDias(dias(m.entrada)) : ''}</span>${def}`;
  }
  return `<span class="tag perigo">Danificado</span>${def}`;
}
function tagSaldo(saldo, nec, disp) {
  if (!nec) return disp ? '<span class="tag alerta">Informe a necessidade</span>' : '<span class="zero">—</span>';
  if (saldo < 0) return `<span class="tag perigo num">Faltam ${inteiro.format(-saldo)}</span>`;
  if (saldo > 0) return `<span class="tag ok num">Sobram ${inteiro.format(saldo)}</span>`;
  return '<span class="tag">Em dia</span>';
}
const kpi = (rotulo, valor, sub, cor = '') => `
  <div class="cartao kpi">
    <div class="kpi-rotulo"><span class="ponto ${cor}"></span>${rotulo}</div>
    <div class="kpi-valor">${valor}</div>
    <div class="kpi-sub">${sub}</div>
  </div>`;
const cartao = (titulo, conteudo, dica = '', acao = '') => `
  <section class="cartao">
    <div class="cartao-cab"><h2>${titulo}</h2>${dica || acao ? `<div class="cab-dir">${dica ? `<span class="dica">${dica}</span>` : ''}${acao}</div>` : ''}</div>
    ${conteudo}
  </section>`;

function aviso(msg, erro = false) {
  const el = document.createElement('div');
  el.className = 'aviso' + (erro ? ' erro' : '');
  el.textContent = msg;
  $('#avisos').append(el);
  setTimeout(() => el.remove(), erro ? 5000 : 2600);
}

async function carregar() {
  try { E = await api('GET', '/api/estado'); render(); }
  catch (e) { main.innerHTML = `<p class="vazio">Não foi possível carregar os dados.<br>${esc(e.message)}</p>`; }
}

/* ---------- navegação ---------- */
const ABAS = { painel: renderPainel, aparelhos: renderAparelhos, manutencao: renderManutencao, disponibilidade: renderDisponibilidade, relatorio: renderRelatorio, lixeira: renderLixeira, ...ABAS_FEFO };
const MODULOS = { equipamentos: 'Controle de Equipamentos', fefo: 'Quebra de FEFO' };
function render() {
  if (!E) return;
  const aba = ABAS[location.hash.slice(1)] ? location.hash.slice(1) : 'painel';
  const modulo = aba in ABAS_FEFO ? 'fefo' : 'equipamentos';
  document.querySelectorAll('.menu nav').forEach(n => { n.hidden = n.dataset.nav !== modulo; });
  document.querySelectorAll('.modulos a').forEach(a => a.classList.toggle('ativa', a.dataset.modulo === modulo));
  document.querySelectorAll('.menu nav a').forEach(a => a.classList.toggle('ativa', a.dataset.aba === aba));
  $('#marca-nome').textContent = MODULOS[modulo];
  document.title = MODULOS[modulo];
  const foco = document.activeElement?.dataset?.foco;           // mantém o foco ao redesenhar
  ABAS[aba]();
  aplicarBuscaTI();
  if (foco) main.querySelector(`[data-foco="${foco}"]`)?.focus();
}
window.addEventListener('hashchange', () => { render(); window.scrollTo(0, 0); });

/* ---------- 1. Painel ---------- */
function renderPainel() {
  const tablets = E.aparelhos.filter(a => a.tipo === 'Tablet');
  const celulares = E.aparelhos.filter(a => a.tipo === 'Celular');
  const conta = (lista, sit) => lista.filter(a => a.situacao === sit).length;
  const encerradas = E.manutencoes.filter(m => m.saida);
  const abertas = E.manutencoes.filter(m => !m.saida)
    .map(m => ({ m, a: E.aparelhos.find(a => a.id === m.aparelho_id), d: dias(m.entrada) }))
    .filter(x => x.a)
    .sort(porDias);
  const tabletsTI = abertas.filter(x => x.a.tipo === 'Tablet');

  // operações + "Sem operação" quando houver aparelho sem operação
  const ops = [...E.operacoes];
  if (E.aparelhos.some(a => a.operacao_id == null)) ops.push({ id: null, nome: 'Sem operação', aceita_celular: 1 });

  const linhasTab = ops.map(o => {
    const t = tablets.filter(a => a.operacao_id === o.id);
    const corp = t.filter(a => a.vinculo === 'Corporativo').length;
    return { nome: o.nome, corp, pess: t.length - corp, total: t.length };
  }).filter(l => l.total || l.nome !== 'Sem operação');
  const opsCel = ops.filter(o => o.aceita_celular);
  const linhasCel = opsCel.map(o => {
    const c = celulares.filter(a => a.operacao_id === o.id);
    return { nome: o.nome, func: conta(c, 'Funcionando'), total: c.length };
  }).filter(l => l.total || l.nome !== 'Sem operação');

  const tabDanificados = tablets.filter(a => a.situacao !== 'Funcionando');
  const maxDef = Math.max(1, ...E.defeitos.map(d => tabDanificados.filter(a => a.defeito === d).length));

  main.innerHTML = `
    <div class="topo">
      <div><h1>Painel</h1><p>Situação em ${fmtData(E.hoje)}</p></div>
    </div>

    <div class="grade grade-kpi cinco">
      ${kpi('Total de aparelhos', inteiro.format(E.aparelhos.length), `${plural(tablets.length, 'tablet', 'tablets')} · ${plural(celulares.length, 'celular', 'celulares')}`, 'primaria')}
      ${kpi('Tablets funcionando', inteiro.format(conta(tablets, 'Funcionando')), `de ${inteiro.format(tablets.length)} tablets`, 'ok')}
      ${kpi('Tablets parados na TI', inteiro.format(tabletsTI.length), tabletsTI.length ? `o mais antigo há ${txtDias(tabletsTI[0].d)}` : 'nenhum no momento', 'alerta')}
      ${kpi('Tablets danificados', inteiro.format(conta(tablets, 'Danificado')), 'fora da TI, aguardando envio', 'perigo')}
      ${kpi('Custo de manutenções', brl.format(soma(encerradas, m => m.custo)), orcadoAberto() ? `+ ${brl.format(orcadoAberto())} gasto em aparelhos ainda na TI` : plural(encerradas.length, 'manutenção encerrada', 'manutenções encerradas'))}
    </div>

    <div class="grade grade-2">
      ${cartao('Tablets por operação', `
        <div class="tabela-rolagem"><table>
          <thead><tr><th>Operação</th><th class="n">Corporativo</th><th class="n">Pessoal</th><th class="n">Total</th></tr></thead>
          <tbody>${linhasTab.map(l => `<tr><td>${esc(l.nome)}</td><td class="n">${nz(l.corp)}</td><td class="n">${nz(l.pess)}</td><td class="n"><b>${nz(l.total)}</b></td></tr>`).join('')}</tbody>
          <tfoot><tr><td>Total</td><td class="n">${inteiro.format(soma(linhasTab, l => l.corp))}</td><td class="n">${inteiro.format(soma(linhasTab, l => l.pess))}</td><td class="n">${inteiro.format(tablets.length)}</td></tr></tfoot>
        </table></div>`)}

      ${cartao('Celulares por operação', `
        <div class="tabela-rolagem"><table>
          <thead><tr><th>Operação</th><th class="n">Funcionando</th><th class="n">Total</th></tr></thead>
          <tbody>${linhasCel.map(l => `<tr><td>${esc(l.nome)}</td><td class="n">${nz(l.func)}</td><td class="n"><b>${nz(l.total)}</b></td></tr>`).join('')}</tbody>
          <tfoot><tr><td>Total</td><td class="n">${inteiro.format(conta(celulares, 'Funcionando'))}</td><td class="n">${inteiro.format(celulares.length)}</td></tr></tfoot>
        </table></div>`)}
    </div>

    <div class="grade grade-2">
      ${cartao('Situação dos aparelhos', `
        <div class="tabela-rolagem"><table>
          <thead><tr><th></th><th class="n">Funcionando</th><th class="n">Danificado</th><th class="n">Na TI</th><th class="n">Total</th></tr></thead>
          <tbody>
            ${[['Tablets', tablets], ['Celulares', celulares]].map(([n, l]) => `
              <tr><td>${n}</td><td class="n">${nz(conta(l, 'Funcionando'))}</td><td class="n">${nz(conta(l, 'Danificado'))}</td><td class="n">${nz(conta(l, 'Na TI'))}</td><td class="n"><b>${nz(l.length)}</b></td></tr>`).join('')}
          </tbody>
          <tfoot><tr><td>Total</td><td class="n">${inteiro.format(conta(E.aparelhos, 'Funcionando'))}</td><td class="n">${inteiro.format(conta(E.aparelhos, 'Danificado'))}</td><td class="n">${inteiro.format(conta(E.aparelhos, 'Na TI'))}</td><td class="n">${inteiro.format(E.aparelhos.length)}</td></tr></tfoot>
        </table></div>`)}

      ${cartao('Tablets danificados por tipo de dano', `
        <div class="cartao-corpo">
          ${tabDanificados.length ? `<div class="barras">${E.defeitos.map(d => {
            const n = tabDanificados.filter(a => a.defeito === d).length;
            return `<div class="barra-linha"><span>${esc(d)}</span><div class="barra-trilho"><div class="barra-preench" style="width:${(n / maxDef) * 100}%"></div></div><span class="n">${n}</span></div>`;
          }).join('')}</div>` : '<p class="vazio">Nenhum tablet danificado.</p>'}
        </div>`, `${inteiro.format(tabDanificados.length)} no total, incluindo os que estão na TI`)}
    </div>

    ${cartao('Parados na TI agora', abertas.length ? `
      <div class="tabela-rolagem"><table>
        <thead><tr><th class="col-sel">${chkOrcTodos(abertas)}</th><th>Aparelho</th><th>Operação</th><th>Defeito</th><th>Entrada na TI</th><th class="n">Tempo parado</th><th class="n">Valor gasto</th></tr></thead>
        <tbody>${abertas.map(({ m, a, d }) => `
          <tr data-busca="${esc(textoBuscaTI(m, a, d))}"><td class="col-sel">${chkOrc(m)}</td><td><span class="ident">${esc(a.identificacao)}</span> <span class="secundario">${a.tipo}</span></td>
          <td>${esc(nomeOp(a.operacao_id))}</td><td>${esc(m.defeito)}${m.defeito_obs ? `<div class="secundario" title="${esc(m.defeito_obs)}">${esc(m.defeito_obs)}</div>` : ''}</td>
          <td class="num">${m.entrada ? fmtData(m.entrada) : '<span class="zero">sem data</span>'}</td><td class="n">${tagTempo(d)}</td><td class="n">${celValor(m)}</td></tr>`).join('')}</tbody>
      </table></div>${semResultado}` : '<p class="vazio">Nenhum aparelho na TI agora.</p>', '', abertas.length ? campoBuscaTI() + btnOrcamento() : '')}
  `;
}

/* ---------- 2. Aparelhos ---------- */
function totaisAparelhos() {
  const t = E.aparelhos.filter(a => a.tipo === 'Tablet'), c = E.aparelhos.filter(a => a.tipo === 'Celular');
  const sit = (l, s) => l.filter(a => a.situacao === s).length;
  const naTI = sit(E.aparelhos, 'Na TI');
  return `<div class="grade grade-kpi">
    ${kpi('Total de aparelhos', inteiro.format(E.aparelhos.length), `${plural(t.length, 'tablet', 'tablets')} · ${plural(c.length, 'celular', 'celulares')}`, 'primaria')}
    ${kpi('Parados na TI', inteiro.format(naTI), `${plural(sit(t, 'Na TI'), 'tablet', 'tablets')} · ${plural(sit(c, 'Na TI'), 'celular', 'celulares')}`, 'alerta')}
    ${kpi('Funcionando', inteiro.format(sit(E.aparelhos, 'Funcionando')), `${plural(sit(t, 'Funcionando'), 'tablet', 'tablets')} · ${plural(sit(c, 'Funcionando'), 'celular', 'celulares')}`, 'ok')}
    ${kpi('Danificados', inteiro.format(sit(E.aparelhos, 'Danificado')), 'fora da TI, aguardando envio', 'perigo')}
  </div>`;
}

function renderAparelhos() {
  const opt = (v, rot, atual) => `<option value="${esc(v)}" ${String(atual) === String(v) ? 'selected' : ''}>${esc(rot)}</option>`;
  main.innerHTML = `
    <div class="topo">
      <div><h1>Aparelhos</h1><p id="contagem"></p></div>
      <button class="btn primario" data-acao="novo">+ Novo aparelho</button>
    </div>
    ${totaisAparelhos()}
    <section class="cartao">
      <div class="filtros">
        <input type="search" placeholder="Buscar por patrimônio, pessoa ou observação" value="${esc(filtros.busca)}" data-filtro="busca" data-foco="busca" aria-label="Buscar">
        <select data-filtro="tipo" aria-label="Tipo">${opt('', 'Todos os tipos', filtros.tipo)}${opt('Tablet', 'Tablets', filtros.tipo)}${opt('Celular', 'Celulares', filtros.tipo)}</select>
        <select data-filtro="operacao" aria-label="Operação">${opt('', 'Todas as operações', filtros.operacao)}${E.operacoes.map(o => opt(o.id, o.nome, filtros.operacao)).join('')}${opt('sem', 'Sem operação', filtros.operacao)}</select>
        <select data-filtro="vinculo" aria-label="Vínculo">${opt('', 'Todos os vínculos', filtros.vinculo)}${opt('Corporativo', 'Corporativo', filtros.vinculo)}${opt('Pessoal', 'Pessoal', filtros.vinculo)}</select>
        <select data-filtro="situacao" aria-label="Situação">${opt('', 'Todas as situações', filtros.situacao)}${['Funcionando', 'Danificado', 'Na TI'].map(s => opt(s, s, filtros.situacao)).join('')}</select>
      </div>
      <div class="tabela-rolagem"><table>
        <thead><tr><th>Identificação</th><th>Com quem está</th><th>Operação</th><th>Vínculo</th><th>Situação</th><th></th></tr></thead>
        <tbody id="lista-aparelhos"></tbody>
      </table></div>
    </section>`;
  atualizarListaAparelhos();
}

function atualizarListaAparelhos() {
  const busca = filtros.busca.trim().toLowerCase();
  const lista = E.aparelhos.filter(a =>
    (!filtros.tipo || a.tipo === filtros.tipo) &&
    (!filtros.operacao || (filtros.operacao === 'sem' ? a.operacao_id == null : String(a.operacao_id) === filtros.operacao)) &&
    (!filtros.vinculo || a.vinculo === filtros.vinculo) &&
    (!filtros.situacao || a.situacao === filtros.situacao) &&
    (!busca || `${a.identificacao} ${a.responsavel} ${a.obs} ${a.defeito_obs}`.toLowerCase().includes(busca)));

  lista.sort((x, y) => y.tipo.localeCompare(x.tipo) || x.identificacao.localeCompare(y.identificacao, 'pt-BR', { numeric: true, sensitivity: 'base' }));
  const total = E.aparelhos.length;
  $('#contagem').textContent = lista.length === total
    ? `${inteiro.format(total)} cadastrados`
    : `${inteiro.format(lista.length)} de ${inteiro.format(total)} cadastrados`;

  $('#lista-aparelhos').innerHTML = lista.length ? lista.map(a => `
    <tr>
      <td><span class="ident">${esc(a.identificacao)}</span><div class="secundario" title="${esc(a.obs)}">${a.tipo}${a.obs ? ' · ' + esc(a.obs) : ''}</div></td>
      <td>${a.responsavel ? esc(a.responsavel) : '<span class="zero">—</span>'}</td>
      <td>${esc(nomeOp(a.operacao_id))}</td>
      <td>${a.vinculo ? `<span class="tag ${a.vinculo === 'Corporativo' ? 'primaria' : ''}">${a.vinculo}</span>` : '<span class="zero">—</span>'}</td>
      <td>${tagSituacao(a)}</td>
      <td><div class="acoes acoes-3">
        <button class="btn pequeno fantasma" data-acao="editar" data-id="${a.id}">Editar</button>
        ${a.situacao === 'Na TI'
          ? `<button class="btn pequeno fantasma" data-acao="retorno" data-id="${abertaDe(a.id)?.id}">Registrar retorno</button>`
          : `<button class="btn pequeno fantasma" data-acao="enviar-ti" data-id="${a.id}">Enviar para TI</button>`}
        <button class="btn pequeno fantasma perigo" data-acao="excluir" data-id="${a.id}" aria-label="Excluir ${esc(a.identificacao)}">Excluir</button>
      </div></td>
    </tr>`).join('')
    : `<tr><td colspan="6" class="vazio">${total ? 'Nenhum aparelho com esses filtros.' : 'Nenhum aparelho cadastrado ainda. Clique em "+ Novo aparelho".'}</td></tr>`;
}

main.addEventListener('input', e => {
  const f = e.target.dataset.filtro;
  if (f) { filtros[f] = e.target.value; atualizarListaAparelhos(); }
});

/* ---------- 3. Manutenção TI ---------- */
function renderManutencao() {
  const ap = id => E.aparelhos.find(a => a.id === id);
  const abertas = E.manutencoes.filter(m => !m.saida && ap(m.aparelho_id))
    .map(m => ({ m, a: ap(m.aparelho_id), d: dias(m.entrada) })).sort(porDias);
  const encerradas = E.manutencoes.filter(m => m.saida && ap(m.aparelho_id))
    .map(m => ({ m, a: ap(m.aparelho_id), d: dias(m.entrada, m.saida) }))
    .sort((x, y) => y.m.saida.localeCompare(x.m.saida));
  const custoTotal = soma(encerradas, x => x.m.custo);
  const mes = E.hoje.slice(0, 7);
  const custoMes = soma(encerradas.filter(x => x.m.saida.startsWith(mes)), x => x.m.custo);
  const comData = encerradas.filter(x => x.d != null);
  const media = comData.length ? Math.round(soma(comData, x => x.d) / comData.length) : null;

  main.innerHTML = `
    <div class="topo"><div><h1>Manutenção TI</h1><p>O que está parado na TI, há quanto tempo e quanto custou</p></div></div>

    <div class="grade grade-kpi">
      ${kpi('Parados na TI agora', inteiro.format(abertas.length), `${inteiro.format(abertas.filter(x => x.a.tipo === 'Tablet').length)} tablets · ${inteiro.format(abertas.filter(x => x.a.tipo === 'Celular').length)} celulares`, 'alerta')}
      ${kpi('Mais tempo parado', abertas.length ? txtDias(abertas[0].d) : '—', abertas.length ? esc(abertas[0].a.identificacao) : 'nenhum na TI', abertas[0]?.d >= 30 ? 'perigo' : 'alerta')}
      ${kpi('Tempo médio de conserto', media == null ? '—' : txtDias(media).replace('hoje', '0 dias'), 'das manutenções encerradas')}
      ${kpi('Custo total', brl.format(custoTotal), `${brl.format(custoMes)} neste mês`)}
    </div>

    <div class="grade" style="margin-bottom:16px">
    ${cartao('Na TI agora', abertas.length ? `
      <div class="tabela-rolagem"><table>
        <thead><tr><th class="col-sel">${chkOrcTodos(abertas)}</th><th>Aparelho</th><th>Operação</th><th>Defeito</th><th>Entrada</th><th class="n">Tempo parado</th><th class="n">Valor gasto</th><th></th></tr></thead>
        <tbody>${abertas.map(({ m, a, d }) => `
          <tr data-busca="${esc(textoBuscaTI(m, a, d))}"><td class="col-sel">${chkOrc(m)}</td><td><span class="ident">${esc(a.identificacao)}</span> <span class="secundario">${a.tipo}</span></td>
          <td>${esc(nomeOp(a.operacao_id))}</td>
          <td>${esc(m.defeito)}${m.defeito_obs ? `<div class="secundario" title="${esc(m.defeito_obs)}">${esc(m.defeito_obs)}</div>` : ''}</td>
          <td class="num">${m.entrada ? fmtData(m.entrada) : '<span class="zero">sem data</span>'}</td><td class="n">${tagTempo(d)}</td>
          <td class="n">${celValor(m)}</td>
          <td><div class="acoes acoes-2">
            <button class="btn pequeno fantasma" data-acao="editar-manut" data-id="${m.id}">Editar</button>
            <button class="btn pequeno" data-acao="retorno" data-id="${m.id}">Registrar retorno</button>
          </div></td></tr>`).join('')}</tbody>
      </table></div>${semResultado}` : '<p class="vazio">Nenhum aparelho na TI agora. Para enviar, vá em Aparelhos e use "Enviar para TI".</p>', '', abertas.length ? campoBuscaTI() + btnOrcamento() : '')}
    </div>

    ${cartao('Histórico de manutenções', encerradas.length ? `
      <div class="tabela-rolagem"><table>
        <thead><tr><th>Aparelho</th><th>Defeito</th><th>Entrada</th><th>Saída</th><th class="n">Dias na TI</th><th>Resultado</th><th class="n">Custo</th><th></th></tr></thead>
        <tbody>${encerradas.map(({ m, a, d }) => `
          <tr><td><span class="ident">${esc(a.identificacao)}</span> <span class="secundario">${a.tipo}</span>${m.obs ? `<div class="secundario" title="${esc(m.obs)}">${esc(m.obs)}</div>` : ''}</td>
          <td>${esc(m.defeito)}</td>
          <td class="num">${fmtData(m.entrada)}</td><td class="num">${fmtData(m.saida)}</td>
          <td class="n">${d == null ? '<span class="zero">—</span>' : inteiro.format(d)}</td>
          <td><span class="tag ${m.resultado === 'Consertado' ? 'ok' : 'perigo'}">${esc(m.resultado || '—')}</span></td>
          <td class="n">${m.custo == null ? '<span class="zero">—</span>' : brl.format(m.custo)}</td>
          <td><div class="acoes acoes-1"><button class="btn pequeno fantasma" data-acao="editar-manut" data-id="${m.id}">Editar</button></div></td></tr>`).join('')}</tbody>
        <tfoot><tr><td colspan="6">Total</td><td class="n">${brl.format(custoTotal)}</td><td></td></tr></tfoot>
      </table></div>` : '<p class="vazio">Nenhuma manutenção encerrada ainda.</p>')}
  `;
}

/* ---------- 4. Disponibilidade x Necessidade ---------- */
function renderDisponibilidade() {
  const funcionando = (tipo, opId) => E.aparelhos.filter(a => a.tipo === tipo && a.operacao_id === opId && a.situacao === 'Funcionando').length;
  const totalOp = (tipo, opId) => E.aparelhos.filter(a => a.tipo === tipo && a.operacao_id === opId).length;
  const contaSit = (tipo, opId, sit) => E.aparelhos.filter(a => a.tipo === tipo && a.operacao_id === opId && a.situacao === sit).length;
  const linhas = E.operacoes.map(o => {
    const dt = funcionando('Tablet', o.id), dc = o.aceita_celular ? funcionando('Celular', o.id) : 0;
    const fora = tipo => ({ ti: contaSit(tipo, o.id, 'Na TI'), dan: contaSit(tipo, o.id, 'Danificado') });
    return { o, dt, tt: totalOp('Tablet', o.id), ft: fora('Tablet'), st: dt - o.nec_tablet, dc, tc: totalOp('Celular', o.id), fc: fora('Celular'), sc: dc - o.nec_celular };
  });
  const T = {
    nt: soma(linhas, l => l.o.nec_tablet), dt: soma(linhas, l => l.dt),
    nc: soma(linhas, l => l.o.nec_celular), dc: soma(linhas, l => l.dc),
  };
  const faltaT = soma(linhas, l => Math.max(0, -l.st)), faltaC = soma(linhas, l => Math.max(0, -l.sc));
  // no total, falta em uma operação não é compensada por sobra em outra
  const kpiDisp = (rot, d, nec, falta) => kpi(`${rot} funcionando`, nec ? `${inteiro.format(d)} <span class="kpi-sub">de ${inteiro.format(nec)} necessários</span>` : inteiro.format(d),
    nec ? (falta ? `faltam ${inteiro.format(falta)} nas operações` : 'todas as operações atendidas') : 'necessidade ainda não informada', 'primaria');
  const kpiFalta = (rot, falta, opsFalta, opsSemNec) => {
    const aviso = opsSemNec ? ` · ${plural(opsSemNec, 'operação', 'operações')} sem necessidade` : '';
    if (falta) return kpi(`${rot} faltando`, inteiro.format(falta), `em ${plural(opsFalta, 'operação', 'operações')}${aviso}`, 'perigo');
    if (opsSemNec) return kpi(`${rot} faltando`, '—', `informe a necessidade de ${plural(opsSemNec, 'operação', 'operações')}`, 'alerta');
    return kpi(`${rot} faltando`, '0', 'todas as operações atendidas', 'ok');
  };
  const saldoTotal = (falta, liquido, nec, disp) => (falta ? `<span class="tag perigo num">Faltam ${inteiro.format(falta)}</span>` : tagSaldo(liquido, nec, disp));
  const campo = (o, c) => `<input type="number" min="0" step="1" inputmode="numeric" class="campo-num${semNec(o[c], c === 'nec_tablet' ? totalOp('Tablet', o.id) : totalOp('Celular', o.id))}" value="${o[c]}"
    data-op="${o.id}" data-campo="${c}" data-foco="${c}-${o.id}" aria-label="Necessidade de ${c === 'nec_tablet' ? 'tablets' : 'celulares'} em ${esc(o.nome)}">`;
  const disp = (d, total, f) => {
    if (!total) return '<span class="zero">nenhum</span>';
    const detalhe = [`de ${inteiro.format(total)} na operação`, f.ti && `${inteiro.format(f.ti)} na TI`, f.dan && plural(f.dan, 'danificado', 'danificados')].filter(Boolean).join(' · ');
    return `<b class="num">${inteiro.format(d)}</b> funcionando<div class="secundario" title="${detalhe}">${detalhe}</div>`;
  };
  const semNec = (nec, total) => (!nec && total ? ' sem-nec' : '');

  main.innerHTML = `
    <div class="topo"><div><h1>Disponibilidade x Necessidade</h1>
      <p><b>Disponíveis</b> são os aparelhos da operação que estão funcionando (danificados e na TI não contam). <b>Saldo</b> = disponíveis − necessidade.<br>Digite na coluna <b>Necessidade</b> quantos aparelhos cada operação precisa para trabalhar.</p></div></div>

    <div class="grade grade-kpi">
      ${kpiDisp('Tablets', T.dt, T.nt, faltaT)}
      ${kpiFalta('Tablets', faltaT, linhas.filter(l => l.st < 0).length, linhas.filter(l => !l.o.nec_tablet && l.tt).length)}
      ${kpiDisp('Celulares', T.dc, T.nc, faltaC)}
      ${kpiFalta('Celulares', faltaC, linhas.filter(l => l.sc < 0).length, linhas.filter(l => l.o.aceita_celular && !l.o.nec_celular && l.tc).length)}
    </div>

    ${cartao('Por operação', `
      <div class="tabela-rolagem"><table class="tabela-disp">
        <thead>
          <tr><th rowspan="2">Operação</th><th colspan="3" class="c">Tablets</th><th colspan="3" class="c">Celulares</th></tr>
          <tr><th class="n">Necessidade</th><th class="n">Disponíveis</th><th class="n">Saldo</th><th class="n">Necessidade</th><th class="n">Disponíveis</th><th class="n">Saldo</th></tr>
        </thead>
        <tbody>${linhas.map(l => `
          <tr><td>${esc(l.o.nome)}</td>
            <td class="n">${campo(l.o, 'nec_tablet')}</td><td class="n">${disp(l.dt, l.tt, l.ft)}</td><td class="n">${tagSaldo(l.st, l.o.nec_tablet, l.dt)}</td>
            ${l.o.aceita_celular
              ? `<td class="n">${campo(l.o, 'nec_celular')}</td><td class="n">${disp(l.dc, l.tc, l.fc)}</td><td class="n">${tagSaldo(l.sc, l.o.nec_celular, l.dc)}</td>`
              : '<td class="n zero" colspan="3" style="text-align:center">não usa celular</td>'}
          </tr>`).join('')}</tbody>
        <tfoot><tr><td>Total</td>
          <td class="n">${inteiro.format(T.nt)}</td><td class="n">${inteiro.format(T.dt)}</td><td class="n">${saldoTotal(faltaT, T.dt - T.nt, T.nt, T.dt)}</td>
          <td class="n">${inteiro.format(T.nc)}</td><td class="n">${inteiro.format(T.dc)}</td><td class="n">${saldoTotal(faltaC, T.dc - T.nc, T.nc, T.dc)}</td></tr></tfoot>
      </table></div>`, 'edite a necessidade direto na tabela')}
  `;
}

main.addEventListener('change', async e => {
  const el = e.target;
  if (!el.dataset.op) return;
  const v = el.value.trim() === '' ? 0 : Number(el.value);
  try {
    await api('PUT', `/api/operacoes/${el.dataset.op}`, { [el.dataset.campo]: v });
    const op = opPorId(Number(el.dataset.op));
    op[el.dataset.campo] = v;
    render();
    aviso('Necessidade salva');
  } catch (err) { aviso(err.message, true); render(); }
});

/* ---------- diálogos ---------- */
function abrirDialogo({ titulo, sub = '', corpo, botao = 'Salvar', perigo = false, aoAbrir, aoEnviar }) {
  dlgForm.innerHTML = `
    <div class="dlg-cab"><h2>${titulo}</h2>${sub ? `<p>${sub}</p>` : ''}</div>
    <div class="dlg-corpo">${corpo}<div class="erro-form" role="alert"></div></div>
    <div class="dlg-rodape">
      <button type="button" class="btn" data-fechar>Cancelar</button>
      <button type="submit" class="btn ${perigo ? 'perigo-cheio' : 'primario'}">${botao}</button>
    </div>`;
  dlgForm.onsubmit = async ev => {
    ev.preventDefault();
    const enviar = dlgForm.querySelector('[type=submit]');
    enviar.disabled = true;
    try {
      const msg = await aoEnviar(Object.fromEntries(new FormData(dlgForm)));
      dlg.close();
      aviso(msg);
      await carregar();
    } catch (err) {
      dlgForm.querySelector('.erro-form').textContent = err.message;
    } finally { enviar.disabled = false; }
  };
  $('[data-fechar]', dlgForm).onclick = () => dlg.close();
  dlg.showModal();
  aoAbrir?.();
  dlgForm.querySelector('input:not([type=radio]):not([disabled]), select, textarea')?.focus();
}

const segmentos = (nome, opcoes, atual, desab = false) => `<div class="segmentos" role="radiogroup">${opcoes.map(o =>
  `<label><input type="radio" name="${nome}" value="${esc(o)}" ${o === atual ? 'checked' : ''} ${desab ? 'disabled' : ''}><span>${esc(o)}</span></label>`).join('')}</div>`;
const selDefeito = atual => `<select name="defeito">${atual ? '' : '<option value="">Escolha…</option>'}${E.defeitos.map(d =>
  `<option ${d === atual ? 'selected' : ''}>${esc(d)}</option>`).join('')}</select>`;

function dialogoAparelho(a) {
  const naTI = a?.situacao === 'Na TI';
  const m = naTI ? abertaDe(a.id) : null;
  const tipo0 = a?.tipo || 'Tablet';
  abrirDialogo({
    titulo: a ? 'Editar aparelho' : 'Novo aparelho',
    botao: a ? 'Salvar' : 'Cadastrar',
    corpo: `
      <label class="campo"><span>Identificação (patrimônio)</span>
        <input type="text" name="identificacao" value="${esc(a?.identificacao)}" placeholder="Número do patrimônio" required maxlength="80"></label>
      <div class="campo"><span>Tipo</span>${segmentos('tipo', ['Tablet', 'Celular'], tipo0)}</div>
      <label class="campo"><span>Operação</span><select name="operacao_id" id="f-op"></select></label>
      <div class="campo" id="f-vinculo"><span>Vínculo</span>${segmentos('vinculo', ['Corporativo', 'Pessoal'], a?.vinculo || 'Corporativo')}</div>
      <div class="campo"><span>Situação</span>
        ${naTI ? `<div class="nota">Na TI ${m?.entrada ? 'desde ' + fmtData(m.entrada) : '(sem data de envio)'}. A situação muda quando você registrar o retorno.</div>`
               : segmentos('situacao', ['Funcionando', 'Danificado'], a?.situacao || 'Funcionando')}</div>
      <div class="campo-duplo" id="f-dano">
        <label class="campo"><span>Tipo de dano</span>${selDefeito(a?.defeito)}</label>
        <label class="campo"><span>Descrição <small id="f-desc-req"></small></span><input type="text" name="defeito_obs" value="${esc(a?.defeito_obs)}" maxlength="200"></label>
      </div>
      <label class="campo"><span>Com quem está</span><input type="text" name="responsavel" value="${esc(a?.responsavel)}" placeholder="Nome do colaborador (deixe vazio se ninguém)" maxlength="120"></label>
      <label class="campo"><span>Observações</span><textarea name="obs" maxlength="500">${esc(a?.obs)}</textarea></label>`,
    aoAbrir() {
      const atualizar = () => {
        const tipo = dlgForm.tipo.value;
        const sel = $('#f-op', dlgForm);
        const atual = sel.options.length ? sel.value : (a ? (a.operacao_id ?? '') : null);
        const ops = E.operacoes.filter(o => tipo === 'Tablet' || o.aceita_celular);
        sel.innerHTML = ops.map(o => `<option value="${o.id}" ${String(o.id) === String(atual) ? 'selected' : ''}>${esc(o.nome)}</option>`).join('') +
          `<option value="" ${atual === '' ? 'selected' : ''}>Sem operação (reserva)</option>`;
        $('#f-vinculo', dlgForm).hidden = tipo !== 'Tablet';
        $('#f-dano', dlgForm).hidden = naTI || dlgForm.situacao?.value !== 'Danificado';
        $('#f-desc-req', dlgForm).textContent = dlgForm.defeito.value === 'Outros' ? '(obrigatória)' : '(opcional)';
      };
      dlgForm.oninput = atualizar;
      atualizar();
    },
    async aoEnviar(d) {
      if (a) { await api('PUT', `/api/aparelhos/${a.id}`, d); return 'Aparelho atualizado'; }
      await api('POST', '/api/aparelhos', d); return 'Aparelho cadastrado';
    },
  });
}

function dialogoEnviarTI(a) {
  abrirDialogo({
    titulo: 'Enviar para TI',
    sub: `${esc(a.tipo)} <b>${esc(a.identificacao)}</b> · ${esc(nomeOp(a.operacao_id))}`,
    botao: 'Enviar para TI',
    corpo: `
      <label class="campo"><span>Data de entrada na TI</span><input type="date" name="entrada" value="${E.hoje}" max="${E.hoje}" required></label>
      <div class="campo-duplo">
        <label class="campo"><span>Tipo de dano</span>${selDefeito(a.defeito)}</label>
        <label class="campo"><span>Descrição</span><input type="text" name="defeito_obs" value="${esc(a.defeito_obs)}" maxlength="200" placeholder="Obrigatória em Outros"></label>
      </div>
      <label class="campo"><span>Observações</span><textarea name="obs" maxlength="500"></textarea></label>`,
    async aoEnviar(d) { await api('POST', `/api/aparelhos/${a.id}/enviar-ti`, d); return 'Enviado para a TI'; },
  });
}

function dialogoRetorno(m) {
  const a = E.aparelhos.find(x => x.id === m.aparelho_id);
  abrirDialogo({
    titulo: 'Registrar retorno da TI',
    sub: `<b>${esc(a?.identificacao)}</b> · ${esc(m.defeito)} · ${m.entrada ? `na TI desde ${fmtData(m.entrada)} (${txtDias(dias(m.entrada))})` : 'na TI, sem data de envio'}`,
    botao: 'Registrar retorno',
    corpo: `
      <div class="campo-duplo">
        <label class="campo"><span>Data de saída</span><input type="date" name="saida" value="${E.hoje}" ${m.entrada ? `min="${m.entrada}"` : ''} max="${E.hoje}" required></label>
        <label class="campo"><span>Custo (R$)</span><input type="text" name="custo" inputmode="decimal" placeholder="0,00" value="${fmtValor(m.valor)}" required></label>
      </div>
      ${m.valor != null ? `<div class="nota">Custo preenchido com o valor gasto lançado na manutenção (${brl.format(m.valor)}). Pode alterar se o valor final for outro.</div>` : ''}
      <div class="campo"><span>Como voltou</span>${segmentos('resultado', ['Consertado', 'Sem conserto'], 'Consertado')}</div>
      <label class="campo"><span>Observações</span><textarea name="obs" maxlength="500">${esc(m.obs)}</textarea></label>`,
    async aoEnviar(d) { await api('POST', `/api/manutencoes/${m.id}/retorno`, d); return 'Retorno registrado'; },
  });
}

function dialogoEditarManut(m) {
  const a = E.aparelhos.find(x => x.id === m.aparelho_id);
  const custo = m.custo == null ? '' : String(m.custo.toFixed(2)).replace('.', ',');
  abrirDialogo({
    titulo: 'Editar manutenção',
    sub: `<b>${esc(a?.identificacao)}</b> · ${esc(m.defeito)}`,
    corpo: `
      <div class="campo-duplo">
        <label class="campo"><span>Entrada na TI</span><input type="date" name="entrada" value="${m.entrada || ''}" max="${E.hoje}" required></label>
        ${m.saida ? `<label class="campo"><span>Saída da TI</span><input type="date" name="saida" value="${m.saida}" max="${E.hoje}" required></label>` : ''}
      </div>
      ${m.saida ? `<label class="campo"><span>Custo (R$)</span><input type="text" name="custo" inputmode="decimal" value="${custo}" required></label>`
        : `<label class="campo"><span>Valor gasto até agora (R$) <small>(opcional, só para registro)</small></span><input type="text" name="valor" inputmode="decimal" placeholder="0,00" value="${fmtValor(m.valor)}"></label>`}
      <label class="campo"><span>Observações</span><textarea name="obs" maxlength="500">${esc(m.obs)}</textarea></label>`,
    async aoEnviar(d) { await api('PUT', `/api/manutencoes/${m.id}`, d); return 'Manutenção atualizada'; },
  });
}

/* ---------- valor gasto na manutenção ---------- */
main.addEventListener('change', e => {
  const k = e.target.dataset.selOrc;
  if (!k) return;
  if (k === 'todos') {           // só os aparelhos visíveis na pesquisa
    e.target.closest('table').querySelectorAll('tr:not([hidden]) [data-sel-orc]:not([data-sel-orc="todos"]):not(:disabled)')
      .forEach(c => (e.target.checked ? selOrc.add(Number(c.dataset.selOrc)) : selOrc.delete(Number(c.dataset.selOrc))));
  } else {
    e.target.checked ? selOrc.add(Number(k)) : selOrc.delete(Number(k));
  }
  const y = window.scrollY;
  render();
  window.scrollTo(0, y);
});
main.addEventListener('input', e => {
  if (!e.target.matches('[data-busca-ti]')) return;
  buscaTI = e.target.value;
  aplicarBuscaTI();
});
/** Soma do valor gasto nos aparelhos que ainda estão na TI. */
const orcadoAberto = () => soma(E.manutencoes.filter(m => !m.saida), m => m.valor);
const celValor = m => (m.valor == null ? '<span class="zero">—</span>' : brl.format(m.valor));
const fmtValor = v => (v == null ? '' : v.toFixed(2).replace('.', ','));

/** Lança o valor gasto em um ou vários aparelhos na TI. Eles continuam na TI. */
function dialogoValor() {
  const ap = id => E.aparelhos.find(a => a.id === id);
  const itens = E.manutencoes.filter(m => !m.saida && ap(m.aparelho_id)).map(m => ({ m, a: ap(m.aparelho_id) }))
    .sort((x, y) => x.a.identificacao.localeCompare(y.a.identificacao, 'pt-BR', { numeric: true }));
  abrirDialogo({
    titulo: 'Lançar valor gasto',
    sub: 'Só para registrar quanto está sendo gasto. Os aparelhos continuam na TI e o retorno é registrado normalmente.',
    botao: 'Salvar valor',
    corpo: `
      <div class="campo"><span>Aparelhos na TI</span>
        <input type="search" id="orc-busca" placeholder="Pesquisar número, defeito, operação…" aria-label="Pesquisar aparelhos">
        <div class="lista-check">
          <label class="opcao todos"><input type="checkbox" id="orc-todos"><span id="orc-todos-txt">Marcar todos (${itens.length})</span></label>
          ${itens.map(({ m, a }) => `
            <label class="opcao item" data-busca="${esc(textoBuscaTI(m, a, dias(m.entrada)))}">
              <input type="checkbox" name="manutencoes" value="${m.id}" ${selOrc.has(m.id) ? 'checked' : ''}>
              <span class="ident">${esc(a.identificacao)}</span>
              <span class="secundario">${a.tipo} · ${esc(nomeOp(a.operacao_id))} · ${esc(m.defeito)}${m.valor != null ? ` · já tem ${brl.format(m.valor)}` : ''}</span>
            </label>`).join('')}
          <p class="vazio busca-vazia" id="orc-vazio" hidden>Nenhum aparelho encontrado.</p>
        </div>
        <small class="contagem" id="orc-cont"></small>
      </div>
      <div class="campo-duplo">
        <label class="campo"><span>Valor (R$)</span><input type="text" name="valor" inputmode="decimal" placeholder="0,00" required></label>
        <div class="campo"><span>O valor é para</span>${segmentos('modo', ['Cada um', 'Dividir'], 'Cada um')}</div>
      </div>`,
    aoAbrir() {
      const caixas = [...dlgForm.querySelectorAll('input[name=manutencoes]')];
      const todos = $('#orc-todos', dlgForm);
      const visiveis = () => caixas.filter(c => !c.closest('label').hidden);
      const atualizar = () => {
        const n = caixas.filter(c => c.checked).length;
        const vis = visiveis();
        const nv = vis.filter(c => c.checked).length;
        todos.disabled = !vis.length;
        todos.checked = vis.length > 0 && nv === vis.length;
        todos.indeterminate = nv > 0 && nv < vis.length;
        $('#orc-todos-txt', dlgForm).textContent = `Marcar todos (${vis.length})`;
        $('#orc-cont', dlgForm).textContent = n ? plural(n, 'aparelho marcado', 'aparelhos marcados') : 'Nenhum aparelho marcado';
      };
      // "marcar todos" vale só para os aparelhos que aparecem na pesquisa
      todos.onchange = () => { visiveis().forEach(c => { c.checked = todos.checked; }); atualizar(); };
      caixas.forEach(c => { c.onchange = atualizar; });
      const busca = $('#orc-busca', dlgForm);
      busca.oninput = () => {
        const termos = norm(busca.value).split(/\s+/).filter(Boolean);
        let n = 0;
        dlgForm.querySelectorAll('.lista-check .opcao.item').forEach(l => {
          l.hidden = !termos.every(t => l.dataset.busca.includes(t));
          if (!l.hidden) n++;
        });
        $('#orc-vazio', dlgForm).hidden = n > 0;
        atualizar();
      };
      busca.onkeydown = ev => { if (ev.key === 'Enter') ev.preventDefault(); };   // Enter na pesquisa não salva
      atualizar();
      dlgForm.valor.focus();
    },
    async aoEnviar(d) {
      d.manutencoes = new FormData(dlgForm).getAll('manutencoes');
      d.modo = d.modo === 'Dividir' ? 'dividir' : 'cada';
      await api('POST', '/api/manutencoes/valor', d);
      selOrc.clear();
      return 'Valor lançado. Os aparelhos continuam na TI.';
    },
  });
}

function dialogoExcluir(a) {
  const manuts = E.manutencoes.filter(m => m.aparelho_id === a.id);
  abrirDialogo({
    titulo: 'Excluir aparelho?',
    sub: `${esc(a.tipo)} <b>${esc(a.identificacao)}</b>`,
    botao: 'Excluir', perigo: true,
    corpo: manuts.length
      ? `<div class="nota">O histórico de ${manuts.length} manutenção(ões) dele, somando ${brl.format(soma(manuts, m => m.custo))}, sai junto e deixa de contar no custo total. Tudo fica 30 dias na lixeira e pode ser restaurado.</div>`
      : '<div class="nota">O aparelho fica 30 dias na lixeira e pode ser restaurado.</div>',
    async aoEnviar() { await api('DELETE', `/api/aparelhos/${a.id}`); return 'Aparelho movido para a lixeira'; },
  });
}

/* ---------- 6. Lixeira e cópias automáticas ---------- */
const fmtQuando = iso => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const MOTIVO_COPIA = { diaria: 'Cópia do dia', 'antes-de-restaurar': 'Antes de restaurar uma cópia', 'antes-de-carregar-backup': 'Antes de carregar um backup' };
function renderLixeira() {
  const lixo = listarLixeira();
  const copias = listarCopias();
  const faltam = iso => Math.max(0, Math.ceil((Date.parse(iso) - Date.now()) / 864e5));
  main.innerHTML = `
    <div class="topo"><div><h1>Lixeira e cópias</h1>
      <p>O aparelho excluído fica aqui por 30 dias. O sistema também guarda sozinho uma cópia por dia dos últimos 7 dias.</p></div></div>
    <div class="grade" style="margin-bottom:16px">${cartao('Lixeira', lixo.length ? `
      <div class="tabela-rolagem"><table>
        <thead><tr><th>Excluído em</th><th>O que era</th><th>Some em</th><th></th></tr></thead>
        <tbody>${lixo.map(x => `
          <tr><td class="num">${fmtQuando(x.excluido_em)}</td>
            <td><span class="tag">${x.tipo === 'aparelho' ? 'Aparelho' : 'Orçamento'}</span> <b>${esc(x.titulo)}</b>${x.detalhe ? `<div class="secundario" title="${esc(x.detalhe)}">${esc(x.detalhe)}</div>` : ''}</td>
            <td class="num">${txtDias(faltam(x.expira_em))}</td>
            <td><div class="acoes">
              <button class="btn pequeno primario" data-lixo="restaurar" data-id="${esc(x.id)}">Restaurar</button>
              <button class="btn pequeno fantasma perigo" data-lixo="apagar" data-id="${esc(x.id)}">Apagar de vez</button>
            </div></td></tr>`).join('')}</tbody>
      </table></div>` : '<p class="vazio">A lixeira está vazia. Aparelhos excluídos aparecem aqui.</p>',
      lixo.length ? plural(lixo.length, 'item', 'itens') : '',
      lixo.length > 1 ? '<button class="btn pequeno fantasma perigo" data-lixo="esvaziar">Esvaziar lixeira</button>' : '')}</div>
    <div class="grade">${cartao('Cópias automáticas', copias.length ? `
      <div class="tabela-rolagem"><table>
        <thead><tr><th>Quando</th><th>Tipo</th><th class="n">Aparelhos</th><th class="n">Na TI</th><th></th></tr></thead>
        <tbody>${copias.map(c => `
          <tr><td class="num">${fmtQuando(c.criado_em)}</td>
            <td>${esc(MOTIVO_COPIA[c.motivo] || c.motivo)}</td>
            <td class="n">${nz(c.aparelhos)}</td><td class="n">${nz(c.na_ti)}</td>
            <td><div class="acoes">
              <button class="btn pequeno" data-copia="restaurar" data-id="${esc(c.id)}">Restaurar</button>
              <button class="btn pequeno fantasma" data-copia="baixar" data-id="${esc(c.id)}">Baixar</button>
            </div></td></tr>`).join('')}</tbody>
      </table></div>
      <p class="nota" style="margin-top:12px">A cópia do dia é feita na primeira vez que o sistema é aberto ou alterado no dia, com os dados como estavam antes da mudança. As cópias ficam só neste navegador: para guardar fora do aparelho, use <b>Salvar backup</b>.</p>`
      : '<p class="vazio">Ainda não há cópias. A primeira é feita assim que houver aparelhos cadastrados.</p>', 'últimos 7 dias')}</div>`;
}

main.addEventListener('click', e => {
  const b = e.target.closest('[data-lixo], [data-copia]');
  if (!b) return;
  const id = b.dataset.id;
  const item = listarLixeira().find(x => x.id === id);
  const copia = listarCopias().find(x => x.id === id);
  ({
    'lixo:restaurar': () => item && abrirDialogo({
      titulo: 'Restaurar da lixeira?', sub: `<b>${esc(item.titulo)}</b>${item.detalhe ? ` · ${esc(item.detalhe)}` : ''}`,
      botao: 'Restaurar', corpo: '<div class="nota">Volta para o sistema do jeito que estava quando foi excluído.</div>',
      async aoEnviar() { return restaurarDaLixeira(id); },
    }),
    'lixo:apagar': () => item && abrirDialogo({
      titulo: 'Apagar de vez?', sub: `<b>${esc(item.titulo)}</b>`, botao: 'Apagar de vez', perigo: true,
      corpo: '<div class="nota">Depois disso não dá mais para recuperar.</div>',
      async aoEnviar() { apagarDaLixeira(id); return 'Apagado da lixeira'; },
    }),
    'lixo:esvaziar': () => abrirDialogo({
      titulo: 'Esvaziar a lixeira?', botao: 'Esvaziar', perigo: true,
      corpo: `<div class="nota">${plural(listarLixeira().length, 'item será apagado', 'itens serão apagados')} de vez.</div>`,
      async aoEnviar() { apagarDaLixeira(null); return 'Lixeira esvaziada'; },
    }),
    'copia:restaurar': () => copia && abrirDialogo({
      titulo: 'Voltar para esta cópia?', sub: `${esc(MOTIVO_COPIA[copia.motivo] || '')} · ${fmtQuando(copia.criado_em)}`,
      botao: 'Voltar para esta cópia', perigo: true,
      corpo: `<div class="nota">Os dados de equipamentos deste navegador passam a ser os da cópia (${plural(copia.aparelhos, 'aparelho', 'aparelhos')}). O que foi lançado depois dela some, mas antes o sistema guarda uma cópia de como está agora, para você poder voltar. A Quebra de FEFO não muda.</div>`,
      async aoEnviar() { restaurarCopia(id); return 'Dados voltaram para a cópia escolhida'; },
    }),
    'copia:baixar': () => {
      if (!copia) return;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([textoCopia(id)], { type: 'application/json' }));
      a.download = `copia-equipamentos-${copia.criado_em.slice(0, 10)}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      aviso('Cópia salva na pasta Downloads');
    },
  })[b.dataset.lixo ? `lixo:${b.dataset.lixo}` : `copia:${b.dataset.copia}`]?.();
});

main.addEventListener('click', e => {
  const b = e.target.closest('[data-acao]');
  if (!b) return;
  const id = Number(b.dataset.id);
  const ap = E.aparelhos.find(a => a.id === id);
  const mt = E.manutencoes.find(m => m.id === id);
  ({
    novo: () => dialogoAparelho(null),
    editar: () => dialogoAparelho(ap),
    'enviar-ti': () => dialogoEnviarTI(ap),
    excluir: () => dialogoExcluir(ap),
    retorno: () => mt && dialogoRetorno(mt),
    'editar-manut': () => mt && dialogoEditarManut(mt),
    'lancar-valor': () => dialogoValor(),
  })[b.dataset.acao]?.();
});

/* ---------- 5. Relatório para WhatsApp ---------- */
const relOpcoes = { listaTI: true, disponibilidade: true, danos: true, orcamentos: true };

/** Monta o texto no formato do WhatsApp (*negrito*, _itálico_). */
function gerarRelatorio() {
  const A = E.aparelhos;
  const tablets = A.filter(a => a.tipo === 'Tablet'), celulares = A.filter(a => a.tipo === 'Celular');
  const sit = (l, s) => l.filter(a => a.situacao === s).length;
  const n = x => inteiro.format(x);
  const L = [];

  L.push('*📊 RELATÓRIO DE APARELHOS*', `_Atualizado em ${fmtData(E.hoje)}_`, '');

  L.push(`*📱 Total: ${n(A.length)} aparelhos*`, `• Tablets: *${n(tablets.length)}*`, `• Celulares: *${n(celulares.length)}*`, '');

  L.push('*✅ Situação dos tablets*',
    `• Funcionando: *${n(sit(tablets, 'Funcionando'))}*`,
    `• Parados na TI: *${n(sit(tablets, 'Na TI'))}*`,
    `• Danificados (fora da TI): *${n(sit(tablets, 'Danificado'))}*`);
  if (sit(celulares, 'Funcionando') < celulares.length)
    L.push(`• Celulares com problema: *${n(celulares.length - sit(celulares, 'Funcionando'))}*`);
  L.push('');

  const ops = [...E.operacoes];
  if (A.some(a => a.operacao_id == null)) ops.push({ id: null, nome: 'Sem operação', aceita_celular: 1, nec_tablet: 0, nec_celular: 0 });
  const daOp = (lista, o) => lista.filter(a => a.operacao_id === o.id);

  L.push('*📍 Tablets por operação*');
  for (const o of ops) {
    const t = daOp(tablets, o);
    if (!t.length) continue;
    const pess = t.filter(a => a.vinculo === 'Pessoal').length;
    L.push(`• ${o.nome}: *${n(t.length)}*${pess ? ` (${n(t.length - pess)} corporativos, ${n(pess)} pessoais)` : ''}`);
  }
  L.push('');

  const opsCel = ops.filter(o => daOp(celulares, o).length);
  if (opsCel.length) {
    L.push('*📞 Celulares por operação*');
    for (const o of opsCel) L.push(`• ${o.nome}: *${n(daOp(celulares, o).length)}*`);
    L.push('');
  }

  if (relOpcoes.disponibilidade) {
    const bloco = (tipo, lista, campoNec) => {
      const linhas = [];
      let falta = 0, semNec = 0;
      for (const o of ops) {
        if (tipo === 'Celular' && !o.aceita_celular) continue;
        const total = daOp(lista, o).length, disp = sit(daOp(lista, o), 'Funcionando'), nec = o[campoNec] || 0;
        if (!total && !nec) continue;
        if (!nec) { semNec++; linhas.push(`• ${o.nome}: ${n(disp)} funcionando _(necessidade não informada)_`); continue; }
        const saldo = disp - nec;
        if (saldo < 0) falta -= saldo;
        linhas.push(`• ${o.nome}: ${n(disp)} de ${n(nec)} → ${saldo < 0 ? `*faltam ${n(-saldo)}* ⚠️` : saldo > 0 ? `sobram ${n(saldo)}` : 'completo ✅'}`);
      }
      if (!linhas.length || linhas.length === semNec) return [];   // nada informado: não vale a pena mandar
      return [`*⚖️ Disponíveis x necessários (${tipo === 'Tablet' ? 'tablets' : 'celulares'})*`, ...linhas,
        falta ? `*➡️ Total: faltam ${n(falta)} ${tipo === 'Tablet' ? 'tablets' : 'celulares'}*` : '*➡️ Todas as operações atendidas*', ''];
    };
    L.push(...bloco('Tablet', tablets, 'nec_tablet'), ...bloco('Celular', celulares, 'nec_celular'));
  }

  const naTI = E.manutencoes.filter(m => !m.saida)
    .map(m => ({ m, a: A.find(a => a.id === m.aparelho_id), d: dias(m.entrada) })).filter(x => x.a).sort(porDias);
  L.push(`*🔧 Parados na TI: ${n(naTI.length)}*`);
  if (naTI.length) {
    const mais30 = naTI.filter(x => x.d >= 30).length, mais15 = naTI.filter(x => x.d >= 15 && x.d < 30).length;
    if (relOpcoes.listaTI) {
      for (const { a, d } of naTI.filter(x => x.d != null)) {
        const marca = d >= 30 ? ' 🔴' : d >= 15 ? ' 🟡' : '';
        L.push(`• ${a.identificacao} (${nomeOp(a.operacao_id)}): ${txtDias(d)}${marca}`);
      }
      const semData = naTI.filter(x => x.d == null);
      if (semData.length) L.push(`• _Sem data de envio (${n(semData.length)}):_ ${semData.map(x => x.a.identificacao).join(', ')}`);
      if (mais30 || mais15) L.push('_🔴 30 dias ou mais · 🟡 de 15 a 29 dias_');
    } else {
      if (mais30) L.push(`• 🔴 30 dias ou mais: *${n(mais30)}*`);
      if (mais15) L.push(`• 🟡 de 15 a 29 dias: *${n(mais15)}*`);
      const semData = naTI.filter(x => x.d == null).length;
      if (semData) L.push(`• Sem data de envio: *${n(semData)}*`);
    }
  }
  L.push('');

  if (relOpcoes.danos) {
    const danificados = A.filter(a => a.situacao === 'Danificado');
    if (danificados.length) {
      L.push(`*🛠️ Danificados aguardando envio à TI: ${n(danificados.length)}*`);
      for (const d of E.defeitos) {
        const q = danificados.filter(a => a.defeito === d).length;
        if (q) L.push(`• ${d}: *${n(q)}*`);
      }
      L.push('');
    }
  }

  const encerradas = E.manutencoes.filter(m => m.saida && m.custo != null);
  // valor gasto lançado nos aparelhos que ainda estão na TI
  const comValor = naTI.filter(x => x.m.valor != null);
  if (relOpcoes.orcamentos && comValor.length) {
    L.push(`*🧾 Gasto com aparelhos ainda na TI: ${brl.format(soma(comValor, x => x.m.valor))}*`);
    for (const { m, a } of comValor) L.push(`• ${a.identificacao}: ${brl.format(m.valor)}`);
    L.push('');
  }
  if (soma(encerradas, m => m.custo) > 0) {
    const mes = E.hoje.slice(0, 7);
    L.push(`*💰 Custo de manutenções:* ${brl.format(soma(encerradas, m => m.custo))}`,
      `_Neste mês: ${brl.format(soma(encerradas.filter(m => m.saida.startsWith(mes)), m => m.custo))}_`, '');
  }

  return L.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** Mostra o texto como ele aparece no WhatsApp. */
const comoWhatsapp = t => esc(t)
  .replace(/\*([^*\n]+)\*/g, '<b>$1</b>')
  .replace(/(^|[\s(>])_([^_\n]+)_(?=$|[\s).,<])/gm, '$1<i>$2</i>');

function renderRelatorio() {
  const texto = gerarRelatorio();
  const opcao = (chave, rotulo) => `<label class="opcao"><input type="checkbox" data-rel="${chave}" ${relOpcoes[chave] ? 'checked' : ''}><span>${rotulo}</span></label>`;
  main.innerHTML = `
    <div class="topo"><div><h1>Relatório</h1><p>Texto pronto para colar no grupo do WhatsApp, com os dados de agora.</p></div></div>
    <div class="relatorio">
      <section class="cartao zap-fundo">
        <div class="zap-balao">${comoWhatsapp(texto)}</div>
      </section>
      <aside class="cartao relatorio-acoes">
        <div class="cartao-cab"><h2>Enviar</h2></div>
        <div class="cartao-corpo">
          <button class="btn primario largo" data-acao="copiar-relatorio">Copiar texto</button>
          <a class="btn largo" href="https://wa.me/?text=${encodeURIComponent(texto)}" target="_blank" rel="noopener">Abrir no WhatsApp</a>
          <p class="dica-rel">Copie e cole no grupo. Ou use <b>Abrir no WhatsApp</b> e escolha o grupo.</p>
          <h3>O que incluir</h3>
          ${opcao('listaTI', 'Lista de cada aparelho parado na TI')}
          ${opcao('disponibilidade', 'Disponíveis x necessários')}
          ${opcao('danos', 'Danificados por tipo de dano')}
          ${opcao('orcamentos', 'Valor gasto nos aparelhos na TI')}
        </div>
      </aside>
    </div>`;
}

async function copiarTexto(texto) {
  try { await navigator.clipboard.writeText(texto); }
  catch {   // fora de https/localhost a API não existe: usa o jeito antigo
    const t = Object.assign(document.createElement('textarea'), { value: texto });
    t.style.cssText = 'position:fixed;opacity:0';
    document.body.append(t); t.select(); document.execCommand('copy'); t.remove();
  }
}

main.addEventListener('change', e => {
  const k = e.target.dataset.rel;
  if (k) { relOpcoes[k] = e.target.checked; render(); }
});
main.addEventListener('click', async e => {
  const b = e.target.closest('[data-acao="copiar-relatorio"]');
  if (!b) return;
  await copiarTexto(gerarRelatorio());
  b.textContent = 'Copiado ✓';
  aviso('Texto copiado. Agora é só colar no WhatsApp.');
  setTimeout(() => { b.textContent = 'Copiar texto'; }, 2000);
});

/* ---------- backup (arquivo .json) ---------- */
$('#backup-salvar').addEventListener('click', () => {
  const blob = new Blob([exportarBackup()], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `backup-controles-${E?.hoje || 'hoje'}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  aviso('Backup salvo na pasta Downloads');
});
$('#backup-carregar').addEventListener('click', () => $('#backup-arquivo').click());
$('#backup-arquivo').addEventListener('change', async e => {
  const arq = e.target.files[0];
  e.target.value = '';
  if (!arq) return;
  if (E?.aparelhos.length && !confirm('Carregar este backup substitui todos os dados deste navegador. Continuar?')) return;
  try {
    const { aparelhos, quebras } = importarBackup(await arq.text());
    recarregarFefo();
    await carregar();
    aviso(`Backup carregado: ${aparelhos} aparelhos${quebras != null ? `, ${quebras} quebras de FEFO` : ''}`);
  }
  catch (err) { aviso(err.message, true); }
});

iniciarFefo({ main, aviso, copiarTexto });
try { copiaDiaria(); } catch { /* sem espaço no navegador: segue sem a cópia */ }
carregar();
