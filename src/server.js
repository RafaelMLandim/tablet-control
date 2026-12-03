// Servidor local simples: só entrega os arquivos da pasta public.
// Os dados ficam no navegador (public/dados.js), então na Vercel o site roda como página estática.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PUBLICO = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const PORT = Number(process.env.PORT) || 3000;
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json',
};

http.createServer(async (req, res) => {
  const { pathname } = new URL(req.url, 'http://x');
  const arq = path.normalize(path.join(PUBLICO, pathname === '/' ? 'index.html' : decodeURIComponent(pathname)));
  try {
    if (!arq.startsWith(PUBLICO + path.sep)) throw new Error('fora da pasta');
    const conteudo = await readFile(arq);
    res.writeHead(200, { 'Content-Type': MIME[path.extname(arq)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(conteudo);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Não encontrado.');
  }
}).listen(PORT, () => console.log(`Controle de aparelhos em http://localhost:${PORT}`));
