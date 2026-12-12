import {
  randomBytes,
  randomUUID,
  scrypt as scryptCallback,
  timingSafeEqual,
} from 'node:crypto'
import { promisify } from 'node:util'

/**
 * scrypt es la función de derivación de contraseñas de `node:crypto`:
 * convierte una contraseña en un hash lento y costoso de calcular en serie,
 * pensado justamente para que la fuerza bruta sea cara. Se usa la versión
 * asíncrona para no bloquear el event loop mientras se calcula.
 */
const scrypt = promisify(scryptCallback)
const SALT_BYTES = 16
const KEY_LENGTH = 64

/**
 * Conflicto de datos que no es un error de validación: por ejemplo, un email
 * que ya existe. El adaptador HTTP lo traducirá a 409 en la Fase C.
 */
export class ConflictError extends Error {
  constructor(message) {
    super(message)
    this.name = 'ConflictError'
    this.status = 409
  }
}

function normalizeEmail(email) {
  if (typeof email !== 'string') {
    throw new TypeError('El email debe ser texto')
  }
  return email.trim().toLowerCase()
}

/**
 * Devuelve `salt:hash` en hexadecimal.
 *
 * El salt es aleatorio por usuario. Sin él, dos personas con la misma
 * contraseña tendrían el mismo hash y una tabla precalculada (rainbow table)
 * podría atacarlas a la vez.
 */
async function hashPassword(password) {
  if (typeof password !== 'string') {
    throw new TypeError('La contraseña debe ser texto')
  }
  const salt = randomBytes(SALT_BYTES).toString('hex')
  const hash = await scrypt(password, salt, KEY_LENGTH)
  return `${salt}:${hash.toString('hex')}`
}

/**
 * Compara la contraseña con el hash guardado en tiempo constante.
 *
 * `timingSafeEqual` evita que el tiempo de respuesta delate cuántos bytes
 * coincidían. Si el formato guardado está roto, se devuelve `false` en vez de
 * lanzar: un dato corrupto no debe tumbar el login.
 */
async function verifyPassword(password, stored) {
  if (typeof password !== 'string' || typeof stored !== 'string') return false

  const [salt, hash] = stored.split(':')
  if (!salt || !hash) return false

  const expected = Buffer.from(hash, 'hex')
  if (expected.length !== KEY_LENGTH) return false

  const candidate = await scrypt(password, salt, KEY_LENGTH)
  return timingSafeEqual(candidate, expected)
}

/**
 * Adaptador de usuarios sobre SQLite, igual que `createProjectStore` con los
 * proyectos. No sabe nada de Express ni de JWT: solo crea usuarios y verifica
 * credenciales. Las rutas de la Fase C validan la entrada antes de llamarlo.
 */
export function createUserStore(database) {
  const insert = database.prepare(`
    INSERT INTO users (id, email, password_hash, created_at)
    VALUES (?, ?, ?, ?)
  `)
  const byEmail = database.prepare(`
    SELECT id, email, password_hash
    FROM users
    WHERE email = ?
  `)
  const byId = database.prepare(`
    SELECT id, email
    FROM users
    WHERE id = ?
  `)

  async function register(email, password) {
    const normalizedEmail = normalizeEmail(email)

    if (byEmail.get(normalizedEmail)) {
      throw new ConflictError('El correo ya está registrado')
    }

    const user = {
      id: randomUUID(),
      email: normalizedEmail,
      createdAt: new Date().toISOString(),
    }
    const passwordHash = await hashPassword(password)

    try {
      insert.run(user.id, user.email, passwordHash, user.createdAt)
    } catch (error) {
      // Dos registros simultáneos pueden superar el SELECT anterior. La
      // restricción UNIQUE de SQLite decide y aquí se traduce a 409.
      if (error?.code === 'SQLITE_CONSTRAINT_UNIQUE') {
        throw new ConflictError('El correo ya está registrado')
      }
      throw error
    }

    // Nunca se devuelve `passwordHash`: el llamador no lo necesita.
    return user
  }

  async function authenticate(email, password) {
    if (typeof password !== 'string') return null

    const row = byEmail.get(normalizeEmail(email))
    if (!row) return null

    const valid = await verifyPassword(password, row.password_hash)
    return valid ? { id: row.id, email: row.email } : null
  }

  /**
   * Devuelve el usuario actual sin el hash. Lo usa `/api/auth/me` para
   * comprobar que la cuenta del token sigue existiendo.
   */
  function findById(id) {
    return byId.get(id) ?? null
  }

  return { register, authenticate, findById }
}
