import assert from 'node:assert/strict'
import test from 'node:test'
import { openDatabase } from './db.js'

/**
 * Pruebas del esquema de la Fase A.
 *
 * No tocan Express ni el adaptador de proyectos: comprueban que SQLite impone
 * las claves foráneas, que el borrado en cascada limpia los enlaces y que la
 * consulta de propiedad aísla los proyectos por usuario.
 */

function createDatabase(context) {
  const database = openDatabase(':memory:')
  context.after(() => database.close())
  return database
}

function addUser(database, id, email = `${id}@example.com`) {
  database.prepare(
    'INSERT INTO users (id, email, password_hash, created_at) VALUES (?, ?, ?, ?)',
  ).run(id, email, 'hash-de-prueba', '2026-01-01T00:00:00.000Z')
}

function addProject(
  database,
  id,
  updatedAt = '2026-01-01T00:00:00.000Z',
) {
  database.prepare(`
    INSERT INTO projects (id, name, author, topic, date, slides, created_at, updated_at)
    VALUES (?, ?, '', '', '2026-01-01', '[]', ?, ?)
  `).run(id, id, updatedAt, updatedAt)
}

function linkProject(database, userId, projectId) {
  database.prepare(
    "INSERT INTO user_project (user_id, project_id, role) VALUES (?, ?, 'owner')",
  ).run(userId, projectId)
}

function countRows(database, table) {
  return database
    .prepare(`SELECT COUNT(*) AS total FROM ${table}`)
    .get().total
}

/**
 * Consulta de propiedad que usará el adaptador de proyectos en la Fase C.
 * Se define aquí para documentar y probar el contrato del esquema.
 */
function ownedProjectIds(database, userId) {
  return database.prepare(`
    SELECT p.id
    FROM projects p
    JOIN user_project up ON up.project_id = p.id
    WHERE up.user_id = ? AND up.role = 'owner'
    ORDER BY p.updated_at DESC
  `).all(userId).map(row => row.id)
}

test('abre SQLite con las claves foráneas activas', context => {
  const database = createDatabase(context)

  assert.equal(database.pragma('foreign_keys', { simple: true }), 1)
})

test('rechaza enlaces con usuarios o proyectos inexistentes', context => {
  const database = createDatabase(context)
  addUser(database, 'user-1')
  addProject(database, 'project-1')

  assert.throws(
    () => linkProject(database, 'usuario-inexistente', 'project-1'),
    /FOREIGN KEY constraint failed/,
  )
  assert.throws(
    () => linkProject(database, 'user-1', 'proyecto-inexistente'),
    /FOREIGN KEY constraint failed/,
  )
})

test('elimina los enlaces cuando se borra el usuario', context => {
  const database = createDatabase(context)
  addUser(database, 'user-1')
  addProject(database, 'project-1')
  linkProject(database, 'user-1', 'project-1')

  database.prepare('DELETE FROM users WHERE id = ?').run('user-1')

  assert.equal(countRows(database, 'user_project'), 0)
  // El proyecto sigue existiendo, pero queda huérfano hasta que se le asigne
  // un dueño o se elimine explícitamente.
  assert.equal(countRows(database, 'projects'), 1)
})

test('elimina los enlaces cuando se borra el proyecto', context => {
  const database = createDatabase(context)
  addUser(database, 'user-1')
  addProject(database, 'project-1')
  linkProject(database, 'user-1', 'project-1')

  database.prepare('DELETE FROM projects WHERE id = ?').run('project-1')

  assert.equal(countRows(database, 'user_project'), 0)
  assert.equal(countRows(database, 'users'), 1)
})

test('garantiza un solo dueño por proyecto', context => {
  const database = createDatabase(context)
  addUser(database, 'user-1')
  addUser(database, 'user-2')
  addProject(database, 'project-1')
  linkProject(database, 'user-1', 'project-1')

  assert.throws(
    () => linkProject(database, 'user-2', 'project-1'),
    /UNIQUE constraint failed/,
  )
  assert.deepEqual(ownedProjectIds(database, 'user-1'), ['project-1'])
  assert.deepEqual(ownedProjectIds(database, 'user-2'), [])
})

test('aísla los proyectos de cada usuario y los ordena por fecha', context => {
  const database = createDatabase(context)
  addUser(database, 'user-1')
  addUser(database, 'user-2')

  addProject(database, 'project-old', '2026-01-01T00:00:00.000Z')
  addProject(database, 'project-new', '2026-02-01T00:00:00.000Z')
  addProject(database, 'project-other', '2026-03-01T00:00:00.000Z')

  linkProject(database, 'user-1', 'project-old')
  linkProject(database, 'user-1', 'project-new')
  linkProject(database, 'user-2', 'project-other')

  assert.deepEqual(
    ownedProjectIds(database, 'user-1'),
    ['project-new', 'project-old'],
  )
  assert.deepEqual(ownedProjectIds(database, 'user-2'), ['project-other'])

  const foreignProject = database.prepare(`
    SELECT p.id
    FROM projects p
    JOIN user_project up ON up.project_id = p.id
    WHERE up.user_id = ? AND up.project_id = ? AND up.role = 'owner'
  `).get('user-1', 'project-other')
  assert.equal(foreignProject, undefined)
})

test('trata los correos como únicos sin distinguir mayúsculas', context => {
  const database = createDatabase(context)
  addUser(database, 'user-1', 'Persona@Example.com')

  assert.throws(
    () => addUser(database, 'user-2', 'persona@example.com'),
    /UNIQUE constraint failed/,
  )
})
