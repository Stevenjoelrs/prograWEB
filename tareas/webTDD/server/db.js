import Database from 'better-sqlite3'
import { mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    author TEXT NOT NULL DEFAULT '',
    topic TEXT NOT NULL DEFAULT '',
    date TEXT NOT NULL,
    slides TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS projects_updated_at
    ON projects (updated_at DESC);
`

/**
 * Abre (y crea si hace falta) la base SQLite del backend.
 *
 * `slides` se guarda como JSON porque el orden y la forma de la unión
 * discriminada ya están definidos por el modelo del frontend. El resto de
 * columnas permite listar y ordenar sin deserializar cada proyecto.
 */
export function openDatabase(filename = 'data/webtdd.db') {
  if (filename !== ':memory:') {
    mkdirSync(dirname(resolve(filename)), { recursive: true })
  }

  const database = new Database(filename)
  database.pragma('journal_mode = WAL')
  database.pragma('synchronous = NORMAL')
  database.exec(SCHEMA)
  return database
}
