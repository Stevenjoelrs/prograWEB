import type { AuthUser, Session } from '../models/Auth'

interface AuthClientOptions {
  /** Prefijo de la API de autenticación. */
  baseUrl?: string
  /** Permite inyectar `fetch` en pruebas. */
  fetchImpl?: typeof fetch
}

/**
 * Error de autenticación con el estado HTTP.
 *
 * La vista lo usa para mostrar el mensaje del servidor (409 en registro,
 * 401 en login) sin tener que interpretar códigos a mano.
 */
export class AuthError extends Error {
  readonly status: number

  constructor(message: string, status: number) {
    super(message)
    this.name = 'AuthError'
    this.status = status
  }
}

/**
 * Cliente de `/api/auth`. No guarda la sesión: eso lo decide `App` a través
 * de `tokenStorage`. Así la vista y los tests no dependen de `localStorage`.
 */
export class AuthClient {
  private readonly baseUrl: string
  private readonly fetchImpl: typeof fetch

  constructor({
    baseUrl = '/api/auth',
    fetchImpl = globalThis.fetch,
  }: AuthClientOptions = {}) {
    this.baseUrl = baseUrl.replace(/\/$/, '')
    this.fetchImpl = typeof fetchImpl === 'function'
      ? fetchImpl.bind(globalThis)
      : () => Promise.reject(new Error('fetch no está disponible en este navegador'))
  }

  register(email: string, password: string): Promise<Session> {
    return this.request('/register', { email, password })
  }

  login(email: string, password: string): Promise<Session> {
    return this.request('/login', { email, password })
  }

  async me(token: string): Promise<AuthUser> {
    const response = await this.fetchImpl(`${this.baseUrl}/me`, {
      headers: {
        accept: 'application/json',
        authorization: `Bearer ${token}`,
      },
    })
    return this.parse<AuthUser>(response)
  }

  private async request(path: string, body: unknown): Promise<Session> {
    const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
      method: 'POST',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
      },
      body: JSON.stringify(body),
    })
    return this.parse<Session>(response)
  }

  private async parse<T>(response: Response): Promise<T> {
    if (!response.ok) {
      throw new AuthError(await this.errorMessage(response), response.status)
    }
    return await response.json() as T
  }

  private async errorMessage(response: Response): Promise<string> {
    try {
      const body = await response.json() as { error?: unknown }
      if (typeof body.error === 'string' && body.error) return body.error
    } catch {
      // La respuesta no era JSON; se usa el código HTTP.
    }
    return `Error ${response.status}`
  }
}
