// Leitor de .xlsx no navegador, sem bibliotecas: abre o zip e lê o XML da primeira aba.

async function descompactar(bytes, metodo) {
  if (metodo === 0) return new TextDecoder().decode(bytes);
  if (metodo !== 8) throw new Error('Formato de compactação não suportado.');
  const fluxo = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Response(fluxo).text();
}

/** Lista os arquivos do zip e devolve uma função que lê um deles como texto. */
function abrirZip(buf) {
  const v = new DataView(buf);
  let eocd = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 66000); i--) {
    if (v.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('O arquivo não é uma planilha .xlsx.');
  const total = v.getUint16(eocd + 10, true);
  let p = v.getUint32(eocd + 16, true);
  const nomes = new TextDecoder();
  const itens = new Map();
  for (let i = 0; i < total; i++) {
    const metodo = v.getUint16(p + 10, true), tam = v.getUint32(p + 20, true);
    const lNome = v.getUint16(p + 28, true), lExtra = v.getUint16(p + 30, true), lCom = v.getUint16(p + 32, true);
    const local = v.getUint32(p + 42, true);
    const nome = nomes.decode(new Uint8Array(buf, p + 46, lNome));
    itens.set(nome, { metodo, tam, local });
    p += 46 + lNome + lExtra + lCom;
  }
  return async nome => {
    const it = itens.get(nome);
    if (!it) return null;
    const ini = it.local + 30 + v.getUint16(it.local + 26, true) + v.getUint16(it.local + 28, true);
    return descompactar(new Uint8Array(buf, ini, it.tam), it.metodo);
  };
}

const ent = s => s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e) =>
  e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1)))
    : { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[e.toLowerCase()]);
const textos = xml => [...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(m => ent(m[1])).join('');

/** Lê a primeira aba: lista de linhas, cada uma um objeto { A: valor, B: valor, ... } (valores em texto). */
export async function lerPlanilha(arquivo) {
  const ler = abrirZip(await arquivo.arrayBuffer());
  const workbook = await ler('xl/workbook.xml');
  if (!workbook) throw new Error('O arquivo não é uma planilha .xlsx.');
  const rels = new Map([...(await ler('xl/_rels/workbook.xml.rels')).matchAll(/<Relationship\b[^>]*>/g)].map(m => [
    m[0].match(/Id="([^"]+)"/)[1], m[0].match(/Target="([^"]+)"/)[1].replace(/^\/?(xl\/)?/, 'xl/')]));
  const aba = workbook.match(/<sheet\b[^>]*>/)[0];
  const xml = await ler(rels.get(aba.match(/r:id="([^"]+)"/)[1]));
  const comuns = [...((await ler('xl/sharedStrings.xml')) || '').matchAll(/<si>([\s\S]*?)<\/si>/g)].map(m => textos(m[1]));

  const linhas = [];
  for (const r of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    const linha = {};
    for (const c of r[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const col = c[1].match(/\br="([A-Z]+)/)?.[1];
      if (!col) continue;
      const t = c[1].match(/\bt="([^"]+)"/)?.[1];
      const corpo = c[2] || '';
      const v = corpo.match(/<v>([\s\S]*?)<\/v>/)?.[1];
      const valor = t === 's' ? comuns[Number(v)] : t === 'inlineStr' ? textos(corpo) : v != null ? ent(v) : '';
      const limpo = String(valor ?? '').replace(/\s+/g, ' ').trim();
      if (limpo) linha[col] = limpo;
    }
    if (Object.keys(linha).length) linhas.push(linha);
  }
  return linhas;
}
