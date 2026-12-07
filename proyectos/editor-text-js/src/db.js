const fs = require('node:fs');
const path = require('node:path');
const Database = require('better-sqlite3');

class SlideNotFoundError extends Error {}
class LastSlideError extends Error {}

const DEFAULT_DB_PATH = path.join(__dirname, '..', 'data', 'editor.db');
const DB_PATH = process.env.DB_PATH
    ? path.resolve(process.cwd(), process.env.DB_PATH)
    : DEFAULT_DB_PATH;

fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

const db = new Database(DB_PATH);

db.pragma('journal_mode = WAL');
db.pragma('synchronous = NORMAL');

// Cada diapositiva es su propia fila, ligada a un owner_id (una persona,
// identificada sin login: ver X-Owner-Id en src/app.js). El orden entre
// diapositivas de la misma persona lo da "position".
db.exec(`
    CREATE TABLE IF NOT EXISTS slides (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id TEXT NOT NULL,
        position INTEGER NOT NULL,
        content TEXT NOT NULL DEFAULT '',
        updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_slides_owner_position ON slides(owner_id, position);
`);

const listSlidesStmt = db.prepare(
    'SELECT id, position, content, updated_at FROM slides WHERE owner_id = ? ORDER BY position ASC, id ASC'
);
const getSlideStmt = db.prepare(
    'SELECT id, position, content, updated_at FROM slides WHERE id = ? AND owner_id = ?'
);
const insertSlideStmt = db.prepare(
    'INSERT INTO slides (owner_id, position, content, updated_at) VALUES (?, ?, ?, ?)'
);
const shiftPositionsStmt = db.prepare(
    'UPDATE slides SET position = position + 1 WHERE owner_id = ? AND position >= ?'
);
const maxPositionStmt = db.prepare(
    'SELECT COALESCE(MAX(position), -1) AS maxPosition FROM slides WHERE owner_id = ?'
);
const countSlidesStmt = db.prepare(
    'SELECT COUNT(*) AS total FROM slides WHERE owner_id = ?'
);
const updateSlideStmt = db.prepare(
    'UPDATE slides SET content = ?, updated_at = ? WHERE id = ? AND owner_id = ?'
);
const deleteSlideStmt = db.prepare(
    'DELETE FROM slides WHERE id = ? AND owner_id = ?'
);
const orderedIdsStmt = db.prepare(
    'SELECT id FROM slides WHERE owner_id = ? ORDER BY position ASC, id ASC'
);
const setPositionStmt = db.prepare('UPDATE slides SET position = ? WHERE id = ?');

function toSlide(row) {
    return {
        id: row.id,
        position: row.position,
        content: row.content,
        updatedAt: row.updated_at,
    };
}

function renumber(ownerId) {
    orderedIdsStmt.all(ownerId).forEach((row, index) => setPositionStmt.run(index, row.id));
}

function listSlides(ownerId) {
    let rows = listSlidesStmt.all(ownerId);

    if (rows.length === 0) {
        insertSlideStmt.run(ownerId, 0, '', new Date().toISOString());
        rows = listSlidesStmt.all(ownerId);
    }

    return rows.map(toSlide);
}

const createSlideTx = db.transaction((ownerId, content, afterId) => {
    let newPosition;

    if (afterId != null) {
        const afterRow = getSlideStmt.get(afterId, ownerId);
        if (!afterRow) throw new SlideNotFoundError();
        newPosition = afterRow.position + 1;
        shiftPositionsStmt.run(ownerId, newPosition);
    } else {
        newPosition = maxPositionStmt.get(ownerId).maxPosition + 1;
    }

    const updatedAt = new Date().toISOString();
    const info = insertSlideStmt.run(ownerId, newPosition, content, updatedAt);
    return getSlideStmt.get(info.lastInsertRowid, ownerId);
});

function createSlide(ownerId, content, afterId = null) {
    return toSlide(createSlideTx(ownerId, content, afterId));
}

function updateSlide(ownerId, id, content) {
    const updatedAt = new Date().toISOString();
    const info = updateSlideStmt.run(content, updatedAt, id, ownerId);
    if (info.changes === 0) return null;
    return toSlide(getSlideStmt.get(id, ownerId));
}

const deleteSlideTx = db.transaction((ownerId, id) => {
    if (countSlidesStmt.get(ownerId).total <= 1) throw new LastSlideError();

    const info = deleteSlideStmt.run(id, ownerId);
    if (info.changes === 0) throw new SlideNotFoundError();

    renumber(ownerId);
});

function deleteSlide(ownerId, id) {
    deleteSlideTx(ownerId, id);
}

function closeDatabase() {
    db.close();
}

module.exports = {
    db,
    listSlides,
    createSlide,
    updateSlide,
    deleteSlide,
    closeDatabase,
    SlideNotFoundError,
    LastSlideError,
};
