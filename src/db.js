// Banco SQLite do Controle de Aparelhos (usado pelo servidor e pelo importador).
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

/* ---------- banco ---------- */
mkdirSync(path.join(RAIZ, 'dados'), { recursive: true });
export const db = new DatabaseSync(path.join(RAIZ, 'dados', 'tabletcontrol.db'));
db.exec(`
  PRAGMA foreign_keys = ON;
  PRAGMA journal_mode = WAL;

  CREATE TABLE IF NOT EXISTS operacoes (
    id             INTEGER PRIMARY KEY,
    nome           TEXT NOT NULL UNIQUE,
    aceita_celular INTEGER NOT NULL DEFAULT 0,
    nec_tablet     INTEGER NOT NULL DEFAULT 0 CHECK (nec_tablet >= 0),
    nec_celular    INTEGER NOT NULL DEFAULT 0 CHECK (nec_celular >= 0),
    ordem          INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS aparelhos (
    id            INTEGER PRIMARY KEY,
    identificacao TEXT NOT NULL,                        -- patrimônio, IMEI ou nº de série
    tipo          TEXT NOT NULL CHECK (tipo IN ('Tablet','Celular')),
    operacao_id   INTEGER REFERENCES operacoes(id) ON DELETE SET NULL,
    vinculo       TEXT CHECK (vinculo IN ('Corporativo','Pessoal')),   -- só tablets
    situacao      TEXT NOT NULL DEFAULT 'Funcionando' CHECK (situacao IN ('Funcionando','Danificado','Na TI')),
    defeito       TEXT,                                 -- Tela quebrada, Amassado, Com senha, Outros
    defeito_obs   TEXT NOT NULL DEFAULT '',
    responsavel   TEXT NOT NULL DEFAULT '',             -- com quem está o aparelho
    obs           TEXT NOT NULL DEFAULT '',
    criado_em     TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE UNIQUE INDEX IF NOT EXISTS aparelhos_ident_uk ON aparelhos (lower(identificacao));

  CREATE TABLE IF NOT EXISTS manutencoes (
    id          INTEGER PRIMARY KEY,
    aparelho_id INTEGER NOT NULL REFERENCES aparelhos(id) ON DELETE CASCADE,
    defeito     TEXT NOT NULL,
    defeito_obs TEXT NOT NULL DEFAULT '',
    entrada     TEXT,                   -- AAAA-MM-DD (NULL = data desconhecida, veio da planilha sem data)
    saida       TEXT,                   -- NULL = ainda na TI
    custo       REAL CHECK (custo >= 0),
    resultado   TEXT CHECK (resultado IN ('Consertado','Sem conserto')),
    obs         TEXT NOT NULL DEFAULT ''
  );
  CREATE UNIQUE INDEX IF NOT EXISTS manutencoes_aberta_uk ON manutencoes (aparelho_id) WHERE saida IS NULL;
`);

if (db.prepare('SELECT count(*) AS n FROM operacoes').get().n === 0) {
  const ins = db.prepare('INSERT INTO operacoes (nome, aceita_celular, ordem) VALUES (?, ?, ?)');
  [['Recarga', 1], ['Carregamento das 10h', 1], ['Carregamento', 1],
   ['Linha de produção', 0], ['Apontadores', 0], ['Inteligência', 0]]
    .forEach(([nome, cel], i) => ins.run(nome, cel, i));
}

export const TIPOS = ['Tablet', 'Celular'];
export const VINCULOS = ['Corporativo', 'Pessoal'];
export const DEFEITOS = ['Tela quebrada', 'Amassado', 'Com senha', 'Outros'];
