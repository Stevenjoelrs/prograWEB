import compression from 'compression'
import express from 'express'
import helmet from 'helmet'
import swaggerUi from 'swagger-ui-express'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { openapi } from './openapi.js'
import { createProjectStore } from './projects.js'
import { validateProject, ValidationError } from './validation.js'

/**
 * Construye la aplicación Express.
 *
 * Se recibe la base de datos ya abierta para que las pruebas puedan usar
 * SQLite en memoria y para que `server/index.js` controle el ciclo de vida.
 */
export function createApp({ database, staticDir } = {}) {
  if (!database) throw new Error('createApp requiere una base de datos')

  const app = express()
  const store = createProjectStore(database)

  app.disable('x-powered-by')
  app.use(compression())

  // Swagger UI usa scripts inline: se monta antes de la CSP global para no
  // bloquear su arranque. El resto de la API conserva la política estricta.
  app.use(
    '/api/docs',
    (_request, response, next) => {
      response.set('Cache-Control', 'no-store')
      next()
    },
    helmet({ contentSecurityPolicy: false }),
    swaggerUi.serve,
    swaggerUi.setup(openapi, {
      customSiteTitle: 'webTDD API',
      swaggerOptions: {
        displayRequestDuration: true,
        persistAuthorization: true,
      },
    }),
  )

  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        imgSrc: ["'self'", 'data:', 'https:', 'http:'],
        styleSrc: ["'self'", "'unsafe-inline'"],
        scriptSrc: ["'self'"],
        connectSrc: ["'self'"],
      },
    },
  }))
  app.use(express.json({ limit: process.env.MAX_BODY ?? '2mb' }))
  app.use('/api', (_request, response, next) => {
    response.set('Cache-Control', 'no-store')
    next()
  })

  app.get('/api/openapi.json', (_request, response) => {
    response.json(openapi)
  })

  app.get('/api/health', (_request, response) => {
    response.json({ ok: true, uptime: process.uptime() })
  })

  app.get('/api/projects', (_request, response) => {
    response.json({ projects: store.list() })
  })

  app.get('/api/projects/:id', (request, response) => {
    const project = store.get(request.params.id)
    if (!project) {
      return response.status(404).json({ error: 'Proyecto no encontrado' })
    }
    return response.json(project)
  })

  app.put('/api/projects/:id', (request, response) => {
    const project = validateProject(request.body)
    if (project.id !== request.params.id) {
      throw new ValidationError('El id del proyecto no coincide con la URL')
    }
    return response.json(store.save(project))
  })

  app.delete('/api/projects/:id', (request, response) => {
    store.remove(request.params.id)
    return response.status(204).end()
  })

  if (staticDir && existsSync(staticDir)) {
    app.use(express.static(staticDir, { index: false, maxAge: '1h' }))
    app.get('*', (request, response, next) => {
      if (request.path.startsWith('/api/')) return next()
      return response.sendFile(join(staticDir, 'index.html'))
    })
  }

  app.use((_request, response) => {
    response.status(404).json({ error: 'Ruta no encontrada' })
  })

  app.use((error, _request, response, next) => {
    if (response.headersSent) return next(error)
    if (error instanceof ValidationError) {
      return response.status(400).json({ error: error.message })
    }
    if (error?.type === 'entity.too.large') {
      return response.status(413).json({ error: 'El proyecto es demasiado grande' })
    }
    if (error instanceof SyntaxError && error.status === 400) {
      return response.status(400).json({ error: 'JSON no válido' })
    }

    console.error(error)
    return response.status(500).json({ error: 'Error interno del servidor' })
  })

  return app
}
