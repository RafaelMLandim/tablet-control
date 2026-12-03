// Gera um arquivo de backup (.json) a partir do banco SQLite criado pelo importador da planilha.
// Depois é só abrir o site e usar "Carregar backup".
// Uso: npm run exportar -- [arquivo-de-saida.json]
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { db } from '../src/db.js';

const saida = path.resolve(process.argv[2] || `backup-aparelhos-${new Date().toISOString().slice(0, 10)}.json`);
const backup = {
  app: 'controle-aparelhos',
  gerado_em: new Date().toISOString(),
  versao: 1,
  operacoes: db.prepare('SELECT * FROM operacoes ORDER BY ordem').all(),
  aparelhos: db.prepare('SELECT * FROM aparelhos ORDER BY id').all(),
  manutencoes: db.prepare('SELECT * FROM manutencoes ORDER BY id').all(),
};
writeFileSync(saida, JSON.stringify(backup, null, 1));
console.log(`Backup gerado: ${saida}`);
console.log(`${backup.aparelhos.length} aparelhos, ${backup.manutencoes.length} manutenções.`);
