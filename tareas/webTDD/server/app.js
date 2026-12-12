import compression from 'compression'
import cors from 'cors'
import express from 'express'
import helmet from 'helmet'
import swaggerUi from 'swagger-ui-express'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { requireAuth, signToken } from './auth.js'
import { openapi } from './openapi.js'
import { createProjectStore, ProjectNotFoundError } from './projects.js'
import { createUserStore, ConflictError } from './users.js'
import { validateCredentials, validateProject, ValidationError } from './validation.js'

/**
 * Express 4 no captura las promesas rechazadas de un handler `async`: sin este
 * envoltorio, un error de `scrypt` o de SQLite se quedaría como unhandled
 * rejection en vez de llegar al middleware de errores.
 */
function asyncHandler(handler) {
  return (request, response, next) =>
    Promise.resolve(handler(request, response, next)).catch(next)
}

/**
 * Orígenes permitidos por CORS, separados por coma. Vacío = ninguno.
 *
 * Por defecto no se permite ningún origen cruzado: en desarrollo el proxy de
 * Vite y en producción Nginx hacen que frontend y API sean el mismo origen.
 * Solo se abre cuando de verdad se necesita (por ejemplo,
 * `CORS_ORIGIN=http://localhost:5173`).
 */
function parseCorsOrigins(value) {
  return (value ?? '')
    .split(',')
    .map(origin => origin.trim())
    .filter(Boolean)
}

/**
 * Construye la aplicación Express.
 *
 * Se recibe la base de datos ya abierta para que las pruebas puedan usar
 * SQLite en memoria y para que `server/index.js` controle el ciclo de vida.
 * `corsOrigin` permite inyectar los orígenes en las pruebas; en producción
 * se toma de `CORS_ORIGIN`.
 */
export function createApp({ database, staticDir, corsOrigin } = {}) {
  if (!database) throw new Error('createApp requiere una base de datos')

  const app = express()
  const store = createProjectStore(database)
  const users = createUserStore(database)
  const allowedOrigins = parseCorsOrigins(
    corsOrigin ?? process.env.CORS_ORIGIN,
  )

  app.disable('x-powered-by')

  // CORS va antes que `requireAuth`: el preflight `OPTIONS` no lleva token y
  // debe resolverse aquí, sin llegar al middleware de autenticación.
  app.use(cors({
    origin: allowedOrigins.length > 0 ? allowedOrigins : false,
    methods: ['GET', 'POST', 'PUT', 'DELETE'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    // El JWT viaja en `Authorization`, no en cookies: no hacen falta
    // credenciales CORS ni protección CSRF por cookie.
    credentials: false,
  }))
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

  // --- Autenticación (pública) -------------------------------------------------

  app.post('/api/auth/register', asyncHandler(async (request, response) => {
    const { email, password } = validateCredentials(request.body)
    const user = await users.register(email, password)
    return response.status(201).json({
      token: signToken(user),
      user: { id: user.id, email: user.email },
    })
  }))

  app.post('/api/auth/login', asyncHandler(async (request, response) => {
    const { email, password } = validateCredentials(request.body)
    const user = await users.authenticate(email, password)
    if (!user) {
      // Mismo mensaje para correo inexistente y contraseña incorrecta.
      return response.status(401).json({ error: 'Credenciales inválidas' })
    }
    return response.json({ token: signToken(user), user })
  }))

  app.get('/api/auth/me', requireAuth, (request, response) => {
    const user = users.findById(request.userId)
    if (!user) {
      // El token es válido pero la cuenta ya no existe.
      return response.status(401).json({ error: 'Sesión inválida' })
    }
    return response.json(user)
  })

  // --- Proyectos (requieren token) --------------------------------------------

  app.use('/api/projects', requireAuth)

  app.get('/api/projects', (request, response) => {
    response.json({ projects: store.list(request.userId) })
  })

  app.get('/api/projects/:id', (request, response) => {
    const project = store.get(request.userId, request.params.id)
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
    return response.json(store.save(request.userId, project))
  })

  app.delete('/api/projects/:id', (request, response) => {
    // Idempotente y sin filtrar si el id existía o era de otro usuario.
    store.remove(request.userId, request.params.id)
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
    if (error instanceof ConflictError) {
      return response.status(409).json({ error: error.message })
    }
    if (error instanceof ProjectNotFoundError) {
      return response.status(404).json({ error: error.message })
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
