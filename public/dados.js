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
      return d;
    }
  } catch { /* dados corrompidos: começa vazio */ }
  return vazio();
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
  d.aparelhos = d.aparelhos.filter(x => x.id !== a.id);
  const removidas = new Set(d.manutencoes.filter(m => m.aparelho_id === a.id).map(m => m.id));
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
  Object.assign(m, { entrada, saida, custo, obs: txt(body.obs) });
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

/* ---------- orçamentos (passados pela TI antes de devolver os aparelhos) ---------- */
function lerOrcamento(d, b, atual) {
  const dataOrc = data(b.data, 'data do orçamento');
  const ids = [...new Set((Array.isArray(b.manutencoes) ? b.manutencoes : [b.manutencoes]).filter(x => x != null && x !== '').map(Number))];
  if (!ids.length) throw new Erro('Marque pelo menos um aparelho para o orçamento.');
  for (const id of ids) {
    const m = buscaManut(d, id);
    const jaEstava = atual?.manutencoes.includes(id);
    if (m.saida && !jaEstava) throw new Erro('Só entram no orçamento aparelhos que ainda estão na TI.');
    const outro = d.orcamentos.find(o => o.id !== atual?.id && o.manutencoes.includes(id));
    if (outro) {
      const a = d.aparelhos.find(x => x.id === m.aparelho_id);
      throw new Erro(`O aparelho ${a?.identificacao ?? ''} já está no orçamento de ${outro.data.split('-').reverse().join('/')}.`);
    }
  }
  let valor;
  try { valor = lerCusto(b.valor); } catch { throw new Erro('Informe o valor do orçamento.'); }
  return { data: dataOrc, valor, manutencoes: ids, obs: txt(b.obs) };
}
const buscaOrc = (d, id) => {
  const o = d.orcamentos.find(x => x.id === Number(id));
  if (!o) throw new Erro('Orçamento não encontrado.');
  return o;
};

rota('POST', '/api/orcamentos', (d, body) => {
  const o = { id: proxId(d.orcamentos), ...lerOrcamento(d, body) };
  d.orcamentos.push(o);
  return { id: o.id };
});
rota('PUT', '/api/orcamentos/:id', (d, body, p) => {
  const o = buscaOrc(d, p.id);
  Object.assign(o, lerOrcamento(d, body, o));
  return { ok: true };
});
rota('DELETE', '/api/orcamentos/:id', (d, body, p) => {
  const o = buscaOrc(d, p.id);
  d.orcamentos = d.orcamentos.filter(x => x.id !== o.id);
  return { ok: true };
});

/** Executa uma "rota" sobre os dados do navegador. Só grava se tudo der certo (como uma transação). */
export async function api(metodo, url, corpo = {}) {
  const caminho = url.split('?')[0];
  for (const r of rotas) {
    const m = r.metodo === metodo && caminho.match(r.re);
    if (!m) continue;
    const d = ler();
    const res = r.fn(d, corpo || {}, m.groups || {});
    if (metodo !== 'GET') gravar(d);
    return res;
  }
  throw new Error('Rota não encontrada.');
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
  gravar({ versao: 1, operacoes: d.operacoes, aparelhos: d.aparelhos, manutencoes: d.manutencoes,
    orcamentos: Array.isArray(d.orcamentos) ? d.orcamentos : [] });
  // backups antigos não têm o FEFO: nesse caso os dados do FEFO deste navegador ficam como estão
  const temFefo = d.fefo && Array.isArray(d.fefo.wcs) && Array.isArray(d.fefo.forms);
  if (temFefo) gravarFefo({ versao: 1, importado: {}, ...d.fefo });
  return { aparelhos: d.aparelhos.length, quebras: temFefo ? d.fefo.wcs.length : null };
}
