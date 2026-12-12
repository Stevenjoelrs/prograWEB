import assert from 'node:assert/strict'
import test from 'node:test'
import { openDatabase } from './db.js'
import { ConflictError, createUserStore } from './users.js'

function createStore(context) {
  const database = openDatabase(':memory:')
  context.after(() => database.close())
  return { database, users: createUserStore(database) }
}

test('registra un usuario y normaliza el correo', async context => {
  const { database, users } = createStore(context)

  const user = await users.register('  Persona@Example.com  ', 'secreto-largo')

  assert.ok(user.id)
  assert.equal(user.email, 'persona@example.com')

  const row = database.prepare('SELECT * FROM users WHERE id = ?').get(user.id)
  assert.equal(row.email, 'persona@example.com')
  assert.notEqual(row.password_hash, 'secreto-largo')
  // salt (16 bytes = 32 hex) + ':' + hash (64 bytes = 128 hex)
  assert.match(row.password_hash, /^[0-9a-f]{32}:[0-9a-f]{128}$/)
})

test('rechaza un correo ya registrado sin distinguir mayúsculas', async context => {
  const { users } = createStore(context)
  await users.register('persona@example.com', 'secreto-largo')

  await assert.rejects(
    () => users.register('PERSONA@example.com', 'otro-secreto'),
    error => error instanceof ConflictError && error.status === 409,
  )
})

test('autentica con las credenciales correctas', async context => {
  const { users } = createStore(context)
  const created = await users.register('persona@example.com', 'secreto-largo')

  const user = await users.authenticate('  PERSONA@Example.com ', 'secreto-largo')

  assert.deepEqual(user, { id: created.id, email: 'persona@example.com' })
})

test('no revela si el correo existe cuando la contraseña es incorrecta', async context => {
  const { users } = createStore(context)
  await users.register('persona@example.com', 'secreto-largo')

  assert.equal(await users.authenticate('persona@example.com', 'incorrecta'), null)
  assert.equal(await users.authenticate('nadie@example.com', 'secreto-largo'), null)
})

test('usa un salt distinto para cada usuario', async context => {
  const { database, users } = createStore(context)
  await users.register('a@example.com', 'misma-contraseña')
  await users.register('b@example.com', 'misma-contraseña')

  const rows = database
    .prepare('SELECT password_hash FROM users ORDER BY email')
    .all()

  assert.notEqual(rows[0].password_hash, rows[1].password_hash)
})

test('busca un usuario por id sin exponer el hash', async context => {
  const { users } = createStore(context)
  const created = await users.register('persona@example.com', 'secreto-largo')

  assert.deepEqual(users.findById(created.id), {
    id: created.id,
    email: 'persona@example.com',
  })
  assert.equal(users.findById('no-existe'), null)
})

test('no falla si el hash almacenado tiene un formato inválido', async context => {
  const { database, users } = createStore(context)
  const user = await users.register('persona@example.com', 'secreto-largo')

  database
    .prepare('UPDATE users SET password_hash = ? WHERE id = ?')
    .run('formato-roto', user.id)

  assert.equal(await users.authenticate('persona@example.com', 'secreto-largo'), null)
})
