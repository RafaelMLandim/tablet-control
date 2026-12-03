/* Controle de Aparelhos — interface */
import { api, exportarBackup, importarBackup } from './dados.js';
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
const cartao = (titulo, conteudo, dica = '') => `
  <section class="cartao">
    <div class="cartao-cab"><h2>${titulo}</h2>${dica ? `<span class="dica">${dica}</span>` : ''}</div>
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
const ABAS = { painel: renderPainel, aparelhos: renderAparelhos, manutencao: renderManutencao, disponibilidade: renderDisponibilidade, relatorio: renderRelatorio };
function render() {
  if (!E) return;
  const aba = ABAS[location.hash.slice(1)] ? location.hash.slice(1) : 'painel';
  document.querySelectorAll('.menu nav a').forEach(a => a.classList.toggle('ativa', a.dataset.aba === aba));
  const foco = document.activeElement?.dataset?.foco;           // mantém o foco ao redesenhar
  ABAS[aba]();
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
      ${kpi('Custo de manutenções', brl.format(soma(encerradas, m => m.custo)), plural(encerradas.length, 'manutenção encerrada', 'manutenções encerradas'))}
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
        <thead><tr><th>Aparelho</th><th>Operação</th><th>Defeito</th><th>Entrada na TI</th><th class="n">Tempo parado</th></tr></thead>
        <tbody>${abertas.map(({ m, a, d }) => `
          <tr><td><span class="ident">${esc(a.identificacao)}</span> <span class="secundario">${a.tipo}</span></td>
          <td>${esc(nomeOp(a.operacao_id))}</td><td>${esc(m.defeito)}${m.defeito_obs ? `<div class="secundario" title="${esc(m.defeito_obs)}">${esc(m.defeito_obs)}</div>` : ''}</td>
          <td class="num">${m.entrada ? fmtData(m.entrada) : '<span class="zero">sem data</span>'}</td><td class="n">${tagTempo(d)}</td></tr>`).join('')}</tbody>
      </table></div>` : '<p class="vazio">Nenhum aparelho na TI agora.</p>', 'âmbar a partir de 15 dias, vermelho a partir de 30')}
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
        <thead><tr><th>Aparelho</th><th>Operação</th><th>Defeito</th><th>Entrada</th><th class="n">Tempo parado</th><th></th></tr></thead>
        <tbody>${abertas.map(({ m, a, d }) => `
          <tr><td><span class="ident">${esc(a.identificacao)}</span> <span class="secundario">${a.tipo}</span></td>
          <td>${esc(nomeOp(a.operacao_id))}</td>
          <td>${esc(m.defeito)}${m.defeito_obs ? `<div class="secundario" title="${esc(m.defeito_obs)}">${esc(m.defeito_obs)}</div>` : ''}</td>
          <td class="num">${m.entrada ? fmtData(m.entrada) : '<span class="zero">sem data</span>'}</td><td class="n">${tagTempo(d)}</td>
          <td><div class="acoes acoes-2">
            <button class="btn pequeno fantasma" data-acao="editar-manut" data-id="${m.id}">Editar</button>
            <button class="btn pequeno" data-acao="retorno" data-id="${m.id}">Registrar retorno</button>
          </div></td></tr>`).join('')}</tbody>
      </table></div>` : '<p class="vazio">Nenhum aparelho na TI agora. Para enviar, vá em Aparelhos e use "Enviar para TI".</p>')}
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
        <label class="campo"><span>Custo (R$)</span><input type="text" name="custo" inputmode="decimal" placeholder="0,00" required></label>
      </div>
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
      ${m.saida ? `<label class="campo"><span>Custo (R$)</span><input type="text" name="custo" inputmode="decimal" value="${custo}" required></label>` : ''}
      <label class="campo"><span>Observações</span><textarea name="obs" maxlength="500">${esc(m.obs)}</textarea></label>`,
    async aoEnviar(d) { await api('PUT', `/api/manutencoes/${m.id}`, d); return 'Manutenção atualizada'; },
  });
}

function dialogoExcluir(a) {
  const manuts = E.manutencoes.filter(m => m.aparelho_id === a.id);
  abrirDialogo({
    titulo: 'Excluir aparelho?',
    sub: `${esc(a.tipo)} <b>${esc(a.identificacao)}</b>`,
    botao: 'Excluir', perigo: true,
    corpo: manuts.length
      ? `<div class="nota">O histórico de ${manuts.length} manutenção(ões) dele, somando ${brl.format(soma(manuts, m => m.custo))}, também será apagado e sai do custo total.</div>`
      : '<div class="nota">Esta ação não pode ser desfeita.</div>',
    async aoEnviar() { await api('DELETE', `/api/aparelhos/${a.id}`); return 'Aparelho excluído'; },
  });
}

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
  })[b.dataset.acao]?.();
});

/* ---------- 5. Relatório para WhatsApp ---------- */
const relOpcoes = { listaTI: true, disponibilidade: true, danos: true };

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
  a.download = `backup-aparelhos-${E?.hoje || 'hoje'}.json`;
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
  try { const n = importarBackup(await arq.text()); await carregar(); aviso(`Backup carregado: ${n} aparelhos`); }
  catch (err) { aviso(err.message, true); }
});

carregar();
