// Dados guardados no próprio navegador (localStorage). Mesmas regras do antigo servidor,
// para o site funcionar como página estática (ex.: Vercel), sem banco de dados.

import { lerFefo, gravarFefo } from './fefo-dados.js';

const CHAVE = 'controle-aparelhos-v1';
export const TIPOS = ['Tablet', 'Celular'];
export const VINCULOS = ['Corporativo', 'Pessoal'];
export const DEFEITOS = ['Tela quebrada', 'Amassado', 'Com senha', 'Outros'];

const OPERACOES_INICIAIS = [['Recarga', 1], ['Carregamento das 10h', 1], ['Carregamento', 1],
  ['Linha de produção', 0], ['Apontadores', 0], ['Inteligência', 0]]
  .map(([nome, cel], i) => ({ id: i + 1, nome, aceita_celular: cel, nec_tablet: 0, nec_celular: 0, ordem: i }));

const vazio = () => ({ versao: 1, operacoes: structuredClone(OPERACOES_INICIAIS), aparelhos: [], manutencoes: [], orcamentos: [] });

function ler() {
  try {
    const d = JSON.parse(localStorage.getItem(CHAVE));
    if (d && Array.isArray(d.aparelhos) && Array.isArray(d.operacoes) && Array.isArray(d.manutencoes)) {
      if (!Array.isArray(d.orcamentos)) d.orcamentos = [];
      if (d.orcamentos.length) orcamentosParaValor(d);
      return d;
    }
  } catch { /* dados corrompidos: começa vazio */ }
  return vazio();
}

/**
 * Antes havia "orçamentos" separados, com vários aparelhos. Agora o valor gasto fica na própria
 * manutenção: cada aparelho do orçamento recebe a sua parte (valor dividido igualmente).
 */
function orcamentosParaValor(d) {
  for (const o of d.orcamentos) {
    const ms = (o.manutencoes || []).map(id => d.manutencoes.find(m => m.id === id)).filter(Boolean);
    if (!ms.length) continue;
    const parte = Math.round((Number(o.valor) / ms.length) * 100) / 100;
    for (const m of ms) {
      m.valor = parte;
      if (!m.saida && o.obs && !String(m.obs || '').includes(o.obs)) m.obs = [m.obs, o.obs].filter(Boolean).join(' · ');
    }
  }
  d.orcamentos = [];
}
function gravar(d) { localStorage.setItem(CHAVE, JSON.stringify(d)); }

/* ---------- helpers ---------- */
class Erro extends Error {}
const txt = v => (v == null ? '' : String(v).trim());
const hoje = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const proxId = lista => lista.reduce((m, x) => Math.max(m, x.id), 0) + 1;
function data(v, campo) {
  const s = txt(v);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(s))) throw new Erro(`Informe a ${campo}.`);
  if (s > hoje()) throw new Erro(`A ${campo} não pode ser no futuro.`);
  return s;
}
function buscaAparelho(d, id) {
  const a = d.aparelhos.find(x => x.id === Number(id));
  if (!a) throw new Erro('Aparelho não encontrado.');
  return a;
}
function buscaManut(d, id) {
  const m = d.manutencoes.find(x => x.id === Number(id));
  if (!m) throw new Erro('Manutenção não encontrada.');
  return m;
}
function lerDefeito(b) {
  const defeito = txt(b.defeito);
  if (!DEFEITOS.includes(defeito)) throw new Erro('Escolha o tipo de dano.');
  const defeito_obs = txt(b.defeito_obs);
  if (defeito === 'Outros' && !defeito_obs) throw new Erro('Descreva o problema.');
  return { defeito, defeito_obs };
}
function lerCusto(v) {
  const bruto = txt(v).replace(/^R\$\s*/i, '');
  const s = bruto.includes(',') ? bruto.replace(/\./g, '').replace(',', '.') : bruto;   // "1.234,56" ou "350.5"
  const n = s === '' ? NaN : Number(s);
  if (!Number.isFinite(n) || n < 0) throw new Erro('Informe o custo da manutenção (use 0 se não houve custo).');
  return Math.round(n * 100) / 100;
}

/** Valida os campos de um aparelho. Se estiver na TI, a situação e o defeito não mudam por aqui. */
function lerAparelho(d, b, atual) {
  const identificacao = txt(b.identificacao);
  if (!identificacao) throw new Erro('Informe a identificação (patrimônio, IMEI ou nº de série).');
  const repetido = d.aparelhos.find(x => x.identificacao.toLowerCase() === identificacao.toLowerCase() && x.id !== atual?.id);
  if (repetido) throw new Erro('Já existe um aparelho com essa identificação.');
  const tipo = txt(b.tipo);
  if (!TIPOS.includes(tipo)) throw new Erro('Escolha se é tablet ou celular.');

  let operacao_id = null;
  if (b.operacao_id != null && b.operacao_id !== '') {
    const op = d.operacoes.find(o => o.id === Number(b.operacao_id));
    if (!op) throw new Erro('Operação não encontrada.');
    if (tipo === 'Celular' && !op.aceita_celular) throw new Erro(`A operação ${op.nome} não usa celular.`);
    operacao_id = op.id;
  }

  let vinculo = null;
  if (tipo === 'Tablet') {
    vinculo = txt(b.vinculo);
    if (!VINCULOS.includes(vinculo)) throw new Erro('Escolha se o tablet é corporativo ou pessoal.');
  }

  let situacao, defeito = null, defeito_obs = '';
  if (atual?.situacao === 'Na TI') {
    ({ situacao, defeito, defeito_obs } = atual);
  } else {
    situacao = txt(b.situacao) || 'Funcionando';
    if (situacao === 'Danificado') ({ defeito, defeito_obs } = lerDefeito(b));
    else if (situacao !== 'Funcionando') throw new Erro('Para mandar para a TI, use "Enviar para TI".');
  }
  return { identificacao, tipo, operacao_id, vinculo, situacao, defeito, defeito_obs, responsavel: txt(b.responsavel), obs: txt(b.obs) };
}

/* ---------- rotas (mesmos caminhos da antiga API) ---------- */
const comparaTexto = (a, b) => a.localeCompare(b, 'pt-BR', { sensitivity: 'base', numeric: true });
const rotas = [];
const rota = (metodo, padrao, fn) =>
  rotas.push({ metodo, re: new RegExp('^' + padrao.replace(/:(\w+)/g, '(?<$1>\\d+)') + '$'), fn });

rota('GET', '/api/estado', d => ({
  hoje: hoje(),
  defeitos: DEFEITOS,
  operacoes: [...d.operacoes].sort((a, b) => a.ordem - b.ordem || comparaTexto(a.nome, b.nome)),
  aparelhos: [...d.aparelhos].sort((a, b) => comparaTexto(b.tipo, a.tipo) || comparaTexto(a.identificacao, b.identificacao)),
  manutencoes: [...d.manutencoes].sort((a, b) =>
    (b.entrada == null) - (a.entrada == null) || (b.entrada || '').localeCompare(a.entrada || '') || b.id - a.id),
  orcamentos: [...d.orcamentos].sort((a, b) => b.data.localeCompare(a.data) || b.id - a.id),
}));

rota('POST', '/api/aparelhos', (d, body) => {
  const a = { id: proxId(d.aparelhos), ...lerAparelho(d, body), criado_em: new Date().toISOString() };
  d.aparelhos.push(a);
  return { id: a.id };
});

rota('PUT', '/api/aparelhos/:id', (d, body, p) => {
  const atual = buscaAparelho(d, p.id);
  Object.assign(atual, lerAparelho(d, body, atual));
  return { ok: true };
});

rota('DELETE', '/api/aparelhos/:id', (d, body, p) => {
  const a = buscaAparelho(d, p.id);
  const manuts = d.manutencoes.filter(m => m.aparelho_id === a.id);
  const removidas = new Set(manuts.map(m => m.id));
  paraLixeira({
    tipo: 'aparelho',
    titulo: `${a.tipo} ${a.identificacao}`,
    detalhe: [a.situacao, manuts.length ? `${manuts.length} manutenç${manuts.length === 1 ? 'ão' : 'ões'}` : ''].filter(Boolean).join(' · '),
    aparelho: structuredClone(a),
    manutencoes: structuredClone(manuts),
    orcamentos: structuredClone(d.orcamentos.filter(o => o.manutencoes.some(id => removidas.has(id)))),
  });
  d.aparelhos = d.aparelhos.filter(x => x.id !== a.id);
  d.manutencoes = d.manutencoes.filter(m => !removidas.has(m.id));
  d.orcamentos.forEach(o => { o.manutencoes = o.manutencoes.filter(id => !removidas.has(id)); });
  d.orcamentos = d.orcamentos.filter(o => o.manutencoes.length);
  return { ok: true };
});

rota('POST', '/api/aparelhos/:id/enviar-ti', (d, body, p) => {
  const a = buscaAparelho(d, p.id);
  if (a.situacao === 'Na TI') throw new Erro('Este aparelho já está na TI.');
  const entrada = data(body.entrada, 'data de entrada na TI');
  const { defeito, defeito_obs } = lerDefeito(body);
  d.manutencoes.push({ id: proxId(d.manutencoes), aparelho_id: a.id, defeito, defeito_obs, entrada,
    saida: null, custo: null, resultado: null, obs: txt(body.obs) });
  Object.assign(a, { situacao: 'Na TI', defeito, defeito_obs });
  return { ok: true };
});

rota('POST', '/api/manutencoes/:id/retorno', (d, body, p) => {
  const m = buscaManut(d, p.id);
  if (m.saida) throw new Erro('Esta manutenção já foi encerrada.');
  const saida = data(body.saida, 'data de saída da TI');
  if (m.entrada && saida < m.entrada) throw new Erro('A saída não pode ser antes da entrada.');
  const custo = lerCusto(body.custo);
  const resultado = txt(body.resultado);
  if (!['Consertado', 'Sem conserto'].includes(resultado)) throw new Erro('Diga se o aparelho voltou consertado.');
  Object.assign(m, { saida, custo, resultado, obs: txt(body.obs) || m.obs });
  const a = d.aparelhos.find(x => x.id === m.aparelho_id);
  if (a) Object.assign(a, resultado === 'Consertado'
    ? { situacao: 'Funcionando', defeito: null, defeito_obs: '' }
    : { situacao: 'Danificado' });
  return { ok: true };
});

/** Corrige datas, custo e observação de uma manutenção já registrada. */
rota('PUT', '/api/manutencoes/:id', (d, body, p) => {
  const m = buscaManut(d, p.id);
  const entrada = data(body.entrada, 'data de entrada na TI');
  let saida = null, custo = null;
  if (m.saida) {
    saida = data(body.saida, 'data de saída da TI');
    if (saida < entrada) throw new Erro('A saída não pode ser antes da entrada.');
    custo = lerCusto(body.custo);
  }
  // enquanto está na TI, o valor gasto pode ser lançado ou corrigido (vazio = sem valor)
  const valor = m.saida || body.valor === undefined ? m.valor ?? null : lerValor(body.valor);
  Object.assign(m, { entrada, saida, custo, valor, obs: txt(body.obs) });
  return { ok: true };
});

/** Valor gasto durante a manutenção: só registro, o aparelho continua na TI. */
function lerValor(v) {
  if (txt(v) === '') return null;
  try { return lerCusto(v); } catch { throw new Erro('Valor inválido. Use, por exemplo, 150,00.'); }
}
rota('POST', '/api/manutencoes/valor', (d, body) => {
  const ids = [...new Set((Array.isArray(body.manutencoes) ? body.manutencoes : [body.manutencoes]).filter(x => x != null && x !== '').map(Number))];
  if (!ids.length) throw new Erro('Marque pelo menos um aparelho.');
  const ms = ids.map(id => buscaManut(d, id));
  if (ms.some(m => m.saida)) throw new Erro('Só dá para lançar valor em aparelhos que ainda estão na TI.');
  const valor = lerValor(body.valor);
  if (valor == null) throw new Erro('Informe o valor.');
  const parte = body.modo === 'dividir' ? Math.round((valor / ms.length) * 100) / 100 : valor;
  ms.forEach(m => { m.valor = parte; });
  return { ok: true };
});

rota('PUT', '/api/operacoes/:id', (d, body, p) => {
  const op = d.operacoes.find(o => o.id === Number(p.id));
  if (!op) throw new Erro('Operação não encontrada.');
  const num = (v, atual) => {
    if (v === undefined) return atual;
    const n = Number(v);
    if (!Number.isInteger(n) || n < 0) throw new Erro('A necessidade deve ser um número inteiro, 0 ou maior.');
    return n;
  };
  op.nec_tablet = num(body.nec_tablet, op.nec_tablet);
  op.nec_celular = op.aceita_celular ? num(body.nec_celular, op.nec_celular) : 0;
  return { ok: true };
});

/** Executa uma "rota" sobre os dados do navegador. Só grava se tudo der certo (como uma transação). */
export async function api(metodo, url, corpo = {}) {
  const caminho = url.split('?')[0];
  for (const r of rotas) {
    const m = r.metodo === metodo && caminho.match(r.re);
    if (!m) continue;
    const d = ler();
    lixoPendente = [];
    const res = r.fn(d, corpo || {}, m.groups || {});
    if (metodo !== 'GET') {
      copiaDiaria();             // guarda como estava antes da primeira mudança do dia
      gravar(d);
      if (lixoPendente.length) gravarLixeira([...lixoPendente, ...lerLixeira()]);
    }
    lixoPendente = [];
    return res;
  }
  throw new Error('Rota não encontrada.');
}

/* ---------- lixeira: o que foi excluído fica guardado por 30 dias ---------- */
const CHAVE_LIXEIRA = 'controle-aparelhos-lixeira-v1';
const DIAS_LIXEIRA = 30;
let lixoPendente = [];
const paraLixeira = item => lixoPendente.push({ id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, excluido_em: new Date().toISOString(), ...item });
/** Grava no localStorage; se faltar espaço, vai tirando o item mais antigo da lista. */
function gravarLista(chave, lista) {
  for (let l = lista; ; l = l.slice(0, -1)) {
    try { localStorage.setItem(chave, JSON.stringify(l)); return; }
    catch { if (l.length <= 1) return; }
  }
}
function lerLixeira() {
  let l;
  try { l = JSON.parse(localStorage.getItem(CHAVE_LIXEIRA)); } catch { l = null; }
  if (!Array.isArray(l)) return [];
  const limite = Date.now() - DIAS_LIXEIRA * 864e5;
  return l.filter(x => Date.parse(x.excluido_em) >= limite);
}
const gravarLixeira = l => gravarLista(CHAVE_LIXEIRA, l);

/** Itens da lixeira, mais recentes primeiro, com a data em que somem. */
export function listarLixeira() {
  return lerLixeira()
    .sort((a, b) => b.excluido_em.localeCompare(a.excluido_em))
    .map(x => ({ id: x.id, tipo: x.tipo, titulo: x.titulo, detalhe: x.detalhe, excluido_em: x.excluido_em,
      expira_em: new Date(Date.parse(x.excluido_em) + DIAS_LIXEIRA * 864e5).toISOString() }));
}

/** Usa o id antigo se ainda estiver livre; senão, o próximo número. */
const idLivre = (lista, id) => (lista.some(x => x.id === id) ? proxId(lista) : id);
/** Ids de manutenção que existem e não estão em outro orçamento. */
const manutsLivres = (d, ids, orcId) => ids.filter(id => d.manutencoes.some(m => m.id === id) &&
  !d.orcamentos.some(o => o.id !== orcId && o.manutencoes.includes(id)));

export function restaurarDaLixeira(itemId) {
  const lixo = lerLixeira();
  const item = lixo.find(x => x.id === itemId);
  if (!item) throw new Erro('Este item não está mais na lixeira.');
  const d = ler();
  let msg;
  if (item.tipo === 'aparelho') {
    const a = item.aparelho;
    if (d.aparelhos.some(x => x.identificacao.toLowerCase() === a.identificacao.toLowerCase()))
      throw new Erro(`Já existe um aparelho ${a.identificacao} cadastrado. Exclua ou renomeie o atual antes de restaurar.`);
    const novoA = { ...a, id: idLivre(d.aparelhos, a.id) };
    if (novoA.operacao_id != null && !d.operacoes.some(o => o.id === novoA.operacao_id)) novoA.operacao_id = null;
    d.aparelhos.push(novoA);
    const mapa = new Map();
    for (const m of item.manutencoes) {
      const nova = { ...m, id: idLivre(d.manutencoes, m.id), aparelho_id: novoA.id };
      mapa.set(m.id, nova.id);
      d.manutencoes.push(nova);
    }
    for (const o of item.orcamentos) {
      const voltam = o.manutencoes.filter(id => mapa.has(id)).map(id => mapa.get(id));
      const atual = d.orcamentos.find(x => x.id === o.id && x.data === o.data && x.valor === o.valor);
      if (atual) {
        atual.manutencoes.push(...manutsLivres(d, voltam, atual.id).filter(id => !atual.manutencoes.includes(id)));
      } else {
        const novoId = idLivre(d.orcamentos, o.id);
        const ids = manutsLivres(d, o.manutencoes.map(id => mapa.get(id) ?? id), novoId);
        if (ids.length) d.orcamentos.push({ ...o, id: novoId, manutencoes: ids });
      }
    }
    msg = `${a.tipo} ${a.identificacao} restaurado`;
  } else if (item.tipo === 'orcamento') {
    const o = item.orcamento;
    const novoId = idLivre(d.orcamentos, o.id);
    const ids = manutsLivres(d, o.manutencoes, novoId);
    if (!ids.length) throw new Erro('Os aparelhos deste orçamento não existem mais ou já estão em outro orçamento.');
    d.orcamentos.push({ ...o, id: novoId, manutencoes: ids });
    const fora = o.manutencoes.length - ids.length;
    msg = `Orçamento restaurado${fora ? ` (${fora} aparelho${fora === 1 ? '' : 's'} ficou de fora: não existe mais ou já está em outro orçamento)` : ''}`;
  } else throw new Erro('Item desconhecido.');
  copiaDiaria();
  gravar(d);
  gravarLixeira(lixo.filter(x => x.id !== itemId));
  return msg;
}

export function apagarDaLixeira(itemId) {
  gravarLixeira(itemId == null ? [] : lerLixeira().filter(x => x.id !== itemId));
}

/* ---------- cópias automáticas: uma por dia, dos últimos 7 dias ---------- */
const CHAVE_COPIAS = 'controle-aparelhos-copias-v1';
const DIAS_COPIAS = 7, MAX_EXTRAS = 3;
function lerCopias() {
  let l;
  try { l = JSON.parse(localStorage.getItem(CHAVE_COPIAS)); } catch { l = null; }
  return Array.isArray(l) ? l.filter(c => c && c.dados && Array.isArray(c.dados.aparelhos)) : [];
}
/** Guarda uma cópia dos dados atuais. motivo 'diaria' = uma por dia; os outros são "antes de…". */
function guardarCopia(motivo) {
  const dados = ler();
  if (!dados.aparelhos.length && !dados.manutencoes.length) return;   // nada a guardar
  const nova = { id: `${Date.now()}`, dia: hoje(), criado_em: new Date().toISOString(), motivo, dados };
  const todas = [nova, ...lerCopias()].sort((a, b) => b.criado_em.localeCompare(a.criado_em));
  const diarias = todas.filter(c => c.motivo === 'diaria').slice(0, DIAS_COPIAS);
  const extras = todas.filter(c => c.motivo !== 'diaria').slice(0, MAX_EXTRAS);
  gravarLista(CHAVE_COPIAS, [...diarias, ...extras].sort((a, b) => b.criado_em.localeCompare(a.criado_em)));
}
/** Faz a cópia do dia, se ainda não existir. */
export function copiaDiaria() {
  if (!lerCopias().some(c => c.motivo === 'diaria' && c.dia === hoje())) guardarCopia('diaria');
}
export function listarCopias() {
  return lerCopias().map(c => ({ id: c.id, criado_em: c.criado_em, motivo: c.motivo,
    aparelhos: c.dados.aparelhos.length,
    na_ti: c.dados.manutencoes.filter(m => !m.saida).length }));
}
export function restaurarCopia(id) {
  const c = lerCopias().find(x => x.id === id);
  if (!c) throw new Erro('Cópia não encontrada.');
  guardarCopia('antes-de-restaurar');
  gravar({ versao: 1, operacoes: c.dados.operacoes, aparelhos: c.dados.aparelhos, manutencoes: c.dados.manutencoes,
    orcamentos: Array.isArray(c.dados.orcamentos) ? c.dados.orcamentos : [] });
}
/** A cópia no mesmo formato do "Salvar backup", para baixar como arquivo. */
export function textoCopia(id) {
  const c = lerCopias().find(x => x.id === id);
  if (!c) throw new Erro('Cópia não encontrada.');
  return JSON.stringify({ app: 'controle-aparelhos', gerado_em: c.criado_em, ...c.dados }, null, 1);
}

/* ---------- backup ---------- */
export function exportarBackup() {
  return JSON.stringify({ app: 'controle-aparelhos', gerado_em: new Date().toISOString(), ...ler(), fefo: lerFefo() }, null, 1);
}

export function importarBackup(texto) {
  let d;
  try { d = JSON.parse(texto); } catch { throw new Error('Arquivo inválido: não é um backup do sistema.'); }
  if (!d || !Array.isArray(d.aparelhos) || !Array.isArray(d.operacoes) || !Array.isArray(d.manutencoes))
    throw new Error('Arquivo inválido: não é um backup do sistema.');
  guardarCopia('antes-de-carregar-backup');
  gravar({ versao: 1, operacoes: d.operacoes, aparelhos: d.aparelhos, manutencoes: d.manutencoes,
    orcamentos: Array.isArray(d.orcamentos) ? d.orcamentos : [] });
  // backups antigos não têm o FEFO: nesse caso os dados do FEFO deste navegador ficam como estão
  const temFefo = d.fefo && Array.isArray(d.fefo.wcs) && Array.isArray(d.fefo.forms);
  if (temFefo) gravarFefo({ versao: 1, importado: {}, ...d.fefo });
  return { aparelhos: d.aparelhos.length, quebras: temFefo ? d.fefo.wcs.length : null };
}
