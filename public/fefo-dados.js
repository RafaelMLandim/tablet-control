// Quebra de FEFO: dados guardados no navegador (localStorage).
// Duas bases: o WCS (cada linha é um palete tirado fora do FEFO) e o Forms (autorização da quebra, com o motivo).

const CHAVE = 'quebra-fefo-v1';
export const SEM_MOTIVO = 'Sem resposta no Forms';

const vazio = () => ({ versao: 1, wcs: [], forms: [], importado: {} });

export function lerFefo() {
  try {
    const d = JSON.parse(localStorage.getItem(CHAVE));
    if (d && Array.isArray(d.wcs) && Array.isArray(d.forms)) return { importado: {}, ...d };
  } catch { /* dados corrompidos: começa vazio */ }
  return vazio();
}
export function gravarFefo(d) {
  try { localStorage.setItem(CHAVE, JSON.stringify(d)); }
  catch { throw new Error('O navegador não tem mais espaço para guardar os dados. Apague os dados do FEFO e importe de novo.'); }
}
export function apagarFefo() { localStorage.removeItem(CHAVE); }

/* ---------- conversões ---------- */
const semAcento = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '');
const chaveCab = s => semAcento(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const dois = n => String(n).padStart(2, '0');

/** "11/12/26 00:01:55", "11/12/2026", número de série do Excel → "2026-12-11T00:01:55" (hora local). */
function dataHora(v) {
  const s = String(v ?? '').trim();
  if (/^\d+(\.\d+)?$/.test(s)) {   // série do Excel / Google Planilhas
    const d = new Date(Math.round((Number(s) - 25569) * 864e5));
    return d.toISOString().slice(0, 19);
  }
  const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if (m) {
    const ano = m[3].length === 2 ? `20${m[3]}` : m[3];
    return `${ano}-${dois(m[2])}-${dois(m[1])}T${dois(m[4] || 0)}:${m[5] || '00'}:${m[6] || '00'}`;
  }
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}T${iso[4] || '00'}:${iso[5] || '00'}:${iso[6] || '00'}`;
  return null;
}
const soData = v => dataHora(v)?.slice(0, 10) ?? '';
const codigo = v => { const s = String(v ?? '').trim(); return /^\d+(\.0+)?$/.test(s) ? String(Number(s)) : s.toUpperCase(); };
/** "37677 Erismar Maciel Guerra" → "Erismar Maciel Guerra" (com iniciais maiúsculas). */
export function nomeProprio(s) {
  return String(s ?? '').replace(/^[\s\d-]+/, '').trim().toLowerCase()
    .replace(/(^|\s)(\p{L})/gu, (_, e, l) => e + l.toUpperCase())
    .replace(/\s(D[aeo]s?|E)\s/g, m => m.toLowerCase());
}

/** Acha, nas primeiras linhas, o cabeçalho que tem todas as colunas pedidas. */
function cabecalho(linhas, colunas, nomeBase) {
  for (let i = 0; i < Math.min(linhas.length, 10); i++) {
    const porNome = new Map(Object.entries(linhas[i]).map(([col, v]) => [chaveCab(v), col]));
    const achadas = {};
    for (const [campo, nomes] of Object.entries(colunas)) {
      const col = nomes.map(n => porNome.get(n)).find(Boolean)
        ?? [...porNome].find(([k]) => nomes.some(n => k.startsWith(n)))?.[1];
      if (col) achadas[campo] = col;
    }
    if (Object.keys(achadas).length === Object.keys(colunas).length) return { inicio: i + 1, cols: achadas };
  }
  const nomes = Object.values(colunas).map(n => n[0]).join(', ');
  throw new Error(`Essa planilha não parece ser a do ${nomeBase}. Ela precisa ter as colunas: ${nomes}.`);
}

/* ---------- importação ---------- */
const COLS_WCS = {
  data: ['data'], codigo: ['codigo'], produto: ['produto'],
  end: ['endereco da quebra'], val: ['dta valid quebra', 'data de validade quebra', 'data validade quebra'],
  endRec: ['endereco recom', 'endereco recomendado'], valRec: ['dta valid recom', 'data validade recomendada', 'data de validade recomendada'],
  usuario: ['usuario'],
};
const COLS_FORMS = {
  data: ['carimbo de data hora', 'data'], item: ['item'], rua: ['rua'], emp: ['empilhador'],
  tipo: ['tipo de quera', 'tipo de quebra', 'tipo'], apont: ['apontador'],
};

export function lerWcs(linhas) {
  const { inicio, cols } = cabecalho(linhas, COLS_WCS, 'WCS');
  return linhas.slice(inicio).map(l => {
    const usuario = l[cols.usuario] || '';
    return {
      dt: dataHora(l[cols.data]), cod: codigo(l[cols.codigo]), produto: l[cols.produto] || '',
      end: l[cols.end] || '', val: soData(l[cols.val]), endRec: l[cols.endRec] || '', valRec: soData(l[cols.valRec]),
      usuario: nomeProprio(usuario), mat: usuario.match(/^\s*(\d+)/)?.[1] || '',
    };
  }).filter(r => r.dt && r.cod);
}

export function lerForms(linhas) {
  const { inicio, cols } = cabecalho(linhas, COLS_FORMS, 'Forms');
  return linhas.slice(inicio).map(l => ({
    dt: dataHora(l[cols.data]), item: codigo(l[cols.item]), rua: (l[cols.rua] || '').trim(),
    emp: (l[cols.emp] || '').replace(/^[\s-]+/, '').trim(), tipo: (l[cols.tipo] || '').trim(), apont: (l[cols.apont] || '').trim(),
  })).filter(r => r.dt && r.item);
}

const chaveWcs = r => [r.dt, r.cod, r.end, r.mat || r.usuario].join('|');
const chaveForms = r => [r.dt, r.item, r.rua].join('|');
/** Junta os registros novos aos já guardados, sem repetir. Devolve quantos eram novos. */
function juntar(lista, novos, chave) {
  const vistos = new Set(lista.map(chave));
  let n = 0;
  for (const r of novos) { const k = chave(r); if (!vistos.has(k)) { vistos.add(k); lista.push(r); n++; } }
  lista.sort((a, b) => a.dt.localeCompare(b.dt));
  return n;
}
export function importarWcs(d, registros, arquivo) {
  const novos = juntar(d.wcs, registros, chaveWcs);
  d.importado.wcs = { em: new Date().toISOString(), arquivo, linhas: registros.length, novos };
  return novos;
}
export function importarForms(d, registros, arquivo) {
  const novos = juntar(d.forms, registros, chaveForms);
  d.importado.forms = { em: new Date().toISOString(), arquivo, linhas: registros.length, novos };
  return novos;
}

/* ---------- ligação WCS × Forms ---------- */
/** Endereço sem traços/espaços e sem zeros à esquerda: "B-09-A1" e "b9a1" viram "B9A1". */
const endereco = s => semAcento(s).toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/(^|[A-Z])0+(\d)/g, '$1$2');
const nomeChave = s => semAcento(s).toUpperCase().replace(/[^A-Z ]/g, ' ').split(/\s+/).filter(Boolean);
function distancia(a, b) {   // Levenshtein, para nomes digitados errado ("Denjlsom")
  const dp = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let ant = dp[0]; dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, ant + (a[i - 1] === b[j - 1] ? 0 : 1));
      ant = tmp;
    }
  }
  return dp[b.length];
}
/** O empilhador do Forms é o usuário do WCS? (o Forms às vezes tem só o primeiro nome, ou com erro de digitação) */
function mesmoNome(emp, usuario) {
  const a = nomeChave(emp), b = nomeChave(usuario);
  if (!a.length || !b.length) return false;
  return a.some(p => p.length >= 3 && b.some(q => q === p || (p.length >= 4 && distancia(p, q) <= 2)));
}
const ms = dt => Date.parse(dt + 'Z');
const HORA = 36e5;
/** O Forms vale do começo do dia da quebra até esta hora da madrugada do dia seguinte. */
export const MADRUGADA_ATE = 6;
const ANTES = 2 * HORA;   // tolerância para o Forms preenchido um pouco antes (quebra logo depois da meia-noite)
export const IGUAL = 'Endereço igual ao recomendado';

/**
 * Classifica cada linha do WCS (um palete tirado fora do FEFO):
 *  - 'igual':      o endereço da quebra é o próprio endereço recomendado → não conta;
 *  - 'autorizada': há resposta no Forms com o mesmo item e o mesmo endereço da quebra, no mesmo dia
 *                  ou até as 06h do dia seguinte → não conta como quebra de FEFO, e traz o motivo;
 *  - 'quebra':     sem resposta no Forms → é quebra de FEFO.
 * Uma resposta do Forms pode valer para vários paletes do mesmo item e endereço.
 */
export function ligar(d) {
  const porItem = new Map();
  for (const f of d.forms) {
    const lista = porItem.get(f.item) || porItem.set(f.item, []).get(f.item);
    lista.push({ ...f, ruaN: endereco(f.rua), t: ms(f.dt) });
  }
  return d.wcs.map(w => {
    const t = ms(w.dt), end = endereco(w.end), rec = endereco(w.endRec), dia = w.dt.slice(0, 10);
    if (end && end === rec) return { ...w, dia, situacao: 'igual', motivo: IGUAL, apontador: '', empilhador: '', autorizado: false };
    const ini = Math.min(ms(dia + 'T00:00:00'), t - ANTES);
    const fim = ms(dia + 'T00:00:00') + (24 + MADRUGADA_ATE) * HORA;
    let melhor = null, nota = -1;
    for (const f of porItem.get(w.cod) || []) {
      if (f.t < ini || f.t > fim || !f.ruaN) continue;
      // mesmo endereço; ou o Forms com vários endereços na mesma resposta ("B-09-A1 / B-10-A1")
      const mesmo = f.ruaN === end || (end.length >= 3 && f.ruaN.length > end.length && f.ruaN.includes(end));
      if (!mesmo) continue;
      // desempate: mesmo empilhador, depois o horário mais próximo
      const n = (mesmoNome(f.emp, w.usuario) ? 2 : 0) + (1 - Math.abs(f.t - t) / (48 * HORA));
      if (n > nota) { nota = n; melhor = f; }
    }
    return {
      ...w, dia, situacao: melhor ? 'autorizada' : 'quebra',
      motivo: melhor ? melhor.tipo || 'Sem motivo informado' : SEM_MOTIVO,
      apontador: melhor?.apont || '', empilhador: melhor?.emp || '', autorizado: !!melhor,
    };
  });
}
