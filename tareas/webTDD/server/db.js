import Database from 'better-sqlite3'
import { mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'

const SCHEMA = `

  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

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

  CREATE TABLE IF NOT EXISTS user_project (
    user_id TEXT NOT NULL,
    project_id TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'owner' CHECK (role IN ('owner')),

    PRIMARY KEY (user_id, project_id),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
  );

  CREATE UNIQUE INDEX IF NOT EXISTS user_project_one_owner
    ON user_project (project_id)
    WHERE role = 'owner';

  CREATE INDEX IF NOT EXISTS user_project_by_project
    ON user_project (project_id);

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
  // SQLite trae las claves foráneas desactivadas por defecto. better-sqlite3
  // las activa en su build, pero se declara aquí para no depender del driver
  // y para que ON DELETE CASCADE funcione siempre.
  database.pragma('foreign_keys = ON')
  database.exec(SCHEMA)
  return database
}
