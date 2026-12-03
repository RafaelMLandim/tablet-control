// Controle de tablets e celulares — servidor HTTP + SQLite (sem dependências externas).
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db, TIPOS, VINCULOS, DEFEITOS } from './db.js';

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLICO = path.join(RAIZ, 'public');
const PORT = Number(process.env.PORT) || 3000;

/* ---------- helpers ---------- */
class Erro extends Error { constructor(msg, status = 400) { super(msg); this.status = status; } }
const txt = v => (v == null ? '' : String(v).trim());
const hoje = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
function data(v, campo) {
  const s = txt(v);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(s))) throw new Erro(`Informe a ${campo}.`);
  if (s > hoje()) throw new Erro(`A ${campo} não pode ser no futuro.`);
  return s;
}
function transacao(fn) {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; }
  catch (e) { db.exec('ROLLBACK'); throw e; }
}
const buscaAparelho = id => {
  const a = db.prepare('SELECT * FROM aparelhos WHERE id = ?').get(Number(id));
  if (!a) throw new Erro('Aparelho não encontrado.', 404);
  return a;
};
function lerDefeito(b) {
  const defeito = txt(b.defeito);
  if (!DEFEITOS.includes(defeito)) throw new Erro('Escolha o tipo de dano.');
  const defeito_obs = txt(b.defeito_obs);
  if (defeito === 'Outros' && !defeito_obs) throw new Erro('Descreva o problema.');
  return { defeito, defeito_obs };
}

/** Valida os campos de um aparelho. Se estiver na TI, a situação e o defeito não mudam por aqui. */
function lerAparelho(b, atual) {
  const identificacao = txt(b.identificacao);
  if (!identificacao) throw new Erro('Informe a identificação (patrimônio, IMEI ou nº de série).');
  const tipo = txt(b.tipo);
  if (!TIPOS.includes(tipo)) throw new Erro('Escolha se é tablet ou celular.');

  let operacao_id = null;
  if (b.operacao_id != null && b.operacao_id !== '') {
    const op = db.prepare('SELECT * FROM operacoes WHERE id = ?').get(Number(b.operacao_id));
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

/* ---------- rotas ---------- */
const rotas = [];
const rota = (metodo, padrao, fn) =>
  rotas.push({ metodo, re: new RegExp('^' + padrao.replace(/:(\w+)/g, '(?<$1>\\d+)') + '$'), fn });

rota('GET', '/api/estado', () => ({
  hoje: hoje(),
  defeitos: DEFEITOS,
  operacoes: db.prepare('SELECT * FROM operacoes ORDER BY ordem, nome').all(),
  aparelhos: db.prepare('SELECT * FROM aparelhos ORDER BY tipo DESC, identificacao COLLATE NOCASE').all(),
  manutencoes: db.prepare('SELECT * FROM manutencoes ORDER BY entrada IS NULL DESC, entrada DESC, id DESC').all(),
}));

rota('POST', '/api/aparelhos', ({ body }) => {
  const a = lerAparelho(body);
  const r = db.prepare(`INSERT INTO aparelhos (identificacao, tipo, operacao_id, vinculo, situacao, defeito, defeito_obs, responsavel, obs)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(a.identificacao, a.tipo, a.operacao_id, a.vinculo, a.situacao, a.defeito, a.defeito_obs, a.responsavel, a.obs);
  return { id: Number(r.lastInsertRowid) };
});

rota('PUT', '/api/aparelhos/:id', ({ body, p }) => {
  const atual = buscaAparelho(p.id);
  const a = lerAparelho(body, atual);
  db.prepare(`UPDATE aparelhos SET identificacao=?, tipo=?, operacao_id=?, vinculo=?, situacao=?, defeito=?, defeito_obs=?, responsavel=?, obs=?
    WHERE id=?`)
    .run(a.identificacao, a.tipo, a.operacao_id, a.vinculo, a.situacao, a.defeito, a.defeito_obs, a.responsavel, a.obs, atual.id);
  return { ok: true };
});

rota('DELETE', '/api/aparelhos/:id', ({ p }) => {
  db.prepare('DELETE FROM aparelhos WHERE id = ?').run(buscaAparelho(p.id).id);
  return { ok: true };
});

rota('POST', '/api/aparelhos/:id/enviar-ti', ({ body, p }) => transacao(() => {
  const a = buscaAparelho(p.id);
  if (a.situacao === 'Na TI') throw new Erro('Este aparelho já está na TI.');
  const entrada = data(body.entrada, 'data de entrada na TI');
  const { defeito, defeito_obs } = lerDefeito(body);
  db.prepare('INSERT INTO manutencoes (aparelho_id, defeito, defeito_obs, entrada, obs) VALUES (?, ?, ?, ?, ?)')
    .run(a.id, defeito, defeito_obs, entrada, txt(body.obs));
  db.prepare("UPDATE aparelhos SET situacao='Na TI', defeito=?, defeito_obs=? WHERE id=?").run(defeito, defeito_obs, a.id);
  return { ok: true };
}));

function lerCusto(v) {
  const bruto = txt(v).replace(/^R\$\s*/i, '');
  // aceita "1.234,56", "350,00" ou "350.5"
  const s = bruto.includes(',') ? bruto.replace(/\./g, '').replace(',', '.') : bruto;
  const n = s === '' ? NaN : Number(s);
  if (!Number.isFinite(n) || n < 0) throw new Erro('Informe o custo da manutenção (use 0 se não houve custo).');
  return Math.round(n * 100) / 100;
}

rota('POST', '/api/manutencoes/:id/retorno', ({ body, p }) => transacao(() => {
  const m = db.prepare('SELECT * FROM manutencoes WHERE id = ?').get(Number(p.id));
  if (!m) throw new Erro('Manutenção não encontrada.', 404);
  if (m.saida) throw new Erro('Esta manutenção já foi encerrada.');
  const saida = data(body.saida, 'data de saída da TI');
  if (m.entrada && saida < m.entrada) throw new Erro('A saída não pode ser antes da entrada.');
  const custo = lerCusto(body.custo);
  const resultado = txt(body.resultado);
  if (!['Consertado', 'Sem conserto'].includes(resultado)) throw new Erro('Diga se o aparelho voltou consertado.');
  db.prepare('UPDATE manutencoes SET saida=?, custo=?, resultado=?, obs=? WHERE id=?')
    .run(saida, custo, resultado, txt(body.obs) || m.obs, m.id);
  if (resultado === 'Consertado')
    db.prepare("UPDATE aparelhos SET situacao='Funcionando', defeito=NULL, defeito_obs='' WHERE id=?").run(m.aparelho_id);
  else
    db.prepare("UPDATE aparelhos SET situacao='Danificado' WHERE id=?").run(m.aparelho_id);
  return { ok: true };
}));

/** Corrige datas, custo e observação de uma manutenção já registrada. */
rota('PUT', '/api/manutencoes/:id', ({ body, p }) => {
  const m = db.prepare('SELECT * FROM manutencoes WHERE id = ?').get(Number(p.id));
  if (!m) throw new Erro('Manutenção não encontrada.', 404);
  const entrada = data(body.entrada, 'data de entrada na TI');
  let saida = null, custo = null;
  if (m.saida) {
    saida = data(body.saida, 'data de saída da TI');
    if (saida < entrada) throw new Erro('A saída não pode ser antes da entrada.');
    custo = lerCusto(body.custo);
  }
  db.prepare('UPDATE manutencoes SET entrada=?, saida=?, custo=?, obs=? WHERE id=?').run(entrada, saida, custo, txt(body.obs), m.id);
  return { ok: true };
});

rota('PUT', '/api/operacoes/:id', ({ body, p }) => {
  const op = db.prepare('SELECT * FROM operacoes WHERE id = ?').get(Number(p.id));
  if (!op) throw new Erro('Operação não encontrada.', 404);
  const num = (v, atual) => {
    if (v === undefined) return atual;
    const n = Number(v);
    if (!Number.isInteger(n) || n < 0) throw new Erro('A necessidade deve ser um número inteiro, 0 ou maior.');
    return n;
  };
  const nec_tablet = num(body.nec_tablet, op.nec_tablet);
  const nec_celular = op.aceita_celular ? num(body.nec_celular, op.nec_celular) : 0;
  db.prepare('UPDATE operacoes SET nec_tablet=?, nec_celular=? WHERE id=?').run(nec_tablet, nec_celular, op.id);
  return { ok: true };
});

/* ---------- servidor ---------- */
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };
const json = (res, status, obj) => {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
};
async function lerCorpo(req) {
  let s = '';
  for await (const parte of req) { s += parte; if (s.length > 100_000) throw new Erro('Requisição muito grande.', 413); }
  if (!s) return {};
  try { return JSON.parse(s); } catch { throw new Erro('JSON inválido.'); }
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (url.pathname.startsWith('/api/')) {
      for (const r of rotas) {
        const m = r.metodo === req.method && url.pathname.match(r.re);
        if (m) return json(res, 200, await r.fn({ body: await lerCorpo(req), p: m.groups || {} }));
      }
      throw new Erro('Rota não encontrada.', 404);
    }
    const arq = path.normalize(path.join(PUBLICO, url.pathname === '/' ? 'index.html' : url.pathname));
    if (!arq.startsWith(PUBLICO + path.sep)) throw new Erro('Não encontrado.', 404);
    const conteudo = await readFile(arq).catch(() => { throw new Erro('Não encontrado.', 404); });
    res.writeHead(200, { 'Content-Type': MIME[path.extname(arq)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(conteudo);
  } catch (e) {
    if (String(e.message).includes('UNIQUE') && String(e.message).includes('aparelhos'))
      return json(res, 409, { erro: 'Já existe um aparelho com essa identificação.' });
    if (!e.status) console.error(e);
    json(res, e.status || 500, { erro: e.status ? e.message : 'Erro interno ao salvar.' });
  }
}).listen(PORT, () => console.log(`Controle de aparelhos em http://localhost:${PORT}`));
