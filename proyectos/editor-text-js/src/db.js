const fs = require('node:fs');
const path = require('node:path');
const Database = require('better-sqlite3');

const DEFAULT_DB_PATH = path.join(__dirname, '..', 'data', 'editor.db');
const DB_PATH = process.env.DB_PATH
    ? path.resolve(process.cwd(), process.env.DB_PATH)
    : DEFAULT_DB_PATH;

fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

const db = new Database(DB_PATH);

db.pragma('journal_mode = WAL');
db.pragma('synchronous = NORMAL');

db.exec(`
    CREATE TABLE IF NOT EXISTS documents (
        id INTEGER PRIMARY KEY,
        content TEXT NOT NULL DEFAULT '',
        updated_at TEXT NOT NULL,
        initialized INTEGER NOT NULL DEFAULT 0
    );
`);

// Migración para bases creadas con versiones anteriores sin la columna
// "initialized". Si ya había contenido, se marca como inicializada.
const columns = db.prepare('PRAGMA table_info(documents)').all();
if (!columns.some((column) => column.name === 'initialized')) {
    db.exec(
        'ALTER TABLE documents ADD COLUMN initialized INTEGER NOT NULL DEFAULT 0'
    );
    db.exec("UPDATE documents SET initialized = 1 WHERE content <> ''");
}

db.prepare(`
    INSERT INTO documents (id, content, updated_at, initialized)
    VALUES (1, '', ?, 0)
    ON CONFLICT(id) DO NOTHING
`).run(new Date().toISOString());

const getDocumentStmt = db.prepare(
    'SELECT content, updated_at, initialized FROM documents WHERE id = 1'
);
const updateDocumentStmt = db.prepare(
    'UPDATE documents SET content = ?, updated_at = ?, initialized = 1 WHERE id = 1'
);

function getDocument() {
    const row = getDocumentStmt.get();
    return {
        content: row.content,
        updatedAt: row.updated_at,
        initialized: Boolean(row.initialized),
    };
}

function saveDocument(content) {
    const updatedAt = new Date().toISOString();
    updateDocumentStmt.run(content, updatedAt);
    return { content, updatedAt, initialized: true };
}

function closeDatabase() {
    db.close();
}

module.exports = {
    db,
    getDocument,
    saveDocument,
    closeDatabase,
};
