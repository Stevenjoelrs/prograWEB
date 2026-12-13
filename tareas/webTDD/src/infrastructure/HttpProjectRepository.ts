import type { Project } from '../models/Project'
import type { IProjectRepository } from '../models/ports/IProjectRepository'
import { readToken } from './tokenStorage'

interface HttpProjectRepositoryOptions {
  /** Prefijo de la API. En producción Nginx lo proxya a Node. */
  baseUrl?: string
  /** Permite inyectar `fetch` en pruebas. */
  fetchImpl?: typeof fetch
  /** Permite inyectar el token en pruebas. Por defecto lee localStorage. */
  tokenProvider?: () => string | null
}

/**
 * Error de la API con su código HTTP.
 *
 * Permite distinguir un fallo de red (reintentable) de una respuesta del
 * servidor (por ejemplo, una validación 400 que no tiene sentido reintentar).
 */
export class HttpError extends Error {
  readonly status: number

  constructor(message: string, status: number) {
    super(message)
    this.name = 'HttpError'
    this.status = status
  }
}

/**
 * Adaptador HTTP del puerto `IProjectRepository`.
 *
 * La API guarda el proyecto completo, igual que IndexedDB. Por eso el
 * controlador y la vista no necesitan saber si el almacenamiento es local
 * o remoto.
 */
export class HttpProjectRepository implements IProjectRepository {
  private readonly baseUrl: string
  private readonly fetchImpl: typeof fetch
  private readonly tokenProvider: () => string | null

  constructor({
    baseUrl = '/api',
    fetchImpl = globalThis.fetch,
    tokenProvider = readToken,
  }: HttpProjectRepositoryOptions = {}) {
    this.baseUrl = baseUrl.replace(/\/$/, '')
    // Safari/WebKit puede lanzar «Illegal invocation» si `fetch` se invoca
    // como método de otro objeto. Se fija el contexto global una sola vez.
    this.fetchImpl = typeof fetchImpl === 'function'
      ? fetchImpl.bind(globalThis)
      : () => Promise.reject(new Error('fetch no está disponible en este navegador'))
    this.tokenProvider = tokenProvider
  }

  async init(): Promise<void> {
    await this.request('/health')
  }

  async listProjects(): Promise<Project[]> {
    const data = await this.request<{ projects: Project[] }>('/projects')
    return data.projects
  }

  async getProject(id: string): Promise<Project | null> {
    const response = await this.fetchImpl(
      this.url(`/projects/${encodeURIComponent(id)}`),
      { headers: this.authHeaders() },
    )
    if (response.status === 404) return null
    return this.parse<Project>(response)
  }

  async saveProject(project: Project): Promise<void> {
    await this.request(`/projects/${encodeURIComponent(project.id)}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(project),
    })
  }

  async deleteProject(id: string): Promise<void> {
    await this.request(`/projects/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    })
  }

  private url(path: string): string {
    return `${this.baseUrl}${path}`
  }

  /**
   * Cabeceras comunes. El token se lee en cada petición porque cambia al
   * iniciar o cerrar sesión sin recrear el repositorio.
   */
  private authHeaders(extra: Record<string, string> = {}): Record<string, string> {
    const token = this.tokenProvider()
    return {
      accept: 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...extra,
    }
  }

  private async request<T = unknown>(
    path: string,
    init: RequestInit = {},
  ): Promise<T> {
    const response = await this.fetchImpl(this.url(path), {
      ...init,
      headers: this.authHeaders(
        init.headers as Record<string, string> | undefined,
      ),
    })
    return this.parse<T>(response)
  }

  private async parse<T>(response: Response): Promise<T> {
    if (!response.ok) {
      throw new HttpError(await this.errorMessage(response), response.status)
    }
    if (response.status === 204) return undefined as T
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
