// Importa os aparelhos da PRIMEIRA aba da planilha (hoje, "Base Atual"). As outras abas são ignoradas.
// As colunas são achadas pelo nome no cabeçalho: Turno/Local, Patrimônio, Equipamento, Estado, Ligando,
// Auxiliar (com quem está), Observação ("Parado T.I" = está na TI), Envio para TI e Devolvido.
// Uso: npm run importar -- "C:\caminho\Controle_Tablets.xlsx" [--substituir]
import { readFileSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';
import { db } from '../src/db.js';

/* ---------- leitor de .xlsx (zip + XML), sem dependências ---------- */
function lerZip(buf) {
  const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (eocd < 0) throw new Error('O arquivo não é um .xlsx válido.');
  const total = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const arquivos = new Map();
  for (let i = 0; i < total; i++) {
    const metodo = buf.readUInt16LE(p + 10), tam = buf.readUInt32LE(p + 20);
    const lNome = buf.readUInt16LE(p + 28), lExtra = buf.readUInt16LE(p + 30), lCom = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const nome = buf.toString('utf8', p + 46, p + 46 + lNome);
    const ini = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const dados = buf.subarray(ini, ini + tam);
    arquivos.set(nome, (metodo === 8 ? inflateRawSync(dados) : dados).toString('utf8'));
    p += 46 + lNome + lExtra + lCom;
  }
  return arquivos;
}
const ent = s => s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e) =>
  e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1)))
    : { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[e.toLowerCase()]);
const textos = xml => [...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(m => ent(m[1])).join('');

/** Devolve a primeira aba do arquivo: [nome, Map(linha -> {coluna: valor})]. */
function primeiraAba(caminho) {
  const z = lerZip(readFileSync(caminho));
  const comuns = [...(z.get('xl/sharedStrings.xml') || '').matchAll(/<si>([\s\S]*?)<\/si>/g)].map(m => textos(m[1]));
  const rels = new Map([...z.get('xl/_rels/workbook.xml.rels').matchAll(/<Relationship\b[^>]*>/g)].map(m => [
    m[0].match(/Id="([^"]+)"/)[1], m[0].match(/Target="([^"]+)"/)[1].replace(/^\/?(xl\/)?/, 'xl/')]));
  const aba = z.get('xl/workbook.xml').match(/<sheet\b[^>]*>/)[0];
  const nome = ent(aba.match(/name="([^"]+)"/)[1]);
  const xml = z.get(rels.get(aba.match(/r:id="([^"]+)"/)[1]));
  const linhas = new Map();
  for (const c of xml.matchAll(/<c r="([A-Z]+)(\d+)"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
    const [, col, lin, attrs, corpo = ''] = c;
    const t = attrs.match(/t="([^"]+)"/)?.[1];
    const v = corpo.match(/<v>([\s\S]*?)<\/v>/)?.[1];
    let valor = t === 's' ? comuns[Number(v)] : t === 'inlineStr' ? textos(corpo) : v != null ? ent(v) : '';
    valor = String(valor ?? '').replace(/\s+/g, ' ').trim();
    if (!valor) continue;
    if (!linhas.has(+lin)) linhas.set(+lin, {});
    linhas.get(+lin)[col] = valor;
  }
  return [nome, new Map([...linhas].sort((a, b) => a[0] - b[0]))];
}

/* ---------- regras de conversão ---------- */
const dataExcel = v => {
  if (!v) return null;
  if (/^\d+(\.\d+)?$/.test(v)) return new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(v)) * 864e5).toISOString().slice(0, 10);
  const m = v.match(/^(\d{4})-(\d{2})-(\d{2})/) || v.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!m) return null;
  return m[1].length === 4 ? `${m[1]}-${m[2]}-${m[3]}` : `${m[3]}-${m[2]}-${m[1]}`;
};
const chave = s => s.trim().toLowerCase();
const semAcento = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const fmt = d => d.split('-').reverse().join('/');

/** Converte o "Estado" da planilha para situação + tipo de dano. */
function estado(estadoPlan, obs) {
  const e = estadoPlan.trim();
  if (/com senha/i.test(obs)) return { situacao: 'Danificado', defeito: 'Com senha', defeito_obs: '' };
  if (!e || /^ok$/i.test(e)) return { situacao: 'Funcionando', defeito: null, defeito_obs: '' };
  if (/^tela quebrada$/i.test(e)) return { situacao: 'Danificado', defeito: 'Tela quebrada', defeito_obs: '' };
  if (/^tela quebrada\/n[aã]o liga$/i.test(e)) return { situacao: 'Danificado', defeito: 'Tela quebrada', defeito_obs: 'Não liga' };
  if (/^tela/i.test(e)) return { situacao: 'Danificado', defeito: 'Tela quebrada', defeito_obs: e };   // Tela trincada, Tela estilhaçada
  if (/amass/i.test(e)) return { situacao: 'Danificado', defeito: 'Amassado', defeito_obs: '' };
  return { situacao: 'Danificado', defeito: 'Outros', defeito_obs: e };                                   // Voltou, NOK, Película quebrada...
}

/* ---------- importação ---------- */
const args = process.argv.slice(2);
const arquivo = args.find(a => !a.startsWith('--'));
if (!arquivo) { console.error('Uso: npm run importar -- "C:\\caminho\\Controle_Tablets.xlsx" [--substituir]'); process.exit(1); }

const [nomeAba, linhas] = primeiraAba(arquivo);

// linha do cabeçalho = a que tem "Patrimônio"; cada coluna é achada pelo nome
const [linhaCab, cab] = [...linhas].find(([, l]) => Object.values(l).some(v => semAcento(v).startsWith('patrimonio'))) || [];
if (!cab) { console.error(`A aba "${nomeAba}" não tem a coluna Patrimônio.`); process.exit(1); }
const col = (...nomes) => Object.keys(cab).find(k => nomes.some(n => semAcento(cab[k]).startsWith(n)));
const C = {
  op: col('turno', 'local', 'operacao'), pat: col('patrimonio'), tipo: col('equipamento', 'tipo'), estado: col('estado'),
  liga: col('ligando', 'liga'), resp: col('auxiliar', 'colaborador', 'responsavel'), obs: col('observacao', 'obs'),
  envio: col('envio'), volta: col('devolvido', 'devolucao', 'retorno'),
};

const jaTem = db.prepare('SELECT count(*) AS n FROM aparelhos').get().n;
if (jaTem && !args.includes('--substituir')) {
  console.error(`Já existem ${jaTem} aparelhos cadastrados. Para apagar tudo e importar de novo, use --substituir.`);
  process.exit(1);
}

// nomes de turno da planilha escritos diferente do sistema
const APELIDOS = { 'carregamento 10h': 'carregamento das 10h', 'carregamento 10': 'carregamento das 10h' };
const ops = new Map(db.prepare('SELECT id, nome FROM operacoes').all().map(o => [chave(o.nome), o.id]));
const opDe = nome => ops.get(APELIDOS[chave(nome)] || chave(nome)) ?? null;
const PARADO_TI = /parado\s*(na\s*)?t\.?\s*i\.?/i;
const avisos = [];

// uma linha por patrimônio; se repetir, fica a que tem responsável, depois a marcada "Parado T.I", depois a última
const peso = l => (l.responsavel ? 2 : 0) + (l.naTI ? 1 : 0);
const porPatrimonio = new Map();
for (const [n, l] of linhas) {
  if (n <= linhaCab || !l[C.pat]) continue;
  const obs = l[C.obs] || '';
  const linha = {
    n, local: l[C.op] || '', patrimonio: l[C.pat], tipo: /celular/i.test(l[C.tipo] || '') ? 'Celular' : 'Tablet',
    estado: l[C.estado] || '', liga: l[C.liga] || '', responsavel: l[C.resp] || '', obs,
    naTI: PARADO_TI.test(obs), envio: dataExcel(l[C.envio]), volta: dataExcel(l[C.volta]),
  };
  const k = chave(linha.patrimonio), ant = porPatrimonio.get(k);
  if (!ant) { porPatrimonio.set(k, linha); continue; }
  const fica = peso(linha) >= peso(ant) ? linha : ant;
  fica.repetidas = [...(ant.repetidas || [ant.n]), n];
  porPatrimonio.set(k, fica);
}

const insAparelho = db.prepare(`INSERT INTO aparelhos (identificacao, tipo, operacao_id, vinculo, situacao, defeito, defeito_obs, responsavel, obs)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
const insManut = db.prepare(`INSERT INTO manutencoes (aparelho_id, defeito, defeito_obs, entrada, saida, resultado)
  VALUES (?, ?, ?, ?, ?, ?)`);

db.exec('BEGIN');
try {
  if (jaTem) db.exec('DELETE FROM manutencoes; DELETE FROM aparelhos;');
  for (const l of porPatrimonio.values()) {
    const opId = opDe(l.local);
    if (l.local && opId == null) avisos.push(`Patrimônio ${l.patrimonio}: turno "${l.local}" não existe no sistema, ficou sem operação.`);

    let est = estado(l.estado, l.obs);
    // quem está na TI com estado "OK": o defeito é não ligar (coluna Ligando) ou não foi informado
    if (l.naTI && !est.defeito) est = { defeito: 'Outros', defeito_obs: /^n[aã]o$/i.test(l.liga) ? 'Não liga' : 'Não informado' };
    const situacao = l.naTI ? 'Na TI' : est.situacao;

    const partesObs = [l.obs.replace(PARADO_TI, '').replace(/^(ok|com senha)$/i, '').trim()];
    if (l.repetidas) {
      partesObs.push(`Patrimônio repetido na planilha (linhas ${l.repetidas.join(', ')})`);
      avisos.push(`Patrimônio ${l.patrimonio} aparece ${l.repetidas.length}x (linhas ${l.repetidas.join(', ')}). Ficou a linha ${l.n}.`);
    }
    const id = Number(insAparelho.run(l.patrimonio, l.tipo, opId, l.tipo === 'Tablet' ? 'Corporativo' : null,
      situacao, est.defeito, est.defeito_obs, l.responsavel, partesObs.filter(Boolean).join(' · ')).lastInsertRowid);

    if (l.naTI) {
      insManut.run(id, est.defeito, est.defeito_obs, l.envio, null, null);
      if (!l.envio) avisos.push(`${l.patrimonio} está parado na TI sem data de envio. Informe em Manutenção TI > Editar.`);
    } else if (l.envio && l.volta) {
      insManut.run(id, est.defeito || 'Outros', est.defeito_obs || 'Não informado', l.envio, l.volta, 'Consertado');
    } else if (l.envio) {
      avisos.push(`${l.patrimonio} tem envio para a TI em ${fmt(l.envio)}, mas não está marcado "Parado T.I" nem tem data de devolução. Ficou como ${situacao}.`);
    }
  }
  db.exec('COMMIT');
} catch (e) { db.exec('ROLLBACK'); throw e; }

/* ---------- resumo ---------- */
const q = sql => db.prepare(sql).get().n;
console.log(`
Importação concluída (aba "${nomeAba}")
  Total de aparelhos: ${q('SELECT count(*) n FROM aparelhos')}
    Tablets:   ${q("SELECT count(*) n FROM aparelhos WHERE tipo='Tablet'")}
    Celulares: ${q("SELECT count(*) n FROM aparelhos WHERE tipo='Celular'")}
  Funcionando: ${q("SELECT count(*) n FROM aparelhos WHERE situacao='Funcionando'")}
  Danificados: ${q("SELECT count(*) n FROM aparelhos WHERE situacao='Danificado'")}
  Parados na TI: ${q("SELECT count(*) n FROM aparelhos WHERE situacao='Na TI'")}
  Com responsável: ${q("SELECT count(*) n FROM aparelhos WHERE responsavel<>''")}
`);
if (avisos.length) console.log('Atenção:\n' + avisos.map(a => '  - ' + a).join('\n'));
