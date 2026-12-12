import 'dotenv/config'
import { fileURLToPath } from 'node:url'
import { dirname, join, resolve } from 'node:path'
import { assertAuthConfigured } from './auth.js'
import { createApp } from './app.js'
import { openDatabase } from './db.js'

// Falla al arrancar (y no en la primera petición) si falta el secreto JWT.
assertAuthConfigured()

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const databasePath = process.env.DB_PATH
  ? resolve(process.env.DB_PATH)
  : join(root, 'data', 'webtdd.db')
const database = openDatabase(databasePath)
const app = createApp({
  database,
  staticDir: join(root, 'dist'),
})

const port = Number.parseInt(process.env.PORT ?? '3000', 10)
if (!Number.isInteger(port) || port < 1 || port > 65_535) {
  throw new Error('PORT debe ser un número entre 1 y 65535')
}
const host = process.env.HOST ?? '127.0.0.1'

const server = app.listen(port, host, () => {
  console.log(`webTDD disponible en http://${host}:${port}`)
})

let closing = false
function shutdown(signal) {
  if (closing) return
  closing = true
  console.log(`${signal} recibido. Cerrando servidor...`)
  server.close(() => {
    database.close()
    process.exit(0)
  })
  setTimeout(() => process.exit(1), 10_000).unref()
}

process.on('SIGINT', () => shutdown('SIGINT'))
process.on('SIGTERM', () => shutdown('SIGTERM'))
