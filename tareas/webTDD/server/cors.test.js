import assert from 'node:assert/strict'
import test from 'node:test'
import { createApp } from './app.js'
import { openDatabase } from './db.js'

async function start(corsOrigin) {
  const database = openDatabase(':memory:')
  const app = createApp({ database, corsOrigin })
  const server = app.listen(0, '127.0.0.1')
  await new Promise((resolve, reject) => {
    server.once('listening', resolve)
    server.once('error', reject)
  })
  const { port } = server.address()
  return { server, database, baseUrl: `http://127.0.0.1:${port}` }
}

async function stop(server, database) {
  await new Promise(resolve => server.close(resolve))
  database.close()
}

test('permite el preflight del origen configurado', async () => {
  const { server, database, baseUrl } = await start('http://localhost:5173')
  try {
    const response = await fetch(`${baseUrl}/api/projects`, {
      method: 'OPTIONS',
      headers: {
        origin: 'http://localhost:5173',
        'access-control-request-method': 'PUT',
        'access-control-request-headers': 'content-type,authorization',
      },
    })

    assert.equal(response.status, 204)
    assert.equal(
      response.headers.get('access-control-allow-origin'),
      'http://localhost:5173',
    )
    assert.match(response.headers.get('access-control-allow-methods') ?? '', /PUT/)
    assert.match(
      response.headers.get('access-control-allow-headers') ?? '',
      /authorization/i,
    )
    // El JWT viaja en Authorization, no en cookies.
    assert.equal(
      response.headers.get('access-control-allow-credentials'),
      null,
    )
  } finally {
    await stop(server, database)
  }
})

test('acepta varios orígenes separados por coma', async () => {
  const { server, database, baseUrl } = await start(
    'http://localhost:5173, https://app.example.com',
  )
  try {
    const response = await fetch(`${baseUrl}/api/health`, {
      headers: { origin: 'https://app.example.com' },
    })

    assert.equal(response.status, 200)
    assert.equal(
      response.headers.get('access-control-allow-origin'),
      'https://app.example.com',
    )
  } finally {
    await stop(server, database)
  }
})

test('no añade cabeceras CORS si el origen no está permitido', async () => {
  const { server, database, baseUrl } = await start('http://localhost:5173')
  try {
    const response = await fetch(`${baseUrl}/api/health`, {
      headers: { origin: 'https://evil.example' },
    })

    assert.equal(response.status, 200)
    assert.equal(response.headers.get('access-control-allow-origin'), null)
  } finally {
    await stop(server, database)
  }
})

test('no permite ningún origen cruzado por defecto', async () => {
  const { server, database, baseUrl } = await start('')
  try {
    const response = await fetch(`${baseUrl}/api/health`, {
      headers: { origin: 'http://localhost:5173' },
    })

    assert.equal(response.status, 200)
    assert.equal(response.headers.get('access-control-allow-origin'), null)
  } finally {
    await stop(server, database)
  }
})
