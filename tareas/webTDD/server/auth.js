import jwt from 'jsonwebtoken'

const DEFAULT_EXPIRES_IN = '7d'

/**
 * El secreto se lee en cada uso, no al importar el módulo. Así las pruebas
 * pueden definirlo en `process.env` sin que el simple `import` del archivo
 * lance una excepción, y `server/index.js` puede fallar rápido al arrancar si
 * falta en producción.
 */
function secret() {
  const value = process.env.JWT_SECRET
  if (!value) {
    throw new Error('Falta JWT_SECRET en las variables de entorno')
  }
  return value
}

/** Falla al arrancar el servidor si no hay secreto configurado. */
export function assertAuthConfigured() {
  secret()
}

/**
 * Firma un token con el id del usuario como `sub`. El payload solo lleva el
 * email (dato público del propio usuario), nunca contraseñas ni hashes.
 */
export function signToken(user) {
  return jwt.sign({ email: user.email }, secret(), {
    subject: user.id,
    expiresIn: process.env.JWT_EXPIRES_IN ?? DEFAULT_EXPIRES_IN,
  })
}

/**
 * Middleware de autenticación: exige `Authorization: Bearer <token>`, verifica
 * firma y expiración, y deja `request.userId` disponible para las rutas.
 *
 * Un token firmado no se puede falsificar sin el secreto, pero sí puede estar
 * expirado: por eso `jwt.verify` es obligatorio y no basta con decodificarlo.
 */
export function requireAuth(request, response, next) {
  const header = request.get('authorization') ?? ''
  const [scheme, token] = header.split(' ')

  if (scheme !== 'Bearer' || !token) {
    return response.status(401).json({ error: 'Falta el token de autenticación' })
  }

  // Fuera del try: si falta el secreto es un error de configuración (500),
  // no un token inválido del cliente (401).
  const signingSecret = secret()

  try {
    const payload = jwt.verify(token, signingSecret)
    if (
      typeof payload !== 'object' ||
      payload === null ||
      typeof payload.sub !== 'string'
    ) {
      throw new Error('Token sin sujeto')
    }
    request.userId = payload.sub
    return next()
  } catch {
    return response.status(401).json({ error: 'Token inválido o expirado' })
  }
}
