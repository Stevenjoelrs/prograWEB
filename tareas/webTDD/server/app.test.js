import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import jwt from 'jsonwebtoken'
import { createApp } from './app.js'
import { openDatabase } from './db.js'

process.env.JWT_SECRET ??= 'test-secret'

function buildProject(overrides = {}) {
  return {
    id: 'project-1',
    name: 'Presentación de prueba',
    author: 'Ada Lovelace',
    topic: 'Computación',
    date: '2026-01-01',
    slides: [
      {
        id: 'slide-1',
        type: 'title',
        title: 'Presentación de prueba',
        subtitle: 'Computación',
      },
    ],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}

async function start(database) {
  const app = createApp({ database })
  const server = app.listen(0, '127.0.0.1')
  await new Promise((resolve, reject) => {
    server.once('listening', resolve)
    server.once('error', reject)
  })
  const { port } = server.address()
  return { server, baseUrl: `http://127.0.0.1:${port}` }
}

async function stop(server, database) {
  await new Promise(resolve => server.close(resolve))
  database.close()
}

async function request(baseUrl, path, { token, headers, ...options } = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
  })
  const text = await response.text()
  return {
    response,
    body: text ? JSON.parse(text) : null,
  }
}

async function register(
  baseUrl,
  email = 'persona@example.com',
  password = 'secreto-largo',
) {
  const result = await request(baseUrl, '/api/auth/register', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
  })
  assert.equal(result.response.status, 201)
  return result.body
}

function login(baseUrl, email, password) {
  return request(baseUrl, '/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
  })
}

async function startAuthenticated(database, email = 'persona@example.com') {
  const started = await start(database)
  try {
    const auth = await register(started.baseUrl, email)
    return { ...started, token: auth.token, user: auth.user }
  } catch (error) {
    await stop(started.server, database)
    throw error
  }
}

function putProject(baseUrl, project, token) {
  return request(baseUrl, `/api/projects/${project.id}`, {
    method: 'PUT',
    token,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(project),
  })
}

test('responde el estado del servicio', async () => {
  const database = openDatabase(':memory:')
  const { server, baseUrl } = await start(database)
  try {
    const { response, body } = await request(baseUrl, '/api/health')
    assert.equal(response.status, 200)
    assert.equal(body.ok, true)
    assert.equal(typeof body.uptime, 'number')
  } finally {
    await stop(server, database)
  }
})

test('registra un usuario y devuelve token y datos públicos', async () => {
  const database = openDatabase(':memory:')
  const { server, baseUrl } = await start(database)
  try {
    const { response, body } = await request(baseUrl, '/api/auth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        email: '  Persona@Example.com ',
        password: 'secreto-largo',
      }),
    })

    assert.equal(response.status, 201)
    assert.equal(typeof body.token, 'string')
    assert.equal(typeof body.user.id, 'string')
    assert.equal(body.user.email, 'persona@example.com')
    assert.equal('password_hash' in body.user, false)

    const me = await request(baseUrl, '/api/auth/me', { token: body.token })
    assert.equal(me.response.status, 200)
    assert.deepEqual(me.body, body.user)
  } finally {
    await stop(server, database)
  }
})

test('rechaza un registro con correo repetido', async () => {
  const database = openDatabase(':memory:')
  const { server, baseUrl } = await start(database)
  try {
    await register(baseUrl, 'persona@example.com')

    const duplicate = await request(baseUrl, '/api/auth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        email: 'PERSONA@example.com',
        password: 'otro-secreto',
      }),
    })

    assert.equal(duplicate.response.status, 409)
    assert.equal(duplicate.body.error, 'El correo ya está registrado')
  } finally {
    await stop(server, database)
  }
})

test('rechaza credenciales inválidas en el registro', async () => {
  const database = openDatabase(':memory:')
  const { server, baseUrl } = await start(database)
  try {
    const cases = [
      { email: 'sin-arroba', password: 'secreto-largo' },
      { email: 'persona@example.com', password: 'corta' },
    ]

    for (const credentials of cases) {
      const result = await request(baseUrl, '/api/auth/register', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(credentials),
      })
      assert.equal(result.response.status, 400)
    }
  } finally {
    await stop(server, database)
  }
})

test('inicia sesión con las credenciales correctas', async () => {
  const database = openDatabase(':memory:')
  const { server, baseUrl } = await start(database)
  try {
    const created = await register(baseUrl, 'persona@example.com')

    const { response, body } = await login(
      baseUrl,
      ' Persona@Example.com ',
      'secreto-largo',
    )

    assert.equal(response.status, 200)
    assert.equal(typeof body.token, 'string')
    assert.deepEqual(body.user, created.user)
  } finally {
    await stop(server, database)
  }
})

test('responde igual si el correo no existe o la contraseña es incorrecta', async () => {
  const database = openDatabase(':memory:')
  const { server, baseUrl } = await start(database)
  try {
    await register(baseUrl, 'persona@example.com')

    const wrongPassword = await login(baseUrl, 'persona@example.com', 'incorrecta')
    const unknownEmail = await login(baseUrl, 'nadie@example.com', 'secreto-largo')

    assert.equal(wrongPassword.response.status, 401)
    assert.equal(unknownEmail.response.status, 401)
    assert.equal(wrongPassword.body.error, 'Credenciales inválidas')
    assert.equal(unknownEmail.body.error, wrongPassword.body.error)
  } finally {
    await stop(server, database)
  }
})

test('protege los proyectos sin token o con token inválido', async () => {
  const database = openDatabase(':memory:')
  const { server, baseUrl } = await start(database)
  try {
    const withoutToken = await request(baseUrl, '/api/projects')
    assert.equal(withoutToken.response.status, 401)

    const invalidToken = await request(baseUrl, '/api/projects', {
      token: 'token-invalido',
    })
    assert.equal(invalidToken.response.status, 401)

    const expired = jwt.sign({}, 'test-secret', {
      subject: 'usuario-1',
      expiresIn: -1,
    })
    const expiredToken = await request(baseUrl, '/api/projects', {
      token: expired,
    })
    assert.equal(expiredToken.response.status, 401)

    const meWithoutToken = await request(baseUrl, '/api/auth/me')
    assert.equal(meWithoutToken.response.status, 401)
  } finally {
    await stop(server, database)
  }
})

test('aísla los proyectos entre usuarios', async () => {
  const database = openDatabase(':memory:')
  const userA = await startAuthenticated(database, 'a@example.com')
  try {
    const userB = await register(userA.baseUrl, 'b@example.com')
    const projectA = buildProject({ id: 'project-a', name: 'Proyecto A' })
    const projectB = buildProject({ id: 'project-b', name: 'Proyecto B' })

    assert.equal((await putProject(userA.baseUrl, projectA, userA.token)).response.status, 200)
    assert.equal((await putProject(userA.baseUrl, projectB, userB.token)).response.status, 200)

    const listA = await request(userA.baseUrl, '/api/projects', { token: userA.token })
    const listB = await request(userA.baseUrl, '/api/projects', { token: userB.token })
    assert.deepEqual(listA.body.projects.map(project => project.id), ['project-a'])
    assert.deepEqual(listB.body.projects.map(project => project.id), ['project-b'])

    const getForeign = await request(userA.baseUrl, '/api/projects/project-b', {
      token: userA.token,
    })
    assert.equal(getForeign.response.status, 404)

    const putForeign = await putProject(
      userA.baseUrl,
      { ...projectB, name: 'Secuestrado' },
      userA.token,
    )
    assert.equal(putForeign.response.status, 404)

    const deleteForeign = await request(userA.baseUrl, '/api/projects/project-b', {
      method: 'DELETE',
      token: userA.token,
    })
    assert.equal(deleteForeign.response.status, 204)

    const stillThere = await request(userA.baseUrl, '/api/projects/project-b', {
      token: userB.token,
    })
    assert.equal(stillThere.response.status, 200)
    assert.equal(stillThere.body.name, 'Proyecto B')
  } finally {
    await stop(userA.server, database)
  }
})

test('guarda, lista y recupera un proyecto completo', async () => {
  const database = openDatabase(':memory:')
  const { server, baseUrl, token } = await startAuthenticated(database)
  try {
    const project = buildProject()
    const saved = await putProject(baseUrl, project, token)
    assert.equal(saved.response.status, 200)
    assert.deepEqual(saved.body, project)

    const listed = await request(baseUrl, '/api/projects', { token })
    assert.equal(listed.response.status, 200)
    assert.deepEqual(listed.body.projects, [project])

    const found = await request(baseUrl, `/api/projects/${project.id}`, { token })
    assert.equal(found.response.status, 200)
    assert.deepEqual(found.body, project)
  } finally {
    await stop(server, database)
  }
})

test('actualiza un proyecto y conserva su fecha de creación', async () => {
  const database = openDatabase(':memory:')
  const { server, baseUrl, token } = await startAuthenticated(database)
  try {
    const project = buildProject()
    await putProject(baseUrl, project, token)

    const updated = {
      ...project,
      name: 'Presentación actualizada',
      createdAt: '2026-02-01T00:00:00.000Z',
      updatedAt: '2026-02-01T00:00:00.000Z',
    }
    const result = await putProject(baseUrl, updated, token)

    assert.equal(result.response.status, 200)
    assert.equal(result.body.name, 'Presentación actualizada')
    assert.equal(result.body.createdAt, project.createdAt)
    assert.equal(result.body.updatedAt, updated.updatedAt)
  } finally {
    await stop(server, database)
  }
})

test('ordena los proyectos por fecha de actualización descendente', async () => {
  const database = openDatabase(':memory:')
  const { server, baseUrl, token } = await startAuthenticated(database)
  try {
    const older = buildProject({
      id: 'older',
      updatedAt: '2026-01-01T00:00:00.000Z',
    })
    const newer = buildProject({
      id: 'newer',
      updatedAt: '2026-02-01T00:00:00.000Z',
    })
    await putProject(baseUrl, older, token)
    await putProject(baseUrl, newer, token)

    const { body } = await request(baseUrl, '/api/projects', { token })
    assert.deepEqual(body.projects.map(project => project.id), ['newer', 'older'])
  } finally {
    await stop(server, database)
  }
})

test('elimina un proyecto y no falla si no existe', async () => {
  const database = openDatabase(':memory:')
  const { server, baseUrl, token } = await startAuthenticated(database)
  try {
    const project = buildProject()
    await putProject(baseUrl, project, token)

    const deleted = await request(baseUrl, `/api/projects/${project.id}`, {
      method: 'DELETE',
      token,
    })
    assert.equal(deleted.response.status, 204)

    const missing = await request(baseUrl, `/api/projects/${project.id}`, {
      method: 'DELETE',
      token,
    })
    assert.equal(missing.response.status, 204)

    const found = await request(baseUrl, `/api/projects/${project.id}`, { token })
    assert.equal(found.response.status, 404)
    assert.equal(found.body.error, 'Proyecto no encontrado')
  } finally {
    await stop(server, database)
  }
})

test('rechaza proyectos inválidos sin escribirlos', async () => {
  const database = openDatabase(':memory:')
  const { server, baseUrl, token } = await startAuthenticated(database)
  try {
    const cases = [
      buildProject({ name: '   ' }),
      buildProject({
        slides: [{ id: 'slide-1', type: 'content', layout: 'text-only', title: 'Sin portada' }],
      }),
      buildProject({
        slides: [
          { id: 'slide-1', type: 'title', title: 'Portada' },
          { id: 'slide-2', type: 'title', title: 'Otra portada' },
        ],
      }),
      buildProject({
        slides: [
          { id: 'slide-1', type: 'title', title: 'Portada' },
          {
            id: 'slide-2',
            type: 'content',
            layout: 'text-only',
            title: 'Imagen inválida',
            imageUrl: 'javascript:alert(1)',
          },
        ],
      }),
    ]

    for (const project of cases) {
      const result = await putProject(baseUrl, project, token)
      assert.equal(result.response.status, 400)
    }

    const { body } = await request(baseUrl, '/api/projects', { token })
    assert.deepEqual(body.projects, [])
  } finally {
    await stop(server, database)
  }
})

test('rechaza un id de URL distinto al del cuerpo', async () => {
  const database = openDatabase(':memory:')
  const { server, baseUrl, token } = await startAuthenticated(database)
  try {
    const project = buildProject({ id: 'project-1' })
    const result = await request(baseUrl, '/api/projects/otro-id', {
      method: 'PUT',
      token,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(project),
    })

    assert.equal(result.response.status, 400)
    assert.equal(result.body.error, 'El id del proyecto no coincide con la URL')
  } finally {
    await stop(server, database)
  }
})

test('responde JSON no válido con un error 400', async () => {
  const database = openDatabase(':memory:')
  const { server, baseUrl, token } = await startAuthenticated(database)
  try {
    const result = await request(baseUrl, '/api/projects/project-1', {
      method: 'PUT',
      token,
      headers: { 'content-type': 'application/json' },
      body: '{ roto',
    })

    assert.equal(result.response.status, 400)
    assert.equal(result.body.error, 'JSON no válido')
  } finally {
    await stop(server, database)
  }
})

test('publica el contrato OpenAPI y Swagger UI', async () => {
  const database = openDatabase(':memory:')
  const { server, baseUrl } = await start(database)
  try {
    const spec = await request(baseUrl, '/api/openapi.json')
    assert.equal(spec.response.status, 200)
    assert.equal(spec.body.openapi, '3.0.3')
    assert.equal(spec.body.info.title, 'webTDD API')
    assert.ok(spec.body.paths['/projects'])
    assert.ok(spec.body.paths['/projects/{id}'].put)
    assert.ok(spec.body.paths['/projects/{id}'].delete)
    assert.equal(
      spec.body.components.schemas.Project.properties.slides.maxItems,
      200,
    )

    assert.ok(spec.body.paths['/auth/register'].post)
    assert.ok(spec.body.paths['/auth/login'].post)
    assert.ok(spec.body.paths['/auth/me'].get)
    assert.equal(
      spec.body.components.securitySchemes.bearerAuth.scheme,
      'bearer',
    )
    assert.deepEqual(
      spec.body.paths['/projects'].get.security,
      [{ bearerAuth: [] }],
    )
    assert.deepEqual(
      spec.body.paths['/projects/{id}'].put.security,
      [{ bearerAuth: [] }],
    )
    assert.deepEqual(
      spec.body.paths['/auth/me'].get.security,
      [{ bearerAuth: [] }],
    )
    assert.ok(spec.body.components.schemas.Credentials)
    assert.ok(spec.body.components.schemas.User)
    assert.ok(spec.body.components.schemas.AuthResponse)
    assert.ok(spec.body.paths['/projects'].get.responses['401'])

    const docs = await fetch(`${baseUrl}/api/docs/`)
    assert.equal(docs.status, 200)
    assert.match(docs.headers.get('content-type'), /text\/html/)
    assert.match(await docs.text(), /swagger-ui/i)
  } finally {
    await stop(server, database)
  }
})

test('persiste los proyectos entre reinicios del servidor', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'webtdd-'))
  const filename = join(directory, 'webtdd.db')
  const project = buildProject()
  try {
    const firstDatabase = openDatabase(filename)
    const first = await start(firstDatabase)
    try {
      const auth = await register(first.baseUrl, 'persistente@example.com')
      const saved = await putProject(first.baseUrl, project, auth.token)
      assert.equal(saved.response.status, 200)
    } finally {
      await stop(first.server, firstDatabase)
    }

    const secondDatabase = openDatabase(filename)
    const second = await start(secondDatabase)
    try {
      const auth = await login(
        second.baseUrl,
        'persistente@example.com',
        'secreto-largo',
      )
      assert.equal(auth.response.status, 200)

      const { body } = await request(second.baseUrl, '/api/projects', {
        token: auth.body.token,
      })
      assert.deepEqual(body.projects, [project])
    } finally {
      await stop(second.server, secondDatabase)
    }
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
