import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createApp } from './app.js'
import { openDatabase } from './db.js'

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

async function request(baseUrl, path, options = {}) {
  const response = await fetch(`${baseUrl}${path}`, options)
  const text = await response.text()
  return {
    response,
    body: text ? JSON.parse(text) : null,
  }
}

function putProject(baseUrl, project) {
  return request(baseUrl, `/api/projects/${project.id}`, {
    method: 'PUT',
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

test('guarda, lista y recupera un proyecto completo', async () => {
  const database = openDatabase(':memory:')
  const { server, baseUrl } = await start(database)
  try {
    const project = buildProject()
    const saved = await putProject(baseUrl, project)
    assert.equal(saved.response.status, 200)
    assert.deepEqual(saved.body, project)

    const listed = await request(baseUrl, '/api/projects')
    assert.equal(listed.response.status, 200)
    assert.deepEqual(listed.body.projects, [project])

    const found = await request(baseUrl, `/api/projects/${project.id}`)
    assert.equal(found.response.status, 200)
    assert.deepEqual(found.body, project)
  } finally {
    await stop(server, database)
  }
})

test('actualiza un proyecto y conserva su fecha de creación', async () => {
  const database = openDatabase(':memory:')
  const { server, baseUrl } = await start(database)
  try {
    const project = buildProject()
    await putProject(baseUrl, project)

    const updated = {
      ...project,
      name: 'Presentación actualizada',
      createdAt: '2026-02-01T00:00:00.000Z',
      updatedAt: '2026-02-01T00:00:00.000Z',
    }
    const result = await putProject(baseUrl, updated)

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
  const { server, baseUrl } = await start(database)
  try {
    const older = buildProject({
      id: 'older',
      updatedAt: '2026-01-01T00:00:00.000Z',
    })
    const newer = buildProject({
      id: 'newer',
      updatedAt: '2026-02-01T00:00:00.000Z',
    })
    await putProject(baseUrl, older)
    await putProject(baseUrl, newer)

    const { body } = await request(baseUrl, '/api/projects')
    assert.deepEqual(body.projects.map(project => project.id), ['newer', 'older'])
  } finally {
    await stop(server, database)
  }
})

test('elimina un proyecto y no falla si no existe', async () => {
  const database = openDatabase(':memory:')
  const { server, baseUrl } = await start(database)
  try {
    const project = buildProject()
    await putProject(baseUrl, project)

    const deleted = await request(baseUrl, `/api/projects/${project.id}`, {
      method: 'DELETE',
    })
    assert.equal(deleted.response.status, 204)

    const missing = await request(baseUrl, `/api/projects/${project.id}`, {
      method: 'DELETE',
    })
    assert.equal(missing.response.status, 204)

    const found = await request(baseUrl, `/api/projects/${project.id}`)
    assert.equal(found.response.status, 404)
    assert.equal(found.body.error, 'Proyecto no encontrado')
  } finally {
    await stop(server, database)
  }
})

test('rechaza proyectos inválidos sin escribirlos', async () => {
  const database = openDatabase(':memory:')
  const { server, baseUrl } = await start(database)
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
      const result = await putProject(baseUrl, project)
      assert.equal(result.response.status, 400)
    }

    const { body } = await request(baseUrl, '/api/projects')
    assert.deepEqual(body.projects, [])
  } finally {
    await stop(server, database)
  }
})

test('rechaza un id de URL distinto al del cuerpo', async () => {
  const database = openDatabase(':memory:')
  const { server, baseUrl } = await start(database)
  try {
    const project = buildProject({ id: 'project-1' })
    const result = await request(baseUrl, '/api/projects/otro-id', {
      method: 'PUT',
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
  const { server, baseUrl } = await start(database)
  try {
    const result = await request(baseUrl, '/api/projects/project-1', {
      method: 'PUT',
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
  try {
    const firstDatabase = openDatabase(filename)
    const first = await start(firstDatabase)
    const project = buildProject()
    try {
      const saved = await putProject(first.baseUrl, project)
      assert.equal(saved.response.status, 200)
    } finally {
      await stop(first.server, firstDatabase)
    }

    const secondDatabase = openDatabase(filename)
    const second = await start(secondDatabase)
    try {
      const { body } = await request(second.baseUrl, '/api/projects')
      assert.deepEqual(body.projects, [project])
    } finally {
      await stop(second.server, secondDatabase)
    }
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
