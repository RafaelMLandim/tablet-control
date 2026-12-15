/* Quebra de FEFO — interface (painel para o grupo, lista de quebras e importação das planilhas) */
import { lerPlanilha } from './xlsx.js';
import { lerFefo, gravarFefo, apagarFefo, lerWcs, lerForms, importarWcs, importarForms, ligar, SEM_MOTIVO, IGUAL, MADRUGADA_ATE } from './fefo-dados.js';

let main, aviso, copiarTexto;
let Q = [];                 // quebras do WCS já ligadas ao Forms
let D = null;               // dados guardados
const filtro = { dia: null, colab: '', motivo: '', busca: '' };
let limiteLista = 300;

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const inteiro = new Intl.NumberFormat('pt-BR');
const fmtData = d => (d ? d.split('-').reverse().join('/') : '—');
const fmtDiaCurto = d => d.slice(8, 10) + '/' + d.slice(5, 7);
const fmtDataHora = dt => (dt ? `${fmtData(dt.slice(0, 10))} ${dt.slice(11, 16)}` : '—');
const pct = (n, t) => (t ? Math.round((n / t) * 100) : 0);
const norm = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const contar = (lista, f) => {
  const m = new Map();
  for (const x of lista) { const k = f(x); m.set(k, (m.get(k) || 0) + 1); }
  return [...m].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0]), 'pt-BR'));
};

function recarregar() {
  D = lerFefo();
  Q = ligar(D);
  const dias = diasDisponiveis();
  if (filtro.dia === null || (filtro.dia && !dias.includes(filtro.dia))) filtro.dia = dias[0] || '';
}
const diasDisponiveis = () => [...new Set(Q.map(q => q.dia))].sort().reverse();
const colaboradores = () => [...new Set(Q.map(q => q.usuario))].sort((a, b) => a.localeCompare(b, 'pt-BR'));

/** Quebras que entram no painel (dia e colaborador). */
const filtradas = () => Q.filter(q => (!filtro.dia || q.dia === filtro.dia) && (!filtro.colab || q.usuario === filtro.colab));

/** Quebras por hora, sem pular as horas sem quebra (da primeira à última do dia). */
function horas(lista) {
  const n = new Map(contar(lista, q => Number(q.dt.slice(11, 13))));
  if (!n.size) return [];
  const [ini, fim] = [Math.min(...n.keys()), Math.max(...n.keys())];
  return Array.from({ length: fim - ini + 1 }, (_, i) => [String(ini + i).padStart(2, '0') + 'h', n.get(ini + i) || 0]);
}

/**
 * Quebra de FEFO = palete tirado fora do FEFO no WCS SEM resposta no Forms.
 * As autorizadas (com resposta) não contam, mas aparecem nos motivos; endereço igual ao recomendado é ignorado.
 */
function resumo() {
  const todas = filtradas();
  const lista = todas.filter(q => q.situacao === 'quebra');
  const autorizadas = todas.filter(q => q.situacao === 'autorizada');
  const iguais = todas.length - lista.length - autorizadas.length;
  const porColab = contar(lista, q => q.usuario);
  const porMotivo = contar(autorizadas, q => q.motivo);
  const umDia = !!filtro.dia;
  const porTempo = umDia
    ? horas(lista)
    : contar(lista, q => q.dia).sort((a, b) => a[0].localeCompare(b[0])).map(([d, n]) => [fmtDiaCurto(d), n]);
  const retiradas = lista.length + autorizadas.length;   // fora do FEFO, sem contar endereço igual
  const periodo = filtro.dia ? fmtData(filtro.dia)
    : Q.length ? `${fmtData(Q[0].dia)} a ${fmtData(Q[Q.length - 1].dia)}` : '';
  return { lista, total: lista.length, autorizadas: autorizadas.length, iguais, retiradas, porColab, porMotivo, porTempo, umDia, periodo };
}

/* ---------- pedaços de tela ---------- */
const kpi = (rotulo, valor, sub, cor = '') => `
  <div class="cartao kpi">
    <div class="kpi-rotulo"><span class="ponto ${cor}"></span>${rotulo}</div>
    <div class="kpi-valor">${valor}</div>
    <div class="kpi-sub">${sub}</div>
  </div>`;
const cartao = (titulo, conteudo, dica = '') => `
  <section class="cartao">
    <div class="cartao-cab"><h2>${titulo}</h2>${dica ? `<div class="cab-dir"><span class="dica">${dica}</span></div>` : ''}</div>
    ${conteudo}
  </section>`;

function barrasH(itens, total, corDe = () => 'primaria') {
  if (!itens.length) return '<p class="vazio">Nenhuma quebra.</p>';
  const max = Math.max(...itens.map(i => i[1]));
  return `<div class="cartao-corpo"><div class="barras fefo-barras">${itens.map(([nome, n]) => `
    <div class="barra-linha">
      <span class="rotulo" title="${esc(nome)}">${esc(nome)}</span>
      <div class="barra-trilho"><div class="barra-preench ${corDe(nome)}" style="width:${(n / max) * 100}%"></div></div>
      <span class="n">${inteiro.format(n)}<small>${pct(n, total)}%</small></span>
    </div>`).join('')}</div></div>`;
}
function colunas(itens) {
  if (!itens.length) return '<p class="vazio">Nenhuma quebra.</p>';
  const max = Math.max(...itens.map(i => i[1]));
  return `<div class="cartao-corpo"><div class="colunas" style="--n:${itens.length}">${itens.map(([rot, n]) => `
    <div class="coluna" title="${esc(rot)}: ${inteiro.format(n)}">
      <span class="coluna-n">${inteiro.format(n)}</span>
      <div class="coluna-barra" style="height:${n ? Math.max(3, (n / max) * 100) : 0}%"></div>
      <span class="coluna-rot">${esc(rot)}</span>
    </div>`).join('')}</div></div>`;
}
const opcoes = (lista, atual, todos) =>
  `<option value="">${todos}</option>` + lista.map(([v, t]) => `<option value="${esc(v)}" ${v === atual ? 'selected' : ''}>${esc(t)}</option>`).join('');
const selDia = () => `<label class="campo"><span>Dia</span><select data-fefo-filtro="dia">${opcoes(diasDisponiveis().map(d => [d, fmtData(d)]), filtro.dia, 'Todos os dias')}</select></label>`;
const selColab = () => `<label class="campo"><span>Colaborador</span><select data-fefo-filtro="colab">${opcoes(colaboradores().map(c => [c, c]), filtro.colab, 'Todos os colaboradores')}</select></label>`;

/** Área para subir as planilhas: botão, arrastar e soltar, ou colar (Ctrl+V). */
const zonaEnvio = (grande = false) => `
  <section class="cartao zona-envio${grande ? ' grande' : ''}" data-fefo-acao="subir" role="button" tabindex="0">
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V3M7 8l5-5 5 5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/></svg>
    <div>
      <b>Subir planilhas do WCS e do Forms</b>
      <span>Clique para escolher, arraste os arquivos .xlsx para cá ou copie as células no Excel e cole aqui (Ctrl+V). Pode mandar as duas de uma vez: o sistema reconhece cada uma.</span>
    </div>
  </section>`;

const semDados = titulo => `
  <div class="topo"><div><h1>${titulo}</h1><p>Nenhuma quebra importada ainda.</p></div></div>
  ${zonaEnvio(true)}`;

function atualizacao() {
  const w = D.wcs.at(-1)?.dt, f = D.forms.at(-1)?.dt;
  return `WCS até ${fmtDataHora(w)} · Forms até ${fmtDataHora(f)}`;
}

/* ---------- 1. Painel (vai para o grupo) ---------- */
function renderPainel() {
  if (!Q.length) { main.innerHTML = semDados('Painel de quebras'); return; }
  const r = resumo();
  const [lider, nLider] = r.porColab[0] || ['—', 0];
  const share = navigator.canShare?.({ files: [new File([''], 'x.png', { type: 'image/png' })] });
  main.innerHTML = `
    <div class="topo">
      <div><h1>Painel de quebras</h1><p>${r.periodo}${filtro.colab ? ' · ' + esc(filtro.colab) : ''} · ${atualizacao()}</p></div>
      <div class="acoes-topo">
        <button class="btn" data-fefo-acao="subir">Subir planilhas</button>
        <button class="btn primario" data-fefo-acao="copiar-imagem">Copiar imagem</button>
        <button class="btn" data-fefo-acao="baixar-imagem">Baixar imagem</button>
        ${share ? '<button class="btn" data-fefo-acao="compartilhar">Compartilhar</button>' : ''}
        <button class="btn" data-fefo-acao="copiar-texto">Copiar texto</button>
      </div>
    </div>

    <section class="cartao filtros filtros-fefo">${selDia()}${selColab()}</section>

    <div class="grade grade-kpi">
      ${kpi('Quebras de FEFO', inteiro.format(r.total), `${pct(r.total, r.retiradas)}% das ${inteiro.format(r.retiradas)} retiradas fora do FEFO · sem autorização no Forms`, 'perigo')}
      ${kpi('Colaborador com mais quebras', `<span class="kpi-nome" title="${esc(lider)}">${esc(lider)}</span>`, `${plural(nLider)} · ${pct(nLider, r.total)}% do total`, 'alerta')}
      ${kpi('Autorizadas no Forms', inteiro.format(r.autorizadas), `não contam como quebra${r.iguais ? ` · ${inteiro.format(r.iguais)} com endereço igual ao recomendado` : ''}`, 'ok')}
    </div>

    <div class="grade grade-2">
      ${cartao(r.umDia ? 'Quebras por hora' : 'Quebras por dia', colunas(r.porTempo), r.umDia ? fmtData(filtro.dia) : '')}
      ${cartao('Motivos das autorizadas', barrasH(r.porMotivo, r.autorizadas), 'tipo de quebra no Forms')}
    </div>
    ${cartao('Quebras por colaborador', barrasH(r.porColab, r.total), `${plural(r.porColab.length, 'colaborador', 'colaboradores')}`)}`;
}
const plural = (n, um = 'quebra', varios = 'quebras') => `${inteiro.format(n)} ${n === 1 ? um : varios}`;

/* ---------- 2. Lista de quebras ---------- */
function renderQuebras() {
  if (!Q.length) { main.innerHTML = semDados('Quebras'); return; }
  const motivos = [[SEM_MOTIVO, 'Quebras de FEFO (sem resposta no Forms)'], ['*autorizada', 'Todas as autorizadas'],
    ...contar(Q.filter(q => q.situacao === 'autorizada'), q => q.motivo).map(([m]) => [m, `Autorizada: ${m}`]), [IGUAL, IGUAL]];
  main.innerHTML = `
    <div class="topo"><div><h1>Quebras</h1><p>Cada linha é um palete tirado fora do FEFO no WCS. Quebra de FEFO é a que não tem autorização no Forms.</p></div></div>
    <section class="cartao">
      <div class="filtros filtros-lista">
        <label class="campo"><span>Pesquisar</span><input type="search" data-fefo-filtro="busca" data-foco="fefo-busca" placeholder="Código, produto, endereço…" value="${esc(filtro.busca)}"></label>
        ${selDia()}${selColab()}
        <label class="campo"><span>Situação</span><select data-fefo-filtro="motivo">${opcoes(motivos, filtro.motivo, 'Todas as linhas')}</select></label>
      </div>
      <div id="fefo-lista"></div>
    </section>`;
  atualizarLista();
}
function atualizarLista() {
  const alvo = main.querySelector('#fefo-lista');
  if (!alvo) return;
  const termos = norm(filtro.busca).split(/\s+/).filter(Boolean);
  const lista = filtradas().filter(q => (!filtro.motivo || q.motivo === filtro.motivo || (filtro.motivo === '*autorizada' && q.situacao === 'autorizada'))
    && termos.every(t => norm([q.cod, q.produto, q.end, q.endRec, q.usuario, q.motivo, q.apontador, q.empilhador].join(' ')).includes(t)))
    .reverse();
  const mostra = lista.slice(0, limiteLista);
  alvo.innerHTML = !lista.length ? '<p class="vazio">Nenhuma quebra para esses filtros.</p>' : `
    <div class="tabela-rolagem"><table class="tabela-fefo">
      <thead><tr><th>Data</th><th>Produto</th><th>Endereço da quebra</th><th>Endereço recomendado</th><th>Usuário</th><th>Situação</th><th>Apontador</th></tr></thead>
      <tbody>${mostra.map(q => `<tr>
        <td class="num">${fmtData(q.dia)}<div class="secundario">${q.dt.slice(11, 16)}</div></td>
        <td><div class="secundario-forte" title="${esc(q.produto)}">${esc(q.produto)}</div><div class="secundario">Cód. ${esc(q.cod)}</div></td>
        <td class="num">${esc(q.end)}<div class="secundario">val. ${fmtData(q.val)}</div></td>
        <td class="num">${esc(q.endRec)}<div class="secundario">val. ${fmtData(q.valRec)}</div></td>
        <td><div class="secundario-forte" title="${esc(q.usuario)}">${esc(q.usuario)}</div></td>
        <td>${q.situacao === 'quebra' ? '<span class="tag perigo">Quebra de FEFO</span>' : q.situacao === 'autorizada' ? `<span class="tag ok">Autorizada</span><div class="secundario">${esc(q.motivo)}</div>` : '<span class="tag">Endereço igual</span>'}</td>
        <td>${esc(q.apontador) || '<span class="zero">—</span>'}</td>
      </tr>`).join('')}</tbody>
    </table></div>
    <div class="rodape-lista"><span class="contagem">${lista.length > mostra.length ? `Mostrando ${inteiro.format(mostra.length)} de ` : ''}${plural(lista.length, 'linha', 'linhas')}</span>
      ${lista.length > mostra.length ? '<button class="btn pequeno" data-fefo-acao="mais">Mostrar todas</button>' : ''}</div>`;
}

/* ---------- 3. Importar planilhas ---------- */
function renderImportar() {
  const ligadas = Q.filter(q => q.autorizado).length;
  const info = (lista, imp, nome) => {
    if (!lista.length) return `<p class="secundario">Nenhuma planilha do ${nome} importada.</p>`;
    return `<dl class="info">
      <dt>Registros guardados</dt><dd class="num">${inteiro.format(lista.length)}</dd>
      <dt>Período</dt><dd class="num">${fmtDataHora(lista[0].dt)} a ${fmtDataHora(lista.at(-1).dt)}</dd>
      ${imp ? `<dt>Última importação</dt><dd>${esc(imp.arquivo)}<div class="secundario">em ${new Date(imp.em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })} ·${plural(imp.novos, 'registro novo', 'registros novos')}</div></dd>` : ''}
    </dl>`;
  };
  const bloco = (base, titulo, colunas, lista, imp) => `
    <section class="cartao">
      <div class="cartao-cab"><h2>${titulo}</h2></div>
      <div class="cartao-corpo importar">
        <p class="secundario">Colunas usadas: ${colunas}.</p>
        ${info(lista, imp, base === 'wcs' ? 'WCS' : 'Forms')}
      </div>
    </section>`;
  main.innerHTML = `
    <div class="topo"><div><h1>Importar planilhas</h1><p>Suba sempre que baixar uma planilha nova. O que já estava importado não se repete.</p></div></div>
    ${zonaEnvio()}
    <div class="grade grade-2">
      ${bloco('wcs', 'WCS: quebras de FEFO', 'Data, Código, Produto, Endereço da Quebra, Validade da quebra, Endereço recomendado, Validade recomendada e Usuário', D.wcs, D.importado.wcs)}
      ${bloco('forms', 'Forms: autorizações', 'Data, Item, Rua, Empilhador, Tipo de quebra (motivo) e Apontador', D.forms, D.importado.forms)}
    </div>
    ${Q.length ? cartao('Ligação entre as bases', `<div class="cartao-corpo">
      <p class="ligacao"><b class="num">${inteiro.format(ligadas)}</b> de <b class="num">${inteiro.format(Q.length)}</b> linhas do WCS têm autorização no Forms (${pct(ligadas, Q.length)}%).</p>
      <p class="secundario">Uma linha do WCS é <b>autorizada</b> quando existe resposta no Forms com o mesmo item e a mesma rua (endereço da quebra), preenchida no mesmo dia ou até as ${String(MADRUGADA_ATE).padStart(2, '0')}h do dia seguinte. Autorizada não conta como quebra. Também não conta quando o endereço da quebra é igual ao recomendado. O que sobra, sem autorização, é a <b>quebra de FEFO</b>.</p>
    </div>`) : ''}
    <div class="perigo-zona"><button class="btn perigo" data-fefo-acao="apagar">Apagar dados do FEFO</button></div>`;
}

/** Descobre pelas colunas se a planilha é do WCS ou do Forms. */
function reconhecer(linhas, nome) {
  try { return { base: 'wcs', registros: lerWcs(linhas) }; } catch { /* não é o WCS */ }
  try { return { base: 'forms', registros: lerForms(linhas) }; } catch { /* nem o Forms */ }
  throw new Error(`Não reconheci "${nome}". A planilha do WCS precisa ter Código, Endereço da Quebra e Usuário; a do Forms, Item, Rua, Empilhador e Tipo de quebra.`);
}

/** Texto copiado do Excel (colunas separadas por tabulação) → linhas no mesmo formato do .xlsx. */
function lerColado(texto) {
  const linhas = [];
  let linha = [], campo = '', aspas = false;
  for (let i = 0; i < texto.length; i++) {
    const ch = texto[i];
    if (aspas) {
      if (ch === '"' && texto[i + 1] === '"') { campo += '"'; i++; }
      else if (ch === '"') aspas = false;
      else campo += ch;
    } else if (ch === '"' && campo === '') aspas = true;
    else if (ch === '\t') { linha.push(campo); campo = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && texto[i + 1] === '\n') i++;
      linha.push(campo); linhas.push(linha); linha = []; campo = '';
    } else campo += ch;
  }
  if (campo || linha.length) { linha.push(campo); linhas.push(linha); }
  const letra = i => (i >= 26 ? letra(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + (i % 26));
  return linhas.map(l => Object.fromEntries(l.map((v, i) => [letra(i), v.replace(/\s+/g, ' ').trim()]).filter(([, v]) => v)))
    .filter(l => Object.keys(l).length);
}

/** Lê uma ou mais planilhas (arquivos ou texto colado), guarda e já mostra o painel. */
async function importar(fontes) {
  if (!fontes.length) return;
  const status = document.body.appendChild(Object.assign(document.createElement('div'), { className: 'lendo', textContent: 'Lendo planilhas…' }));
  try {
    const d = lerFefo();
    const feito = [];
    for (const f of fontes) {
      const linhas = f.texto != null ? lerColado(f.texto) : await lerPlanilha(f.arquivo);
      const { base, registros } = reconhecer(linhas, f.nome);
      if (!registros.length) throw new Error(`"${f.nome}" não tem nenhuma linha com dados.`);
      const novos = base === 'wcs' ? importarWcs(d, registros, f.nome) : importarForms(d, registros, f.nome);
      feito.push(`${base === 'wcs' ? 'WCS' : 'Forms'}: ${plural(registros.length, 'linha', 'linhas')} (${plural(novos, 'nova', 'novas')})`);
    }
    gravarFefo(d);
    filtro.dia = null; filtro.colab = ''; filtro.motivo = ''; filtro.busca = '';
    recarregar();
    if (location.hash === '#fefo') renderPainel(); else location.hash = '#fefo';
    aviso(feito.join(' · '));
  } catch (e) { aviso(e.message, true); }
  finally { status.remove(); }
}
const ehPlanilha = f => /\.xlsx$/i.test(f.name) || f.type.includes('spreadsheetml');
const naFefo = () => location.hash.startsWith('#fefo');

/* ---------- texto e imagem para o grupo ---------- */
function textoGrupo() {
  const r = resumo();
  const [lider, nLider] = r.porColab[0] || ['—', 0];
  const l = [`*Quebra de FEFO · ${r.periodo}*`];
  if (filtro.colab) l.push(`Colaborador: ${filtro.colab}`);
  l.push('', `Quebras de FEFO: *${inteiro.format(r.total)}*`);
  if (!filtro.colab) l.push(`Mais quebras: *${lider}* (${inteiro.format(nLider)})`);
  l.push(`Sem autorização no Forms: ${pct(r.total, r.retiradas)}% das ${inteiro.format(r.retiradas)} retiradas fora do FEFO`, `Autorizadas no Forms: ${inteiro.format(r.autorizadas)}`);
  l.push('', r.umDia ? '*Por hora*' : '*Por dia*', ...r.porTempo.map(([t, n]) => `${t}: ${inteiro.format(n)}`));
  if (r.porMotivo.length) l.push('', '*Motivos das autorizadas*', ...r.porMotivo.map(([m, n]) => `• ${m}: ${inteiro.format(n)}`));
  if (!filtro.colab) l.push('', '*Colaboradores*', ...r.porColab.slice(0, 10).map(([c, n], i) => `${i + 1}. ${c}: ${inteiro.format(n)}`));
  return l.join('\n');
}

/** Desenha o painel em uma imagem (PNG) para mandar no WhatsApp. */
async function imagemPainel() {
  const r = resumo();
  const [lider, nLider] = r.porColab[0] || ['—', 0];
  const W = 1080, P = 56, FONTE = '"Segoe UI", system-ui, sans-serif';
  const COR = { fundo: '#f4f5f7', cartao: '#ffffff', borda: '#e4e6eb', texto: '#16181d', t2: '#5b616e', t3: '#8a909c',
    pri: '#1f5eff', pri2: '#eaf0ff', ok: '#1f8a4c', perigo: '#c22a2a', alerta: '#e08a00', trilho: '#eef0f3' };
  const colabs = r.porColab.slice(0, 10);
  const alturaBarras = n => 70 + Math.max(1, n) * 46;
  const H = P + 110 + 170 + 30 + 330 + 30 + (r.porMotivo.length ? alturaBarras(r.porMotivo.length) + 30 : 0) + alturaBarras(colabs.length) + 70;
  const cv = Object.assign(document.createElement('canvas'), { width: W, height: H });
  const c = cv.getContext('2d');
  const fonte = (px, peso = 400) => { c.font = `${peso} ${px}px ${FONTE}`; };
  const caixa = (x, y, w, h, cor = COR.cartao, raio = 18) => {
    c.fillStyle = cor; c.beginPath(); c.roundRect(x, y, w, h, raio); c.fill();
    if (cor === COR.cartao) { c.strokeStyle = COR.borda; c.lineWidth = 2; c.stroke(); }
  };
  const corta = (t, max) => { let s = t; while (c.measureText(s).width > max && s.length > 1) s = s.slice(0, -1); return s === t ? t : s.trimEnd() + '…'; };

  c.fillStyle = COR.fundo; c.fillRect(0, 0, W, H);
  let y = P;
  fonte(44, 700); c.fillStyle = COR.texto; c.fillText('Quebra de FEFO', P, y + 40);
  fonte(26); c.fillStyle = COR.t2;
  c.fillText(`${r.periodo}${filtro.colab ? ' · ' + filtro.colab : ''}`, P, y + 82);
  y += 110;

  // indicadores
  const kw = (W - 2 * P - 2 * 20) / 3;
  [['Quebras de FEFO', inteiro.format(r.total), `${pct(r.total, r.retiradas)}% sem autorização`, COR.perigo],
   ['Mais quebras', lider, `${plural(nLider)} · ${pct(nLider, r.total)}%`, COR.alerta],
   ['Autorizadas no Forms', inteiro.format(r.autorizadas), 'não contam como quebra', COR.ok]]
    .forEach(([rot, valor, sub, cor], i) => {
      const x = P + i * (kw + 20);
      caixa(x, y, kw, 150);
      c.fillStyle = cor; c.beginPath(); c.arc(x + 30, y + 38, 7, 0, 7); c.fill();
      fonte(22, 600); c.fillStyle = COR.t2; c.fillText(corta(rot, kw - 70), x + 46, y + 46);
      const grande = i !== 1;
      fonte(grande ? 52 : 27, 700); c.fillStyle = COR.texto;
      if (grande || c.measureText(valor).width <= kw - 48) c.fillText(valor, x + 24, y + (grande ? 106 : 96));
      else {   // nome comprido: duas linhas
        const p = valor.split(' ');
        let i = 1;
        while (i < p.length && c.measureText(p.slice(0, i + 1).join(' ')).width <= kw - 48) i++;
        c.fillText(p.slice(0, i).join(' '), x + 24, y + 80);
        c.fillText(corta(p.slice(i).join(' '), kw - 48), x + 24, y + 110);
      }
      fonte(21); c.fillStyle = COR.t3; c.fillText(corta(sub, kw - 48), x + 24, y + 132);
    });
  y += 170 + 30 - 20;

  // colunas por dia / hora
  caixa(P, y, W - 2 * P, 330);
  fonte(26, 650); c.fillStyle = COR.texto; c.fillText(r.umDia ? 'Quebras de FEFO por hora' : 'Quebras de FEFO por dia', P + 28, y + 46);
  const itens = r.porTempo, max = Math.max(1, ...itens.map(i => i[1]));
  const areaX = P + 28, areaW = W - 2 * P - 56, base = y + 290, alt = 190;
  const passo = areaW / Math.max(1, itens.length), bw = Math.min(70, passo * 0.62);
  itens.forEach(([rot, n], i) => {
    const h = n ? Math.max(4, (n / max) * alt) : 0, x = areaX + i * passo + (passo - bw) / 2;
    c.fillStyle = COR.perigo; c.beginPath(); c.roundRect(x, base - h, bw, h, [8, 8, 0, 0]); c.fill();
    c.textAlign = 'center';
    fonte(itens.length > 16 ? 17 : 22, 650); c.fillStyle = COR.texto; c.fillText(inteiro.format(n), x + bw / 2, base - h - 10);
    fonte(itens.length > 16 ? 16 : 20); c.fillStyle = COR.t2; c.fillText(rot, x + bw / 2, base + 28);
    c.textAlign = 'left';
  });
  y += 330 + 30;

  const barras = (titulo, lista, corDe, total) => {
    const h = alturaBarras(lista.length);
    caixa(P, y, W - 2 * P, h);
    fonte(26, 650); c.fillStyle = COR.texto; c.fillText(titulo, P + 28, y + 46);
    const mx = Math.max(1, ...lista.map(i => i[1]));
    const rotW = 330, trX = P + 28 + rotW + 16, trW = W - 2 * P - 56 - rotW - 16 - 130;
    lista.forEach(([nome, n], i) => {
      const ly = y + 84 + i * 46;
      fonte(22); c.fillStyle = COR.texto; c.fillText(corta(nome, rotW), P + 28, ly + 8);
      c.fillStyle = COR.trilho; c.beginPath(); c.roundRect(trX, ly - 8, trW, 16, 8); c.fill();
      c.fillStyle = corDe(nome); c.beginPath(); c.roundRect(trX, ly - 8, Math.max(16, (n / mx) * trW), 16, 8); c.fill();
      c.textAlign = 'right';
      fonte(22, 700); c.fillStyle = COR.texto; c.fillText(inteiro.format(n), W - P - 90, ly + 8);
      fonte(20); c.fillStyle = COR.t3; c.fillText(`${pct(n, total)}%`, W - P - 28, ly + 8);
      c.textAlign = 'left';
    });
    y += h + 30;
  };
  barras(r.porColab.length > 10 ? 'Colaboradores (10 com mais quebras)' : 'Quebras por colaborador', colabs, () => COR.perigo, r.total);
  if (r.porMotivo.length) barras('Motivos das autorizadas', r.porMotivo, () => COR.ok, r.autorizadas);

  fonte(19); c.fillStyle = COR.t3; c.fillText(atualizacao(), P, H - 34);
  return new Promise(ok => cv.toBlob(ok, 'image/png'));
}
const nomeImagem = () => `quebra-fefo-${filtro.dia || 'periodo'}.png`;

/* ---------- eventos ---------- */
function eventos() {
  main.addEventListener('change', e => {
    const k = e.target.dataset.fefoFiltro;
    if (!k || k === 'busca') return;
    filtro[k] = e.target.value;
    limiteLista = 300;
    if (location.hash === '#fefo') renderPainel(); else renderQuebras();
  });
  main.addEventListener('input', e => {
    if (e.target.dataset.fefoFiltro !== 'busca') return;
    filtro.busca = e.target.value;
    limiteLista = 300;
    atualizarLista();
  });
  // escolher arquivos (pode marcar as duas planilhas juntas)
  const escolher = Object.assign(document.createElement('input'), {
    type: 'file', multiple: true, hidden: true, accept: '.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  document.body.append(escolher);
  escolher.addEventListener('change', () => {
    const arquivos = [...escolher.files];
    escolher.value = '';
    importar(arquivos.map(arquivo => ({ arquivo, nome: arquivo.name })));
  });
  main.addEventListener('keydown', e => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.zona-envio')) { e.preventDefault(); escolher.click(); }
  });

  // arrastar e soltar em qualquer tela do FEFO
  let arrastando = 0;
  const temArquivo = e => [...(e.dataTransfer?.types || [])].includes('Files');
  document.addEventListener('dragenter', e => { if (naFefo() && temArquivo(e)) { arrastando++; document.body.classList.add('soltando'); } });
  document.addEventListener('dragleave', () => { if (arrastando && --arrastando === 0) document.body.classList.remove('soltando'); });
  document.addEventListener('dragover', e => { if (naFefo() && temArquivo(e)) e.preventDefault(); });
  document.addEventListener('drop', e => {
    if (!naFefo() || !temArquivo(e)) return;
    e.preventDefault();
    arrastando = 0; document.body.classList.remove('soltando');
    const arquivos = [...e.dataTransfer.files];
    const validos = arquivos.filter(ehPlanilha);
    if (!validos.length) { aviso('Solte arquivos .xlsx (planilha do WCS ou do Forms).', true); return; }
    importar(validos.map(arquivo => ({ arquivo, nome: arquivo.name })));
  });

  // colar (Ctrl+V): células copiadas do Excel ou arquivos copiados no Explorer
  document.addEventListener('paste', e => {
    if (!naFefo() || e.target.closest?.('input, textarea, select')) return;
    const arquivos = [...(e.clipboardData?.files || [])].filter(ehPlanilha);
    if (arquivos.length) { e.preventDefault(); importar(arquivos.map(arquivo => ({ arquivo, nome: arquivo.name }))); return; }
    const texto = e.clipboardData?.getData('text/plain') || '';
    if (!texto.includes('\t')) { if (texto.trim()) aviso('Copie as células da planilha (com o cabeçalho) e cole aqui.', true); return; }
    e.preventDefault();
    importar([{ texto, nome: 'dados colados' }]);
  });

  main.addEventListener('click', async e => {
    const b = e.target.closest('[data-fefo-acao]');
    if (!b) return;
    const acao = b.dataset.fefoAcao;
    try {
      if (acao === 'subir') escolher.click();
      if (acao === 'mais') { limiteLista = Infinity; atualizarLista(); }
      if (acao === 'apagar') {
        if (!confirm('Apagar todas as quebras e respostas do Forms guardadas neste navegador?')) return;
        apagarFefo(); filtro.dia = null; recarregar(); renderImportar(); aviso('Dados do FEFO apagados.');
      }
      if (acao === 'copiar-texto') { await copiarTexto(textoGrupo()); aviso('Texto copiado. Agora é só colar no grupo.'); }
      if (acao === 'baixar-imagem') {
        const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(await imagemPainel()), download: nomeImagem() });
        a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
        aviso('Imagem salva na pasta Downloads.');
      }
      if (acao === 'copiar-imagem') {
        if (!window.ClipboardItem || !navigator.clipboard?.write) throw new Error('Este navegador não copia imagens. Use "Baixar imagem".');
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': imagemPainel() })]);
        aviso('Imagem copiada. Cole (Ctrl+V) no grupo do WhatsApp.');
      }
      if (acao === 'compartilhar') {
        const arq = new File([await imagemPainel()], nomeImagem(), { type: 'image/png' });
        await navigator.share({ files: [arq], title: 'Quebra de FEFO' });
      }
    } catch (err) { if (err.name !== 'AbortError') aviso(err.message, true); }
  });
}

export const ABAS_FEFO = { fefo: renderPainel, 'fefo-quebras': renderQuebras, 'fefo-importar': renderImportar };
export function iniciarFefo(opcoes) {
  ({ main, aviso, copiarTexto } = opcoes);
  recarregar();
  eventos();
}
export const recarregarFefo = recarregar;
